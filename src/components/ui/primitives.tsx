import { AlertTriangle, Check, Info, X } from 'lucide-react';
import React from 'react';

/** Shared building blocks for the link, camera and recording screens, so they all look and behave alike. */

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-label">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-label-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, description, children, className = '' }: { title?: string; description?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-white/[0.07] bg-surface ${className}`}>
      {(title || description) && (
        <header className="border-b border-white/[0.06] px-4 py-3">
          {title && <h2 className="text-sm font-medium text-label">{title}</h2>}
          {description && <p className="mt-0.5 text-xs leading-relaxed text-label-2">{description}</p>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-pressed disabled:bg-white/10 disabled:text-label-3',
  secondary: 'border border-white/10 bg-elevated text-label hover:bg-hover disabled:text-label-3',
  quiet: 'text-label-2 hover:bg-white/5 hover:text-label disabled:text-label-3',
  danger: 'border border-white/10 bg-elevated text-red-300 hover:bg-hover disabled:text-label-3',
};

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; icon?: React.ReactNode }
>(({ variant = 'secondary', icon, className = '', children, type = 'button', ...rest }, ref) => (
  <button
    ref={ref}
    type={type}
    className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${BUTTON_STYLES[variant]} ${className}`}
    {...rest}
  >
    {icon}
    {children}
  </button>
));
Button.displayName = 'Button';

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: React.ReactNode; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-label">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs leading-relaxed text-label-2">{hint}</p>}
    </div>
  );
}

export const inputClass =
  'h-10 w-full rounded-md border border-white/10 bg-canvas px-3 text-sm text-label placeholder:text-label-3 focus:border-accent-text focus:outline-none disabled:opacity-60';

export function Notice({ level = 'info', title, children }: { level?: 'info' | 'warning' | 'error' | 'success'; title?: string; children?: React.ReactNode }) {
  const Icon = level === 'error' ? X : level === 'warning' ? AlertTriangle : level === 'success' ? Check : Info;
  const tone =
    level === 'error' ? 'text-red-300' : level === 'warning' ? 'text-amber-300' : level === 'success' ? 'text-emerald-300' : 'text-accent-text';
  return (
    <div role={level === 'error' ? 'alert' : 'status'} className="flex gap-3 rounded-md border border-white/[0.07] bg-canvas p-3">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone}`} aria-hidden="true" />
      <div className="min-w-0 text-sm leading-relaxed text-label-2">
        {title && <p className="font-medium text-label">{title}</p>}
        {children}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: Array<{ id: T; label: string; count?: number }>; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-white/[0.07]">
      {items.map((it) => {
        const active = it.id === value;
        return (
          <button
            key={it.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(it.id)}
            className={`-mb-px flex min-h-[44px] shrink-0 items-center gap-2 border-b-2 px-3.5 text-sm font-medium transition-colors ${
              active ? 'border-accent-text text-label' : 'border-transparent text-label-2 hover:text-label'
            }`}
          >
            {it.label}
            {it.count !== undefined && it.count > 0 && <span className="rounded bg-white/[0.07] px-1.5 text-xs tabular-nums text-label-2">{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** A label/value pair list for facts about one thing. */
export function Facts({ rows }: { rows: Array<{ label: string; value: React.ReactNode }> }) {
  return (
    <dl className="divide-y divide-white/[0.06]">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[8.5rem_1fr] gap-3 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[10rem_1fr]">
          <dt className="text-sm text-label-2">{r.label}</dt>
          <dd className="min-w-0 break-words text-sm text-label">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StateDot({ tone }: { tone: 'good' | 'warn' | 'bad' | 'idle' | 'active' }) {
  const color = { good: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-red-400', idle: 'bg-white/30', active: 'bg-accent-text' }[tone];
  return <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${color}`} />;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatClock(ts: number): string {
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatClockSeconds(ts: number): string {
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
