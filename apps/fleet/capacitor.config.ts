/**
 * Capacitor config for Roam Fleet (fleet dashboard).
 * Android Play package: co.roamenterprise.fleet
 * Splash / status bar use Fleet ink #030213.
 */
import type { CapacitorConfig } from '@capacitor/cli';

// The "Roam Fleet TEST" phone build (scripts/driver-phone-build.mjs --app=fleet) talks to the local test copy
// over plain http through USB, which an https page may not call. Real builds never set this.
const testcopy = process.env.CAP_TESTCOPY === '1';

const config: CapacitorConfig = {
  appId: 'co.roamenterprise.fleet',
  appName: testcopy ? 'Roam Fleet TEST' : 'Roam Fleet',
  webDir: 'build',
  server: {
    androidScheme: testcopy ? 'http' : 'https',
    iosScheme: 'https',
  },
  // Lets the checks look inside the test app's page, also in its release-like build.
  ...(testcopy ? { android: { webContentsDebuggingEnabled: true } } : {}),
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#030213',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#030213',
    },
  },
};

export default config;
