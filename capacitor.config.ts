import type { CapacitorConfig } from '@capacitor/cli';

const appUrl = (process.env.CAPACITOR_SERVER_URL || 'https://travel-moods.pages.dev').replace(/\/+$/, '');
const appHost = new URL(appUrl).hostname;

const config: CapacitorConfig = {
  appId: 'com.travelmoods.app',
  appName: 'Travel Moods',
  webDir: 'dist',
  backgroundColor: '#000000',
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchShowDuration: 3000,
      launchFadeOutDuration: 200,
      backgroundColor: '#000000',
      showSpinner: false,
    },
    SystemBars: {
      style: 'DARK',
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
    LiveUpdate: {
      autoBlockRolledBackBundles: true,
      autoDeleteBundles: true,
      autoUpdateStrategy: 'none',
      defaultChannel: 'production',
      httpTimeout: 30000,
      readyTimeout: 10000,
    },
  },
  server: {
    hostname: appHost,
    androidScheme: 'https',
    allowNavigation: [
      appHost,
      '*.pages.dev',
      '*.workers.dev',
      '*.supabase.co',
      'accounts.google.com',
      '*.googleusercontent.com',
    ],
  },
};

export default config;
