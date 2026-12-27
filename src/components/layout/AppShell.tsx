import {
  Camera,
  ChevronDown,
  CircleDot,
  Film,
  FolderCog,
  Heart,
  Home,
  Layers,
  Link2,
  Menu,
  Search,
  Settings,
  Tv,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { planNavigation } from '../../media/capabilities';
import { useRecording } from '../../recording/RecordingContext';
import type { AppSection } from '../../types/media';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

interface NavMeta {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_META: Record<AppSection, NavMeta> = {
  home: { label: 'Home', icon: Home },
  live: { label: 'Live TV', icon: Tv },
  guide: { label: 'TV Guide', icon: Tv },
  vod: { label: 'Movies', icon: Film },
  series: { label: 'Series', icon: Layers },
  cameras: { label: 'Cameras', icon: Camera },
  recordings: { label: 'Recordings', icon: CircleDot },
  favorites: { label: 'Favorites', icon: Heart },
  sources: { label: 'Sources', icon: FolderCog },
  settings: { label: 'Settings', icon: Settings },
  add: { label: 'Add link', icon: Link2 },
  'camera-setup': { label: 'Camera setup', icon: Camera },
};

/** Camera setup is part of Cameras, so Cameras stays highlighted while it is open. */
const isActive = (id: AppSection, section: AppSection) =>
  id === section || (id === 'cameras' && section === 'camera-setup');

/** On phones the header tucks away while you scroll down a long list and returns when you scroll up. */
function useAutoHideHeader(enabled: boolean): boolean {
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);

  useEffect(() => {
    const root = document.documentElement;
    if (!enabled || !window.matchMedia('(max-width: 1023px)').matches) {
      setHidden(false);
      return;
    }
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY.current;
      if (y < 64) setHidden(false);
      else if (delta > 8) setHidden(true);
      else if (delta < -8) setHidden(false);
      lastY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [enabled]);

  // Sticky bars below the header sit directly under it, wherever it is.
  useEffect(() => {
    const apply = () => {
      const header = document.querySelector<HTMLElement>('[data-chrome="header"]');
      const height = header ? header.offsetHeight : 0;
      document.documentElement.style.setProperty('--chrome-top', hidden ? '0px' : `${height}px`);
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [hidden]);

  return hidden;
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    section,
    setSection,
    capabilities,
    sources,
    profiles,
    settings,
    updateSettings,
    setSearchOpen,
    isSyncing,
  } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const { sessions } = useRecording();
  const navPlan = useMemo(
    () => planNavigation(capabilities, { recordings: sessions.length }),
    [capabilities, sessions.length]
  );

  const enabledSources = sources.filter((s) => s.enabled);
  const { primary, secondary, showNavigation, landing } = navPlan;

  // Phone tab bar: up to four content tabs, then a menu for everything else.
  const tabs = primary.slice(0, 4);
  const overflow = [...primary.slice(4), ...secondary];
  const headerHidden = useAutoHideHeader(!menuOpen);
  // The welcome screen has its own link box and nothing to search.
  const welcome = section === 'home' && sources.length === 0 && capabilities.cameras === 0 && sessions.length === 0;

  // A modal sheet must close on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  useEffect(() => {
    document.documentElement.dataset.appearance = settings.appearance;
  }, [settings.appearance]);

  const go = (id: AppSection) => {
    setSection(id);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  const title = NAV_META[section]?.label ?? 'TVmate OP';
  const multipleSources = enabledSources.length >= 2;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-label">
      {/* Sync is ambient: a hairline at the very top, nothing else, and only while it is happening. */}
      <div data-chrome="sync" data-active={isSyncing} aria-hidden="true" />
      <p role="status" className="sr-only">
        {isSyncing ? 'Syncing sources in the background' : ''}
      </p>

      <header
        data-chrome="header"
        data-hidden={headerHidden}
        className="sticky top-0 z-30 box-content flex h-12 items-center justify-between gap-3 border-b border-white/[0.07] bg-canvas/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md transition-transform duration-300 data-[hidden=true]:-translate-y-full sm:h-14 sm:px-4 lg:px-6"
      >
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => go(landing)}
            aria-label="TVmate OP home"
            className="flex shrink-0 items-center gap-2.5 text-left whitespace-nowrap"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-surface">
              <span className="ml-0.5 h-0 w-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-accent-text" />
            </span>
            <span className="hidden font-[var(--font-display)] text-base font-bold tracking-tight text-label sm:inline">
              TVmate OP
            </span>
          </button>

          {/* On a phone the header says where you are instead of repeating the brand. */}
          <h1 className="truncate text-base font-semibold text-label sm:hidden">{title}</h1>

          {/* Only worth a control when there is something to choose between. */}
          {(multipleSources || profiles.length > 1) && (
            <div className="hidden items-center gap-2 border-l border-white/[0.07] pl-4 md:flex">
              {multipleSources && (
                <div className="relative">
                  <select
                    aria-label="Filter active source"
                    value={settings.activeSourceFilterId}
                    onChange={(e) => void updateSettings({ activeSourceFilterId: e.target.value })}
                    className="h-8 appearance-none rounded-md border border-white/10 bg-surface pl-2.5 pr-7 text-xs font-medium text-label transition-colors hover:border-white/20 focus:border-accent-text"
                  >
                    <option value="all">All Sources ({enabledSources.length})</option>
                    {enabledSources.map((src) => (
                      <option key={src.id} value={src.id}>
                        {src.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-label-2" />
                </div>
              )}
              {profiles.length > 1 && (
                <div className="relative">
                  <select
                    aria-label="Active profile"
                    value={settings.activeProfileId}
                    onChange={(e) => void updateSettings({ activeProfileId: e.target.value })}
                    className="h-8 appearance-none rounded-md border border-white/10 bg-surface pl-2.5 pr-7 text-xs font-medium text-label-2 transition-colors hover:border-white/20 focus:border-accent-text"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-label-2" />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {!welcome && (
            <>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search library"
            className="inline-flex h-9 items-center gap-2 rounded-md px-2.5 text-xs font-medium text-label-2 transition-colors hover:text-label sm:border sm:border-white/10 sm:bg-surface sm:px-3 sm:hover:border-white/20"
          >
            <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden font-[var(--font-mono)] text-[11px] text-label-3 md:inline">Ctrl K</kbd>
          </button>

          <button
            type="button"
            onClick={() => go('add')}
            aria-label="Add a link"
            className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-label transition-colors hover:bg-hover sm:border sm:border-white/10 sm:bg-elevated sm:px-3"
          >
            <Link2 className="h-4 w-4 text-accent-text sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">Add link</span>
          </button>
            </>
          )}

          {/* With a single kind of content there is no sidebar or tab bar, so the utilities live here. */}
          {!showNavigation && (
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Menu"
              aria-expanded={menuOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-label-2 transition-colors hover:bg-hover hover:text-label"
            >
              <Menu className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {showNavigation && (
          <aside
            data-chrome="rail"
            aria-label="Primary navigation"
            className="hidden w-52 shrink-0 flex-col self-start overflow-y-auto border-r border-white/[0.07] bg-inset p-3 lg:sticky lg:top-[var(--chrome-top)] lg:flex lg:h-[calc(100dvh-var(--chrome-top))]"
          >
            <div data-chrome="rail-panel" className="flex h-full flex-col">
              <nav className="space-y-1">
                {primary.map((id) => (
                  <RailItem key={id} id={id} active={isActive(id, section)} onSelect={go} />
                ))}
              </nav>
              <nav className="mt-auto space-y-1 border-t border-white/[0.07] pt-3">
                {secondary.map((id) => (
                  <RailItem key={id} id={id} active={isActive(id, section)} onSelect={go} subtle />
                ))}
              </nav>
            </div>
          </aside>
        )}

        <main
          className={`min-w-0 flex-1 lg:pb-6 ${
            showNavigation ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]'
          }`}
        >
          {children}
        </main>
      </div>

      {showNavigation && (
        <nav
          aria-label="Mobile navigation"
          data-chrome="tabbar"
          className="fixed bottom-0 left-0 right-0 z-30 box-content flex h-16 border-t border-white/[0.08] bg-inset/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        >
          {tabs.map((id) => {
            const { label, icon: Icon } = NAV_META[id];
            const active = isActive(id, section);
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => go(id)}
                className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  active ? 'text-accent-text' : 'text-label-2'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
              menuOpen || overflow.some((id) => isActive(id, section)) || section === 'add' ? 'text-accent-text' : 'text-label-2'
            }`}
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </nav>
      )}

      {menuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="More sections"
          className="fixed inset-0 z-40 flex items-end bg-black/70 lg:items-start lg:justify-end lg:p-4 lg:pt-16"
          onClick={() => setMenuOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-white/10 bg-surface p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:w-80 lg:rounded-xl lg:border lg:pb-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-label">Menu</span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(showNavigation ? overflow : [...primary, ...secondary]).map((id) => {
                const { label, icon: Icon } = NAV_META[id];
                const active = isActive(id, section);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go(id)}
                    className={`flex min-h-[48px] items-center gap-3 rounded-lg border px-3.5 text-sm font-medium ${
                      active ? 'border-accent-text/50 bg-hover text-white' : 'border-white/[0.07] bg-elevated text-label-2'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {multipleSources && (
              <div className="mt-4">
                <label htmlFor="menu-source" className="mb-1 block text-xs text-label-2">
                  Show content from
                </label>
                <select
                  id="menu-source"
                  value={settings.activeSourceFilterId}
                  onChange={(e) => void updateSettings({ activeSourceFilterId: e.target.value })}
                  className="h-11 w-full rounded-lg border border-white/10 bg-elevated px-3 text-sm text-label"
                >
                  <option value="all">All sources ({enabledSources.length})</option>
                  {enabledSources.map((src) => (
                    <option key={src.id} value={src.id}>
                      {src.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {profiles.length > 1 && (
              <div className="mt-3">
                <label htmlFor="menu-profile" className="mb-1 block text-xs text-label-2">
                  Profile
                </label>
                <select
                  id="menu-profile"
                  value={settings.activeProfileId}
                  onChange={(e) => void updateSettings({ activeProfileId: e.target.value })}
                  className="h-11 w-full rounded-lg border border-white/10 bg-elevated px-3 text-sm text-label"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mt-4 flex justify-end">
              <PWAInstallButton variant="compact" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const RailItem: React.FC<{ id: AppSection; active: boolean; onSelect: (id: AppSection) => void; subtle?: boolean }> = ({
  id,
  active,
  onSelect,
  subtle,
}) => {
  const { label, icon: Icon } = NAV_META[id];
  return (
    <button
      type="button"
      data-nav-focusable="true"
      aria-current={active ? 'page' : undefined}
      onClick={() => onSelect(id)}
      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
        active
          ? 'border-white/10 bg-hover text-label'
          : `border-transparent hover:bg-white/[0.04] hover:text-label ${subtle ? 'text-label-3' : 'text-label-2'}`
      }`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-accent-text' : 'text-label-3'}`} />
      <span>{label}</span>
    </button>
  );
};
