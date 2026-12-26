/** M3U catch-up: the `catchup` / `catchup-source` attributes used by most IPTV panels. */
export function m3uCatchupUrl(liveUrl: string, mode: string, template: string | undefined, startMs: number, endMs: number, now: number): string | null {
  const [base, suffix] = liveUrl.split(/\|(.*)/s);
  const start = Math.floor(startMs / 1000);
  const end = Math.floor(endMs / 1000);
  const current = Math.floor(now / 1000);
  const d = new Date(startMs);
  const parts: Record<string, string> = Object.fromEntries(
    Object.entries({ Y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), H: d.getHours(), M: d.getMinutes(), S: d.getSeconds() })
      .map(([k, v]) => [k, String(v).padStart(2, '0')])
  );
  const values: Record<string, number> = { utc: start, start, utcend: end, end, lutc: current, now: current, timestamp: current, duration: end - start, offset: current - start };
  const fill = (text: string) =>
    text
      .replace(/\$?\{(duration|offset):(\d+)\}/g, (_, k, n) => String(Math.floor(values[k] / Number(n))))
      .replace(/\$?\{(utc|start|utcend|end|lutc|now|timestamp|duration|offset)\}/g, (_, k) => String(values[k]))
      .replace(/\{([YmdHMS])\}/g, (_, k) => parts[k]);

  const join = (query: string) => base + (base.includes('?') ? '&' : '?') + query.replace(/^[?&]/, '');
  let url: string | null = null;
  if (mode === 'shift') url = join(`utc=${start}&lutc=${current}`);
  else if (mode === 'append' && template) url = base + fill(template);
  else if (mode === 'default' && template) url = /^https?:/i.test(template) ? fill(template) : null;
  else if (mode === 'flussonic' || mode === 'fs') {
    const m = /^(.*\/)(index|mpegts|video)(\.m3u8)?(\?.*)?$/.exec(base);
    if (m) url = m[2] === 'mpegts' ? `${m[1]}timeshift_abs-${start}.ts${m[4] ?? ''}` : `${m[1]}${m[2]}-${start}-${end - start}.m3u8${m[4] ?? ''}`;
  }
  return url && suffix ? `${url}|${suffix}` : url;
}
