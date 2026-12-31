import type { AppSection, CameraSource, Channel, EpgProgram, FavoriteItem, HistoryEntry, SeriesItem, VodItem } from '../types/media';

/**
 * What the user's sources actually contain. The interface is built from this, so a screen or control
 * only exists when there is something behind it.
 */
export interface Capabilities {
  channels: number;
  movies: number;
  series: number;
  cameras: number;
  favorites: number;
  history: number;
  hasEpg: boolean;
  hasLogos: boolean;
  hasProviderNumbers: boolean;
  groupCount: number;
  /** Number of content sections that have something in them (live, movies, series, cameras). */
  contentSections: number;
}

export interface CatalogInput {
  channels: Pick<Channel, 'logo' | 'group' | 'numberFromSource'>[];
  vod: Pick<VodItem, 'id'>[];
  series: Pick<SeriesItem, 'id'>[];
  cameras: Pick<CameraSource, 'id'>[];
  epg: Pick<EpgProgram, 'id'>[];
  favorites: Pick<FavoriteItem, 'id'>[];
  history: Pick<HistoryEntry, 'id'>[];
}

export function deriveCapabilities(input: CatalogInput): Capabilities {
  const groups = new Set<string>();
  let hasLogos = false;
  let hasProviderNumbers = false;
  for (const ch of input.channels) {
    groups.add(ch.group);
    if (ch.logo) hasLogos = true;
    if (ch.numberFromSource) hasProviderNumbers = true;
  }
  const channels = input.channels.length;
  const movies = input.vod.length;
  const series = input.series.length;
  const cameras = input.cameras.length;

  return {
    channels,
    movies,
    series,
    cameras,
    favorites: input.favorites.length,
    history: input.history.length,
    hasEpg: input.epg.length > 0,
    hasLogos,
    hasProviderNumbers,
    groupCount: groups.size,
    contentSections: [channels, movies, series, cameras].filter((n) => n > 0).length,
  };
}

export type SectionId = AppSection;

export interface NavPlan {
  /** Content the user can browse. Shown as the main navigation. */
  primary: SectionId[];
  /** Always-available utilities (sources, settings). Kept out of the way. */
  secondary: SectionId[];
  /** Whether a persistent navigation bar is worth its space at all. */
  showNavigation: boolean;
  /** Where to land when the app opens or the current section disappears. */
  landing: SectionId;
}

/**
 * Builds the navigation from what exists. With a single kind of content there is nothing to navigate
 * between, so no sidebar or tab bar is shown and utilities live behind a menu.
 */
export interface NavExtras {
  /** Recordings kept on this device or backed up. Recordings join the main navigation only once there are some. */
  recordings?: number;
  /** The user's own videos and photos. The gallery joins the navigation once there is something in it. */
  gallery?: number;
}

export function planNavigation(cap: Capabilities, extras: NavExtras = {}): NavPlan {
  const content: SectionId[] = [];
  if (cap.movies > 0) content.push('vod');
  if (cap.series > 0) content.push('series');
  if (cap.channels > 0) content.push('live');
  if (cap.channels > 0 && cap.hasEpg) content.push('guide');
  if (cap.cameras > 0) content.push('cameras');

  // Home earns its place only when it can show more than a single list.
  const homeUseful =
    content.filter((id) => id !== 'guide').length >= 2 || (content.length > 0 && (cap.history > 0 || cap.favorites > 0));
  const primary: SectionId[] = [];
  if (homeUseful) primary.push('home');
  primary.push(...content);
  if (cap.favorites > 0) primary.push('favorites');
  const hasRecordings = (extras.recordings ?? 0) > 0;
  if (hasRecordings) primary.push('recordings');
  if ((extras.gallery ?? 0) > 0) primary.push('gallery');

  const landing: SectionId = homeUseful ? 'home' : content[0] ?? 'home';
  return {
    primary,
    // A page exists only once there is something for it. Camera users also get Recordings, to set up backup first.
    secondary: [
      ...(cap.cameras > 0 && !hasRecordings ? (['recordings'] as SectionId[]) : []),
      'settings',
    ],
    showNavigation: primary.length >= 2,
    landing,
  };
}
