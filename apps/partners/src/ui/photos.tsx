import { useRef, useState, type ReactNode } from 'react';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { usePhotos, type Sending } from '../lib/photos';
import { useBusiness } from '../lib/session';
import type { Item } from '../lib/types';
import { Badge, Button, cx, Icon, PartTile, Spinner } from './kit';
import { Menu } from './overlay';

/** HEIC is left out on purpose: an iPhone then hands over a JPG by itself. */
export const PICK = 'image/jpeg,image/png,image/webp';
/** Opens the computer's own file window. `children` gets the function that does it. */
export function PickFiles({ onFiles, one, children }: { one?: boolean; onFiles: (f: File[]) => void; children: (open: () => void) => ReactNode }) {
  const box = useRef<HTMLInputElement>(null);
  return <><input ref={box} type="file" accept={PICK} multiple={!one} className="hidden" aria-hidden="true" tabIndex={-1} data-testid="photo-files" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; onFiles(f); }} />{children(() => box.current?.click())}</>;
}
/** One on its way: faded, with a spinner. If it didn't send, a tap offers Try again. */
export function SendingBox({ s, className, retry, drop }: { s: Sending; className?: string; retry: (id: string) => void; drop: (id: string) => void }) {
  const [bad, setBad] = useState(false); const failed = s.state === 'failed';
  const inside = <>{bad ? null : <img src={s.url} alt="" onError={() => setBad(true)} className="absolute inset-0 h-full w-full object-cover opacity-40" />}<span className={cx('relative grid h-8 w-8 place-items-center rounded-full bg-canvas/80', failed ? 'text-danger' : 'text-primary')}>{failed ? <Icon name="error" /> : <Spinner />}</span></>;
  const look = cx('tile relative grid shrink-0 place-items-center overflow-hidden', failed && '!border-danger-line', className);
  if (!failed) return <span role="status" aria-label="Sending the photo" className={look}>{inside}</span>;
  return <Menu label="Photo not sent" trigger={<button type="button" aria-label="Photo not sent. Try again or remove it" className={look}>{inside}</button>} items={[{ label: 'Try again', icon: 'refresh', onPick: () => retry(s.id) }, { label: 'Remove', icon: 'close', onPick: () => drop(s.id) }]} />;
}

/** The pictures in the part page's top card. */
export function PartPhotos({ i }: { i: Item }) {
  const phone = usePhone(); const { open } = useActions(); const { isManager, canSave } = useBusiness(); const { photos, sending, room, add, retry, drop } = usePhotos(i);
  const [over, setOver] = useState(false); const mayAdd = isManager && !i.archived; const main = photos[0]; const size = phone ? 'h-[88px] w-[88px]' : 'h-40 w-40';
  const look = (at: number) => open({ do: 'photos', item: i.id, at });
  const wait = phone || !main ? sending[0] : undefined; // a phone has one box, so what's on its way shows in it
  const box = wait ? <SendingBox key={wait.id} s={wait} className={size} retry={retry} drop={drop} />
    : i.photo ? <button type="button" aria-label={photos.length > 1 ? `See the ${photos.length} photos` : 'See the photo'} onClick={() => look(0)} className={cx('relative shrink-0 rounded-xl', size)}>
      <PartTile name={i.name} photo={main ? { key: phone ? main.small : main.key, example: false } : i.photo} className={cx('!h-full !w-full', phone && '!border-primary/60')} size={phone ? 36 : 56} />
      {main && !phone && photos.length > 1 ? <span className="absolute left-2 top-2 rounded-full bg-canvas/85"><Badge look="cyan">Main</Badge></span> : null}
      {!main ? <span className="absolute inset-x-0 bottom-1.5 flex justify-center"><span className="rounded-full bg-canvas/85"><Badge>Example</Badge></span></span> : null}
      {phone && photos.length > 1 ? <span className="num absolute bottom-1 right-1 grid h-6 min-w-6 place-items-center rounded-full border border-control bg-canvas px-1 text-[12px] font-bold">{photos.length}</span> : null}
    </button> : <PartTile name={i.name} className="!h-16 !w-16" size={34} />;
  const others = phone ? [] : photos.slice(1);
  return (
    <div className={cx('flex shrink-0 flex-col items-center gap-2.5 rounded-xl', over && 'outline-2 outline-offset-4 outline-primary')} data-testid="part-photos"
      onDragOver={(e) => { if (mayAdd && canSave && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); if (mayAdd && canSave && e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files); } }}>
      {box}
      {!phone && main && (others.length || sending.length || room) ? <div className="flex w-40 flex-wrap gap-3.5">
        {others.map((p, n) => <button key={p.id} type="button" aria-label={`See photo ${n + 2}`} onClick={() => look(n + 1)}><PartTile name={i.name} photo={{ key: p.small, example: false }} /></button>)}
        {sending.map((s) => <SendingBox key={s.id} s={s} className="h-11 w-11" retry={retry} drop={drop} />)}
        {mayAdd && room ? <PickFiles onFiles={add}>{(pick) => <button type="button" aria-label="Add photo" title="Add photo" disabled={!canSave} onClick={pick} className="grid h-11 w-11 place-items-center rounded-xl border border-dashed border-control text-primary hover:border-primary disabled:text-disabled"><Icon name="add_a_photo" /></button>}</PickFiles> : null}
      </div> : null}
      {mayAdd && !main && !sending.length ? phone ? <Button icon="add_a_photo" className="!px-3" disabled={!canSave} onClick={() => open({ do: 'add-photo', item: i.id })}>Add photo</Button> : <PickFiles onFiles={add}>{(pick) => <Button icon="add_a_photo" disabled={!canSave} onClick={pick}>Add photo</Button>}</PickFiles> : null}
      {mayAdd && !main && !phone && !sending.length ? <span className="max-w-40 text-center text-[12px] text-muted">Customers see it after Roam checks it</span> : null}
    </div>
  );
}
