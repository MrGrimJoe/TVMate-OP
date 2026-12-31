import { ChevronLeft, Crop, Palette, Type, Volume2, Pause, Play, Plus, RotateCw, Scissors, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { drawFrame } from '../../editor/draw';
import {
  clipLength, locate, makeClip, MIN_CLIP, move, outputSize, SPEEDS, splitAt, totalLength, trim,
  type Aspect, type Caption, type Clip, type Project,
} from '../../editor/timeline';
import { getDraft, setDraft, takeIncoming } from '../../gallery/draft';
import { useGallery } from '../../gallery/GalleryContext';
import { saveFile } from '../../gallery/saveFile';
import { useLibrary } from '../../gallery/library';
import { useRecording } from '../../recording/RecordingContext';
import { useEntries } from './entries';
import { Picker, useScrollLock } from './shared';
import { Button, inputClass, Notice } from '../ui/primitives';

type Tool = 'trim' | 'frame' | 'look' | 'text' | 'sound';
const TOOLS = [['trim', 'Trim', Scissors], ['frame', 'Crop', Crop], ['look', 'Colour', Palette], ['text', 'Text', Type], ['sound', 'Sound', Volume2]] as const;

const stamp = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

const chip = (on: boolean) =>
  `min-h-[40px] rounded-md px-3 text-sm font-medium ${on ? 'bg-label text-canvas' : 'bg-surface text-label-2 hover:text-label'}`;

const Slider: React.FC<{ label: string; min: number; max: number; step: number; value: number; show: string; onChange: (v: number) => void }> = ({
  label, min, max, step, value, show, onChange,
}) => (
  <label className="block">
    <span className="flex justify-between text-sm text-label"><span>{label}</span><span className="tabular-nums text-label-2">{show}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 h-8 w-full accent-[var(--color-accent-text)]" />
  </label>
);

export const EditorView: React.FC = () => {
  const gallery = useGallery();
  const rec = useRecording();
  const { setSection } = useApp();
  const [project, setProject] = useState<Project>(getDraft);
  const [selected, setSelected] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState<Tool>('trim');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const entries = useEntries();
  const [library] = useLibrary();
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState<File | null>(null);
  const [kept, setKept] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const urls = useRef(new Map<string, string>());
  const [urlsReady, setUrlsReady] = useState(0);

  const change = useCallback((next: (p: Project) => Project) => {
    setProject((p) => {
      const n = next(p);
      setDraft(n);
      return n;
    });
    setDone(null);
    setKept(false);
  }, []);

  const blobOf = useCallback(
    async (key: string): Promise<Blob> => {
      const id = key.slice(2);
      const blob = await (key.startsWith('g:') ? gallery.getBlob(id) : rec.getSegmentBlob(id));
      if (!blob) throw new Error('One of the files is no longer on this device.');
      return blob;
    },
    [gallery.getBlob, rec.getSegmentBlob]
  );

  const urlFor = useCallback(
    async (key: string) => {
      if (!urls.current.has(key)) {
        const blob = await blobOf(key);
        if (!urls.current.has(key)) urls.current.set(key, URL.createObjectURL(blob));
        setUrlsReady((n) => n + 1);
      }
    },
    [blobOf]
  );

  const addSources = useCallback(
    async (keys: string[]) => {
      setLoading(true);
      setError('');
      try {
        const { probeMedia } = await import('../../editor/media');
        for (const key of keys) {
          const blob = await blobOf(key);
          const item = key.startsWith('g:') ? gallery.items.find((i) => `g:${i.id}` === key) : undefined;
          const info = await probeMedia(blob, item ? item.kind === 'image' : false);
          const clip = makeClip({
            sourceKey: key, kind: info.kind, name: item?.name ?? 'Recording',
            sourceDuration: info.duration, width: info.width, height: info.height,
          });
          await urlFor(key);
          change((p) => ({ ...p, clips: [...p.clips, clip] }));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'That file could not be opened.');
      } finally {
        setLoading(false);
      }
    },
    [blobOf, urlFor, change, gallery.items]
  );

  // Once the gallery and recordings have loaded, bring in what was chosen.
  const loaded = gallery.ready && rec.ready;
  useEffect(() => {
    if (!loaded) return;
    const incoming = takeIncoming();
    if (incoming.length) void addSources(incoming);
    else for (const c of getDraft().clips) void urlFor(c.sourceKey).catch((e: Error) => setError(e.message));
    // Runs once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(
    () => () => {
      abort.current?.abort();
      for (const url of urls.current.values()) URL.revokeObjectURL(url);
      urls.current.clear();
    },
    []
  );

  const total = totalLength(project.clips);
  const here = locate(project.clips, time);
  const current = here?.clip;
  const chosen = project.clips.find((c) => c.id === selected) ?? current;
  const photo = project.clips.length === 1 && project.clips[0].kind === 'image';
  const tools = photo ? TOOLS.filter(([id]) => id !== 'trim' && id !== 'sound') : TOOLS;
  useEffect(() => { if (photo && (tool === 'trim' || tool === 'sound')) setTool('frame'); }, [photo, tool]);
  // While cropping, the whole unturned picture is shown with the box over it.
  const cropping = tool === 'frame' && !!current;
  const size = outputSize(cropping ? { ...project, aspect: 'original', clips: [{ ...current!, crop: undefined, rotate: 0 }] } : project, 960);

  // ---- preview: a hidden <video> or <img> feeds the canvas, drawn exactly as the export draws it.
  const state = useRef({ project, time, playing, cropping });
  state.current = { project, time, playing, cropping };

  const paint = useCallback(() => {
    const ctx = canvas.current?.getContext('2d');
    const { project: p, time: t } = state.current;
    const at = locate(p.clips, t);
    if (!ctx || !canvas.current || !at) return;
    const el = at.clip.kind === 'image' ? image.current : video.current;
    const w = el instanceof HTMLVideoElement ? el.videoWidth : el?.naturalWidth ?? 0;
    const h = el instanceof HTMLVideoElement ? el.videoHeight : el?.naturalHeight ?? 0;
    const ready = el instanceof HTMLVideoElement ? el.readyState >= 2 : !!el?.complete;
    const raw = state.current.cropping;
    drawFrame(ctx, ready ? el : null, w, h, raw ? { rotate: 0 } : at.clip, raw ? { ...p, caption: { ...p.caption, text: '' } } : p, canvas.current.width, canvas.current.height);
  }, []);

  // Point the media element at the clip under the playhead.
  const url = current ? urls.current.get(current.sourceKey) : undefined;
  useEffect(() => {
    if (!current || !url) return;
    if (current.kind === 'image') {
      video.current?.pause();
      if (image.current && image.current.getAttribute('src') !== url) image.current.src = url;
    } else {
      const v = video.current;
      if (!v) return;
      if (v.getAttribute('src') !== url) v.src = url;
      v.playbackRate = current.speed;
      v.volume = current.volume;
      v.muted = current.volume === 0;
    }
  }, [current?.id, current?.speed, current?.volume, url, urlsReady]);

  // While paused, keep the picture in step with the playhead.
  useEffect(() => {
    if (playing) return;
    const v = video.current;
    if (v && here && here.clip.kind === 'video' && Math.abs(v.currentTime - here.sourceTime) > 0.05) v.currentTime = here.sourceTime;
    paint();
  });

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const v = video.current;
    const tick = (now: number) => {
      const { project: p, time: t } = state.current;
      const at = locate(p.clips, t);
      if (!at) return setPlaying(false);
      let next = t;
      const length = clipLength(at.clip);
      if (at.clip.kind === 'image') next = t + (now - last) / 1000;
      else if (v && v.readyState >= 2 && !v.seeking) {
        if (v.paused && !v.ended) {
          if (Math.abs(v.currentTime - at.sourceTime) > 0.3) v.currentTime = at.sourceTime;
          void v.play().catch(() => setPlaying(false));
        }
        next = at.start + Math.max(0, v.currentTime - at.clip.in) / at.clip.speed;
        if (v.ended || v.currentTime >= at.clip.out - 0.02) next = at.start + length;
      }
      last = now;
      if (next >= at.start + length - 0.001) {
        v?.pause();
        // Just inside the next clip, so it is the one located.
        next = at.start + length + 0.001;
        if (next >= totalLength(p.clips)) {
          setTime(totalLength(p.clips));
          return setPlaying(false);
        }
      }
      state.current.time = next;
      setTime(next);
      paint();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      v?.pause();
    };
  }, [playing, paint]);

  const togglePlay = () => {
    if (!playing && time >= total - 0.05) setTime(0);
    setPlaying(!playing);
  };
  const seek = (t: number) => {
    setPlaying(false);
    setTime(Math.min(total, Math.max(0, t)));
    setSelected(null);
  };
  const patchClip = (patch: (c: Clip) => Clip) =>
    chosen && change((p) => ({ ...p, clips: p.clips.map((c) => (c.id === chosen.id ? patch(c) : c)) }));
  const startOf = (id: string) => {
    let t = 0;
    for (const c of project.clips) {
      if (c.id === id) break;
      t += clipLength(c);
    }
    return t;
  };

  const savePhoto = async () => {
    setError('');
    try {
      const clip = project.clips[0];
      const bitmap = await createImageBitmap(await blobOf(clip.sourceKey));
      const out = outputSize(project, 4096);
      const c = document.createElement('canvas');
      Object.assign(c, out);
      drawFrame(c.getContext('2d')!, bitmap, bitmap.width, bitmap.height, clip, project, out.width, out.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
      if (!blob) throw new Error('The picture could not be saved.');
      setDone(new File([blob], `Edit of ${clip.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The picture could not be saved.');
    }
  };

  // Drag on the preview: move or resize the crop box, or place the caption.
  const grab = useRef<{ x: number; y: number; box: NonNullable<Clip['crop']>; corner: string; moved: boolean } | null>(null);
  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const box = current?.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const previewDrag = (e: React.PointerEvent) => {
    const g = grab.current;
    if (!g) return;
    const p = at(e);
    const [dx, dy] = [p.x - g.x, p.y - g.y];
    if (Math.hypot(dx, dy) > 0.02) g.moved = true;
    if (!g.moved) return;
    if (tool === 'text' && project.caption.text) return change((pr) => ({ ...pr, caption: { ...pr.caption, y: Math.min(1, Math.max(0, p.y)) } }));
    if (!cropping) return;
    const fit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    let { x: bx, y: by, w, h } = g.box;
    if (g.corner === 'move') { bx = fit(bx + dx, 0, 1 - w); by = fit(by + dy, 0, 1 - h); }
    else {
      if (g.corner.includes('w')) { const n = fit(bx + dx, 0, bx + w - 0.1); w += bx - n; bx = n; } else w = fit(w + dx, 0.1, 1 - bx);
      if (g.corner.includes('n')) { const n = fit(by + dy, 0, by + h - 0.1); h += by - n; by = n; } else h = fit(h + dy, 0.1, 1 - by);
    }
    patchClip((c) => ({ ...c, crop: { x: bx, y: by, w, h } }));
  };

  // Timeline: scroll it to scrub, drag the edges of the chosen clip to trim, press and hold a clip to move it.
  const PPS = 60;
  const track = useRef<HTMLDivElement>(null);
  const trimming = useRef<{ side: 'in' | 'out'; x: number; from: number } | null>(null);
  const lifting = useRef<string | null>(null);
  const liftTimer = useRef(0);
  const [lifted, setLifted] = useState<string | null>(null);
  useScrollLock(lifting);
  useEffect(() => {
    const el = track.current;
    if (el && Math.abs(el.scrollLeft - time * PPS) > 1) el.scrollLeft = time * PPS;
  }, [time, project.clips.length]);
  const drop = () => { clearTimeout(liftTimer.current); lifting.current = null; setLifted(null); };
  const removeClip = () => {
    if (!chosen) return;
    setPlaying(false);
    setTime(Math.max(0, Math.min(startOf(chosen.id), total - clipLength(chosen))));
    setSelected(null);
    change((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== chosen.id) }));
  };

  const exportVideo = async () => {
    setPlaying(false);
    setError('');
    setDone(null);
    setKept(false);
    setProgress(0);
    const controller = new AbortController();
    abort.current = controller;
    let lock: { release: () => Promise<void> } | undefined;
    try {
      lock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').catch(() => undefined);
      const { renderProject } = await import('../../editor/render');
      const out = await renderProject(project, blobOf, { signal: controller.signal, onProgress: setProgress });
      const name = `TVMate edit ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.${out.extension}`;
      setDone(new File([out.blob], name, { type: out.blob.type }));
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'The video could not be exported.');
    } finally {
      setProgress(null);
      abort.current = null;
      void lock?.release().catch(() => undefined);
    }
  };

  const keep = async () => {
    if (!done) return;
    const problems = await gallery.addFiles([done], { edited: true });
    if (problems.length) setError(problems.join(' '));
    else setKept(true);
  };

  const exporting = progress !== null;
  const tool44 = 'flex min-h-[52px] min-w-[64px] flex-col items-center justify-center gap-1 text-xs transition-transform active:scale-90 disabled:opacity-40';

  return (
    <div data-chrome="gallery" className="page-in mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-3 px-3 pt-[env(safe-area-inset-top)]">
      <div className="flex shrink-0 items-center justify-between gap-2 pt-2">
        <button type="button" aria-label="Back" onClick={() => setSection('gallery')} className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90"><ChevronLeft className="h-6 w-6" /></button>
        <h1 className="flex-1 text-lg font-semibold">{photo ? 'Edit picture' : 'Edit video'}</h1>
        <button type="button" disabled={!project.clips.length || exporting || loading} onClick={() => void (photo ? savePhoto() : exportVideo())} className="min-h-[40px] rounded-full bg-accent px-5 text-sm font-semibold text-white transition-transform active:scale-95 disabled:opacity-40">{photo ? 'Save copy' : 'Export video'}</button>
      </div>

      {error && <Notice level="error">{error}</Notice>}
      {exporting && (
        <Notice title={`Exporting… ${Math.round(progress * 100)}%`}>
          <p>Keep TVMate open on this screen until it finishes.</p>
          <progress value={progress} max={1} className="my-2 h-1.5 w-full" />
          <Button onClick={() => abort.current?.abort()}>Stop export</Button>
        </Notice>
      )}
      {done && (
        <Notice level="success" title={photo ? 'Your picture is ready' : 'Your video is ready'}>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" disabled={kept} onClick={() => void keep()}>{kept ? 'In your gallery' : 'Add to gallery'}</Button>
            <Button onClick={() => void saveFile(done, done.name).catch(() => setError('The file was not saved.'))}>Save file</Button>
          </div>
        </Notice>
      )}

      {!project.clips.length ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-label-2">
          {loading ? 'Opening…' : <><p>Nothing to edit yet.</p><Button variant="primary" onClick={() => setAdding(true)}>Choose from gallery</Button></>}
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 lg:grid lg:grid-cols-[1fr_20rem] lg:grid-rows-[auto_auto_1fr] lg:content-start">
          <div className="flex min-h-[40dvh] items-center justify-center rounded-lg bg-black lg:row-span-1">
            <div
              className="relative max-w-full touch-none select-none"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); grab.current = { ...at(e), box, corner: (e.target as HTMLElement).dataset.corner ?? 'move', moved: false }; }}
              onPointerMove={previewDrag}
              onPointerUp={() => { if (grab.current && !grab.current.moved && !photo && !cropping) togglePlay(); grab.current = null; }}
              onPointerCancel={() => (grab.current = null)}
            >
              <canvas ref={canvas} width={size.width} height={size.height} aria-label="Preview" className="max-h-[55dvh] max-w-full" />
              {cropping && (
                <>
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden"><span className="absolute shadow-[0_0_0_2000px_rgb(0_0_0/0.6)]" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} /></span>
                <div data-corner="move" aria-label="Crop area" className="absolute cursor-move border-2 border-white" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}>
                  {(['nw', 'ne', 'sw', 'se'] as const).map((c) => <span key={c} data-corner={c} className={`absolute h-11 w-11 ${c.includes('n') ? '-top-[22px]' : '-bottom-[22px]'} ${c.includes('w') ? '-left-[22px]' : '-right-[22px]'} after:absolute after:left-3.5 after:top-3.5 after:h-4 after:w-4 after:rounded-full after:bg-white`} />)}
                </div>
                </>
              )}
            </div>
          </div>
          {/* Off screen rather than display:none, so browsers keep decoding frames. */}
          <video
            ref={video} playsInline preload="auto" aria-hidden="true"
            onLoadedData={paint} onSeeked={paint}
            onLoadedMetadata={(e) => { const at = locate(state.current.project.clips, state.current.time); if (at) e.currentTarget.currentTime = at.sourceTime; if (current) e.currentTarget.playbackRate = current.speed; }}
            onError={() => { if (url) setError('This format cannot be previewed here. Exporting may still work.'); }}
            className="pointer-events-none fixed -left-[9999px] h-px w-px"
          />
          <img ref={image} alt="" onLoad={paint} className="hidden" />

          {!photo && (
            <div className="min-w-0 lg:col-start-1">
              <div className="flex items-center justify-between">
                <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} className="flex h-11 w-11 items-center justify-center rounded-full active:scale-90">{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</button>
                <span className="text-xs tabular-nums text-label-2">{stamp(Math.min(time, total))} / {stamp(total)}</span>
                <button type="button" onClick={() => setAdding(true)} className="flex min-h-[44px] items-center gap-1 px-2 text-sm font-medium"><Plus className="h-4 w-4" />Add</button>
              </div>
              <div className="relative">
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-0.5 -translate-x-1/2 rounded bg-label" />
                <div
                  ref={track} tabIndex={0} role="slider" aria-label="Position" aria-valuemin={0} aria-valuemax={total} aria-valuenow={time}
                  onKeyDown={(e) => { if (e.key === 'ArrowLeft') seek(time - 0.1); if (e.key === 'ArrowRight') seek(time + 0.1); }}
                  onPointerDown={() => setPlaying(false)}
                  onScroll={(e) => { if (!state.current.playing && !trimming.current && Math.abs(e.currentTarget.scrollLeft - state.current.time * PPS) > 2) seek(e.currentTarget.scrollLeft / PPS); }}
                  className="no-scrollbar overflow-x-auto py-1"
                >
                  <ol aria-label="Timeline" className="flex w-max px-[50%]" style={{ minWidth: '100%' }}>
                    {project.clips.map((c, i) => {
                      const poster = entries.find((g) => g.keys.includes(c.sourceKey))?.poster;
                      const on = c.id === chosen?.id;
                      return (
                        <li key={c.id} data-clip={c.id} style={{ width: clipLength(c) * PPS }} className={`relative shrink-0 transition-transform ${lifted === c.id ? 'z-10 scale-105' : ''}`}>
                          <button
                            type="button" aria-pressed={on} aria-label={`Clip ${i + 1}: ${c.name}, ${clipLength(c).toFixed(1)} seconds`}
                            onClick={() => { setSelected(c.id); }}
                            onContextMenu={(e) => e.preventDefault()}
                            onPointerDown={() => { liftTimer.current = window.setTimeout(() => { lifting.current = c.id; setLifted(c.id); setSelected(c.id); navigator.vibrate?.(10); }, 400); }}
                            onPointerMove={(e) => {
                              if (!lifting.current) return;
                              const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-clip]')?.dataset.clip;
                              const from = project.clips.findIndex((k) => k.id === lifting.current);
                              const to = project.clips.findIndex((k) => k.id === over);
                              if (to >= 0 && to !== from) change((p) => ({ ...p, clips: move(p.clips, lifting.current!, to > from ? 1 : -1) }));
                            }}
                            onPointerUp={drop} onPointerCancel={drop} onPointerLeave={() => clearTimeout(liftTimer.current)}
                            style={poster ? { backgroundImage: `url(${poster})`, backgroundSize: 'auto 100%' } : undefined}
                            className={`h-16 w-full select-none overflow-hidden rounded-md border-2 bg-elevated [-webkit-touch-callout:none] ${on ? 'border-accent-text' : 'border-canvas'}`}
                          />
                          {on && c.kind === 'video' && (['in', 'out'] as const).map((side) => (
                            <span
                              key={side} role="slider" aria-label={side === 'in' ? 'Trim start' : 'Trim end'} aria-valuemin={0} aria-valuemax={c.sourceDuration} aria-valuenow={c[side]} tabIndex={0}
                              onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0; if (by) { e.stopPropagation(); patchClip((k) => trim(k, side, k[side] + by)); } }}
                              onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setPlaying(false); trimming.current = { side, x: e.clientX, from: c[side] }; }}
                              onPointerMove={(e) => { const t = trimming.current; if (t) patchClip((k) => trim(k, t.side, t.from + ((e.clientX - t.x) / PPS) * k.speed)); }}
                              onPointerUp={() => (trimming.current = null)} onPointerCancel={() => (trimming.current = null)}
                              className={`absolute inset-y-0 z-10 flex w-6 touch-none cursor-ew-resize items-center justify-center bg-accent ${side === 'in' ? 'left-0 rounded-l-md' : 'right-0 rounded-r-md'}`}
                            ><span className="h-6 w-0.5 rounded bg-white" /></span>
                          ))}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
              <div className="flex justify-center gap-6">
                <button type="button" onClick={() => change((p) => ({ ...p, clips: splitAt(p.clips, time) }))} className={tool44}><Scissors className="h-5 w-5" />Split</button>
                <button type="button" disabled={!chosen} onClick={removeClip} className={tool44}><Trash2 className="h-5 w-5" />Delete clip</button>
              </div>
            </div>
          )}

          <div className="gallery-bar sticky bottom-0 -mx-3 mt-auto px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:static lg:col-start-2 lg:row-start-1 lg:row-span-3 lg:m-0 lg:self-start">
          <div role="tabpanel" className="space-y-3">
            {tool === 'trim' && chosen && (chosen.kind === 'image' ? (
              <Slider label="Show photo for" min={1} max={15} step={0.5} value={chosen.out} show={`${chosen.out.toFixed(1)}s`} onChange={(v) => patchClip((c) => trim(c, 'out', v))} />
            ) : (
              <p className="text-center text-sm text-label-2">Drag the blue ends of the clip to trim. Hold a clip to move it.</p>
            ))}

            {tool === 'frame' && (
              <>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Shape">
                  {(['original', '16:9', '9:16', '1:1', '4:5'] as Aspect[]).map((a) => (
                    <button key={a} type="button" aria-pressed={project.aspect === a} onClick={() => change((p) => ({ ...p, aspect: a }))} className={chip(project.aspect === a)}>{a === 'original' ? 'Original' : a}</button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" aria-pressed={project.fit === 'fill'} onClick={() => change((p) => ({ ...p, fit: p.fit === 'fill' ? 'fit' : 'fill' }))} className={chip(project.fit === 'fill')}>Crop to fill</button>
                  <Button icon={<RotateCw className="h-4 w-4" />} onClick={() => patchClip((c) => ({ ...c, rotate: ((c.rotate + 90) % 360) as Clip['rotate'] }))}>Rotate</Button>
                  {current?.crop && <Button variant="quiet" onClick={() => patchClip((c) => ({ ...c, crop: undefined }))}>Reset crop</Button>}
                </div>
              </>
            )}

            {tool === 'look' && (
              <>
                {(['brightness', 'contrast', 'saturation'] as const).map((k) => (
                  <Slider key={k} label={k[0].toUpperCase() + k.slice(1)} min={k === 'saturation' ? 0 : 0.5} max={k === 'saturation' ? 2 : 1.5} step={0.05} value={project.look[k]} show={`${Math.round(project.look[k] * 100)}%`} onChange={(v) => change((p) => ({ ...p, look: { ...p.look, [k]: v } }))} />
                ))}
                <Button variant="quiet" onClick={() => change((p) => ({ ...p, look: { brightness: 1, contrast: 1, saturation: 1 } }))}>Reset colour</Button>
              </>
            )}

            {tool === 'text' && (
              <>
                <input aria-label="Caption" placeholder="Caption shown on the whole video" maxLength={140} value={project.caption.text} onChange={(e) => change((p) => ({ ...p, caption: { ...p.caption, text: e.target.value } }))} className={inputClass} />
                <div className="flex gap-1" role="group" aria-label="Caption position">
                  {(['top', 'middle', 'bottom'] as Caption['position'][]).map((pos) => (
                    <button key={pos} type="button" aria-pressed={project.caption.position === pos} onClick={() => change((p) => ({ ...p, caption: { ...p.caption, position: pos, y: undefined } }))} className={chip(project.caption.position === pos)}>{pos[0].toUpperCase() + pos.slice(1)}</button>
                  ))}
                </div>
              </>
            )}

            {tool === 'text' && project.caption.text && <p className="text-xs text-label-2">Drag on the preview to place the text.</p>}

            {tool === 'sound' && chosen && (chosen.kind === 'image' ? (
              <p className="text-sm text-label-2">A photo has no speed or sound.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Speed">
                  {SPEEDS.map((s) => (
                    <button key={s} type="button" aria-pressed={chosen.speed === s} onClick={() => patchClip((c) => ({ ...c, speed: s }))} className={chip(chosen.speed === s)}>{s}×</button>
                  ))}
                </div>
                <Slider label="Volume" min={0} max={1} step={0.05} value={chosen.volume} show={chosen.volume === 0 ? 'Muted' : `${Math.round(chosen.volume * 100)}%`} onChange={(v) => patchClip((c) => ({ ...c, volume: v }))} />
                {chosen.speed !== 1 && <p className="text-xs text-label-2">Changing speed also changes how high the sound is.</p>}
              </>
            ))}
          </div>
          <div role="tablist" aria-label="Editing tools" className="flex gap-1 pt-2">
            {tools.map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tool === id} onClick={() => setTool(id)} className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-1 rounded-lg text-xs transition-transform active:scale-90 ${tool === id ? 'bg-surface text-label' : 'text-label-3'}`}><Icon className="h-5 w-5" />{label}</button>
            ))}
          </div>
          </div>
        </div>
      )}

      {adding && (
        <Picker
          title="Add to edit"
          entries={entries.filter((e) => !library.trash[e.id])}
          onCancel={() => setAdding(false)}
          onDone={(ids) => { setAdding(false); void addSources(ids.flatMap((id) => entries.find((e) => e.id === id)?.keys ?? [])); }}
        />
      )}
    </div>
  );
};
