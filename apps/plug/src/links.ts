/** Where the phone's own Back goes. A sheet is a step of its own, so it closes first. */
export function backGoes(hash: string, sheet: boolean, canGoBack: boolean): 'back' | 'home' | 'leave' {
  const page = hash.replace(/^#/, '').split('?')[0] || '/';
  if (sheet && canGoBack) return 'back';
  if (['/', '/home', '/welcome'].includes(page)) return 'leave';
  return canGoBack ? 'back' : 'home';
}
/** Links people send each other. The app opens them where it's installed; everywhere else the website's /open page shows how to get it (docs/plans/plug-website.md §8). */
const SITE = 'https://roamplug.app';
/** The link to one of the app's pages: "/places/12" is https://roamplug.app/open/places/12. */
export const openLink = (page: string) => `${SITE}/open${page}`;
/** The app's page in a link of ours, or null. Never the address as it came: only plain letters, numbers and what our own links use. */
export function pageIn(link: unknown): string | null {
  if (typeof link !== 'string') return null;
  try {
    const u = new URL(link);
    if (u.protocol !== 'https:' || !['roamplug.app', 'www.roamplug.app'].includes(u.host) || u.username) return null;
    const page = /^\/open(\/[\w\-.~%/]*)$/.exec(u.pathname)?.[1];
    return page && !page.includes('//') && /^[\w\-.~%&=?]*$/.test(u.search) ? page + u.search : null;
  } catch { return null; }
}
