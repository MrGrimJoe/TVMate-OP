import type { EmbedInfo } from './types';

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const TWITCH_RESERVED = new Set(['videos', 'directory', 'downloads', 'jobs', 'turbo', 'settings', 'subscriptions', 'wallet', 'friends', 'p', 'search', 'store', 'drops', 'prime']);

export interface EmbedMatch extends EmbedInfo {
  label: string;
  /** Set when the link is recognisably an embeddable site but cannot be embedded as written. */
  problem?: string;
}

/**
 * Recognises links to the three video sites that offer an official embed and returns the embed address.
 * `parentHost` is this page's host name; Twitch refuses to play unless it is named.
 */
export function matchEmbed(url: URL, parentHost: string): EmbedMatch | { problem: string; label: string } | null {
  const host = url.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  // ---- YouTube
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    let id = '';
    let live = false;
    if (host === 'youtu.be') id = parts[0] ?? '';
    else if (parts[0] === 'watch') id = url.searchParams.get('v') ?? '';
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')) {
      id = parts[1] ?? '';
      live = parts[0] === 'live';
    }
    if (YT_ID.test(id)) {
      return {
        provider: 'youtube',
        label: 'YouTube video',
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`,
        isLive: live || undefined,
      };
    }
    const list = url.searchParams.get('list');
    if (parts[0] === 'playlist' && list) {
      return { provider: 'youtube', label: 'YouTube playlist', embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}&autoplay=1&playsinline=1` };
    }
    if (parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1] ?? '') && parts[2] === 'live') {
      return {
        provider: 'youtube',
        label: 'YouTube live channel',
        embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${parts[1]}&autoplay=1&playsinline=1`,
        isLive: true,
      };
    }
    return {
      label: 'YouTube link',
      problem: 'This YouTube address does not point at one video. Open the video or live stream and copy its address (it contains watch?v= or /live/).',
    };
  }

  // ---- Twitch
  if (host === 'twitch.tv') {
    const first = (parts[0] ?? '').toLowerCase();
    if (first === 'videos' && /^\d+$/.test(parts[1] ?? '')) {
      return {
        provider: 'twitch',
        label: 'Twitch recording',
        embedUrl: `https://player.twitch.tv/?video=v${parts[1]}&parent=${encodeURIComponent(parentHost)}&autoplay=true`,
      };
    }
    if (first && !TWITCH_RESERVED.has(first) && /^\w{2,25}$/.test(first)) {
      return {
        provider: 'twitch',
        label: 'Twitch channel',
        embedUrl: `https://player.twitch.tv/?channel=${first}&parent=${encodeURIComponent(parentHost)}&autoplay=true`,
        isLive: true,
      };
    }
    return { label: 'Twitch link', problem: 'This Twitch address does not point at a channel or a recording.' };
  }

  // ---- Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const segs = host === 'player.vimeo.com' ? parts.slice(1) : parts;
    const id = segs[0] ?? '';
    if (/^\d+$/.test(id)) {
      const hash = /^[0-9a-f]{6,}$/i.test(segs[1] ?? '') ? segs[1] : url.searchParams.get('h') ?? '';
      return {
        provider: 'vimeo',
        label: 'Vimeo video',
        embedUrl: `https://player.vimeo.com/video/${id}?autoplay=1${hash ? `&h=${encodeURIComponent(hash)}` : ''}`,
      };
    }
    return { label: 'Vimeo link', problem: 'This Vimeo address does not point at one video.' };
  }

  return null;
}
