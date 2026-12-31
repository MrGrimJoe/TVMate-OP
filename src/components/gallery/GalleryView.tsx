import { Cable, Check, ChevronLeft, Crop, Play, Share2, SlidersHorizontal, Trash2, Type } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { startEdit } from '../../gallery/draft';
import { useGallery } from '../../gallery/GalleryContext';
import { saveFile } from '../../gallery/saveFile';
import { useRecording } from '../../recording/RecordingContext';
import { Button, Notice } from '../ui/primitives';

/** One thing in the grid: a file in the gallery, or a recording with all of its pieces. */
export interface Entry {
  id: string;
  name: string;
  kind: 'video' | 'image';
  at: number;
  seconds: number;
  bytes: number;
  poster?: string;
  recording: boolean;
  /** Source keys, in playing order. */
  keys: string[];
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const day = (at: number) => {
  const date = new Date(at);
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

export const GalleryView: React.FC = () => {
  const gallery = useGallery();
  const rec = useRecording();
  const { setSection } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const entries = useMemo<Entry[]>(() => {
    const files: Entry[] = gallery.items.map((i) => ({
      id: i.id, name: i.name, kind: i.kind, at: i.addedAt, seconds: i.duration, bytes: i.bytes,
      poster: i.poster, recording: false, keys: [`g:${i.id}`],
    }));
    const recordings: Entry[] = rec.sessions
      .filter((s) => s.status !== 'recording')
      .flatMap((s) => {
        // Pieces already moved to Drive are no longer on this device.
        const local = rec.segments.filter((g) => g.sessionId === s.id && !g.blobRemoved);
        if (!local.length) return [];
        return [{
          id: s.id, name: s.title, kind: 'video' as const, at: s.startedAt,
          seconds: local.reduce((n, g) => n + (g.endedAt - g.startedAt) / 1000, 0),
          bytes: local.reduce((n, g) => n + g.bytes, 0), recording: true,
          keys: local.map((g) => `r:${g.id}`),
        }];
      });
    return [...files, ...recordings].sort((a, b) => b.at - a.at);
  }, [gallery.items, rec.sessions, rec.segments]);

  const groups = useMemo(() => {
    const out: Array<{ label: string; list: Entry[] }> = [];
    for (const e of entries) {
      const label = day(e.at);
      if (out[out.length - 1]?.label !== label) out.push({ label, list: [] });
      out[out.length - 1].list.push(e);
    }
    return out;
  }, [entries]);

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      setProblems(await gallery.addFiles(Array.from(list)));
    } finally {
      setBusy(false);
    }
  };

  const hold = useRef<number>(0);
  const held = useRef(false);
  const selecting = picked.length > 0;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const chosen = picked.flatMap((id) => entries.find((e) => e.id === id) ?? []);
  const blobOf = (key: string) => (key.startsWith('g:') ? gallery.getBlob(key.slice(2)) : rec.getSegmentBlob(key.slice(2)));
  const edit = (keys: string[]) => {
    startEdit(keys);
    setSection('editor');
  };
  const share = async (list: Entry[]) => {
    const files: File[] = [];
    for (const e of list) for (const k of e.keys) {
      const b = await blobOf(k);
      if (b) files.push(new File([b], e.name, { type: b.type }));
    }
    try {
      if (navigator.canShare?.({ files })) await navigator.share({ files });
      else for (const f of files) await saveFile(f, f.name);
    } catch {
      /* The share sheet was closed. */
    }
  };
  const remove = async (list: Entry[]) => {
    if (!window.confirm(`Delete ${list.length === 1 ? 'this item' : `${list.length} items`}?`)) return;
    for (const e of list) await (e.recording ? rec.deleteSession(e.id) : gallery.remove(e.id));
    setPicked([]);
    setOpen(null);
  };

  return (
    <div className="pb-6">
      <header className="sticky top-0 z-20 flex min-h-[56px] items-center gap-1 bg-canvas/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        {selecting ? (
          <>
            <button type="button" aria-label="Deselect" onClick={() => setPicked([])} className={tap}><ChevronLeft className="h-6 w-6" /></button>
            <h1 className="flex-1 text-base font-semibold">{picked.length} selected</h1>
            <button type="button" aria-label="Edit" onClick={() => edit(chosen.flatMap((e) => e.keys))} className={tap}><SlidersHorizontal className="h-5 w-5" /></button>
            <button type="button" aria-label="Share" onClick={() => void share(chosen)} className={tap}><Share2 className="h-5 w-5" /></button>
            <button type="button" aria-label="Delete" onClick={() => void remove(chosen)} className={tap}><Trash2 className="h-5 w-5" /></button>
          </>
        ) : (
          <>
            <h1 className="flex-1 text-2xl font-bold tracking-tight">Gallery</h1>
            <button type="button" onClick={() => setSection('sources')} className="flex min-h-[44px] items-center gap-2 rounded-full bg-surface px-4 text-sm font-medium transition-transform active:scale-95"><Cable className="h-4 w-4" />Connections</button>
          </>
        )}
      </header>

      {problems.map((p) => <Notice key={p} level="warning">{p}</Notice>)}
      {gallery.ready && entries.length === 0 && (
        <div className="space-y-3 p-6 text-center">
          <p className="text-sm text-label-2">No photos or videos yet.</p>
          <Button disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Adding…' : 'Add from this device'}</Button>
          <input ref={input} type="file" multiple accept="video/*,image/*" className="sr-only" aria-label="Choose videos or photos" onChange={(e) => void add(e.target.files)} />
        </div>
      )}

      {groups.map((g) => (
        <section key={g.label}>
          <h2 className="px-3 pb-2 pt-5 text-[15px] font-semibold">{g.label}</h2>
          <ul className="grid grid-cols-3 gap-1 px-1 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
            {g.list.map((e) => {
              const on = picked.includes(e.id);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    aria-label={e.name}
                    aria-pressed={selecting ? on : undefined}
                    onPointerDown={() => { held.current = false; hold.current = window.setTimeout(() => { held.current = true; toggle(e.id); navigator.vibrate?.(10); }, 450); }}
                    onPointerUp={() => clearTimeout(hold.current)}
                    onPointerLeave={() => clearTimeout(hold.current)}
                    onPointerCancel={() => clearTimeout(hold.current)}
                    onContextMenu={(ev) => ev.preventDefault()}
                    onClick={() => { if (held.current) { held.current = false; return; } if (selecting) toggle(e.id); else setOpen(e.id); }}
                    className="relative block aspect-square w-full select-none overflow-hidden rounded-lg bg-surface transition-transform duration-150 [-webkit-touch-callout:none] active:scale-95"
                  >
                    {e.poster ? <img src={e.poster} alt="" draggable={false} loading="lazy" className={`h-full w-full object-cover transition-transform ${on ? 'scale-90 rounded-lg' : ''}`} /> : <span className="break-all p-2 text-xs text-label-2">{e.name}</span>}
                    {e.kind === 'video' && <span className="absolute bottom-1 right-1 flex items-center gap-1 rounded bg-black/70 px-1.5 text-[11px] tabular-nums text-white"><Play className="h-3 w-3" />{clock(e.seconds)}</span>}
                    {on && <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-white"><Check className="h-4 w-4" /></span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {open && <Viewer entries={entries} start={open} blobOf={blobOf} onClose={() => setOpen(null)} onShare={(e) => void share([e])} onDelete={(e) => void remove([e])} />}
    </div>
  );
};

const tap = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90';

type BlobOf = (key: string) => Promise<Blob | undefined>;

const Slide: React.FC<{ entry: Entry; blobOf: BlobOf; near: boolean }> = ({ entry, blobOf, near }) => {
  const [url, setUrl] = useState('');
  const [part, setPart] = useState(0);
  useEffect(() => {
    if (!near) return;
    let made = '';
    let alive = true;
    void blobOf(entry.keys[part]).then((b) => { if (b && alive) setUrl((made = URL.createObjectURL(b))); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); setUrl(''); };
  }, [entry.id, near, part]);
  if (!url) return null;
  return entry.kind === 'image' ? <img src={url} alt={entry.name} className="max-h-full max-w-full object-contain" /> : <video src={url} autoPlay={part > 0} onEnded={() => setPart((p) => Math.min(p + 1, entry.keys.length - 1))} controls playsInline className="max-h-full w-full" />;
};

const Viewer: React.FC<{ entries: Entry[]; start: string; blobOf: BlobOf; onClose: () => void; onShare: (e: Entry) => void; onDelete: (e: Entry) => void }> = ({ entries, start, blobOf, onClose, onShare, onDelete }) => {
  const gallery = useGallery();
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(() => Math.max(0, entries.findIndex((e) => e.id === start)));
  const [marking, setMarking] = useState<'crop' | 'text' | null>(null);
  const entry = entries[Math.min(at, entries.length - 1)];
  useEffect(() => { strip.current?.scrollTo({ left: at * strip.current.clientWidth }); }, [marking]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (by && !marking) strip.current?.scrollBy({ left: by * strip.current.clientWidth, behavior: 'smooth' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, marking]);
  if (!entry) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label={entry.name} data-force-dark="true" className="fixed inset-0 z-40 flex flex-col bg-black pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-white">
      {marking ? (
        <Markup entry={entry} mode={marking} blobOf={blobOf} onDone={() => setMarking(null)} save={(f) => gallery.addFiles([f], { edited: true })} />
      ) : (
        <>
          <div className="p-2"><button type="button" aria-label="Back" onClick={onClose} className={tap}><ChevronLeft className="h-6 w-6" /></button></div>
          <div ref={strip} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="no-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto">
            {entries.map((e, i) => <div key={e.id} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center"><Slide entry={e} blobOf={blobOf} near={Math.abs(i - at) < 2} /></div>)}
          </div>
          <div className="flex justify-around p-3">
            <button type="button" aria-label="Share" onClick={() => onShare(entry)} className={tap}><Share2 className="h-5 w-5" /></button>
            {entry.kind === 'image' && <button type="button" aria-label="Crop" onClick={() => setMarking('crop')} className={tap}><Crop className="h-5 w-5" /></button>}
            {entry.kind === 'image' && <button type="button" aria-label="Write" onClick={() => setMarking('text')} className={tap}><Type className="h-5 w-5" /></button>}
            <button type="button" aria-label="Delete" onClick={() => onDelete(entry)} className={tap}><Trash2 className="h-5 w-5" /></button>
          </div>
        </>
      )}
    </div>
  );
};

/** Crop by dragging a box, or write by tapping a spot. Saves a copy; the original is untouched. */
const Markup: React.FC<{ entry: Entry; mode: 'crop' | 'text'; blobOf: BlobOf; onDone: () => void; save: (f: File) => Promise<unknown> }> = ({ entry, mode, blobOf, onDone, save }) => {
  const img = useRef<HTMLImageElement>(null);
  const [url, setUrl] = useState('');
  const [a, setA] = useState({ x: 0.1, y: 0.1 });
  const [b, setB] = useState({ x: 0.9, y: 0.9 });
  const [text, setText] = useState('');
  const down = useRef(false);
  useEffect(() => {
    let made = '';
    void blobOf(entry.keys[0]).then((blob) => blob && setUrl((made = URL.createObjectURL(blob))));
    return () => URL.revokeObjectURL(made);
  }, [entry.id]);

  const point = (e: React.PointerEvent) => {
    const r = img.current!.getBoundingClientRect();
    const f = (v: number) => Math.min(1, Math.max(0, v));
    return { x: f((e.clientX - r.left) / r.width), y: f((e.clientY - r.top) / r.height) };
  };
  const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  const done = () => {
    const el = img.current!;
    const c = document.createElement('canvas');
    const r = mode === 'crop' ? box : { x: 0, y: 0, w: 1, h: 1 };
    c.width = Math.max(1, Math.round(r.w * el.naturalWidth));
    c.height = Math.max(1, Math.round(r.h * el.naturalHeight));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, r.x * el.naturalWidth, r.y * el.naturalHeight, c.width, c.height, 0, 0, c.width, c.height);
    if (mode === 'text' && text) {
      ctx.font = `700 ${Math.round(c.width / 14)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 8;
      ctx.fillText(text, a.x * c.width, a.y * c.height);
    }
    c.toBlob((blob) => { if (blob) void save(new File([blob], `Copy of ${entry.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' })).then(onDone); }, 'image/jpeg', 0.92);
  };

  return (
    <>
      <div className="flex items-center justify-between p-2">
        <button type="button" aria-label="Cancel" onClick={onDone} className={tap}><ChevronLeft className="h-6 w-6" /></button>
        <Button variant="primary" onClick={done}>Save copy</Button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <div className="relative touch-none"
          onPointerDown={(e) => { down.current = true; e.currentTarget.setPointerCapture(e.pointerId); const p = point(e); setA(p); setB(p); }}
          onPointerMove={(e) => down.current && (mode === 'crop' ? setB(point(e)) : setA(point(e)))}
          onPointerUp={() => (down.current = false)}>
          {url && <img ref={img} src={url} alt={entry.name} draggable={false} className="max-h-[65dvh] max-w-full" />}
          {mode === 'crop' ? (
            <span className="pointer-events-none absolute border-2 border-white" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />
          ) : (
            <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap text-xl font-bold [text-shadow:0_0_6px_#000]" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%` }}>{text}</span>
          )}
        </div>
      </div>
      {mode === 'text' ? <input autoFocus aria-label="Text" placeholder="Type, then drag to place" value={text} onChange={(e) => setText(e.target.value)} className="m-3 min-h-[44px] rounded-md bg-white/10 px-3 text-base" /> : <p className="p-3 text-center text-sm text-white/60">Drag across the photo to crop</p>}
    </>
  );
};
