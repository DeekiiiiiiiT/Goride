import { useRef, useState } from 'react';
import type { OrderPhoto } from '../../app/orderWords';
import { Icon } from './kit';
import { Sheet } from './overlay';

/** The links last ten minutes: one that ran out asks for new ones, once. */
export function OrderPhotos({ photos, again }: { photos: OrderPhoto[]; again: () => void }) {
  const [at, setAt] = useState<number | null>(null); const asked = useRef(''); const now = at === null ? null : photos[at];
  const lost = (src: string) => { if (asked.current !== src) { asked.current = src; again(); } };
  const step = (by: number) => setAt((n) => (n === null ? n : (n + by + photos.length) % photos.length));
  return <>
    <ul aria-label="Photos" className="grid grid-cols-3 gap-3 sm:grid-cols-4">{photos.map((p, n) => <li key={p.id}><button type="button" aria-label={`Photo ${n + 1}`} onClick={() => setAt(n)} className="block aspect-square w-full overflow-hidden rounded-2xl bg-raised"><img src={p.small} alt="" loading="lazy" onError={() => lost(p.small)} className="h-full w-full object-cover" /></button></li>)}</ul>
    {now ? <Sheet title={photos.length > 1 ? `Photo ${at! + 1} of ${photos.length}` : 'Photo'} icon="photo_library" onClose={() => setAt(null)} footer={photos.length > 1 ? <><button type="button" className="btn btn-secondary" onClick={() => step(-1)}><Icon name="chevron_left" /><span>Before</span></button><button type="button" className="btn btn-secondary" onClick={() => step(1)}><span>Next</span><Icon name="chevron_right" /></button></> : undefined}><img src={now.big} alt={`Photo ${at! + 1}`} width={now.width} height={now.height} onError={() => lost(now.big)} className="mx-auto h-auto max-h-[60dvh] w-auto max-w-full rounded-2xl object-contain" /></Sheet> : null}
  </>;
}
