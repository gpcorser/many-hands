import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { registerSW } from 'virtual:pwa-register';
import { initMotion } from './lib/motion.js';
import './styles.css';

initMotion();

// Installed copies update themselves: when a new version has been deployed, the service worker takes
// over and the page reloads onto it, instead of running an old cached version until the next visit.
// The check runs at start-up and then hourly for apps left open.
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (registration) setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
