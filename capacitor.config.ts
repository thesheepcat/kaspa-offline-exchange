import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.kaspa.offlineexchange',
  appName: 'Kaspa Offline Exchange',
  webDir: 'dist',
  // Never change the scheme or hostname after the first release: the stored data belongs to https://localhost.
  server: { androidScheme: 'https' },
  // Needed for ws:// nodes on a local network, because the app itself runs on https://localhost.
  android: { allowMixedContent: true },
};

export default config;
