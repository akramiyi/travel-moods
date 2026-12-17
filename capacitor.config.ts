import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.travelmoods.app',
  appName: 'Travel Moods',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
