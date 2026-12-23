import type { CapacitorConfig } from '@capacitor/cli';

// The "Roam Driver TEST" phone build (scripts/driver-phone-build.mjs) talks to the local test copy over
// plain http through USB, which an https page may not call. Real builds never set this.
const testcopy = process.env.CAP_TESTCOPY === '1';

const config: CapacitorConfig = {
  appId: 'co.roamenterprise.driver',
  appName: testcopy ? 'Roam Driver TEST' : 'Roam Driver',
  webDir: 'dist',
  server: {
    androidScheme: testcopy ? 'http' : 'https',
    iosScheme: 'https',
  },
  // Lets the checks look inside the test app's page, also in its release-like build.
  ...(testcopy ? { android: { webContentsDebuggingEnabled: true } } : {}),
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#006d43',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#006d43',
    },
  },
};

export default config;
