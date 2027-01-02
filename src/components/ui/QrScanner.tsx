import { X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Button } from './primitives';

interface Props {
  onResult: (text: string) => void;
  onClose: () => void;
  hint?: string;
}

type Detector = { detect: (v: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };

/**
 * Reads a QR code with the camera. Uses the browser's own detector where there is one, and a small
 * decoder (loaded only now) where there is not, so it works on desktop Windows and Linux as well.
 */
export const QrScanner: React.FC<Props> = ({ onResult, onClose, hint = 'Point the camera at a code that contains a stream or camera address.' }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot open the camera here. Paste the address instead.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      } catch {
        setError('Camera access was not allowed. Allow it in the browser, or paste the address instead.');
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});

      const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      const native = Native ? new Native({ formats: ['qr_code'] }) : null;
      const jsQR = native ? null : (await import('jsqr')).default;
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

      const scan = async () => {
        if (stopped) return;
        if (video.readyState >= 2 && video.videoWidth) {
          let text: string | undefined;
          if (native) {
            text = (await native.detect(video).catch(() => []))[0]?.rawValue;
          } else if (jsQR) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0);
            text = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
          }
          if (text) {
            stopped = true;
            onResult(text);
            return;
          }
        }
        timer = window.setTimeout(scan, 200);
      };
      scan();
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Scan a QR code" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-lg border border-white/10 bg-surface">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <h2 className="text-sm font-medium text-label">Scan a QR code</h2>
          <button type="button" onClick={onClose} aria-label="Close scanner" className="flex h-9 w-9 items-center justify-center rounded-md text-label-2 hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="relative mx-auto aspect-square w-full max-w-[calc(100dvh-14rem)] bg-black">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          {!error && <div aria-hidden="true" className="pointer-events-none absolute inset-8 rounded-md border border-white/60" />}
        </div>
        <div className="space-y-3 p-4">
          {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : <p className="text-sm text-label-2">{hint}</p>}
          <Button onClick={onClose} className="w-full">Cancel</Button>
        </div>
      </div>
    </div>
  );
};
