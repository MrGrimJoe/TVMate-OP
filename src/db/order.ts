/**
 * IndexedDB returns records in key order, which for ids like `src_stream_10, src_stream_100, src_stream_2`
 * is neither the channel number nor the alphabet. Catalogues are put in a human order once, when loaded.
 */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function sortChannels<T extends { number: number; name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.number - b.number || collator.compare(a.name, b.name));
}

export function sortByTitle<T extends { title: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => collator.compare(a.title, b.title));
}
