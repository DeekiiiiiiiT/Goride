import { useEffect, useState } from 'react';
import { Picture } from './parts';
import { smallLogo, smallPicture } from './picture';
import type { Car } from './carBook';

const CAR = { icon: 'automobile', tint: 'blue' } as const;

/** The person's own car in its colour. Until there is one, or when it can't load: its maker's logo, else the little car. */
export function CarPic({ car, big }: { car: Pick<Car, 'picture' | 'makerLogo'>; big?: boolean }) {
  const [bad, setBad] = useState<string[]>([]); const ok = (u?: string | null) => (u && !bad.includes(u) ? u : null); const url = ok(car.picture?.url), logo = url ? null : ok(car.makerLogo), src = url || logo;
  return <span aria-hidden="true" className={`rp-carpic ${big ? 'big' : ''} ${url ? '' : logo ? 'logo' : 'none'}`}>{src ? <img key={src} src={url ? smallPicture(src) : smallLogo(src)} alt="" draggable={false} onError={() => setBad((was) => [...was, src])} /> : <Picture icon={CAR.icon} />}</span>;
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
