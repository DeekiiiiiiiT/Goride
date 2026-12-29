const PLAY = 'https://play.google.com/store/apps/details?id=co.roam.plug';
/** On Android: opens the app's page, or Google Play when the app isn't there. `page` is "/places/12". */
export function openApp(page) {
  const button = document.querySelector('#open-app'); if (!button || !document.documentElement.classList.contains('and')) return;
  if (!/^\/[\w\-.~%/]*(\?[\w\-.~%&=]*)?$/.test(page) || page.includes('//')) return;
  button.href = `intent://roamplug.app/open${page}#Intent;scheme=https;package=co.roam.plug;S.browser_fallback_url=${encodeURIComponent(PLAY)};end`;
}
