import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { inject } from '@vercel/analytics';
import { registerServiceWorker } from './lib/sw';
import { applyTheme, readTheme, watchSystemTheme } from './lib/theme';
import { markBrowserChrome } from './lib/install';
import './index.css';
import './styles/boot.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

registerServiceWorker();
// Page views only, served from our own origin (CSP stays 'self'); no cookies, no content.
inject();

/*
 * The inline script in index.html already applied the theme before paint.
 * This re-applies it so the theme-color meta and the attribute stay in sync
 * with the module's own logic, and subscribes so that "System" keeps meaning
 * system — without the listener the OS could switch at sunset and the page
 * would hold whatever it resolved at load.
 */
applyTheme(readTheme());
markBrowserChrome();
watchSystemTheme(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary what="The app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// The frame meter, on request only (CLAUDE.md, performance budget).
if (new URLSearchParams(location.search).has('frames')) void import('./lib/frames').then((m) => m.startFrameMeter());
