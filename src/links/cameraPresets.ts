import type { CameraHint } from './types';
import type { MediaFormat } from '../types/media';

/**
 * Cameras and camera apps that expose a stream address of their own.
 * Each entry knows how to recognise that address and what to tell the person about getting one.
 */
export interface CameraPreset {
  id: string;
  brand: string;
  group: 'phone-app' | 'ip-camera' | 'maker' | 'bridge';
  transport: CameraHint['transport'];
  format: MediaFormat;
  match: (u: URL) => boolean;
  example: string;
  steps: string[];
}

const p = (u: URL) => u.pathname.toLowerCase();
const q = (u: URL, k: string) => (u.searchParams.get(k) ?? '').toLowerCase();

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'ip-webcam',
    brand: 'IP Webcam (Android app)',
    group: 'phone-app',
    transport: 'mjpeg',
    format: 'mjpeg',
    match: (u) => ['/video', '/videofeed'].includes(p(u)) && (u.port === '8080' || u.port === ''),
    example: 'http://192.168.1.20:8080/video',
    steps: [
      'Open IP Webcam on the phone and choose Start server.',
      'Read the address at the bottom of the screen and add /video to it.',
      'Keep the phone and this device on the same Wi-Fi network.',
    ],
  },
  {
    id: 'ip-webcam-snapshot',
    brand: 'IP Webcam (Android app)',
    group: 'phone-app',
    transport: 'snapshot',
    format: 'snapshot',
    match: (u) => p(u) === '/shot.jpg',
    example: 'http://192.168.1.20:8080/shot.jpg',
    steps: ['This is the still-image address. It refreshes on a timer instead of streaming.'],
  },
  {
    id: 'droidcam',
    brand: 'DroidCam (Android and iOS)',
    group: 'phone-app',
    transport: 'mjpeg',
    format: 'mjpeg',
    match: (u) => u.port === '4747' || p(u) === '/mjpegfeed',
    example: 'http://192.168.1.20:4747/video',
    steps: [
      'Open DroidCam on the phone. It shows the Wi-Fi address and port 4747.',
      'Use that address with /video on the end.',
    ],
  },
  {
    id: 'esp32-cam',
    brand: 'ESP32-CAM',
    group: 'maker',
    transport: 'mjpeg',
    format: 'mjpeg',
    match: (u) => u.port === '81' && p(u) === '/stream',
    example: 'http://192.168.1.50:81/stream',
    steps: ['The stock CameraWebServer sketch serves the stream on port 81 at /stream.'],
  },
  {
    id: 'mjpg-streamer',
    brand: 'mjpg-streamer (Raspberry Pi and others)',
    group: 'maker',
    transport: 'mjpeg',
    format: 'mjpeg',
    match: (u) => q(u, 'action') === 'stream',
    example: 'http://raspberrypi.local:8080/?action=stream',
    steps: ['Use ?action=stream for video, or ?action=snapshot for a still image.'],
  },
  {
    id: 'mjpg-streamer-snapshot',
    brand: 'mjpg-streamer (Raspberry Pi and others)',
    group: 'maker',
    transport: 'snapshot',
    format: 'snapshot',
    match: (u) => q(u, 'action') === 'snapshot',
    example: 'http://raspberrypi.local:8080/?action=snapshot',
    steps: ['This is the still-image address. It refreshes on a timer.'],
  },
  {
    id: 'reolink',
    brand: 'Reolink',
    group: 'ip-camera',
    transport: 'rtsp',
    format: 'rtsp',
    match: (u) => /h264preview_\d+_(main|sub)|\/preview_\d+_(main|sub)/.test(p(u)) || q(u, 'cmd') === 'snap',
    example: 'rtsp://admin:password@192.168.1.60:554/h264Preview_01_main',
    steps: [
      'In the Reolink app or client, turn on RTSP in Network, Advanced, Server Settings.',
      'Use _main for full quality or _sub for the lighter stream.',
    ],
  },
  {
    id: 'tapo',
    brand: 'Tapo and TP-Link cameras',
    group: 'ip-camera',
    transport: 'rtsp',
    format: 'rtsp',
    match: (u) => (u.protocol === 'rtsp:' || u.protocol === 'rtsps:') && ['/stream1', '/stream2'].includes(p(u)),
    example: 'rtsp://camera-user:camera-pass@192.168.1.70:554/stream1',
    steps: [
      'In the Tapo app open Camera Settings, Advanced Settings, Camera Account and create a camera login.',
      'That login is for the stream. It is not your Tapo account.',
      'stream1 is full quality, stream2 is lower quality.',
    ],
  },
  {
    id: 'hikvision',
    brand: 'Hikvision and EZVIZ',
    group: 'ip-camera',
    transport: 'rtsp',
    format: 'rtsp',
    match: (u) => p(u).startsWith('/streaming/channels/') || p(u).startsWith('/isapi/streaming/'),
    example: 'rtsp://admin:password@192.168.1.80:554/Streaming/Channels/101',
    steps: ['Channel 101 is the main stream of camera 1 and 102 is its sub stream.'],
  },
  {
    id: 'dahua',
    brand: 'Dahua and Amcrest',
    group: 'ip-camera',
    transport: 'rtsp',
    format: 'rtsp',
    match: (u) => p(u) === '/cam/realmonitor' || p(u) === '/cgi-bin/snapshot.cgi' || p(u) === '/cgi-bin/mjpg/video.cgi',
    example: 'rtsp://admin:password@192.168.1.90:554/cam/realmonitor?channel=1&subtype=0',
    steps: ['subtype=0 is the main stream, subtype=1 the sub stream.'],
  },
  {
    id: 'axis',
    brand: 'Axis',
    group: 'ip-camera',
    transport: 'mjpeg',
    format: 'mjpeg',
    match: (u) => p(u).startsWith('/axis-cgi/') || p(u).startsWith('/axis-media/'),
    example: 'http://192.168.1.95/axis-cgi/mjpg/video.cgi',
    steps: ['/axis-cgi/mjpg/video.cgi streams MJPEG over HTTP; /axis-media/media.amp is the RTSP path.'],
  },
  {
    id: 'foscam',
    brand: 'Foscam',
    group: 'ip-camera',
    transport: 'rtsp',
    format: 'rtsp',
    match: (u) => ['/videomain', '/videosub'].includes(p(u)) || q(u, 'cmd') === 'getmjstream',
    example: 'rtsp://user:password@192.168.1.100:554/videoMain',
    steps: ['videoMain is the main stream and videoSub the sub stream.'],
  },
  {
    id: 'unifi-protect',
    brand: 'UniFi Protect',
    group: 'ip-camera',
    transport: 'rtsp',
    format: 'rtsp',
    match: (u) => u.protocol === 'rtsps:' && u.port === '7441',
    example: 'rtsps://192.168.1.1:7441/abcDEF123?enableSrtp',
    steps: ['In UniFi Protect open the camera, Settings, Advanced and turn on RTSP. Copy the address it shows.'],
  },
  {
    id: 'go2rtc',
    brand: 'go2rtc',
    group: 'bridge',
    transport: 'http-video',
    format: 'hls',
    match: (u) => p(u).startsWith('/api/stream.') || p(u).startsWith('/api/frame.') || p(u) === '/api/webrtc',
    example: 'http://192.168.1.10:1984/api/stream.m3u8?src=frontdoor',
    steps: [
      'go2rtc turns almost any camera source into HLS, MJPEG or WebRTC that a browser can play.',
      'Use /api/stream.m3u8?src=NAME for video, or /api/frame.jpeg?src=NAME for a snapshot.',
    ],
  },
  {
    id: 'mediamtx',
    brand: 'MediaMTX',
    group: 'bridge',
    transport: 'hls',
    format: 'hls',
    match: (u) => (u.port === '8888' && p(u).endsWith('/index.m3u8')) || (u.port === '8889' && p(u).endsWith('/whep')),
    example: 'http://192.168.1.10:8888/frontdoor/index.m3u8',
    steps: ['MediaMTX serves HLS on port 8888 and WebRTC (WHEP) on port 8889 by default.'],
  },
  {
    id: 'home-assistant',
    brand: 'Home Assistant',
    group: 'bridge',
    transport: 'mjpeg',
    format: 'mjpeg',
    match: (u) => p(u).startsWith('/api/camera_proxy_stream/'),
    example: 'http://homeassistant.local:8123/api/camera_proxy_stream/camera.front?token=…',
    steps: [
      'The address needs the access token from the camera entity, because a browser cannot send a login header on an image.',
      'Home Assistant can also hand a camera to go2rtc, which is usually smoother.',
    ],
  },
  {
    id: 'frigate',
    brand: 'Frigate',
    group: 'bridge',
    transport: 'snapshot',
    format: 'snapshot',
    match: (u) => /^\/api\/[^/]+\/latest\.(jpg|webp)$/.test(p(u)),
    example: 'http://192.168.1.10:5000/api/frontdoor/latest.jpg',
    steps: ['This is Frigate\u2019s latest-frame address. For live video use its go2rtc stream.'],
  },
];

export function matchCameraPreset(u: URL): CameraPreset | undefined {
  return CAMERA_PRESETS.find((preset) => {
    try {
      return preset.match(u);
    } catch {
      return false;
    }
  });
}

/**
 * Apps that keep video in their own cloud. Their links are web pages or app deep links, not streams,
 * so the honest answer is a route through something that can bridge them.
 */
export interface CloudBrand {
  id: string;
  brand: string;
  hosts: string[];
  advice: string;
}

export const CLOUD_CAMERA_BRANDS: CloudBrand[] = [
  { id: 'ring', brand: 'Ring', hosts: ['ring.com'], advice: 'Ring does not publish a stream address. A bridge such as go2rtc (it lists Ring as a source) can turn your Ring cameras into streams you can paste here.' },
  { id: 'nest', brand: 'Google Nest', hosts: ['nest.com', 'home.google.com'], advice: 'Nest cameras only stream through Google\u2019s Device Access program. go2rtc can use that to produce a stream you can paste here.' },
  { id: 'arlo', brand: 'Arlo', hosts: ['arlo.com'], advice: 'Arlo keeps video in its own cloud and has no public stream address. A Home Assistant integration can expose it, and go2rtc can then re-publish it.' },
  { id: 'blink', brand: 'Blink', hosts: ['blinkforhome.com', 'immedia-semi.com'], advice: 'Blink has no public stream address. A Home Assistant integration can expose its cameras, and go2rtc can then re-publish them.' },
  { id: 'wyze', brand: 'Wyze', hosts: ['wyze.com'], advice: 'Wyze cameras can run firmware that offers RTSP, or you can use a community bridge such as docker-wyze-bridge, then paste the RTSP or HLS address.' },
  { id: 'eufy', brand: 'Eufy', hosts: ['eufylife.com', 'eufy.com', 'anker.com'], advice: 'Eufy cameras with RTSP support can be added by their RTSP address. Cloud-only models need a bridge.' },
  { id: 'ezviz', brand: 'EZVIZ', hosts: ['ezvizlife.com', 'ezviz.com'], advice: 'Turn on RTSP on the camera and use its local rtsp:// address instead of the cloud link.' },
  { id: 'hik-connect', brand: 'Hik-Connect', hosts: ['hik-connect.com', 'hikvision.com'], advice: 'Use the camera or recorder\u2019s local rtsp:// address. The Hik-Connect cloud link is not a stream.' },
  { id: 'imou', brand: 'Imou', hosts: ['imoulife.com', 'imou.com'], advice: 'Use the camera\u2019s local RTSP address if it has one. The cloud link is not a stream.' },
  { id: 'tapo-cloud', brand: 'Tapo cloud', hosts: ['tplinkcloud.com', 'tapo.com'], advice: 'Create a camera account in the Tapo app and use the local rtsp://…/stream1 address instead of the cloud link.' },
  { id: 'simplisafe', brand: 'SimpliSafe', hosts: ['simplisafe.com'], advice: 'SimpliSafe does not offer a public stream address.' },
];

export function matchCloudBrand(hostname: string): CloudBrand | undefined {
  const h = hostname.toLowerCase();
  return CLOUD_CAMERA_BRANDS.find((b) => b.hosts.some((x) => h === x || h.endsWith(`.${x}`)));
}
