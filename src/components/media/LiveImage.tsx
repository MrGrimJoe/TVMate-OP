import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';

export interface LiveImageHandle {
  /** The image element currently showing the feed, for recording. */
  element: () => HTMLImageElement | null;
}

interface Props {
  src: string;
  alt: string;
  mode: 'mjpeg' | 'snapshot';
  /** Seconds between pictures when mode is snapshot. */
  refreshSeconds?: number;
  /** Ask the camera for CORS access, which recording needs. Without CORS headers the picture will not load. */
  cors?: boolean;
  className?: string;
  onState?: (state: 'loading' | 'live' | 'error') => void;
}

function withStamp(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set('_tvmate', String(Date.now()));
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * Shows an MJPEG stream or a refreshing still image. Snapshots are loaded off-screen and swapped in when
 * ready, so the picture never flickers or goes blank between refreshes.
 */
export const LiveImage = React.forwardRef<LiveImageHandle, Props>(({ src, alt, mode, refreshSeconds = 2, cors = false, className, onState }, ref) => {
  const imgRef = useRef<HTMLImageElement>(null);
  const [shown, setShown] = useState(mode === 'mjpeg' ? src : '');
  const [state, setState] = useState<'loading' | 'live' | 'error'>('loading');
  const failures = useRef(0);

  useImperativeHandle(ref, () => ({ element: () => imgRef.current }), []);

  useEffect(() => {
    onState?.(state);
  }, [state, onState]);

  useEffect(() => {
    setState('loading');
    failures.current = 0;
    if (mode === 'mjpeg') {
      setShown(src);
      return;
    }
    let cancelled = false;
    let timer = 0;
    const tick = () => {
      const probe = new Image();
      if (cors) probe.crossOrigin = 'anonymous';
      probe.referrerPolicy = 'no-referrer';
      probe.onload = () => {
        if (cancelled) return;
        failures.current = 0;
        setShown(probe.src);
        setState('live');
        timer = window.setTimeout(tick, Math.max(0.5, refreshSeconds) * 1000);
      };
      probe.onerror = () => {
        if (cancelled) return;
        failures.current += 1;
        if (failures.current >= 3) setState('error');
        timer = window.setTimeout(tick, Math.min(15, 2 + failures.current * 2) * 1000);
      };
      probe.src = withStamp(src);
    };
    tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [src, mode, refreshSeconds, cors]);

  return (
    <>
      {shown && (
        <img
          ref={imgRef}
          src={shown}
          alt={alt}
          referrerPolicy="no-referrer"
          crossOrigin={cors ? 'anonymous' : undefined}
          onLoad={() => mode === 'mjpeg' && setState('live')}
          onError={() => mode === 'mjpeg' && setState('error')}
          className={className}
        />
      )}
      {state === 'error' && (
        <div role="alert" className="absolute inset-0 flex items-center justify-center bg-canvas/90 p-4 text-center text-sm text-label-2">
          The camera is not sending a picture. Check that it is on, on the same network, and that the address is right.
        </div>
      )}
    </>
  );
});
LiveImage.displayName = 'LiveImage';
