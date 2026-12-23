import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import {
  loadOrCreateIdentity,
  saveInstallId,
  signRequest,
  type StoredIdentity,
} from './installIdentity';
import type {
  ConnectionStatus,
  ConnectionWithSource,
  DataSharingField,
  InvitationErrorCode,
  InvitationPreview,
  ProviderConnection,
  ProvisionedSource,
  RedeemRequest,
  RedeemResponse,
  SharedFieldId,
} from './types';

const API_BASE = (import.meta.env.VITE_TVMATE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export function isProviderApiConfigured(): boolean {
  return API_BASE.length > 0;
}

export class ProviderApiError extends Error {
  constructor(
    public code: InvitationErrorCode,
    message?: string,
    public retryAfterSeconds?: number,
    public reference?: string
  ) {
    super(message ?? code);
  }
}

const KNOWN_ERROR_CODES = new Set<InvitationErrorCode>([
  'invitation_expired',
  'invitation_used',
  'invitation_revoked',
  'invitation_invalid',
  'provider_unavailable',
  'provisioning_in_progress',
  'provisioning_failed',
  'rate_limited',
  'disclosure_changed',
  'unsupported_request',
]);

const KNOWN_FIELDS = new Set<SharedFieldId>(['install_reference', 'email', 'phone']);
const KNOWN_STATUSES = new Set<ConnectionStatus>([
  'provisioning',
  'active',
  'suspended',
  'revoked',
  'expired',
  'failed',
]);

interface RequestOptions {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  idempotencyKey?: string;
  signed?: boolean;
  signal?: AbortSignal;
}

let identityPromise: Promise<StoredIdentity> | null = null;

/** Loads the device key and registers its public half with the backend once. */
async function ensureRegistered(signal?: AbortSignal): Promise<StoredIdentity> {
  if (!identityPromise) {
    identityPromise = (async () => {
      let identity = await loadOrCreateIdentity();
      if (!identity.installId) {
        const res = await rawFetch(
          {
            method: 'POST',
            path: '/v1/installs',
            body: { publicKey: identity.publicJwk, appVersion: __APP_VERSION__ },
            signed: false,
          },
          identity,
          signal
        );
        const installRes = rec(res);
        const installId = typeof installRes.installId === 'string' ? installRes.installId : '';
        if (!installId) throw new ProviderApiError('provider_unavailable', 'Install registration failed.');
        identity = await saveInstallId(identity, installId);
      }
      return identity;
    })().catch((err) => {
      identityPromise = null;
      throw err;
    });
  }
  return identityPromise;
}

export function resetApiSession(): void {
  identityPromise = null;
}

async function rawFetch(
  opts: RequestOptions,
  identity: StoredIdentity | null,
  signal?: AbortSignal
): Promise<unknown> {
  const bodyText = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (bodyText) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  if (opts.signed !== false && identity?.installId) {
    const sig = await signRequest(identity, opts.method, opts.path, bodyText);
    headers['X-TVmate-Install'] = identity.installId;
    headers['X-TVmate-Timestamp'] = sig.timestamp;
    headers['X-TVmate-Nonce'] = sig.nonce;
    headers['X-TVmate-Signature'] = sig.signature;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${opts.path}`, {
      method: opts.method,
      headers,
      body: bodyText || undefined,
      // Invitation tokens must never leak through the Referer header or be cached.
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      credentials: 'omit',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ProviderApiError('network');
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON body
  }

  if (!res.ok) {
    const body = rec(json);
    const errBody = rec(body.error);
    const rawCode = errBody.code as InvitationErrorCode;
    const code: InvitationErrorCode = KNOWN_ERROR_CODES.has(rawCode)
      ? rawCode
      : res.status === 429
        ? 'rate_limited'
        : res.status >= 500
          ? 'provider_unavailable'
          : 'invitation_invalid';
    const retry = Number(res.headers.get('Retry-After') ?? errBody.retryAfterSeconds);
    throw new ProviderApiError(
      code,
      undefined,
      Number.isFinite(retry) ? retry : undefined,
      typeof errBody.reference === 'string' ? sanitizeText(errBody.reference, 64) : undefined
    );
  }
  return json;
}

async function request(opts: RequestOptions): Promise<unknown> {
  if (!isProviderApiConfigured()) throw new ProviderApiError('not_configured');
  const identity = await ensureRegistered(opts.signal);
  return rawFetch(opts, identity, opts.signal);
}

// ---------- response validation ----------

/** Narrows untrusted JSON to a record. Anything that is not a plain object becomes an empty one. */
function rec(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const res = sanitizeUrl(value);
  return res.valid && res.protocol === 'https:' ? res.url : undefined;
}

function str(value: unknown, max = 300): string {
  return typeof value === 'string' ? sanitizeText(value, max) : '';
}

export function parseInvitationPreview(raw: unknown): InvitationPreview {
  const inv = rec(rec(raw).invitation);
  const bad = () => new ProviderApiError('provider_unavailable', 'Unexpected response from server.');
  if (Object.keys(inv).length === 0) throw bad();

  const provider = rec(inv.provider);
  const providerName = str(provider.name, 80);
  const providerId = str(provider.id, 80);
  if (!providerName || !providerId) throw bad();

  const dataSharing = rec(inv.dataSharing);
  const fields: DataSharingField[] = [];
  const rawFields: unknown[] = Array.isArray(dataSharing.fields) ? dataSharing.fields : [];
  for (const entry of rawFields) {
    const f = rec(entry);
    if (typeof f.field !== 'string' || !KNOWN_FIELDS.has(f.field as DataSharingField['field'])) {
      // A newer backend asked for data this app version cannot supply: refuse rather than guess.
      throw new ProviderApiError('unsupported_request');
    }
    const field = f.field as DataSharingField['field'];
    fields.push({
      field,
      label: str(f.label, 60) || field,
      description: str(f.description, 200),
      required: Boolean(f.required),
    });
  }

  const expiresAt = Number(inv.expiresAt);
  if (!Number.isFinite(expiresAt)) throw bad();

  const entitlement = rec(inv.entitlement);
  return {
    provider: {
      id: providerId,
      name: providerName,
      logoUrl: httpsUrl(provider.logoUrl),
      websiteUrl: httpsUrl(provider.websiteUrl),
    },
    title: str(inv.title, 120) || `Connect to ${providerName}`,
    description: str(inv.description, 600),
    entitlement: {
      type: str(entitlement.type, 60),
      label: str(entitlement.label, 100) || 'Provider service',
      summary: str(entitlement.summary, 300),
      durationDays: Number.isFinite(Number(entitlement.durationDays)) ? Number(entitlement.durationDays) : undefined,
    },
    expiresAt,
    dataSharing: {
      fields,
      purpose: str(dataSharing.purpose, 400),
      privacyPolicyUrl: httpsUrl(dataSharing.privacyPolicyUrl),
      version: str(dataSharing.version, 40) || '1',
    },
  };
}

export function parseConnection(input: unknown): ProviderConnection {
  const bad = () => new ProviderApiError('provider_unavailable', 'Unexpected response from server.');
  const raw = rec(input);
  if (Object.keys(raw).length === 0) throw bad();
  const status = raw.status as ConnectionStatus;
  if (!KNOWN_STATUSES.has(status)) throw bad();
  const id = str(raw.id, 80);
  const providerName = str(raw.providerName, 80);
  if (!id || !providerName) throw bad();
  const entitlement = rec(raw.entitlement);
  return {
    id,
    providerId: str(raw.providerId, 80),
    providerName,
    providerLogoUrl: httpsUrl(raw.providerLogoUrl),
    status,
    entitlement: {
      id: str(entitlement.id, 80),
      type: str(entitlement.type, 60),
      label: str(entitlement.label, 100) || 'Provider service',
      startsAt: Number(entitlement.startsAt) || Date.now(),
      expiresAt: Number.isFinite(Number(entitlement.expiresAt)) ? Number(entitlement.expiresAt) : undefined,
    },
    reference: raw.reference ? str(raw.reference, 64) : undefined,
    connectedAt: Number(raw.connectedAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function parseProvisionedSource(input: unknown): ProvisionedSource | undefined {
  const raw = rec(input);
  if (Object.keys(raw).length === 0) return undefined;
  const name = raw.name ? str(raw.name, 80) : undefined;
  const url = sanitizeUrl(String(raw.url ?? ''));
  if (!url.valid) return undefined;
  if (raw.type === 'xtream') {
    const username = str(raw.username, 120);
    const password = typeof raw.password === 'string' ? raw.password : '';
    if (!username || !password) return undefined;
    return { type: 'xtream', url: url.url, username, password, name };
  }
  if (raw.type === 'm3u') {
    const xml = raw.xmltvUrl ? sanitizeUrl(String(raw.xmltvUrl)) : null;
    return { type: 'm3u', url: url.url, xmltvUrl: xml?.valid ? xml.url : undefined, name };
  }
  if (raw.type === 'stalker') {
    const mac = str(raw.macAddress, 32);
    if (!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac)) return undefined;
    return { type: 'stalker', url: url.url, macAddress: mac, name };
  }
  return undefined;
}

function parseConnectionWithSource(input: unknown): ConnectionWithSource {
  const raw = rec(input);
  return {
    connection: parseConnection(raw.connection ?? raw),
    source: parseProvisionedSource(raw.source),
  };
}

// ---------- public API ----------

export async function previewInvitation(token: string, signal?: AbortSignal): Promise<InvitationPreview> {
  // POST keeps the token out of URLs/logs. This endpoint is read-only and never consumes the invitation.
  const json = await request({ method: 'POST', path: '/v1/invitations/preview', body: { token }, signal });
  return parseInvitationPreview(json);
}

export async function redeemInvitation(
  body: RedeemRequest,
  idempotencyKey: string,
  signal?: AbortSignal
): Promise<RedeemResponse> {
  const json = await request({
    method: 'POST',
    path: '/v1/invitations/redeem',
    body,
    idempotencyKey,
    signal,
  });
  const reply = rec(json);
  const status = reply.status === 'active' ? 'active' : 'provisioning';
  const redemptionId = str(reply.redemptionId, 80);
  const connectionId = str(reply.connectionId, 80);
  if (!redemptionId || !connectionId) {
    throw new ProviderApiError('provider_unavailable', 'Unexpected response from server.');
  }
  return { redemptionId, connectionId, status };
}

export async function fetchConnection(id: string, signal?: AbortSignal): Promise<ConnectionWithSource> {
  const json = await request({ method: 'GET', path: `/v1/connections/${encodeURIComponent(id)}`, signal });
  return parseConnectionWithSource(json);
}

export async function disconnectConnection(id: string, signal?: AbortSignal): Promise<void> {
  await request({ method: 'POST', path: `/v1/connections/${encodeURIComponent(id)}/disconnect`, body: {}, signal });
}

export async function requestDataDeletion(signal?: AbortSignal): Promise<{ requestId: string }> {
  const json = await request({ method: 'POST', path: '/v1/installs/me/data-deletion', body: {}, signal });
  return { requestId: str(rec(json).requestId, 80) };
}
