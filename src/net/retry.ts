const BUSY = new Set([429, 500, 502, 503, 504, 520, 521, 522, 524]);

/**
 * fetch that tries again after a dropped connection or a busy server.
 * Refusals (401, 403, 404) come straight back, because panels block addresses that keep failing to sign in.
 * A timeout is not repeated: the caller has already waited long enough.
 */
export async function fetchRetry(url: string, timeoutMs: number, init: RequestInit = {}, delays = [800, 2500]): Promise<Response> {
  for (let i = 0; ; i++) {
    const last = i >= delays.length;
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (last || !BUSY.has(res.status)) return res;
    } catch (err) {
      if (last || (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))) throw err;
    }
    await new Promise((r) => setTimeout(r, delays[i]));
  }
}
