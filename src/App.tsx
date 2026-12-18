import React from 'react';
import { CamerasView } from './components/cameras/CamerasView';
import { FavoritesView } from './components/favorites/FavoritesView';
import { HomeView } from './components/home/HomeView';
import { AppShell } from './components/layout/AppShell';
import { LiveTvView } from './components/live/LiveTvView';
import { PlayerOverlay } from './components/player/PlayerOverlay';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { GlobalSearchModal } from './components/search/GlobalSearchModal';
import { SeriesDetailModal, SeriesView } from './components/series/SeriesView';
import { SettingsView } from './components/settings/SettingsView';
import { SourceManagerView } from './components/sources/SourceManagerView';
import { UniversalLinkModal } from './components/sources/UniversalLinkModal';
import { VodDetailModal, VodView } from './components/vod/VodView';
import { AppProvider, useApp } from './context/AppContext';

const MainRouter: React.FC = () => {
  const {
    ready,
    section,
    selectedVod,
    setSelectedVod,
    selectedSeries,
    setSelectedSeries,
    searchOpen,
    setSearchOpen,
    universalLinkOpen,
    setUniversalLinkOpen,
  } = useApp();

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0d10] text-sm text-[#9aa3b2]">
        Initializing TVmate OP...
      </div>
    );
  }

  return (
    <AppShell>
      {section === 'home' && <HomeView />}
      {section === 'live' && <LiveTvView />}
      {section === 'vod' && <VodView />}
      {section === 'series' && <SeriesView />}
      {section === 'cameras' && <CamerasView />}
      {section === 'favorites' && <FavoritesView />}
      {section === 'sources' && <SourceManagerView />}
      {section === 'settings' && <SettingsView />}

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

      <PlayerOverlay />
      <OfflineIndicator />
    </AppShell>
  );
};

export default function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}
