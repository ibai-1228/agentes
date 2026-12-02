import type { CapacitorConfig } from '@capacitor/cli';

// Android + iOS reutilizan exactamente el mismo `dist/` generado por Vite.
const config: CapacitorConfig = {
  appId: 'app.pixelworkers',
  appName: 'Pixel Workers',
  webDir: 'dist',
  backgroundColor: '#1a1c2c',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never', backgroundColor: '#1a1c2c' },
};

export default config;
