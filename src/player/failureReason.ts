import { isMixedContent } from '../net/diagnose';
import { hasNativeFetch } from '../platform/host';

export const GENERIC_FAILURE = 'The stream didn’t start.';

/**
 * One short line saying why a stream failed, from what the engines report.
 * Never echoes the input: engine messages can carry addresses with passwords in them.
 */
export function failureReason(message: string | undefined, online = true): string {
  if (!online) return 'You are offline. Check your internet connection.';
  const m = (message ?? '').toLowerCase();
  const has = (re: RegExp) => re.test(m);
  if (has(/\b(401|403)\b|forbidden|unauthori[sz]ed/)) return 'The provider refused access. The account may have expired or be in use elsewhere.';
  if (has(/\b404\b|not found/)) return 'The provider no longer has this stream.';
  if (has(/drm|license|licence/)) return 'This protected stream could not get a licence.';
  if (has(/decode|codec|unsupported|not supported|media error code [34]/)) return 'This device can’t play this video format.';
  if (has(/stopped responding|timed? ?out/)) return 'The stream stopped sending video.';
  if (has(/network|fetch|cors|reach|media error code 2|loaderror/)) return 'The stream server could not be reached.';
  return GENERIC_FAILURE;
}

/**
 * One request to the failed address, only for failures with no stated cause. Returns undefined when
 * nothing more can be learned: an opaque answer (no CORS) does not say why a video failed.
 */
export async function investigateFailure(url: string, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  // The Android app's fetch downloads the whole body, and its player falls back to VLC anyway.
  if (!/^https?:/i.test(url) || hasNativeFetch()) return undefined;
  if (isMixedContent(url)) return 'The address is http:// and this page is https://, so the browser blocks it.';
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  const ask = (mode: RequestMode) => fetchImpl(url, { mode, signal: ctl.signal, cache: 'no-store', credentials: 'omit' });
  try {
    const res = await ask('cors').catch(() => null);
    if (!res) {
      // Readable or not, does anything answer at all?
      const opaque = await ask('no-cors').catch(() => null);
      return opaque ? undefined : 'The stream server did not answer. It may be down or blocked on this network.';
    }
    if (res.status === 401 || res.status === 403) return 'The provider refused access. The account may have expired or be in use elsewhere.';
    if (res.status === 404 || res.status === 410) return 'The provider no longer has this stream.';
    if (res.status === 429 || res.status === 458) return 'Too many connections on this account. Close it on other devices and try again.';
    if (res.status >= 500) return `The provider is having trouble (HTTP ${res.status}). Try again later.`;
    if (!res.ok) return `The provider answered with HTTP ${res.status}.`;
    if ((res.headers.get('content-type') ?? '').includes('text/html')) return 'This address opens a web page, not a video.';
    return 'The server sends the file, but this device can’t play its format.';
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
}
