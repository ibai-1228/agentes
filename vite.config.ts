import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

const gitVersion = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'local'; } })();

// `--mode app` = build para Capacitor/Tauri: sin service worker (el contenedor
// nativo ya sirve los ficheros desde el propio paquete) y rutas relativas.
export default defineConfig(({ mode }) => {
  const nativeShell = mode === 'app';
  return {
    // BASE_PATH permite publicar en una subcarpeta (p. ej. GitHub Pages: /agentes/)
    base: nativeShell ? './' : process.env.BASE_PATH ?? '/',
    define: {
      __NATIVE_SHELL__: JSON.stringify(nativeShell),
      __APP_VERSION__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) || gitVersion),
      __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
    },
    server: { port: 5173, strictPort: true, host: true },
    build: {
      target: 'es2021',
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
          },
        },
      },
    },
    plugins: [
      react(),
      VitePWA({
        disable: nativeShell,
        // La versión nueva toma el control al instante (también desde versiones antiguas de la app);
        // la página se recarga sola cuando no estás escribiendo (ver src/updates.ts).
        registerType: 'prompt',
        injectRegister: null, // lo registramos nosotros solo en navegador
        includeAssets: ['icons/*.png', 'favicon.svg'],
        manifest: {
          id: './',
          name: 'PIXEL WORKERS',
          short_name: 'Pixel Workers',
          description: 'Tu oficina pixel art de trabajadores y automatizaciones, sincronizada en todos tus dispositivos.',
          lang: 'es',
          start_url: './',
          scope: './',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone'],
          orientation: 'any',
          background_color: '#1a1c2c',
          theme_color: '#1a1c2c',
          categories: ['productivity', 'business'],
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          shortcuts: [
            { name: 'Nueva tarea', url: './?action=new-task', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
            { name: 'Actividad', url: './?tab=activity', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
          navigateFallback: 'index.html',
          // Nunca cachear la API: los datos llegan por Supabase + caché propia en IndexedDB.
          navigateFallbackDenylist: [/^\/auth/, /^\/rest/],
          runtimeCaching: [],
          // Recibir notificaciones push aunque la app esté cerrada.
          importScripts: ['push-sw.js'],
          skipWaiting: true,
          clientsClaim: true,
        },
      }),
    ],
  };
});
