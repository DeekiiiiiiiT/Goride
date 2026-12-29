import { Capacitor } from '@capacitor/core';
import { toast } from './parts';

/** The phone's own Share. Where there is none, it's copied instead. */
async function sendOut(what: { title: string; text?: string; url: string }, copied: string) {
  try {
    if (Capacitor.isNativePlatform()) { const { Share } = await import('@capacitor/share'); await Share.share({ ...what, dialogTitle: what.title }); } else if (navigator.share) await navigator.share(what);
    else { await navigator.clipboard.writeText([what.text, what.url].filter(Boolean).join(' ')); toast(copied); }
  } catch (err) { if ((err as Error)?.name !== 'AbortError' && !/cancel/i.test(String((err as Error)?.message))) toast("Couldn't share it"); }
}
/** The phone app's way to save a file: written where only the app sees it, then handed to the phone's own window. */
export async function shareFile(name: string, text: string) {
  try {
    const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    // The last one was handed over long ago.
    await Filesystem.rmdir({ path: 'files', directory: Directory.Cache, recursive: true }).catch(() => undefined);
    const { uri } = await Filesystem.writeFile({ path: `files/${name}`, data: text, encoding: Encoding.UTF8, directory: Directory.Cache, recursive: true });
    await Share.share({ title: name, files: [uri] });
  } catch (err) { if (!/cancel/i.test(String((err as Error)?.message))) toast("Couldn't save it. Try again"); }
}
/** A link to a page, which also works for someone without the app. */
export const shareLink = (title: string, path: string, text?: string) => sendOut({ title, ...(text ? { text } : {}), url: `${Capacitor.isNativePlatform() ? 'https://roamplug.app' : window.location.origin}/#${path}` }, 'Link copied');
export const share = (name: string, id: string, plusCode?: string | null) => shareLink(name, `/places/${encodeURIComponent(id)}`, plusCode ? `${name}, ${plusCode}` : undefined);
export const spotUrl = (at: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${at.lat.toFixed(5)},${at.lng.toFixed(5)}`;
export const shareSpot = (at: { lat: number; lng: number }, near: string | null) => sendOut({ title: 'Where I am', text: near ? `I'm near ${near}.` : "I'm here.", url: spotUrl(at) }, 'Copied. Paste it in a message');
