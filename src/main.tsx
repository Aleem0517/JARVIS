import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerServiceWorker } from './lib/pwa';
import './styles.css';
import './stage2.css';
import './stage3.css';
import './stage4.css';
import './stage5.css';
import './stage6.css';

const container = document.getElementById('root');

if (!container) {
  throw new Error('JARVIS root container #root is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Register the PWA worker after the first paint so it never delays startup.
// Registration is idempotent: the notification layer reuses the same worker.
if (document.readyState === 'complete') {
  void registerServiceWorker();
} else {
  window.addEventListener('load', () => void registerServiceWorker(), { once: true });
}
