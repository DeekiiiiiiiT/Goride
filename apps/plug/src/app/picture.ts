/** A copy the size it's shown at: a car's picture is about 2 MB, and a logo is made for a big screen. */
export function smallPicture(url: string, width = 480): string {
  let at: URL;
  try { at = new URL(url); } catch { return url; }
  return at.hostname === 'media.roamfleet.co' && !at.pathname.startsWith('/cdn-cgi/') ? `${at.origin}/cdn-cgi/image/width=${width},quality=80,format=auto${at.pathname}` : url;
}
/** Sharp on any phone, at the biggest a logo is shown. */
export const smallLogo = (url: string) => smallPicture(url, 192);
