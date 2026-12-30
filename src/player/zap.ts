/** Remote and keyboard channel controls for live TV. */
export type ZapKey = { kind: 'step'; by: 1 | -1 } | { kind: 'digit'; digit: string } | { kind: 'last' };

/** 427/428 are Samsung and LG channel keys; 10190 is Samsung "Pre-CH". */
export function zapKey(e: { key: string; keyCode?: number }, tv: boolean, controlFocused: boolean): ZapKey | null {
  const { key, keyCode } = e;
  if (key === 'PageUp' || key === 'ChannelUp' || key === 'MediaTrackNext' || keyCode === 427) return { kind: 'step', by: 1 };
  if (key === 'PageDown' || key === 'ChannelDown' || key === 'MediaTrackPrevious' || keyCode === 428) return { kind: 'step', by: -1 };
  if (tv && !controlFocused && (key === 'ArrowUp' || key === 'ArrowDown')) return { kind: 'step', by: key === 'ArrowUp' ? 1 : -1 };
  if (/^[0-9]$/.test(key)) return { kind: 'digit', digit: key };
  if (key === 'Backspace' || key === 'l' || key === 'L' || keyCode === 10190) return { kind: 'last' };
  return null;
}
