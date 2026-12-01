import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pitstop.reels',
  appName: 'PitStop Reels',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
