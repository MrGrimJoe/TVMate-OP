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
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { AppSection } from '../../types/media';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

interface NavItem {
  id: AppSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'live', label: 'Live TV', icon: Tv },
  { id: 'vod', label: 'Movies', icon: Film },
  { id: 'series', label: 'Series', icon: Layers },
  { id: 'cameras', label: 'Cameras', icon: Camera },
  { id: 'recordings', label: 'Recordings', icon: CircleDot },
  { id: 'favorites', label: 'Favorites', icon: Heart },
  { id: 'sources', label: 'Sources', icon: FolderCog },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_PRIMARY_TABS: NavItem[] = NAV_ITEMS.slice(0, 4);

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    section,
    setSection,
    sources,
    profiles,
    settings,
    updateSettings,
    setSearchOpen,
  } = useApp();
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const enabledSources = sources.filter((s) => s.enabled);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-label">
      {/* Top Application Bar — MYTVOnline+ restrained header */}
      <header className="sticky top-0 z-30 box-content flex h-14 items-center pt-[env(safe-area-inset-top)] justify-between gap-4 border-b border-white/[0.07] bg-canvas/95 px-4 backdrop-blur-md lg:px-6">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-surface">
              <span className="h-0 w-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-accent-text ml-0.5" />
            </span>
            <span className="font-[var(--font-display)] text-base font-bold tracking-tight text-label">
              TVmate OP
            </span>
          </button>

          {/* Source & Profile Switcher */}
          <div className="hidden sm:flex items-center gap-2 border-l border-white/[0.07] pl-4">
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
        </div>

        {/* Right Controls: Search + Universal Open Link + PWA Install */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-surface px-3 text-xs font-medium text-label-2 transition-colors hover:border-white/20 hover:text-label whitespace-nowrap shrink-0"
            aria-label="Search library"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden md:inline font-[var(--font-mono)] text-[11px] text-label-3">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setSection('add')}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-elevated px-3 text-xs font-medium text-label transition-colors hover:bg-hover whitespace-nowrap shrink-0"
          >
            <Link2 className="h-3.5 w-3.5 text-accent-text" />
            <span>Add link</span>
          </button>

          <div className="hidden md:block">
            <PWAInstallButton variant="compact" />
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop / TV Navigation Rail — Compact, unobtrusive */}
        <aside
          aria-label="Primary navigation"
          className="hidden lg:flex w-52 shrink-0 flex-col justify-between border-r border-white/[0.07] bg-inset p-3"
        >
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id || (item.id === 'cameras' && section === 'camera-setup');
              return (
                <button
                  key={item.id}
                  type="button"
                  data-nav-focusable="true"
                  onClick={() => setSection(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-hover text-label border border-white/10'
                      : 'text-label-2 hover:bg-white/[0.04] hover:text-label border border-transparent'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-accent-text' : 'text-label-3'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Compact Source Summary Footer */}
          <div className="border-t border-white/[0.07] pt-3 px-2">
            <p className="text-[11px] font-medium text-label-3">Active Sources</p>
            <p className="mt-0.5 text-xs text-label-2 tabular-nums">
              {enabledSources.length} enabled
            </p>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-6">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar — MYTVOnline+ inspired */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 box-content grid h-16 grid-cols-5 pb-[env(safe-area-inset-bottom)] border-t border-white/[0.08] bg-inset/95 backdrop-blur-md lg:hidden"
      >
        {MOBILE_PRIMARY_TABS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileMoreOpen(false);
              }}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? 'text-accent-text' : 'text-label-2'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileMoreOpen((prev) => !prev)}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
            ['cameras', 'camera-setup', 'recordings', 'add', 'favorites', 'sources', 'settings'].includes(section) || mobileMoreOpen
              ? 'text-accent-text'
              : 'text-label-2'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Secondary Sheet */}
      {mobileMoreOpen && (
        <div
          role="dialog" aria-modal="true" aria-label="More sections"
      className="fixed inset-0 z-40 flex items-end bg-black/70 lg:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-white/10 bg-surface p-4 pb-[calc(2rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-label">Navigation & Sources</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4">
              <label className="mb-1 block text-xs text-label-2">Source Filter</label>
              <select
                value={settings.activeSourceFilterId}
                onChange={(e) => void updateSettings({ activeSourceFilterId: e.target.value })}
                className="h-11 w-full rounded-lg border border-white/10 bg-elevated px-3 text-sm text-label"
              >
                <option value="all">All Sources ({enabledSources.length})</option>
                {enabledSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.slice(4).map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`flex min-h-[48px] items-center gap-3 rounded-lg border px-3.5 text-sm font-medium ${
                      active
                        ? 'border-accent-text/50 bg-hover text-white'
                        : 'border-white/[0.07] bg-elevated text-label-2'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex justify-end">
              <PWAInstallButton variant="compact" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
