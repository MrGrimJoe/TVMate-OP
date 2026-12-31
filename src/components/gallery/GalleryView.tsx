import { Check, ChevronLeft, ChevronRight, FolderPlus, Heart, Info, Plus, RotateCcw, Search, Share2, SlidersHorizontal, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { startEdit } from '../../gallery/draft';
import { useGallery } from '../../gallery/GalleryContext';
import { KEEP_DELETED_MS, useLibrary } from '../../gallery/library';
import { saveFile } from '../../gallery/saveFile';
import { useRecording } from '../../recording/RecordingContext';
import { Button, inputClass, Notice } from '../ui/primitives';
import { clock, day, useEntries, type Entry } from './entries';
import { Picker, Thumb, useScrollLock } from './shared';

/** Smallest tile width per pinch step, on narrow and wide screens. */
const TILES = [['4.5rem', '7rem'], ['7rem', '11rem'], ['11rem', '17rem']] as const;
const tap = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform duration-100 active:scale-90 hover:bg-hover';
const action = 'flex min-h-[56px] min-w-[64px] flex-col items-center justify-center gap-1 rounded-lg text-xs transition-transform duration-100 active:scale-95 disabled:opacity-40';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const GalleryView: React.FC = () => {
  const gallery = useGallery();
  const rec = useRecording();
  const { setSection } = useApp();
  const all = useEntries();
  const [library, update] = useLibrary();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<{ id: string; origin: string } | null>(null);
  const [sheet, setSheet] = useState<null | 'new' | 'add' | 'file' | 'album'>(null);
  const [doomed, setDoomed] = useState<Entry[] | null>(null);
  const [undo, setUndo] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);

  const live = useMemo(() => all.filter((e) => !library.trash[e.id]), [all, library.trash]);
  const gone = useMemo(() => all.filter((e) => library.trash[e.id]), [all, library.trash]);

  const tabs = useMemo(() => {
    const folders = [...new Set(live.flatMap((e) => e.folder ?? []))];
    const auto = [
      ...(live.some((e) => library.favorites.includes(e.id)) ? [{ id: 'fav', name: 'Favorites', list: live.filter((e) => library.favorites.includes(e.id)) }] : []),
      ...folders.map((f) => ({ id: `dir:${f}`, name: f, list: live.filter((e) => e.folder === f) })),
      ...(live.some((e) => e.recording) ? [{ id: 'rec', name: 'Recordings', list: live.filter((e) => e.recording) }] : []),
      ...(live.some((e) => e.edited) ? [{ id: 'edits', name: 'Edits', list: live.filter((e) => e.edited) }] : []),
    ];
    return [
      { id: 'all', name: 'All', list: live },
      { id: 'video', name: 'Videos', list: live.filter((e) => e.kind === 'video') },
      { id: 'image', name: 'Pictures', list: live.filter((e) => e.kind === 'image') },
      ...auto,
      ...library.albums.map((a) => ({ id: a.id, name: a.name, list: live.filter((e) => a.items.includes(e.id)) })),
      ...(gone.length ? [{ id: 'trash', name: 'Recently deleted', list: gone }] : []),
    ];
  }, [live, gone, library]);
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  const album = library.albums.find((a) => a.id === current.id);
  const inTrash = current.id === 'trash';

  const shown = useMemo(() => {
    const q = query?.trim().toLowerCase();
    return q ? current.list.filter((e) => `${e.name} ${day(e.at)} ${e.folder ?? ''}`.toLowerCase().includes(q)) : current.list;
  }, [current, query]);
  const groups = useMemo(() => {
    const out: Array<{ label: string; list: Entry[] }> = [];
    for (const e of shown) {
      const label = day(e.at);
      if (out[out.length - 1]?.label !== label) out.push({ label, list: [] });
      out[out.length - 1].list.push(e);
    }
    return out;
  }, [shown]);

  const show = (id: string) => {
    setTab(id);
    setPicked([]);
    window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    requestAnimationFrame(() => document.getElementById(`tab-${id}`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm() ? 'auto' : 'smooth' }));
  };

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      setProblems(await gallery.addFiles(Array.from(list)));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const selecting = picked.length > 0;
  const chosen = picked.flatMap((id) => all.find((e) => e.id === id) ?? []);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const blobOf = (key: string) => (key.startsWith('g:') ? gallery.getBlob(key.slice(2)) : rec.getSegmentBlob(key.slice(2)));
  const edit = (list: Entry[]) => { startEdit(list.flatMap((e) => e.keys)); setSection('editor'); };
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

  // In the viewer, move to a neighbour instead of dropping back to the grid.
  const leave = (list: Entry[]) => {
    if (open) {
      const at = shown.findIndex((e) => e.id === open.id);
      const next = shown[at + 1] ?? shown[at - 1];
      setOpen(next ? { id: next.id, origin: open.origin } : null);
    }
    setPicked((p) => p.filter((id) => !list.some((e) => e.id === id)));
  };
  const restore = (ids: string[]) => {
    update((l) => ({ ...l, trash: Object.fromEntries(Object.entries(l.trash).filter(([id]) => !ids.includes(id))) }));
    setUndo(null);
  };
  const bin = (list: Entry[]) => {
    leave(list);
    update((l) => ({ ...l, trash: { ...l.trash, ...Object.fromEntries(list.map((e) => [e.id, Date.now()])) } }));
    setUndo(list.map((e) => e.id));
  };
  const erase = async (list: Entry[]) => {
    setDoomed(null);
    leave(list);
    for (const e of list) await (e.recording ? rec.deleteSession(e.id) : gallery.remove(e.id));
    restore(list.map((e) => e.id));
  };
  const remove = (list: Entry[]) => (inTrash ? setDoomed(list) : bin(list));

  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);
  // Empty what has been in Recently deleted for 30 days.
  useEffect(() => {
    const old = all.filter((e) => library.trash[e.id] && Date.now() - library.trash[e.id] > KEEP_DELETED_MS);
    if (old.length) void erase(old);
  }, [all.length]);

  const putIn = (albumId: string, ids: string[]) => update((l) => ({ ...l, albums: l.albums.map((a) => (a.id === albumId ? { ...a, items: [...new Set([...a.items, ...ids])] } : a)) }));
  const create = (ids: string[], name: string) => {
    const id = `alb_${Date.now().toString(36)}`;
    update((l) => ({ ...l, albums: [...l.albums, { id, name, items: ids }] }));
    setSheet(null);
    show(id);
  };

  // ---- Touch: tap opens, hold selects, hold and drag selects a run, pinch resizes, swipe changes album.
  const hold = useRef(0);
  const held = useRef(false);
  const drag = useRef<{ from: string; base: string[] } | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const spread = useRef(0);
  const swiping = useRef(false);
  const release = () => clearTimeout(hold.current);
  useScrollLock(drag);
  const distance = () => { const [a, b] = [...fingers.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const step = (by: number) => setZoom((z) => Math.min(TILES.length - 1, Math.max(0, z + by)));

  const down = (e: React.PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY };
    held.current = false;
    if (e.pointerType === 'touch') fingers.current.set(e.pointerId, start.current);
    release();
    swiping.current = e.pointerType === 'touch' && fingers.current.size === 1 && !selecting;
    if (fingers.current.size === 2) { held.current = true; spread.current = distance(); return; }
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
    if (!id) return;
    hold.current = window.setTimeout(() => {
      held.current = true;
      swiping.current = false;
      drag.current = { from: id, base: picked };
      setPicked((p) => (p.includes(id) ? p : [...p, id]));
      navigator.vibrate?.(10);
    }, 400);
  };
  const move = (e: React.PointerEvent) => {
    if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) release();
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2 && spread.current) {
      const ratio = distance() / spread.current;
      if (ratio > 1.3 || ratio < 0.77) { step(ratio > 1 ? 1 : -1); spread.current = distance(); }
      return;
    }
    if (!drag.current) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-id]')?.dataset.id;
    if (over) {
      const ids = shown.map((x) => x.id);
      const [a, b] = [ids.indexOf(drag.current.from), ids.indexOf(over)].sort((x, y) => x - y);
      setPicked([...new Set([...drag.current.base, ...ids.slice(a, b + 1)])]);
    }
    if (e.clientY > innerHeight - 90) window.scrollBy(0, 12);
    else if (e.clientY < 120) window.scrollBy(0, -12);
  };
  const up = (e: React.PointerEvent, cancelled = false) => {
    release();
    fingers.current.delete(e.pointerId);
    drag.current = null;
    const dx = e.clientX - start.current.x;
    if (swiping.current && !cancelled && Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(e.clientY - start.current.y)) {
      held.current = true;
      const next = tabs[tabs.indexOf(current) + (dx < 0 ? 1 : -1)];
      if (next) show(next.id);
    }
    swiping.current = false;
  };

  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = gridRef.current;
    let last = 0;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.timeStamp - last > 200) { last = e.timeStamp; step(e.deltaY < 0 ? 1 : -1); }
    };
    el?.addEventListener('wheel', wheel, { passive: false });
    return () => el?.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    if (!selecting || open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setPicked([]);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [selecting, open]);

  // Press and hold an album of your own to rename or delete it.
  const albumHold = useRef(0);

  return (
    <div
      className="flex min-h-dvh flex-col"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void add(e.dataTransfer.files); }}
    >
      <header data-chrome="gallery" className="gallery-bar sticky top-0 z-20 px-2 pt-[env(safe-area-inset-top)]">
        <div className="flex min-h-[56px] items-center gap-1">
          {selecting ? (
            <>
              <button type="button" aria-label="Cancel selection" onClick={() => setPicked([])} className={tap}><X className="h-5 w-5" /></button>
              <h1 className="flex-1 text-lg font-semibold tabular-nums" aria-live="polite">{picked.length} selected</h1>
            </>
          ) : (
            <>
              <h1 className="flex-1 pl-2 text-[28px] font-bold tracking-[-0.02em]">Gallery</h1>
              <button type="button" aria-label="Search" aria-expanded={query !== null} onClick={() => setQuery(query === null ? '' : null)} className={tap}><Search className="h-5 w-5" /></button>
              <button type="button" onClick={() => setSection('sources')} className="min-h-[36px] rounded-full bg-surface px-3 text-sm font-medium transition-transform active:scale-95">Connections</button>
              <button type="button" aria-label="Add from this device" title="Add videos or pictures" disabled={busy} onClick={() => input.current?.click()} className={`${tap} disabled:opacity-40`}><Plus className="h-6 w-6" /></button>
            </>
          )}
        </div>
        {query !== null && <input autoFocus type="search" aria-label="Search gallery" placeholder="Name, day or folder" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} mb-2`} />}
        <div className="no-scrollbar flex gap-1 overflow-x-auto scroll-smooth px-1 pb-2">
          {tabs.map((t) => {
            const own = library.albums.some((a) => a.id === t.id);
            return (
              <button
                key={t.id} id={`tab-${t.id}`} type="button" aria-pressed={current.id === t.id}
                onClick={() => show(t.id)}
                onPointerDown={() => { if (own) albumHold.current = window.setTimeout(() => { setTab(t.id); setSheet('album'); }, 500); }}
                onPointerUp={() => clearTimeout(albumHold.current)}
                onPointerLeave={() => clearTimeout(albumHold.current)}
                onContextMenu={(e) => { if (own) { e.preventDefault(); setTab(t.id); setSheet('album'); } }}
                className={`min-h-[36px] shrink-0 select-none whitespace-nowrap rounded-full px-4 text-sm font-medium transition-transform active:scale-95 [-webkit-touch-callout:none] ${current.id === t.id ? 'bg-label text-canvas' : 'bg-surface text-label-2'}`}
              >{t.name}</button>
            );
          })}
          <button type="button" aria-label="New album" title="New album" onClick={() => setSheet('new')} className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-full bg-surface px-3 text-sm font-medium active:scale-95"><Plus className="h-4 w-4" />Album</button>
        </div>
      </header>
      <input ref={input} type="file" multiple accept="video/*,image/*" className="sr-only" tabIndex={-1} aria-label="Choose videos or photos" onChange={(e) => void add(e.target.files)} />

      {problems.map((p) => <Notice key={p} level="warning">{p}</Notice>)}
      {busy && <p role="status" className="px-4 py-2 text-sm text-label-2">Adding…</p>}
      {inTrash && <p className="px-4 pt-2 text-sm text-label-2">Items are removed for good after 30 days. Press and hold to restore.</p>}

      <div
        ref={gridRef}
        className="flex-1 touch-pan-y select-none pb-28"
        style={{ '--tile': TILES[zoom][0], '--tile-wide': TILES[zoom][1] } as React.CSSProperties}
        onPointerDown={down} onPointerMove={move} onPointerUp={(e) => up(e)} onPointerCancel={(e) => up(e, true)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {gallery.ready && shown.length === 0 && (
          <div className="flex min-h-[55dvh] flex-col items-center justify-center gap-4 p-8 text-center">
            <p className="text-xl font-semibold tracking-tight">{query ? 'No matches' : album ? 'This album is empty' : 'Nothing here yet'}</p>
            {!query && <Button variant="primary" disabled={busy} onClick={() => (album ? setSheet('add') : input.current?.click())}>{album ? 'Add to album' : 'Add from this device'}</Button>}
          </div>
        )}
        {album && shown.length > 0 && !selecting && (
          <div className="px-4 pt-2"><Button variant="quiet" icon={<Plus className="h-4 w-4" />} onClick={() => setSheet('add')}>Add to album</Button></div>
        )}
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label} className="gallery-day">
            <div className="flex min-h-[44px] items-center justify-between px-4 pt-2">
              <h2 className="text-[15px] font-semibold">{g.label}</h2>
              {selecting && <button type="button" onClick={() => setPicked((p) => [...new Set([...p, ...g.list.map((e) => e.id)])])} className="min-h-[44px] px-2 text-sm font-medium text-accent-text">Select day</button>}
            </div>
            <ul className="gallery-grid">
              {g.list.map((e) => {
                const on = picked.includes(e.id);
                return (
                  <li key={e.id} className="bg-surface">
                    <button
                      type="button" data-id={e.id}
                      aria-label={`${selecting ? 'Select' : 'Open'} ${e.name}`}
                      aria-pressed={selecting ? on : undefined}
                      onClick={(ev) => {
                        if (held.current) { held.current = false; return; }
                        if (selecting || ev.shiftKey || ev.ctrlKey || ev.metaKey) return toggle(e.id);
                        const r = ev.currentTarget.getBoundingClientRect();
                        setOpen({ id: e.id, origin: `${r.x + r.width / 2}px ${r.y + r.height / 2}px` });
                      }}
                      className="group relative block aspect-square w-full overflow-hidden [-webkit-touch-callout:none]"
                    >
                      <span className={`block h-full w-full overflow-hidden transition-transform duration-150 group-active:scale-95 ${on ? 'scale-[0.86] rounded-lg' : ''}`}><Thumb entry={e} /></span>
                      {selecting && <span className={`absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white ${on ? 'bg-accent text-white' : 'bg-black/30'}`}>{on && <Check className="h-4 w-4" />}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {selecting && (
        <div className="gallery-bar fixed inset-x-0 bottom-0 z-30 flex justify-center gap-4 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          {inTrash ? (
            <button type="button" onClick={() => { restore(picked); setPicked([]); }} className={action}><RotateCcw className="h-5 w-5" />Restore</button>
          ) : (
            <>
              <button type="button" onClick={() => void share(chosen)} className={action}><Share2 className="h-5 w-5" />Share</button>
              <button type="button" onClick={() => edit([...chosen])} className={action}><SlidersHorizontal className="h-5 w-5" />Edit</button>
              <button type="button" onClick={() => setSheet('file')} className={action}><FolderPlus className="h-5 w-5" />Album</button>
              {album && <button type="button" onClick={() => { update((l) => ({ ...l, albums: l.albums.map((a) => (a.id === album.id ? { ...a, items: a.items.filter((i) => !picked.includes(i)) } : a)) })); setPicked([]); }} className={action}><X className="h-5 w-5" />Remove</button>}
            </>
          )}
          <button type="button" onClick={() => remove(chosen)} className={action}><Trash2 className="h-5 w-5" />{inTrash ? 'Delete forever' : 'Delete'}</button>
        </div>
      )}

      {undo && !selecting && (
        <div role="status" className="sheet-in fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-sm items-center justify-between rounded-full bg-elevated py-1 pl-5 pr-2 text-sm shadow-lg">
          Moved to Recently deleted
          <button type="button" onClick={() => restore(undo)} className="min-h-[44px] px-4 font-semibold text-accent-text">Undo</button>
        </div>
      )}

      {dragging && <div className="pointer-events-none fixed inset-3 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-accent-text bg-canvas/90 text-base font-semibold">Drop to add to your gallery</div>}

      {open && <Viewer entries={shown} id={open.id} origin={open.origin} blobOf={blobOf} blocked={!!doomed} inTrash={inTrash} favorites={library.favorites}
        onShow={(id) => setOpen((o) => o && { ...o, id })} onClose={() => setOpen(null)} onEdit={(e) => edit([e])} onShare={(e) => void share([e])} onDelete={(e) => remove([e])}
        onRestore={(e) => { leave([e]); restore([e.id]); }}
        onFavorite={(e) => update((l) => ({ ...l, favorites: l.favorites.includes(e.id) ? l.favorites.filter((i) => i !== e.id) : [...l.favorites, e.id] }))} />}

      {sheet === 'new' && <Picker title="New album" askName entries={live} onCancel={() => setSheet(null)} onDone={create} />}
      {sheet === 'add' && album && <Picker title={`Add to ${album.name}`} entries={live.filter((e) => !album.items.includes(e.id))} onCancel={() => setSheet(null)} onDone={(ids) => { putIn(album.id, ids); setSheet(null); }} />}

      {(sheet === 'file' || (sheet === 'album' && album)) && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={() => setSheet(null)}>
          <div role="dialog" aria-modal="true" aria-label={sheet === 'file' ? 'Add to album' : 'Album'} onClick={(e) => e.stopPropagation()} className="sheet-in flex max-h-[70dvh] w-full max-w-sm flex-col gap-2 overflow-y-auto rounded-2xl bg-elevated p-4 text-label">
            {sheet === 'file' ? (
              <>
                <p className="font-semibold">Add to album</p>
                {library.albums.map((a) => <Button key={a.id} onClick={() => { putIn(a.id, picked); setPicked([]); setSheet(null); }}>{a.name}</Button>)}
                <form onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name')).trim(); if (name) { create(picked, name); setPicked([]); } }} className="flex gap-2">
                  <input name="name" aria-label="New album name" placeholder="New album name" maxLength={60} className={inputClass} />
                  <Button type="submit" variant="primary">Create</Button>
                </form>
              </>
            ) : album && (
              <>
                <input aria-label="Album name" maxLength={60} value={album.name} onChange={(e) => update((l) => ({ ...l, albums: l.albums.map((a) => (a.id === album.id ? { ...a, name: e.target.value } : a)) }))} className={inputClass} />
                <Button variant="primary" onClick={() => setSheet(null)}>Done</Button>
                <Button variant="quiet" onClick={() => { update((l) => ({ ...l, albums: l.albums.filter((a) => a.id !== album.id) })); setSheet(null); setTab('all'); }}>Delete album, keep the files</Button>
              </>
            )}
          </div>
        </div>
      )}

      {doomed && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={() => setDoomed(null)}>
          <div role="alertdialog" aria-modal="true" aria-label="Confirm delete" onClick={(e) => e.stopPropagation()} className="sheet-in w-full max-w-sm rounded-2xl bg-elevated p-4 text-label">
            <p className="text-base font-semibold">Delete {doomed.length === 1 ? 'this item' : `${doomed.length} items`} for good?</p>
            <p className="mt-1 text-sm text-label-2">This cannot be undone.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button onClick={() => setDoomed(null)}>Cancel</Button>
              <button type="button" autoFocus onClick={() => void erase(doomed)} className="min-h-[44px] rounded-md bg-red-600 px-4 text-sm font-semibold text-white active:scale-95">Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

type BlobOf = (key: string) => Promise<Blob | undefined>;

/** A picture that pinches and double-taps to zoom, and pans while zoomed. */
const Zoomable: React.FC<{ src: string; alt: string; active: boolean }> = ({ src, alt, active }) => {
  const [v, setV] = useState({ s: 1, x: 0, y: 0 });
  const points = useRef(new Map<number, { x: number; y: number }>());
  const last = useRef(0);
  useEffect(() => { if (!active) setV({ s: 1, x: 0, y: 0 }); }, [active]);
  const clamp = (s: number) => Math.min(5, Math.max(1, s));
  return (
    <img
      src={src} alt={alt} draggable={false}
      style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, touchAction: v.s > 1 ? 'none' : 'pan-x', transition: points.current.size ? 'none' : 'transform 200ms ease-out' }}
      className="max-h-full max-w-full object-contain"
      onDoubleClick={() => setV((z) => (z.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }))}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (v.s > 1 || points.current.size > 1) e.stopPropagation();
        last.current = 0;
      }}
      onPointerMove={(e) => {
        const before = points.current.get(e.pointerId);
        if (!before) return;
        const now = { x: e.clientX, y: e.clientY };
        points.current.set(e.pointerId, now);
        if (points.current.size === 2) {
          e.stopPropagation();
          const [a, b] = [...points.current.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (last.current) { const k = d / last.current; setV((z) => (clamp(z.s * k) === 1 ? { s: 1, x: 0, y: 0 } : { ...z, s: clamp(z.s * k) })); }
          last.current = d;
        } else if (v.s > 1) {
          e.stopPropagation();
          setV((z) => ({ ...z, x: z.x + now.x - before.x, y: z.y + now.y - before.y }));
        }
      }}
      onPointerUp={(e) => { points.current.delete(e.pointerId); last.current = 0; }}
      onPointerCancel={(e) => { points.current.delete(e.pointerId); last.current = 0; }}
    />
  );
};

const Slide: React.FC<{ entry: Entry; blobOf: BlobOf; near: boolean; active: boolean }> = ({ entry, blobOf, near, active }) => {
  const [url, setUrl] = useState('');
  const [part, setPart] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!near) return;
    let made = '';
    let alive = true;
    void blobOf(entry.keys[part]).then((b) => { if (b && alive) setUrl((made = URL.createObjectURL(b))); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); setUrl(''); };
  }, [entry.id, near, part]);
  useEffect(() => { if (!active) video.current?.pause(); }, [active]);
  // The thumbnail stands in until the file is read, so there is never a blank frame.
  if (!url) return entry.poster ? <img src={entry.poster} alt="" className="h-full w-full object-contain" /> : null;
  return entry.kind === 'image'
    ? <Zoomable src={url} alt={entry.name} active={active} />
    : <video ref={video} src={url} poster={entry.poster} autoPlay={part > 0} onEnded={() => setPart((p) => Math.min(p + 1, entry.keys.length - 1))} controls playsInline className="h-full w-full object-contain" />;
};

const size = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : b < 1e9 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e9).toFixed(2)} GB`);

const Viewer: React.FC<{ entries: Entry[]; id: string; origin: string; blocked: boolean; inTrash: boolean; favorites: string[]; blobOf: BlobOf; onShow: (id: string) => void; onClose: () => void; onEdit: (e: Entry) => void; onShare: (e: Entry) => void; onDelete: (e: Entry) => void; onRestore: (e: Entry) => void; onFavorite: (e: Entry) => void }> = ({ entries, id, origin, blocked, inTrash, favorites, blobOf, onShow, onClose, onEdit, onShare, onDelete, onRestore, onFavorite }) => {
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState(false);
  const [pull, setPull] = useState(0);
  const at = Math.max(0, entries.findIndex((e) => e.id === id));
  const entry = entries[at];
  const go = (by: number) => strip.current?.scrollBy({ left: by * strip.current.clientWidth, behavior: calm() ? 'auto' : 'smooth' });

  useEffect(() => { root.current?.focus(); }, []);
  // Keep the strip on the current item after a delete or a resize.
  useEffect(() => {
    const place = () => strip.current?.scrollTo({ left: at * strip.current.clientWidth });
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [entries.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (blocked) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, blocked]);

  // Swipe down to close (follows the finger), swipe up for details.
  const drag = useRef<{ id: number; y: number; last: number; t: number; v: number } | null>(null);
  const drop = (cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    setPull(0);
    if (!d || cancelled) return;
    const projected = d.last - d.y + d.v * 200;
    if (projected > 160) onClose();
    else if (projected < -100) setDetails(true);
  };

  if (!entry) return null;
  const liked = favorites.includes(entry.id);

  return (
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={entry.name} data-force-dark="true" style={{ transformOrigin: origin, backgroundColor: `rgb(0 0 0 / ${Math.max(0.3, 1 - pull / 500)})` }} className="viewer-in fixed inset-0 z-40 flex flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-white outline-none">
      <div className="flex items-center gap-1 p-2">
        <button type="button" aria-label="Close" onClick={onClose} className={tap}><ChevronLeft className="h-6 w-6" /></button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{day(entry.at)}</p>
          <p className="text-xs tabular-nums text-white/60">{new Date(entry.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · {at + 1} of {entries.length}</p>
        </div>
        <button type="button" aria-label="Details" aria-expanded={details} onClick={() => setDetails(!details)} className={tap}><Info className="h-5 w-5" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={strip}
          onScroll={(e) => { const i = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth); if (entries[i] && entries[i].id !== id) onShow(entries[i].id); }}
          onPointerDown={(e) => { drag.current = e.pointerType === 'touch' && !drag.current ? { id: e.pointerId, y: e.clientY, last: e.clientY, t: e.timeStamp, v: 0 } : null; }}
          onPointerMove={(e) => { const d = drag.current; if (!d || d.id !== e.pointerId) return; d.v = (e.clientY - d.last) / Math.max(1, e.timeStamp - d.t); d.last = e.clientY; d.t = e.timeStamp; setPull(Math.max(0, e.clientY - d.y)); }}
          onPointerUp={() => drop(false)}
          onPointerCancel={() => drop(true)}
          style={{ transform: pull ? `translateY(${pull}px) scale(${Math.max(0.75, 1 - pull / 1200)})` : undefined, transition: pull ? 'none' : 'transform 200ms ease-out' }}
          className="no-scrollbar flex h-full touch-pan-x snap-x snap-mandatory overflow-x-auto overflow-y-hidden"
        >
          {entries.map((e, i) => <div key={e.id} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center overflow-hidden">{Math.abs(i - at) < 3 && <Slide entry={e} blobOf={blobOf} near={Math.abs(i - at) < 2} active={i === at} />}</div>)}
        </div>
        {at > 0 && <button type="button" aria-label="Previous" onClick={() => go(-1)} className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 [@media(pointer:fine)]:flex"><ChevronLeft className="h-6 w-6" /></button>}
        {at < entries.length - 1 && <button type="button" aria-label="Next" onClick={() => go(1)} className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 [@media(pointer:fine)]:flex"><ChevronRight className="h-6 w-6" /></button>}
      </div>
      {details && (
        <dl onClick={() => setDetails(false)} className="sheet-in mx-auto grid w-full max-w-md grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-4 pt-3 text-sm">
          <dt className="text-white/60">Name</dt><dd className="break-all">{entry.name}</dd>
          <dt className="text-white/60">Size</dt><dd>{size(entry.bytes)}{entry.width ? `, ${entry.width} × ${entry.height}` : ''}</dd>
          {entry.kind === 'video' && <><dt className="text-white/60">Length</dt><dd>{clock(entry.seconds)}</dd></>}
        </dl>
      )}
      <div className="flex justify-center gap-4 p-2">
        {inTrash ? (
          <button type="button" onClick={() => onRestore(entry)} className={action}><RotateCcw className="h-5 w-5" />Restore</button>
        ) : (
          <>
            <button type="button" aria-pressed={liked} onClick={() => onFavorite(entry)} className={action}><Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />Favorite</button>
            <button type="button" onClick={() => onShare(entry)} className={action}><Share2 className="h-5 w-5" />Share</button>
            <button type="button" onClick={() => onEdit(entry)} className={action}><SlidersHorizontal className="h-5 w-5" />Edit</button>
          </>
        )}
        <button type="button" onClick={() => onDelete(entry)} className={action}><Trash2 className="h-5 w-5" />Delete</button>
      </div>
    </div>
  );
};
