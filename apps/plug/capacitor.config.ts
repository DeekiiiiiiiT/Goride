import type { CapacitorConfig } from '@capacitor/cli';

// "Roam Plug TEST" (scripts/plug-phone-build.mjs) talks to the local test copy over plain http through USB,
// which an https page may not call. Real builds never set this.
const testcopy = process.env.CAP_TESTCOPY === '1';

const config: CapacitorConfig = {
  appId: 'co.roam.plug',
  appName: testcopy ? 'Roam Plug TEST' : 'Roam Plug',
  webDir: testcopy ? 'dist-phone' : 'dist',
  server: { androidScheme: testcopy ? 'http' : 'https', iosScheme: 'https' },
  ...(testcopy ? { android: { webContentsDebuggingEnabled: true } } : {}),
  plugins: {
    SplashScreen: { launchAutoHide: true, backgroundColor: '#fff8f2', showSpinner: false },
    // An alert that comes while the app is open still shows.
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
