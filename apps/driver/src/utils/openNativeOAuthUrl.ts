import { Capacitor } from '@capacitor/core';

/**
 * Open the Google / Apple sign-in page in a browser over the app (Google blocks sign-in inside the
 * app's own WebView). Android: Custom Tab, or the phone's browser when it has none. iOS: Safari sheet.
 * Never App.openUrl: @capacitor/app has no such method, so every Android sign-in failed (24 Dec 2026).
 */
export async function openNativeOAuthUrl(url: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    window.location.assign(url);
    return;
  }
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url });
}
