import type { CapacitorConfig } from '@capacitor/cli';

const appUrl = (
  process.env.CAPACITOR_SERVER_URL ||
  process.env.VITE_APP_URL ||
  'https://travelmoods.sbs'
).replace(/\/+$/, '');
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
    allowNavigation: Array.from(
      new Set([
        appHost,
        'travelmoods.sbs',
        '*.travelmoods.sbs',
        '*.pages.dev',
        '*.workers.dev',
        '*.supabase.co',
        '*.saavncdn.com',
        '*.jiosaavn.com',
        'accounts.google.com',
        '*.googleusercontent.com',
      ])
    ),
  },
};

export default config;
