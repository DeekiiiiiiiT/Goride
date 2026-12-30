import { Capacitor, registerPlugin } from '@capacitor/core';
import { pressPhoneBack } from './components/phone/pressPhoneBack';
import { fleetAuthReturn } from './utils/fleetAuthCallback';
import { isFleetAuthCallbackUrl } from './utils/fleetAuthSignup';
import { isFleetResetLink, openFleetResetLink } from './utils/fleetPasswordReset';

/** android/.../PhoneBarsPlugin.java */
const PhoneBars = registerPlugin<{ setButtons(o: { lightPage: boolean }): Promise<void> }>('PhoneBars');

async function finishNativeAuthFromUrl(url: string, from: 'open' | 'launch'): Promise<void> {
  if (isFleetResetLink(url)) {
    openFleetResetLink(url, from);
    return;
  }
  if (!isFleetAuthCallbackUrl(url)) return;
  if (!(await fleetAuthReturn.finish(url, from))) return;
  // Signed in or not: the browser goes, so the person sees the app (and what it says).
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
      await finishNativeAuthFromUrl(launch.url, 'launch');
    }

    await App.addListener('appUrlOpen', ({ url }) => {
      void finishNativeAuthFromUrl(url, 'open');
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
