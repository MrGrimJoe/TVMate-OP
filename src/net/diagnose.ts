import { hasNativeFetch } from '../platform/host';
import { redactUrl } from '../security/cryptoVault';

/**
 * Why a request from the browser failed, in terms a person can act on.
 *
 * The Fetch API reports every network-level failure as the same opaque TypeError, so the
 * useful distinctions (mixed content, CORS, server down) are made here from what we know
 * before the request and from a small step-by-step probe afterwards.
 */
export type NetworkProblemCode =
  | 'mixed_content'
  | 'timeout'
  | 'offline'
  | 'http_status'
  | 'blocked_or_unreachable'
  | 'not_json'
  | 'too_large';

export class NetworkProblem extends Error {
  readonly code: NetworkProblemCode;
  readonly httpStatus?: number;
  /** For mixed content: the same address over https, which the person can try. */
  readonly secureUrl?: string;

  constructor(code: NetworkProblemCode, message: string, extra?: { httpStatus?: number; secureUrl?: string }) {
    super(message);
    this.name = 'NetworkProblem';
    this.code = code;
    this.httpStatus = extra?.httpStatus;
    this.secureUrl = extra?.secureUrl;
  }
}

function pageProtocol(): string {
  return typeof location !== 'undefined' ? location.protocol : 'https:';
}

/** Browsers treat loopback as a secure context and let it through on https pages. */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h);
}

export function isMixedContent(url: string, protocolOfPage: string = pageProtocol()): boolean {
  // A native wrapper serves the app over https but is not bound by the browser's mixed-content rule.
  if (protocolOfPage !== 'https:' || hasNativeFetch()) return false;
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'ws:') && !isLoopbackHost(u.hostname);
  } catch {
    return false;
  }
}

/** The https form of an http address, or undefined when the address is not plain http. */
export function secureVariant(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:') return undefined;
    u.protocol = 'https:';
    // An explicit :80 would point TLS at a plain-http port; drop it so the default https port is tried.
    if (u.port === '80') u.port = '';
    return u.toString();
  } catch {
    return undefined;
  }
}

export function mixedContentMessage(label: string, url: string): string {
  const secure = secureVariant(url);
  const tail = secure
    ? ` Try the secure address (${redactUrl(secure)}) if your provider offers it.`
    : ' Ask your provider for an https address.';
  return (
    `${label} uses http://, and browsers block that from a secure page.${tail} ` +
    'The alternatives are an https gateway in front of the provider, or running TVmate OP from an http address you host yourself.'
  );
}

/** Throws before any request is made when the browser would block it as mixed content. */
export function assertNotMixedContent(url: string, label: string): void {
  if (isMixedContent(url)) {
    throw new NetworkProblem('mixed_content', mixedContentMessage(label, url), { secureUrl: secureVariant(url) });
  }
}

/** Turns whatever fetch threw into a NetworkProblem with advice. Already-classified problems pass through. */
export function explainFetchError(err: unknown, url: string, label: string): NetworkProblem {
  if (err instanceof NetworkProblem) return err;
  if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return new NetworkProblem('timeout', `${label} timed out. The server is slow, down, or not reachable from this network.`);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new NetworkProblem('offline', `You are offline. ${label} needs a connection.`);
  }
  if (isMixedContent(url)) {
    return new NetworkProblem('mixed_content', mixedContentMessage(label, url), { secureUrl: secureVariant(url) });
  }
  return new NetworkProblem(
    'blocked_or_unreachable',
    `${label} could not be reached. Either the server is down or it does not allow requests from a browser (CORS). ` +
      'Use Check connection on the Add link screen to tell which.'
  );
}

export function httpStatusProblem(label: string, status: number): NetworkProblem {
  const hint =
    status === 401 || status === 403
      ? ' The credentials or access rights may be wrong.'
      : status === 404
        ? ' The address may be wrong.'
        : status >= 500
          ? ' The provider is having trouble; try again later.'
          : '';
  return new NetworkProblem('http_status', `${label} answered with HTTP ${status}.${hint}`, { httpStatus: status });
}

// ---------------------------------------------------------------------------------------------
// Step-by-step probe, used by the "Check connection" button.
// ---------------------------------------------------------------------------------------------

export type ProbeStepId = 'address' | 'secure' | 'server' | 'cors' | 'response';
export type ProbeStepState = 'pass' | 'fail' | 'skipped';

export interface ProbeStep {
  id: ProbeStepId;
  label: string;
  state: ProbeStepState;
  detail: string;
}

export type ProbeVerdict = 'ok' | 'mixed_content' | 'unreachable' | 'cors_blocked' | 'http_error' | 'invalid';

export interface ProbeResult {
  verdict: ProbeVerdict;
  summary: string;
  steps: ProbeStep[];
  httpStatus?: number;
  /** Set when an http address failed and its https twin was tried. */
  secureAlternative?: { url: string; works: boolean };
}

export interface ProbeDeps {
  fetchImpl?: typeof fetch;
  protocolOfPage?: string;
  timeoutMs?: number;
}

async function request(
  fetchImpl: typeof fetch,
  url: string,
  mode: RequestMode,
  timeoutMs: number
): Promise<Response | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method: 'GET', mode, signal: ctl.signal, cache: 'no-store', credentials: 'omit' });
    // Only the headers matter; never download a live stream or a big playlist for a check.
    void res.body?.cancel().catch(() => {});
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function probeUrl(rawUrl: string, deps: ProbeDeps = {}): Promise<ProbeResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const protocolOfPage = deps.protocolOfPage ?? pageProtocol();
  const timeoutMs = deps.timeoutMs ?? 8000;
  const steps: ProbeStep[] = [];

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    steps.push({ id: 'address', label: 'Address', state: 'fail', detail: 'This is not a complete web address.' });
    return { verdict: 'invalid', summary: 'The address is not valid.', steps };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    steps.push({
      id: 'address',
      label: 'Address',
      state: 'pass',
      detail: `${parsed.protocol.replace(':', '')}:// is not something a browser can fetch, so there is nothing to check from here.`,
    });
    return { verdict: 'ok', summary: 'This kind of address needs a gateway; a browser check does not apply.', steps };
  }
  steps.push({ id: 'address', label: 'Address', state: 'pass', detail: `${parsed.protocol}//${parsed.host}` });

  const mixed = isMixedContent(rawUrl, protocolOfPage);
  steps.push({
    id: 'secure',
    label: 'Secure connection',
    state: mixed ? 'fail' : 'pass',
    detail: mixed
      ? 'The address is http:// and this page is https://, so the browser blocks it.'
      : parsed.protocol === 'https:'
        ? 'The address is https://.'
        : 'Allowed here: this page is not served over https.',
  });

  if (mixed) {
    const secure = secureVariant(rawUrl);
    let alt: ProbeResult['secureAlternative'];
    if (secure) {
      const reach = await request(fetchImpl, secure, 'no-cors', timeoutMs);
      alt = { url: secure, works: reach !== null };
    }
    return {
      verdict: 'mixed_content',
      summary: alt?.works
        ? 'Blocked as mixed content, but the https address answers. Use it instead.'
        : 'Blocked as mixed content. The https address did not answer, so this provider needs a gateway.',
      steps,
      secureAlternative: alt,
    };
  }

  const opaque = await request(fetchImpl, rawUrl, 'no-cors', timeoutMs);
  if (!opaque) {
    steps.push({
      id: 'server',
      label: 'Server',
      state: 'fail',
      detail: 'No answer. The server is down, the host name is wrong, or a firewall is in the way.',
    });
    return { verdict: 'unreachable', summary: 'The server did not answer.', steps };
  }
  steps.push({ id: 'server', label: 'Server', state: 'pass', detail: 'The server answered.' });

  const cors = await request(fetchImpl, rawUrl, 'cors', timeoutMs);
  if (!cors) {
    steps.push({
      id: 'cors',
      label: 'Browser access',
      state: 'fail',
      detail: 'The server answered but did not allow this page to read the response (missing CORS headers).',
    });
    return {
      verdict: 'cors_blocked',
      summary: 'The server is up, but it does not allow browsers to read it. Playback can still work for plain video links; catalogs and playlists need a gateway.',
      steps,
    };
  }
  steps.push({ id: 'cors', label: 'Browser access', state: 'pass', detail: 'The server allows this page to read the response.' });

  if (!cors.ok) {
    steps.push({ id: 'response', label: 'Response', state: 'fail', detail: `HTTP ${cors.status}.` });
    return { verdict: 'http_error', summary: httpStatusProblem('The server', cors.status).message, steps, httpStatus: cors.status };
  }
  steps.push({ id: 'response', label: 'Response', state: 'pass', detail: `HTTP ${cors.status}.` });
  return { verdict: 'ok', summary: 'Everything checks out.', steps, httpStatus: cors.status };
}
