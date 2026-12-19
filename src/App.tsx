import React, { lazy, Suspense } from 'react';
import { HomeView } from './components/home/HomeView';
import { AppShell } from './components/layout/AppShell';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { AppProvider, useApp } from './context/AppContext';
import { ProviderProvider, useProvider } from './provider/ProviderContext';

// Everything except the home screen loads on demand so first paint only pays for what it shows.
const named = <T extends Record<string, React.ComponentType<any>>, K extends keyof T>(
  load: () => Promise<T>,
  key: K
) => lazy(() => load().then((m) => ({ default: m[key] as React.ComponentType<any> })));

const LiveTvView = named(() => import('./components/live/LiveTvView'), 'LiveTvView');
const VodView = named(() => import('./components/vod/VodView'), 'VodView');
const VodDetailModal = named(() => import('./components/vod/VodView'), 'VodDetailModal');
const SeriesView = named(() => import('./components/series/SeriesView'), 'SeriesView');
const SeriesDetailModal = named(() => import('./components/series/SeriesView'), 'SeriesDetailModal');
const CamerasView = named(() => import('./components/cameras/CamerasView'), 'CamerasView');
const FavoritesView = named(() => import('./components/favorites/FavoritesView'), 'FavoritesView');
const SourceManagerView = named(() => import('./components/sources/SourceManagerView'), 'SourceManagerView');
const SettingsView = named(() => import('./components/settings/SettingsView'), 'SettingsView');
const GlobalSearchModal = named(() => import('./components/search/GlobalSearchModal'), 'GlobalSearchModal');
const UniversalLinkModal = named(() => import('./components/sources/UniversalLinkModal'), 'UniversalLinkModal');
const PlayerOverlay = named(() => import('./components/player/PlayerOverlay'), 'PlayerOverlay');
const InvitationSheet = named(() => import('./components/provider/InvitationSheet'), 'InvitationSheet');

const ViewFallback: React.FC = () => <div className="p-6 text-sm text-label-3" role="status">Loading…</div>;

const InvitationHost: React.FC = () => {
  const { invitation } = useProvider();
  if (!invitation) return null;
  return (
    <Suspense fallback={null}>
      <InvitationSheet />
    </Suspense>
  );
};

const MainRouter: React.FC = () => {
  const {
    ready,
    section,
    setSection,
    selectedVod,
    setSelectedVod,
    selectedSeries,
    setSelectedSeries,
    searchOpen,
    setSearchOpen,
    universalLinkOpen,
    setUniversalLinkOpen,
    activePlayback,
  } = useApp();

  React.useEffect(() => {
    if (!ready) return;
    const wanted = new URLSearchParams(window.location.search).get('section');
    const valid = ['home', 'live', 'vod', 'series', 'cameras', 'favorites', 'sources', 'settings'] as const;
    if (wanted && (valid as readonly string[]).includes(wanted)) {
      setSection(wanted as (typeof valid)[number]);
      window.history.replaceState(null, '', '/');
    }
  }, [ready, setSection]);

  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-label-2">
        Initializing TVmate OP...
      </div>
    );
  }

  return (
    <AppShell>
      <Suspense fallback={<ViewFallback />}>
      {section === 'home' && <HomeView />}
      {section === 'live' && <LiveTvView />}
      {section === 'vod' && <VodView />}
      {section === 'series' && <SeriesView />}
      {section === 'cameras' && <CamerasView />}
      {section === 'favorites' && <FavoritesView />}
      {section === 'sources' && <SourceManagerView />}
      {section === 'settings' && <SettingsView />}

      </Suspense>

      <Suspense fallback={null}>
      {selectedVod && (
        <VodDetailModal item={selectedVod} onClose={() => setSelectedVod(null)} />
      )}
      {selectedSeries && (
        <SeriesDetailModal item={selectedSeries} onClose={() => setSelectedSeries(null)} />
      )}
      {searchOpen && <GlobalSearchModal onClose={() => setSearchOpen(false)} />}
      {universalLinkOpen && (
        <UniversalLinkModal onClose={() => setUniversalLinkOpen(false)} />
      )}

      {activePlayback && <PlayerOverlay />}
      </Suspense>
      <InvitationHost />
      <OfflineIndicator />
    </AppShell>
  );
};

export default function App() {
  return (
    <AppProvider>
      <ProviderProvider>
        <MainRouter />
      </ProviderProvider>
    </AppProvider>
  );
}
