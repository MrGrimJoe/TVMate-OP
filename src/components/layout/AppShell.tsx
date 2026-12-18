import {
  Camera,
  ChevronDown,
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
    setUniversalLinkOpen,
  } = useApp();
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const enabledSources = sources.filter((s) => s.enabled);

  return (
    <div className="flex min-h-screen flex-col bg-[#0b0d10] text-[#f3f5f8]">
      {/* Top Application Bar — MYTVOnline+ restrained header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#0b0d10]/95 px-4 backdrop-blur-md lg:px-6">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-[#12151b]">
              <span className="h-0 w-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-[#3b82f6] ml-0.5" />
            </span>
            <span className="font-[var(--font-display)] text-base font-bold tracking-tight text-[#f3f5f8]">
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
                className="h-8 appearance-none rounded-md border border-white/10 bg-[#12151b] pl-2.5 pr-7 text-xs font-medium text-[#f3f5f8] transition-colors hover:border-white/20 focus:border-[#3b82f6]"
              >
                <option value="all">All Sources ({enabledSources.length})</option>
                {enabledSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-[#9aa3b2]" />
            </div>

            {profiles.length > 1 && (
              <div className="relative">
                <select
                  aria-label="Active profile"
                  value={settings.activeProfileId}
                  onChange={(e) => void updateSettings({ activeProfileId: e.target.value })}
                  className="h-8 appearance-none rounded-md border border-white/10 bg-[#12151b] pl-2.5 pr-7 text-xs font-medium text-[#9aa3b2] transition-colors hover:border-white/20 focus:border-[#3b82f6]"
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-2 h-4 w-4 text-[#9aa3b2]" />
              </div>
            )}
          </div>
        </div>

        {/* Right Controls: Search + Universal Open Link + PWA Install */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-[#12151b] px-3 text-xs font-medium text-[#9aa3b2] transition-colors hover:border-white/20 hover:text-[#f3f5f8] whitespace-nowrap shrink-0"
            aria-label="Search library"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden md:inline font-[var(--font-mono)] text-[10px] text-[#657083]">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setUniversalLinkOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-[#181c24] px-3 text-xs font-medium text-[#f3f5f8] transition-colors hover:bg-[#1f242f] whitespace-nowrap shrink-0"
          >
            <Link2 className="h-3.5 w-3.5 text-[#3b82f6]" />
            <span>Open Link</span>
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
          className="hidden lg:flex w-52 shrink-0 flex-col justify-between border-r border-white/[0.07] bg-[#0e1015] p-3"
        >
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-nav-focusable="true"
                  onClick={() => setSection(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1a202c] text-[#f3f5f8] border border-white/10'
                      : 'text-[#9aa3b2] hover:bg-white/[0.04] hover:text-[#f3f5f8] border border-transparent'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#3b82f6]' : 'text-[#657083]'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Compact Source Summary Footer */}
          <div className="border-t border-white/[0.07] pt-3 px-2">
            <p className="text-[11px] font-medium text-[#657083]">Active Sources</p>
            <p className="mt-0.5 text-xs text-[#9aa3b2] tabular-nums">
              {enabledSources.length} enabled
            </p>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 pb-20 lg:pb-6">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar — MYTVOnline+ inspired */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 grid h-16 grid-cols-5 border-t border-white/[0.08] bg-[#0e1015]/95 backdrop-blur-md lg:hidden"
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
                active ? 'text-[#3b82f6]' : 'text-[#9aa3b2]'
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
            ['cameras', 'favorites', 'sources', 'settings'].includes(section) || mobileMoreOpen
              ? 'text-[#3b82f6]'
              : 'text-[#9aa3b2]'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Secondary Sheet */}
      {mobileMoreOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/70 lg:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-white/10 bg-[#12151b] p-4 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-[#f3f5f8]">Navigation & Sources</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/5"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4">
              <label className="mb-1 block text-xs text-[#9aa3b2]">Source Filter</label>
              <select
                value={settings.activeSourceFilterId}
                onChange={(e) => void updateSettings({ activeSourceFilterId: e.target.value })}
                className="h-11 w-full rounded-lg border border-white/10 bg-[#181c24] px-3 text-sm text-[#f3f5f8]"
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
                        ? 'border-[#3b82f6]/50 bg-[#1a202c] text-white'
                        : 'border-white/[0.07] bg-[#181c24] text-[#9aa3b2]'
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
