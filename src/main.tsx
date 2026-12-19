import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { captureInvitationFromLocation } from './provider/invite';

// Invitation links only stash their token here; nothing is sent anywhere until the user taps Accept.
captureInvitationFromLocation();

// Register service worker with automatic update check
registerSW({
  immediate: true,
  onOfflineReady() {
    // Offline application shell is cached and ready
  },
});

createRoot(document.getElementById('root')!).render(<App />);
