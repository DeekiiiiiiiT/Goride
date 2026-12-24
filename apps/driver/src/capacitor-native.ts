import { Capacitor, registerPlugin } from '@capacitor/core';
import { driverAuthReturn } from './utils/driverAuthCallback';
import { isDriverAuthCallbackUrl } from './utils/driverAuthRedirect';
import { isDriverNativeResetUrl, openNativeResetUrl } from './utils/driverPasswordReset';
import { pressPhoneBack } from './utils/phoneBack';

/** android/.../PhoneBarsPlugin.java */
const PhoneBars = registerPlugin<{ setButtons(o: { lightPage: boolean }): Promise<void> }>('PhoneBars');

async function finishNativeAuthFromUrl(url: string, from: 'open' | 'launch'): Promise<void> {
  if (isDriverNativeResetUrl(url)) {
    // The reset code belongs to the recovery client: let the Set a new password screen use it.
    openNativeResetUrl(url);
    return;
  }
  if (!isDriverAuthCallbackUrl(url)) return;
  if (!(await driverAuthReturn.finish(url, from))) return;
  // Signed in or not: the browser goes, so the driver sees the app (and what it says).
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close();
  } catch {
    /* OAuth may have completed in WebView */
  }
}

/** Native shell bootstrap (Android/iOS). No-op on web. */
export async function initCapacitorNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const { App } = await import('@capacitor/app');

  const launch = await App.getLaunchUrl();
  if (launch?.url) {
    await finishNativeAuthFromUrl(launch.url, 'launch');
  }

  await App.addListener('appUrlOpen', ({ url }) => {
    void finishNativeAuthFromUrl(url, 'open');
  });

  // Android only: iPhones have no Back button. On Home it leaves the app but keeps it running.
  if (Capacitor.getPlatform() === 'android') {
    await App.addListener('backButton', () => {
      if (!pressPhoneBack()) void App.minimizeApp();
    });
  }

  const { initCameraRestoredResultListener } = await import('./utils/nativePhotoCapture');
  await initCameraRestoredResultListener();

  await syncNativeStatusBar();

  const { SplashScreen } = await import('@capacitor/splash-screen');
  await SplashScreen.hide();
}

/** The top bar now runs behind the phone's clock and battery: keep them readable in light and dark. */
export async function syncNativeStatusBar(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const dark = document.documentElement.classList.contains('dark');
  const { StatusBar, Style } = await import('@capacitor/status-bar');
  await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
  if (Capacitor.getPlatform() === 'android') {
    await StatusBar.setBackgroundColor({ color: dark ? '#0b2019' : '#ffffff' });
    await PhoneBars.setButtons({ lightPage: !dark });
  }
}
