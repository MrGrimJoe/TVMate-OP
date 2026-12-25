import { Eye, EyeOff, Lock, SlidersHorizontal, Unlock, X } from 'lucide-react';
import React, { useEffect } from 'react';
import type { GroupSummary } from '../../media/channels';

export interface Chip {
  key: string;
  label: string;
}

interface Props {
  chips: Chip[];
  active: string;
  onChange: (key: string) => void;
  /** Group management (hide / lock) is offered only when there is more than one group. */
  onManage?: () => void;
}

/** One strip: the groups that exist, and the way to manage them. Searching lives in the header's search. */
export const GroupBar: React.FC<Props> = ({ chips, active, onChange, onManage }) => (
  <div className="sticky top-[var(--chrome-top)] z-20 flex items-center gap-1 bg-canvas/95 px-2 py-1.5 backdrop-blur-md transition-[top] duration-300 lg:top-0">
    <div
      role="tablist"
      aria-label="Channel groups"
      className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)]"
    >
      {chips.map((c) => (
        <button
          key={c.key}
          role="tab"
          type="button"
          aria-selected={active === c.key}
          onClick={() => onChange(c.key)}
          className={`h-10 shrink-0 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors ${
            active === c.key ? 'bg-hover text-label' : 'text-label-2 hover:text-label'
          }`}
        >
          {c.label}
        </button>
      ))}
    </div>
    {onManage && (
      <button
        type="button"
        onClick={onManage}
        aria-label="Manage groups"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-label-2 hover:bg-white/5 hover:text-label"
      >
        <SlidersHorizontal className="h-4 w-4" />
      </button>
    )}
  </div>
);

export const ManageGroups: React.FC<{
  groups: GroupSummary[];
  hidden: Set<string>;
  locked: Set<string>;
  canLock: boolean;
  onToggleHidden: (name: string) => void;
  onToggleLocked: (name: string) => void;
  onClose: () => void;
}> = ({ groups, hidden, locked, canLock, onToggleHidden, onToggleLocked, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manage groups"
      className="fixed inset-0 z-40 flex items-end bg-black/70 lg:items-center lg:justify-center lg:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80dvh] w-full flex-col rounded-t-2xl border-t border-white/10 bg-surface lg:max-w-md lg:rounded-xl lg:border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="text-sm font-semibold text-label">Groups</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-lg text-label-2 hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="px-4 pb-2 text-xs text-label-2">Hidden groups are removed from your channel list.</p>
        <ul className="overflow-y-auto px-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {groups.map((g) => (
            <li key={g.name} className="flex items-center gap-1 border-b border-white/[0.06] last:border-0">
              <span className={`min-w-0 flex-1 truncate px-2 py-3 text-sm ${hidden.has(g.name) ? 'text-label-3 line-through' : 'text-label'}`}>
                {g.name} <span className="text-label-3">· {g.count}</span>
              </span>
              {canLock && (
                <button
                  type="button"
                  onClick={() => onToggleLocked(g.name)}
                  aria-label={`${locked.has(g.name) ? 'Unlock' : 'Lock'} ${g.name}`}
                  aria-pressed={locked.has(g.name)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
                >
                  {locked.has(g.name) ? <Lock className="h-4 w-4 text-accent-text" /> : <Unlock className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleHidden(g.name)}
                aria-label={`${hidden.has(g.name) ? 'Show' : 'Hide'} ${g.name}`}
                aria-pressed={hidden.has(g.name)}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
              >
                {hidden.has(g.name) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
