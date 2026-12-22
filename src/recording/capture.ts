/** Turning what the player is showing into a MediaStream that can be recorded. */
export type CaptureErrorCode = 'unsupported' | 'no_video' | 'drm' | 'tainted' | 'no_recorder';

export class CaptureError extends Error {
  readonly code: CaptureErrorCode;
  constructor(code: CaptureErrorCode, message: string) {
    super(message);
    this.name = 'CaptureError';
    this.code = code;
  }
}

export interface Capture {
  stream: MediaStream;
  stop(): void;
}

type CapturableVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

export function isRecordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined';
}

export function captureFromVideo(video: HTMLVideoElement): Capture {
  if (!isRecordingSupported()) {
    throw new CaptureError('no_recorder', 'This browser cannot record video (MediaRecorder is missing).');
  }
  // A key system attached means the stream is protected; capturing it is neither possible nor something this app does.
  if ((video as HTMLVideoElement & { mediaKeys?: unknown }).mediaKeys) {
    throw new CaptureError('drm', 'Protected (DRM) video cannot be recorded.');
  }
  const v = video as CapturableVideo;
  const make = v.captureStream ?? v.mozCaptureStream;
  if (!make) {
    throw new CaptureError(
      'unsupported',
      'This browser cannot record a playing video. Safari and iOS do not support it; Chrome, Edge and Firefox do.'
    );
  }
  const stream = make.call(v);
  if (stream.getVideoTracks().length === 0 && stream.getAudioTracks().length === 0) {
    throw new CaptureError('no_video', 'The video has not started yet. Wait for the picture, then try again.');
  }
  return { stream, stop: () => stream.getTracks().forEach((t) => t.stop()) };
}

/**
 * MJPEG and snapshot cameras are plain images. They are redrawn onto a canvas, and the canvas is recorded.
 * If the camera does not send CORS headers the canvas becomes unreadable, and the browser refuses to record it.
 */
export function captureFromImage(img: HTMLImageElement, fps = 5): Capture {
  if (!isRecordingSupported()) {
    throw new CaptureError('no_recorder', 'This browser cannot record video (MediaRecorder is missing).');
  }
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) {
    throw new CaptureError('no_video', 'The camera has not sent a picture yet. Wait for the image, then try again.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new CaptureError('unsupported', 'This browser cannot draw camera frames for recording.');

  ctx.drawImage(img, 0, 0, width, height);
  try {
    ctx.getImageData(0, 0, 1, 1);
  } catch {
    throw new CaptureError(
      'tainted',
      'This camera does not allow its picture to be recorded. Its server must send CORS headers (Access-Control-Allow-Origin). A gateway such as go2rtc can add them.'
    );
  }

  const stream = canvas.captureStream(fps);
  const timer = window.setInterval(() => {
    if (img.naturalWidth) ctx.drawImage(img, 0, 0, width, height);
  }, Math.round(1000 / fps));
  return {
    stream,
    stop: () => {
      window.clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
