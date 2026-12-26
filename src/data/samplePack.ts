/** Bundled sample artwork is served from /src/assets; behind a sub-path (the site's /play/) that path needs the prefix. */
const asset = (path: string): string => {
  const base = import.meta.env.BASE_URL;
  return base.startsWith('/') ? base.replace(/\/$/, '') + path : path;
};

import type {
  CameraSource,
  Channel,
  EpgProgram,
  MediaSource,
  SeriesItem,
  VodItem,
} from '../types/media';

export const SAMPLE_SOURCE_ID = 'src_public_open_media_pack';

export const SAMPLE_SOURCE: MediaSource = {
  id: SAMPLE_SOURCE_ID,
  name: 'Open Media Demo Pack',
  type: 'm3u',
  enabled: true,
  isDefault: true,
  isSamplePack: true,
  profileIds: ['profile_default'],
  status: {
    state: 'connected',
    message: 'Built-in public test streams (HLS, DASH, MP4)',
    checkedAt: Date.now(),
  },
  lastSyncedAt: Date.now(),
  itemCounts: {
    live: 4,
    vod: 4,
    series: 2,
    epg: 12,
  },
};

export const SAMPLE_CHANNELS: Channel[] = [
  {
    id: 'sample_ch_1',
    sourceId: SAMPLE_SOURCE_ID,
    number: 101,
    numberFromSource: true,
    name: 'Mux Open Broadcast Test (HLS)',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    formatHint: 'hls',
    group: 'Open Test Feeds',
    epgId: 'mux.open.hd',
    isSample: true,
  },
  {
    id: 'sample_ch_2',
    sourceId: SAMPLE_SOURCE_ID,
    number: 102,
    numberFromSource: true,
    name: 'Apple BipBop Reference (fMP4 HLS)',
    streamUrl:
      'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
    formatHint: 'hls',
    group: 'Open Test Feeds',
    epgId: 'apple.bipbop',
    isSample: true,
  },
  {
    id: 'sample_ch_3',
    sourceId: SAMPLE_SOURCE_ID,
    number: 103,
    numberFromSource: true,
    name: 'DASH-IF Reference Live (MPEG-DASH)',
    streamUrl: 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd',
    formatHint: 'dash',
    group: 'Engineering & Reference',
    epgId: 'dash.bbb',
    isSample: true,
  },
  {
    id: 'sample_ch_4',
    sourceId: SAMPLE_SOURCE_ID,
    number: 104,
    numberFromSource: true,
    name: 'Blender Cinema Showcase Loop',
    streamUrl:
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    formatHint: 'mp4',
    group: 'Cinema Streams',
    epgId: 'blender.cinema',
    isSample: true,
  },
];

export const SAMPLE_VOD: VodItem[] = [
  {
    id: 'sample_vod_tears',
    sourceId: SAMPLE_SOURCE_ID,
    title: 'Tears of Steel (Open Cinema)',
    streamUrl:
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    formatHint: 'mp4',
    poster: asset('/src/assets/images/hero_featured_cinema_1797586490929.jpg'),
    backdrop: asset('/src/assets/images/hero_featured_cinema_1797586490929.jpg'),
    description:
      'In a futuristic Amsterdam, a group of warriors and scientists gather at the Oude Kerk to stage a desperate stand against an army of cybernetic machines. Public Creative Commons film by Blender Foundation.',
    year: '2012',
    genre: 'Sci-Fi · Action',
    category: 'Open Cinema',
    runtimeMinutes: 12,
    rating: 'CC-BY 3.0',
    addedAt: Date.now() - 86400000,
    isSample: true,
  },
  {
    id: 'sample_vod_sintel',
    sourceId: SAMPLE_SOURCE_ID,
    title: 'Sintel (Open Cinema)',
    streamUrl:
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
    formatHint: 'mp4',
    poster: asset('/src/assets/images/poster_sintel_fantasy_1797586489615.jpg'),
    backdrop: asset('/src/assets/images/poster_sintel_fantasy_1797586489615.jpg'),
    description:
      'A wandering warrior searches across frozen peaks and ancient ruins for a young dragon she once rescued. Public Creative Commons film by Blender Foundation.',
    year: '2010',
    genre: 'Fantasy · Adventure',
    category: 'Open Cinema',
    runtimeMinutes: 15,
    rating: 'CC-BY 3.0',
    addedAt: Date.now() - 172800000,
    isSample: true,
  },
  {
    id: 'sample_vod_cosmos',
    sourceId: SAMPLE_SOURCE_ID,
    title: 'Big Buck Bunny (Open Cinema)',
    streamUrl:
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    formatHint: 'mp4',
    poster: asset('/src/assets/images/poster_cosmos_scifi_1797586489713.jpg'),
    backdrop: asset('/src/assets/images/poster_cosmos_scifi_1797586489713.jpg'),
    description:
      'Open-source animated featurette produced by Blender Institute, commonly used as a high-motion reference stream across adaptive media players.',
    year: '2008',
    genre: 'Animation · Reference',
    category: 'Reference & Short Films',
    runtimeMinutes: 10,
    rating: 'CC-BY 3.0',
    addedAt: Date.now() - 259200000,
    isSample: true,
  },
  {
    id: 'sample_vod_elephants',
    sourceId: SAMPLE_SOURCE_ID,
    title: 'Elephants Dream (Open Cinema)',
    streamUrl:
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
    formatHint: 'mp4',
    poster: asset('/src/assets/images/poster_elephants_dream_1797586491052.jpg'),
    backdrop: asset('/src/assets/images/poster_elephants_dream_1797586491052.jpg'),
    description:
      'Proog and Emo navigate a vast, shifting mechanical architecture in the world’s first open-source 3D animated short film.',
    year: '2006',
    genre: 'Sci-Fi · Surreal',
    category: 'Reference & Short Films',
    runtimeMinutes: 11,
    rating: 'CC-BY 2.5',
    addedAt: Date.now() - 345600000,
    isSample: true,
  },
];

export const SAMPLE_SERIES: SeriesItem[] = [
  {
    id: 'sample_series_harbor',
    sourceId: SAMPLE_SOURCE_ID,
    title: 'Open Cinema Anthology (Sample Series)',
    poster: asset('/src/assets/images/poster_noir_series_1797586492002.jpg'),
    backdrop: asset('/src/assets/images/hero_featured_cinema_1797586490929.jpg'),
    description:
      'A multi-episode demonstration collection showcasing season navigation, episode progress tracking, and continuous next-episode playback using verified public streams.',
    year: '2026',
    genre: 'Anthology · Reference',
    category: 'Sample Series',
    rating: 'Open Media',
    isSample: true,
    seasons: [
      {
        seasonNumber: 1,
        title: 'Season 1',
        episodes: [
          {
            id: 'sample_ep_s1e1',
            seasonNumber: 1,
            episodeNumber: 1,
            title: 'For Bigger Blazes (Test Reel)',
            description: 'First demonstration episode using a public MP4 stream.',
            thumbnail: asset('/src/assets/images/hero_featured_cinema_1797586490929.jpg'),
            streamUrl:
              'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
            formatHint: 'mp4',
            runtimeMinutes: 1,
          },
          {
            id: 'sample_ep_s1e2',
            seasonNumber: 1,
            episodeNumber: 2,
            title: 'For Bigger Escape (Test Reel)',
            description: 'Second demonstration episode verifying resume and next-up transitions.',
            thumbnail: asset('/src/assets/images/poster_noir_series_1797586492002.jpg'),
            streamUrl:
              'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
            formatHint: 'mp4',
            runtimeMinutes: 1,
          },
          {
            id: 'sample_ep_s1e3',
            seasonNumber: 1,
            episodeNumber: 3,
            title: 'For Bigger Joyrides (Test Reel)',
            description: 'Third demonstration episode verifying multi-episode scrubbing.',
            thumbnail: asset('/src/assets/images/poster_cosmos_scifi_1797586489713.jpg'),
            streamUrl:
              'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
            formatHint: 'mp4',
            runtimeMinutes: 1,
          },
        ],
      },
      {
        seasonNumber: 2,
        title: 'Season 2',
        episodes: [
          {
            id: 'sample_ep_s2e1',
            seasonNumber: 2,
            episodeNumber: 1,
            title: 'Adaptive HLS Reference Stream',
            description: 'Demonstrates adaptive bitrate switching inside a series episode.',
            thumbnail: asset('/src/assets/images/poster_sintel_fantasy_1797586489615.jpg'),
            streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
            formatHint: 'hls',
            runtimeMinutes: 10,
          },
        ],
      },
    ],
  },
];

export const SAMPLE_CAMERAS: CameraSource[] = [
  {
    id: 'sample_cam_1',
    name: 'Atrium Courtyard (Sample HLS Feed)',
    address: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    connectionType: 'hls',
    description: 'Sample HLS camera slot demonstrating on-demand connection and multi-grid layout.',
    previewImage: asset('/src/assets/images/cam_lobby_preview_1797586490891.jpg'),
    favorite: true,
    order: 0,
    status: 'idle',
    isSample: true,
  },
  {
    id: 'sample_cam_2',
    name: 'Gateway Demo (RTSP Notice)',
    address: 'rtsp://192.168.1.50:554/stream1',
    connectionType: 'rtsp_gateway',
    description:
      'Example RTSP camera slot showing honest gateway requirement detection when no WebRTC/HLS bridge is configured.',
    previewImage: asset('/src/assets/images/cam_lobby_preview_1797586490891.jpg'),
    favorite: false,
    order: 1,
    status: 'gateway_required',
    statusMessage: 'Requires HLS or WebRTC gateway URL',
    isSample: true,
  },
];

export function buildSampleEpg(): EpgProgram[] {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const base = Math.floor(now / (30 * 60 * 1000)) * (30 * 60 * 1000);

  const slots: Array<{ epgId: string; titles: string[]; desc: string }> = [
    {
      epgId: 'mux.open.hd',
      titles: [
        'Adaptive Bitrate Broadcast Demo',
        'HLS Segment Continuity Showcase',
        'Live ABR Multi-Resolution Test',
      ],
      desc: 'Public Mux HLS reference stream for testing live stream switching and ABR adaptation.',
    },
    {
      epgId: 'apple.bipbop',
      titles: [
        'fMP4 Reference Calibration',
        'Multi-Audio & Caption Alignment',
        'Low-Latency Manifest Verification',
      ],
      desc: 'Apple HTTP Live Streaming fMP4 reference channel.',
    },
    {
      epgId: 'dash.bbb',
      titles: [
        'MPEG-DASH 30fps Reference',
        'MPD AdaptationSet Stream',
        'DASH Buffer Telemetry Session',
      ],
      desc: 'DASH-IF public MPEG-DASH stream for browser MSE verification.',
    },
    {
      epgId: 'blender.cinema',
      titles: [
        'Tears of Steel — Feature Presentation',
        'Open Cinema Director Cut',
        'Creative Commons Film Archive',
      ],
      desc: 'Public Creative Commons cinema presentation.',
    },
  ];

  const programs: EpgProgram[] = [];
  for (const ch of slots) {
    ch.titles.forEach((title, i) => {
      const start = base + (i - 1) * hour + (i === 0 ? 0 : 0);
      const end = start + hour;
      programs.push({
        id: `sample_epg_${ch.epgId}_${i}`,
        sourceId: SAMPLE_SOURCE_ID,
        channelEpgId: ch.epgId,
        title,
        description: ch.desc,
        category: 'Sample Schedule',
        start,
        end,
      });
    });
  }
  return programs;
}
