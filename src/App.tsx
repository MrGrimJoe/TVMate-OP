import React, { lazy, Suspense } from 'react';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { HomeView } from './components/home/HomeView';
import { AppShell } from './components/layout/AppShell';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { AppProvider, useApp } from './context/AppContext';
import { firstUrlIn, setLinkDraft } from './nav/drafts';
import { GalleryProvider } from './gallery/GalleryContext';
import { ProviderProvider, useProvider } from './provider/ProviderContext';
import { ThemeManager } from './components/layout/ThemeManager';
import { RecordingProvider } from './recording/RecordingContext';
import { Scheduler } from './recording/Scheduler';
import { GuideView } from './components/live/GuideView';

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
const ConnectionsView = named(() => import('./components/sources/ConnectionsView'), 'ConnectionsView');
const SettingsView = named(() => import('./components/settings/SettingsView'), 'SettingsView');
const GlobalSearchModal = named(() => import('./components/search/GlobalSearchModal'), 'GlobalSearchModal');
const AddLinkView = named(() => import('./components/links/AddLinkView'), 'AddLinkView');
const CameraSetupView = named(() => import('./components/cameras/CameraSetupView'), 'CameraSetupView');
const RecordingsView = named(() => import('./components/recording/RecordingsView'), 'RecordingsView');
const GalleryView = named(() => import('./components/gallery/GalleryView'), 'GalleryView');
const EditorView = named(() => import('./components/gallery/EditorView'), 'EditorView');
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
    sources,
    searchOpen,
    setSearchOpen,
    activePlayback,
  } = useApp();

  React.useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);

    // A link shared into the app from the Android share sheet (the manifest's share_target) lands on /share.
    const base = import.meta.env.BASE_URL;
    if (window.location.pathname === `${base}share`) {
      const shared = params.get('url') || params.get('text') || params.get('title') || '';
      if (shared) setLinkDraft(firstUrlIn(shared));
      setSection('add');
      window.history.replaceState(null, '', base);
      return;
    }

    const wanted = params.get('section');
    const valid = ['home', 'live', 'guide', 'vod', 'series', 'cameras', 'recordings', 'gallery', 'add', 'favorites', 'sources', 'settings'] as const;
    if (wanted && (valid as readonly string[]).includes(wanted)) {
      setSection(wanted as (typeof valid)[number]);
      window.history.replaceState(null, '', base);
    } else if (!sources.length) {
      // No connection yet: start in the gallery. With one, the app opens on it.
      setSection('gallery');
    }
    // Decided once, at startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, setSection]);

  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-label-2">
        Initializing TVMate...
      </div>
    );
  }

  return (
    <AppShell>
      <ErrorBoundary key={section}>
      <Suspense fallback={<ViewFallback />}>
      {section === 'home' && <HomeView />}
      {section === 'live' && <LiveTvView />}
      {section === 'guide' && <GuideView />}
      {section === 'vod' && <VodView />}
      {section === 'series' && <SeriesView />}
      {section === 'cameras' && <CamerasView />}
      {section === 'camera-setup' && <CameraSetupView />}
      {section === 'recordings' && <RecordingsView />}
      {section === 'gallery' && <GalleryView />}
      {section === 'editor' && <EditorView />}
      {section === 'add' && <AddLinkView />}
      {section === 'favorites' && <FavoritesView />}
      {section === 'sources' && <ConnectionsView />}
      {section === 'settings' && <SettingsView />}

      </Suspense>
      </ErrorBoundary>

      <ErrorBoundary>
      <Suspense fallback={null}>
      {selectedVod && (
        <VodDetailModal item={selectedVod} onClose={() => setSelectedVod(null)} />
      )}
      {selectedSeries && (
        <SeriesDetailModal item={selectedSeries} onClose={() => setSelectedSeries(null)} />
      )}
      {searchOpen && <GlobalSearchModal onClose={() => setSearchOpen(false)} />}

      {activePlayback && <PlayerOverlay />}
      </Suspense>
      </ErrorBoundary>
      <InvitationHost />
      <OfflineIndicator />
    </AppShell>
  );
};

export default function App() {
  return (
    <AppProvider>
      <ProviderProvider>
        <RecordingProvider>
          <GalleryProvider>
            <ThemeManager />
            <Scheduler />
            <MainRouter />
          </GalleryProvider>
        </RecordingProvider>
      </ProviderProvider>
    </AppProvider>
  );
}
