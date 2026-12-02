import './polyfills';
import '@fontsource/pixelify-sans/latin-400.css';
import '@fontsource/pixelify-sans/latin-500.css';
import '@fontsource/pixelify-sans/latin-600.css';
import '@fontsource/press-start-2p/latin-400.css';
import './styles/global.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { isNative } from './platform';

if (isNative) document.documentElement.classList.add('native');

// Service worker solo en navegador/PWA (Capacitor y Tauri ya sirven los ficheros localmente).
if (!isNative && 'serviceWorker' in navigator && import.meta.env.PROD) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
}

window.addEventListener('error', (e) => {
  const root = document.getElementById('root');
  if (root && !root.childElementCount) root.innerHTML = `<p style="color:#ffb3c0;font:16px system-ui;padding:24px">Error al iniciar: ${String(e.message).replace(/[<>&]/g, '')}<br><br><button onclick="location.reload()" style="font-size:16px;padding:10px 16px">Recargar</button></p>`;
});

createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>);
