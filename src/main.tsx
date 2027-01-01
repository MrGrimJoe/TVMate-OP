import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { hasNativeHost, initNativeHost } from './platform/host';
import { installTvHost } from './platform/tvHost';
import { initTv, looksLikeTv } from './platform/tv';
import { captureInvitationFromLocation } from './provider/invite';

// Asks the browser not to clear saved connections and libraries when space runs low.
void navigator.storage?.persist?.().catch(() => {});

// Invitation links only stash their token here; nothing is sent anywhere until the user taps Accept.
captureInvitationFromLocation();

// A wrapper ships the files itself, so only the browser needs the service worker.
installTvHost();
if (!hasNativeHost() && location.protocol.startsWith('http')) registerSW({ immediate: true });

// The wrapper has to be connected before the first render, because sources sync on mount.
void initNativeHost()
  .catch(() => ({ isTv: false }))
  .then(({ isTv }) => {
    initTv(isTv || looksLikeTv(navigator.userAgent, location.search));
    createRoot(document.getElementById('root')!).render(<App />);
  });
