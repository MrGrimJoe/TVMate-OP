import { ChevronLeft, ChevronRight, Crop, Palette, Type, Volume2, Pause, Play, Plus, RotateCw, Scissors, Trash2 } from 'lucide-react';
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
import { useRecording } from '../../recording/RecordingContext';
import { Button, inputClass, Notice } from '../ui/primitives';

type Tool = 'trim' | 'frame' | 'look' | 'text' | 'sound';
const TOOLS = [['trim', 'Trim', Scissors], ['frame', 'Frame', Crop], ['look', 'Colour', Palette], ['text', 'Text', Type], ['sound', 'Sound', Volume2]] as const;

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
  const size = outputSize(project, 960);

  // ---- preview: a hidden <video> or <img> feeds the canvas, drawn exactly as the export draws it.
  const state = useRef({ project, time, playing });
  state.current = { project, time, playing };

  const paint = useCallback(() => {
    const ctx = canvas.current?.getContext('2d');
    const { project: p, time: t } = state.current;
    const at = locate(p.clips, t);
    if (!ctx || !canvas.current || !at) return;
    const el = at.clip.kind === 'image' ? image.current : video.current;
    const w = el instanceof HTMLVideoElement ? el.videoWidth : el?.naturalWidth ?? 0;
    const h = el instanceof HTMLVideoElement ? el.videoHeight : el?.naturalHeight ?? 0;
    const ready = el instanceof HTMLVideoElement ? el.readyState >= 2 : !!el?.complete;
    drawFrame(ctx, ready ? el : null, w, h, at.clip, p, canvas.current.width, canvas.current.height);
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

  return (
    <div className="page-in mx-auto flex h-dvh max-w-3xl flex-col gap-2 overflow-y-auto px-3 pt-[env(safe-area-inset-top)]">
      <h1 className="sr-only">Editor</h1>
      <div className="flex shrink-0 items-center justify-between gap-2 pt-2">
        <button type="button" aria-label="Back" onClick={() => setSection('gallery')} className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90"><ChevronLeft className="h-6 w-6" /></button>
        <button type="button" disabled={!project.clips.length || exporting || loading} onClick={() => void exportVideo()} className="min-h-[36px] rounded-full bg-accent px-5 text-sm font-semibold text-white transition-transform active:scale-95 disabled:opacity-40">Export</button>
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
        <Notice level="success" title="Your video is ready">
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void saveFile(done, done.name).catch(() => setError('The file was not saved.'))}>Save file</Button>
            <Button disabled={kept} onClick={() => void keep()}>{kept ? 'In your gallery' : 'Add to gallery'}</Button>
          </div>
        </Notice>
      )}

      {!project.clips.length ? (
        <p className="py-10 text-center text-sm text-label-2">
          {loading ? 'Opening…' : 'No clips yet. Go to the gallery and choose what to edit.'}
        </p>
      ) : (
        <>
          <div className="flex min-h-[30dvh] flex-1 items-center justify-center rounded-lg bg-black">
            <canvas ref={canvas} width={size.width} height={size.height} onClick={togglePlay} aria-label="Preview" className="max-h-full max-w-full" />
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

          <div className="flex items-center gap-3">
            <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90">
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            <input type="range" aria-label="Position" min={0} max={total} step={0.01} value={Math.min(time, total)} onChange={(e) => seek(Number(e.target.value))} className="h-8 min-w-0 flex-1 accent-[var(--color-accent-text)]" />
            <span className="shrink-0 text-xs tabular-nums text-label-2">{stamp(Math.min(time, total))} / {stamp(total)}</span>
          </div>

          {/* The timeline: each clip is as wide as it is long. */}
          <ol aria-label="Timeline" className="no-scrollbar flex gap-0.5 overflow-x-auto">
            {project.clips.map((c, i) => {
              const poster = gallery.items.find((g) => `g:${g.id}` === c.sourceKey)?.poster;
              const on = c.id === chosen?.id;
              return (
                <li key={c.id} style={{ flex: `${clipLength(c)} 0 0`, minWidth: '3.5rem' }}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`Clip ${i + 1}: ${c.name}, ${clipLength(c).toFixed(1)} seconds`}
                    onClick={() => { setPlaying(false); setSelected(c.id); setTime(startOf(c.id) + 0.001); }}
                    style={poster ? { backgroundImage: `url(${poster})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
                    className={`flex h-14 w-full items-end overflow-hidden rounded-md border-2 bg-elevated p-1 ${on ? 'border-accent-text' : 'border-transparent'}`}
                  >
                    <span className="rounded bg-black/70 px-1 text-[11px] tabular-nums text-white">{clipLength(c).toFixed(1)}s</span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="flex shrink-0 items-center justify-between">
            <Button variant="quiet" aria-label="Split" icon={<Scissors className="h-4 w-4" />} onClick={() => change((p) => ({ ...p, clips: splitAt(p.clips, time) }))}></Button>
            <Button variant="quiet" aria-label="Move clip earlier" disabled={!chosen || project.clips[0]?.id === chosen.id} onClick={() => chosen && change((p) => ({ ...p, clips: move(p.clips, chosen.id, -1) }))}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="quiet" aria-label="Move clip later" disabled={!chosen || project.clips[project.clips.length - 1]?.id === chosen.id} onClick={() => chosen && change((p) => ({ ...p, clips: move(p.clips, chosen.id, 1) }))}><ChevronRight className="h-4 w-4" /></Button>
            <Button variant="quiet" aria-label="Remove" icon={<Trash2 className="h-4 w-4" />} disabled={!chosen} onClick={() => { if (!chosen) return; setPlaying(false); setTime(Math.min(startOf(chosen.id), total - clipLength(chosen))); setSelected(null); change((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== chosen.id) })); }}></Button>
            <Button variant="quiet" aria-label="Add" icon={<Plus className="h-4 w-4" />} aria-expanded={adding} onClick={() => setAdding(!adding)}></Button>
          </div>

          {adding && (
            <ul className="flex gap-1 overflow-x-auto pb-1">
              {gallery.items.map((i) => (
                <li key={i.id} className="shrink-0">
                  <button type="button" aria-label={`Add ${i.name}`} disabled={loading} onClick={() => { setAdding(false); void addSources([`g:${i.id}`]); }} className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-md bg-surface text-[10px] text-label-2">
                    {i.poster ? <img src={i.poster} alt="" className="h-full w-full object-cover" /> : <span className="break-all p-1">{i.name}</span>}
                  </button>
                </li>
              ))}
              {!gallery.items.length && <li className="text-sm text-label-2">Add files in the gallery first.</li>}
            </ul>
          )}

          {/* Tools sit under the thumb and stay put while the page scrolls. */}
          <div className="sticky bottom-0 -mx-3 border-t border-white/[0.07] bg-canvas px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div role="tabpanel" className="max-h-[28dvh] space-y-3 overflow-y-auto">
            {tool === 'trim' && chosen && (chosen.kind === 'image' ? (
              <Slider label="Show photo for" min={1} max={15} step={0.5} value={chosen.out} show={`${chosen.out.toFixed(1)}s`} onChange={(v) => patchClip((c) => trim(c, 'out', v))} />
            ) : (
              <>
                <Slider label="Starts at" min={0} max={chosen.sourceDuration} step={0.05} value={chosen.in} show={stamp(chosen.in)} onChange={(v) => { setPlaying(false); patchClip((c) => trim(c, 'in', v)); setTime(startOf(chosen.id) + 0.001); }} />
                <Slider label="Ends at" min={0} max={chosen.sourceDuration} step={0.05} value={chosen.out} show={stamp(chosen.out)} onChange={(v) => { setPlaying(false); const next = trim(chosen, 'out', v); patchClip(() => next); setTime(startOf(chosen.id) + Math.max(0, clipLength(next) - MIN_CLIP / 4)); }} />
              </>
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
                  <Button icon={<RotateCw className="h-4 w-4" />} onClick={() => patchClip((c) => ({ ...c, rotate: ((c.rotate + 90) % 360) as Clip['rotate'] }))}>Rotate clip</Button>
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
                    <button key={pos} type="button" aria-pressed={project.caption.position === pos} onClick={() => change((p) => ({ ...p, caption: { ...p.caption, position: pos } }))} className={chip(project.caption.position === pos)}>{pos[0].toUpperCase() + pos.slice(1)}</button>
                  ))}
                </div>
              </>
            )}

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
          <div role="tablist" aria-label="Editing tools" className="no-scrollbar flex gap-1 overflow-x-auto pt-2">
            {TOOLS.map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tool === id} onClick={() => setTool(id)} className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-1 text-[11px] transition-transform active:scale-90 ${tool === id ? 'text-label' : 'text-label-3'}`}><Icon className="h-5 w-5" />{label}</button>
            ))}
          </div>

          </div>
        </>
      )}
    </div>
  );
};
