import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.travelmoods.app',
  appName: 'Travel Moods',
  webDir: 'dist',
  server: {
    url: 'https://travel-moods.vercel.app',
    androidScheme: 'https',
    allowNavigation: [
      'travel-moods.vercel.app',
      '*.supabase.co',
      'accounts.google.com',
      '*.googleusercontent.com',
    ],
  },
};

export default config;
