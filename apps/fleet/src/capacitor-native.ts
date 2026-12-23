import { Capacitor, registerPlugin } from '@capacitor/core';
import { pressPhoneBack } from './components/phone/pressPhoneBack';
import { handleFleetAuthCallbackUrl } from './utils/fleetAuthCallback';
import { isFleetAuthCallbackUrl } from './utils/fleetAuthSignup';

/** android/.../PhoneBarsPlugin.java */
const PhoneBars = registerPlugin<{ setButtons(o: { lightPage: boolean }): Promise<void> }>('PhoneBars');

async function finishNativeAuthFromUrl(url: string): Promise<void> {
  if (!isFleetAuthCallbackUrl(url)) return;
  const handled = await handleFleetAuthCallbackUrl(url);
  if (!handled) return;
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close();
  } catch {
    /* OAuth may have completed without Browser plugin */
  }
}

/** Native shell bootstrap (Android). No-op on the website. */
export async function initFleetNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    const { App } = await import('@capacitor/app');

    const launch = await App.getLaunchUrl();
    if (launch?.url) {
      await finishNativeAuthFromUrl(launch.url);
    }

    await App.addListener('appUrlOpen', ({ url }) => {
      void finishNativeAuthFromUrl(url);
    });

    // Android only: iPhones have no Back button. On the Dashboard it leaves the app but keeps it running.
    if (Capacitor.getPlatform() === 'android') {
      await App.addListener('backButton', () => {
        if (!pressPhoneBack()) void App.minimizeApp();
      });
    }

    // The white top bar runs behind the phone's clock and battery: dark signs on it, and on the phone's own buttons.
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: Style.Light });
    if (Capacitor.getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#ffffff' });
      await PhoneBars.setButtons({ lightPage: true });
    }

    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch (err) {
    console.warn('[fleet-native] init skipped', err);
  }
}
