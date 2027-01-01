/** Decides what is age restricted, from what the provider says and from how it names things. */
export interface RatedItem {
  adult?: boolean;
  title?: string;
  name?: string;
  category?: string;
  group?: string;
  genre?: string;
  rating?: string;
}

const WORDS = /(?:^|[^a-z0-9])(?:xxx|adults?(?: only)?|porn[a-z]*|erotic[a-z]*|18 ?\+|\+ ?18)(?![a-z0-9])/i;
/** Titles such as "Adult Beginners" are ordinary films, so the bare word only counts in a category. */
const TITLE_WORDS = /(?:^|[^a-z0-9])(?:xxx|porn[a-z]*|18 ?\+|\+ ?18)(?![a-z0-9])/i;
const CERTIFICATES = new Set(['R', 'NC-17', 'TV-MA', 'X', '18', '18+', 'R18', 'R18+', '18A', 'M18', 'FSK18', 'MA15+']);

export function isAgeRestricted(item: RatedItem): boolean {
  if (item.adult) return true;
  if (item.rating && CERTIFICATES.has(item.rating.trim().toUpperCase().replace(/^RATED /, ''))) return true;
  return WORDS.test(`${item.category ?? ''} | ${item.group ?? ''} | ${item.genre ?? ''}`) || TITLE_WORDS.test(item.title ?? item.name ?? '');
}
