import { useEffect, useState } from 'react';
import { Picture } from './parts';
import type { Car } from './carBook';

const CAR = { icon: 'automobile', tint: 'blue' } as const;

/** A copy the size of the card: the picture itself is about 2 MB. */
export function smallPicture(url: string): string {
  const at = new URL(url);
  return at.hostname === 'media.roamfleet.co' && !at.pathname.startsWith('/cdn-cgi/') ? `${at.origin}/cdn-cgi/image/width=480,quality=80,format=auto${at.pathname}` : url;
}
/** The person's own car in its colour. The little car keeps its place until there is one, or when it can't load. */
export function CarPic({ picture, big }: { picture: Car['picture']; big?: boolean }) {
  const url = picture?.url || null; const [bad, setBad] = useState<string | null>(null); const show = url && url !== bad;
  return <span aria-hidden="true" className={`rp-carpic ${big ? 'big' : ''} ${show ? '' : 'none'}`}>{show ? <img key={url} src={smallPicture(url)} alt="" draggable={false} onError={() => setBad(url)} /> : <Picture icon={CAR.icon} />}</span>;
}

const EVERY = 6_000, TURNS = 20;
/** One is being made: look again for two minutes, so it appears by itself. */
export function useComingPicture(got: { data: { vehicle: Car | null } | null; saved: number | null; again: () => void }) {
  const coming = Boolean(got.data?.vehicle?.picture?.coming) && !got.saved, { again } = got;
  useEffect(() => {
    if (!coming) return undefined;
    let turns = 0; const timer = window.setInterval(() => { turns += 1; if (turns >= TURNS) window.clearInterval(timer); if (!document.hidden) again(); }, EVERY);
    return () => window.clearInterval(timer);
  }, [coming, again]);
}
