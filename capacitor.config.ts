import type { CapacitorConfig } from '@capacitor/cli';
import { APP_CONFIG } from './src/config/appConfig';

const config: CapacitorConfig = {
  appId: APP_CONFIG.APP_ID,
  appName: APP_CONFIG.APP_NAME,
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
