import type { CapacitorConfig } from '@capacitor/cli';

// "Plug Partners TEST" (scripts/partners-phone-build.mjs) talks to the local test copy over plain http through
// USB, which an https page may not call. Real builds never set this.
const testcopy = process.env.CAP_TESTCOPY === '1';

const config: CapacitorConfig = {
  appId: 'co.roam.plug.partners',
  appName: testcopy ? 'Plug Partners TEST' : 'Plug Partners',
  webDir: 'dist-phone',
  backgroundColor: '#050b1a',
  // An older web part of Android can't show the app's styles: it gets a plain page that says what to update.
  server: { androidScheme: testcopy ? 'http' : 'https', errorPath: 'too-old.html' },
  android: { minWebViewVersion: 111, ...(testcopy ? { webContentsDebuggingEnabled: true } : {}) },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#050b1a', showSpinner: false },
    // An alert that comes while the app is open still shows.
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
