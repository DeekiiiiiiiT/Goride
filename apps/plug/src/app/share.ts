import { Capacitor } from '@capacitor/core';
import { toast } from './parts';

/** The phone's own Share. Where there is none, it's copied instead. */
async function sendOut(what: { title: string; text?: string; url: string }, copied: string) {
  try {
    if (Capacitor.isNativePlatform()) { const { Share } = await import('@capacitor/share'); await Share.share({ ...what, dialogTitle: what.title }); } else if (navigator.share) await navigator.share(what);
    else { await navigator.clipboard.writeText([what.text, what.url].filter(Boolean).join(' ')); toast(copied); }
  } catch (err) { if ((err as Error)?.name !== 'AbortError' && !/cancel/i.test(String((err as Error)?.message))) toast("Couldn't share it"); }
}
/** A link to a page, which also works for someone without the app. */
export const shareLink = (title: string, path: string) => sendOut({ title, url: `${Capacitor.isNativePlatform() ? 'https://roamplug.app' : window.location.origin}/#${path}` }, 'Link copied');
export const share = (name: string, id: string) => shareLink(name, `/places/${encodeURIComponent(id)}`);
export const spotUrl = (at: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${at.lat.toFixed(5)},${at.lng.toFixed(5)}`;
export const shareSpot = (at: { lat: number; lng: number }, near: string | null) => sendOut({ title: 'Where I am', text: near ? `I'm near ${near}.` : "I'm here.", url: spotUrl(at) }, 'Copied. Paste it in a message');
