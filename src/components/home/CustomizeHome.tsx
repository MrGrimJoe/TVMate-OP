import { ArrowDown, ArrowUp, X } from 'lucide-react';
import React, { useEffect } from 'react';
import { moveWidget, WIDGET_LABELS, type HomeLayout, type HomeWidgetId, type ResolvedWidget } from '../../media/homeLayout';

/** Lists only the widgets that currently have content. Nothing here is a setting for something that is not there. */
export const CustomizeHome: React.FC<{
  widgets: ResolvedWidget[];
  onChange: (layout: HomeLayout | undefined) => void;
  onClose: () => void;
}> = ({ widgets, onChange, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ids = widgets.map((w) => w.id);
  const commit = (order: HomeWidgetId[], hidden: Set<string>) => onChange({ order, hidden: Array.from(hidden) });
  const hiddenSet = new Set(widgets.filter((w) => w.hidden).map((w) => w.id as string));

  const toggle = (id: HomeWidgetId) => {
    const next = new Set(hiddenSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    commit(ids, next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Customize Home"
      className="fixed inset-0 z-40 flex items-end bg-black/70 lg:items-center lg:justify-center lg:p-4"
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-2xl border-t border-white/10 bg-surface p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:max-w-md lg:rounded-xl lg:border lg:pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-label">Customize Home</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-lg text-label-2 hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-2 mt-1 text-xs text-label-2">Choose what Home shows. Sections appear here once your sources have something for them.</p>

        <ul>
          {widgets.map((w, i) => (
            <li key={w.id} className="flex items-center gap-1 border-b border-white/[0.06] last:border-0">
              <label className="flex min-h-[52px] min-w-0 flex-1 cursor-pointer items-center gap-3 px-2">
                <input
                  type="checkbox"
                  checked={!w.hidden}
                  onChange={() => toggle(w.id)}
                  className="h-5 w-5 shrink-0 accent-accent-text"
                />
                <span className={`truncate text-sm ${w.hidden ? 'text-label-3' : 'text-label'}`}>{WIDGET_LABELS[w.id]}</span>
              </label>
              <button
                type="button"
                disabled={i === 0}
                onClick={() => commit(moveWidget(ids, w.id, -1), hiddenSet)}
                aria-label={`Move ${WIDGET_LABELS[w.id]} up`}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-label-2 hover:bg-white/5 disabled:opacity-30"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={i === widgets.length - 1}
                onClick={() => commit(moveWidget(ids, w.id, 1), hiddenSet)}
                aria-label={`Move ${WIDGET_LABELS[w.id]} down`}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-label-2 hover:bg-white/5 disabled:opacity-30"
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex justify-end">
          <button type="button" onClick={() => onChange(undefined)} className="h-10 rounded-lg px-3 text-sm text-label-2 hover:bg-white/5 hover:text-label">
            Reset to default
          </button>
        </div>
      </div>
    </div>
  );
};
