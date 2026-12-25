import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { MOST_PHOTOS, usePhotos, useShopFront } from '../lib/photos';
import { photoUrl } from '../lib/photoUrl';
import { useItem, useShops } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { Item, Photo } from '../lib/types';
import { Badge, Button, cx, Icon, Notice, PartTile, RoundButton, Spinner } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { PICK, PickFiles, SendingBox } from '../ui/photos';
import { LoadFailed, Loading } from '../ui/states';

/** Phone: the camera or the phone's own pictures. A computer opens its file window straight from the button. */
export function AddPhotoSheet({ item, back, onClose }: { item: string; back?: boolean; onClose: () => void }) {
  const { data: i } = useItem(item); const { open } = useActions(); const { canSave } = useBusiness(); const { room, add } = usePhotos(i);
  const take = useRef<HTMLInputElement>(null); const choose = useRef<HTMLInputElement>(null);
  const got = (box: HTMLInputElement) => { const files = [...(box.files ?? [])]; box.value = ''; if (!files.length) return; add(files); if (back) open({ do: 'photos', item }); else onClose(); };
  const off = !canSave || !i || room === 0;
  return (
    <Sheet title="Add photo" icon="add_a_photo" onClose={onClose}>
      <input ref={take} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden="true" tabIndex={-1} data-testid="photo-take" onChange={(e) => got(e.target)} />
      <input ref={choose} type="file" accept={PICK} multiple={room > 1} className="hidden" aria-hidden="true" tabIndex={-1} data-testid="photo-choose" onChange={(e) => got(e.target)} />
      <Button look="primary" icon="photo_camera" className="w-full" disabled={off} onClick={() => take.current?.click()}>Take photo</Button>
      <Button icon="photo_library" className="w-full" disabled={off} onClick={() => choose.current?.click()}>Choose photos</Button>
      <p className="pb-2 text-center text-[14px] text-muted">{i && room === 0 ? `${MOST_PHOTOS} photos at most` : 'Photograph the part only. Customers see it after Roam checks it.'}</p>
    </Sheet>
  );
}

/** The same for the shop front: one photo, for its owner. */
export function AddFrontSheet({ shop, onClose }: { shop: string; onClose: () => void }) {
  const s = useShops().data?.shops.find((x) => x.id === shop); const { canSave } = useBusiness(); const { add } = useShopFront(s); const take = useRef<HTMLInputElement>(null); const choose = useRef<HTMLInputElement>(null);
  const got = (box: HTMLInputElement) => { const files = [...(box.files ?? [])]; box.value = ''; if (files.length) { add(files); onClose(); } };
  return (
    <Sheet title={s?.front ? 'Replace photo' : 'Add photo'} icon="add_a_photo" onClose={onClose}>
      <input ref={take} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden="true" tabIndex={-1} data-testid="photo-take" onChange={(e) => got(e.target)} />
      <input ref={choose} type="file" accept={PICK} className="hidden" aria-hidden="true" tabIndex={-1} data-testid="photo-choose" onChange={(e) => got(e.target)} />
      <Button look="primary" icon="photo_camera" className="w-full" disabled={!canSave || !s} onClick={() => take.current?.click()}>Take photo</Button>
      <Button icon="photo_library" className="w-full" disabled={!canSave || !s} onClick={() => choose.current?.click()}>Choose a photo</Button>
      <p className="pb-2 text-center text-[14px] text-muted">The shop front only. No people. Customers see it after Roam checks it.</p>
    </Sheet>
  );
}

/** What customers get of this photo. A yes from Roam isn't enough: the part and its shop must be showing too. */
const MARK = { yes: ['check', 'text-success', 'badge-ok'], waiting: ['schedule', 'text-warning', 'badge-low'], no: ['visibility_off', 'text-danger', 'badge-out'] } as const;
function PlugState({ p, i }: { p: Photo; i: Item }) {
  const shop = useShops().data?.shops.find((s) => s.id === i.shopId); if (!p.plug) return null;
  const hidden = !!shop && (shop.status === 'closed' || !['showing', 'waiting', 'no'].includes(shop.plug?.state ?? 'showing')); const showing = !shop || (shop.status === 'open' && !!shop.plug && (shop.plug.state === 'showing' || !!shop.plug.shownAs));
  const [title, more] = p.plug === 'no' ? ['Roam said no', p.why] : p.plug === 'waiting' ? ["Waiting for Roam's check", hidden ? "This shop isn't showing on Roam Plug" : null]
    : i.archived || !showing ? ['Roam checked it', i.archived ? null : "This shop isn't showing on Roam Plug"] : i.onHand - i.held <= 0 ? ['Roam checked it', "Customers see it when there's one to sell"] : ['Showing to customers', null];
  return <div role="status" className="card flex min-h-14 items-center gap-3 px-3 py-2.5"><span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl border', MARK[p.plug][2])}><Icon name={MARK[p.plug][0]} /></span><span className="min-w-0"><span className="block font-medium">{title}</span>{more ? <span className="block break-words text-[13px] text-muted">{more}</span> : null}</span></div>;
}

/** One picture. If it doesn't load, it can be asked for again. */
export function Slide({ src, alt }: { src: string; alt: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'bad'>('loading'); const [go, setGo] = useState(0);
  return (
    <div className="relative grid h-full w-full shrink-0 snap-center snap-always place-items-center">
      {state === 'bad' ? <div className="flex flex-col items-center gap-3 text-center"><Icon name="broken_image" size={40} className="text-muted" /><p>Couldn't load this photo</p><Button icon="refresh" onClick={() => { setState('loading'); setGo(go + 1); }}>Try again</Button></div>
        : <>{state === 'loading' ? <span className="absolute text-primary"><Spinner /></span> : null}<img key={go} src={go ? `${src}?again=${go}` : src} alt={alt} draggable={false} onLoad={() => setState('ok')} onError={() => setState('bad')} className="absolute inset-0 m-auto max-h-full max-w-full rounded-card object-contain" /></>}
    </div>
  );
}
export function PhotosSheet({ item, at = 0, photo, onClose }: { item: string; at?: number; photo?: string; onClose: () => void }) {
  const phone = usePhone(); const q = useItem(item); const i = q.data;
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fade-in fixed inset-0 z-50 bg-overlay backdrop-blur-[3px]" />
        <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} onInteractOutside={(e) => { if ((e.target as HTMLElement).closest?.('[data-toast]')) e.preventDefault(); }}
          className={cx('fixed z-50 flex flex-col bg-canvas focus:outline-none', phone ? 'fade-in inset-0 pt-[var(--safe-t)]' : 'dialog-in left-1/2 top-1/2 h-[min(860px,90dvh)] w-[min(760px,calc(100vw-48px))] -translate-x-1/2 -translate-y-1/2 rounded-[20px] border border-line shadow-[var(--app-shadow-raised)]')}>
          {i ? <Viewer i={i} start={photo ? Math.max(0, (i.photos ?? []).findIndex((p) => p.id === photo)) : at} phone={phone} onClose={onClose} /> : <><header className="flex items-center gap-3 px-4 py-3"><Dialog.Title className="flex-1 !text-[20px]">Photos</Dialog.Title><Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close></header><div className="p-4">{q.isError ? <LoadFailed what="the photos" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}</div></>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Viewer({ i, start, phone, onClose }: { i: Item; start: number; phone: boolean; onClose: () => void }) {
  const { open } = useActions(); const { isManager, canSave, path } = useBusiness(); const toast = useToast(); const { photos, sending, room, add, put, refresh, retry, drop } = usePhotos(i);
  const example = !photos.length && i.photo?.example ? i.photo.key : null; const list = photos.length ? photos : example ? [{ id: 'example', key: example, small: example }] : [];
  const strip = useRef<HTMLDivElement>(null); const [at, setAt] = useState(Math.min(start, Math.max(0, list.length - 1))); const [asking, setAsking] = useState(false); const now = list[Math.min(at, list.length - 1)];
  const show = (n: number, smooth = true) => { const to = Math.max(0, Math.min(list.length - 1, n)); setAt(to); strip.current?.scrollTo({ left: to * strip.current.clientWidth, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' }); };
  useEffect(() => { show(at, false); }, [phone]); // eslint-disable-line react-hooks/exhaustive-deps
  const mayEdit = isManager && !i.archived;
  type R = { photos: Photo[] };
  const failed = (code: string) => { if (code === 'photos_changed') refresh(); };
  const order = useSave<string[], R>((ids, key) => api(path(`/stock/${i.id}/photos`), { method: 'PATCH', body: { order: ids }, key }), (r) => { put(i.id, r.photos); show(0); toast('This is the main photo now'); });
  const del = useSave<string, R>((id, key) => api(path(`/stock/${i.id}/photos/${id}`), { method: 'DELETE', key }), (r) => { put(i.id, r.photos); setAsking(false); toast('Photo deleted'); if (r.photos.length) show(Math.min(at, r.photos.length - 1), false); else onClose(); });
  useEffect(() => { const code = order.error?.code ?? del.error?.code; if (code) failed(code); if (order.error) toast(order.error.message, true); }, [order.error, del.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (asking) return; if (e.key === 'ArrowRight') show(at + 1); if (e.key === 'ArrowLeft') show(at - 1); };
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on);
  });
  // The last photo was deleted by someone else while this was open.
  useEffect(() => { if (at > list.length - 1 && list.length) show(list.length - 1, false); }, [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const makeMain = () => { if (now) void order.run([now.id, ...photos.filter((p) => p.id !== now.id).map((p) => p.id)]); };
  const off = !canSave || order.busy || del.busy; const own = mayEdit && !!photos.length;
  const title = example ? 'Example' : list.length ? `${Math.min(at, list.length - 1) + 1} of ${list.length}` : 'Photos';
  const close = <Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close>;
  const addButton = !mayEdit ? null : phone ? <Button icon="add_a_photo" disabled={!canSave || !room} onClick={() => open({ do: 'add-photo', item: i.id, back: true })}>{room ? 'Add photo' : `${MOST_PHOTOS} photos at most`}</Button> : <PickFiles onFiles={add}>{(pick) => <Button icon="add_a_photo" disabled={!canSave || !room} onClick={pick}>{room ? 'Add photo' : `${MOST_PHOTOS} photos at most`}</Button>}</PickFiles>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className={cx('flex shrink-0 items-center gap-3 px-4 py-3', !phone && 'px-6')}>
        {phone ? close : null}<Dialog.Title className={cx('num min-w-0 flex-1 !text-[20px]', phone && 'text-center')} aria-live="polite">{title}</Dialog.Title>
        {phone ? own ? <Menu label="Photo actions" items={[{ label: 'Make main', icon: 'star', disabled: off || at === 0, onPick: makeMain }, { label: 'Delete', icon: 'delete', danger: true, disabled: off, onPick: () => setAsking(true) }]} /> : <span className="w-12" /> : close}
      </header>
      <div className={cx('relative min-h-0 flex-1', phone ? 'mx-4' : 'mx-6')}>
        <div ref={strip} data-testid="photo-strip" className="no-bar flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain" style={{ touchAction: 'pan-x pinch-zoom' }} onScroll={(e) => { const n = Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)); if (Math.abs(e.currentTarget.scrollLeft - n * e.currentTarget.clientWidth) < 2 && n !== at) setAt(n); }}>
          {list.map((p, n) => <Slide key={p.id} src={photoUrl(p.key)} alt={example ? `${i.name}, an example picture` : `${i.name}, photo ${n + 1} of ${list.length}`} />)}
        </div>
        {!list.length ? <p className="absolute inset-0 grid place-items-center text-muted">{sending.length ? 'Sending' : 'No photos'}</p> : null}
        {!phone && list.length > 1 ? <><span className="absolute left-2 top-1/2 -translate-y-1/2"><RoundButton icon="chevron_left" label="Photo before" disabled={at === 0} onClick={() => show(at - 1)} /></span><span className="absolute right-2 top-1/2 -translate-y-1/2"><RoundButton icon="chevron_right" label="Next photo" disabled={at >= list.length - 1} onClick={() => show(at + 1)} /></span></> : null}
        {example ? <span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center"><span className="rounded-full bg-canvas/85"><Badge>Not a photo of this part</Badge></span></span> : null}
      </div>
      {own && now && 'plug' in now ? <div className={cx('shrink-0 pt-3', phone ? 'px-4' : 'px-6')}><PlugState p={now as Photo} i={i} /></div> : null}
      {list.length > 1 || sending.length ? <div className="flex shrink-0 justify-center gap-3 px-4 pt-4">
        {photos.map((p, n) => <button key={p.id} type="button" aria-label={`Photo ${n + 1}${n === 0 ? ', the main one' : ''}${p.plug === 'no' ? ', Roam said no' : p.plug === 'waiting' ? ', waiting' : ''}`} aria-current={n === at || undefined} onClick={() => show(n)} className={cx('relative h-16 w-16 rounded-xl', n === at && 'outline-2 outline-primary')}><span className="block h-16 w-16 overflow-hidden rounded-xl"><PartTile name={i.name} photo={{ key: p.small, example: false }} className="!h-16 !w-16" />{n === 0 ? <span className="absolute inset-x-0 bottom-0 bg-canvas/85 py-0.5 text-[11px] font-medium text-primary">Main</span> : null}</span>{p.plug ? <span aria-hidden="true" className={cx('absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full border bg-canvas', MARK[p.plug][1])}><Icon name={p.plug === 'no' ? 'close' : MARK[p.plug][0]} size={14} /></span> : null}</button>)}
        {sending.map((s) => <SendingBox key={s.id} s={s} className="h-16 w-16" retry={retry} drop={drop} />)}
      </div> : null}
      <footer className={cx('pb-safe flex shrink-0 gap-3 px-4 pt-4', phone ? '*:flex-1' : 'justify-end px-6 !pb-5')}>
        {phone ? addButton : <>{own ? <><Button icon="delete" look="danger" disabled={off} onClick={() => setAsking(true)}>Delete</Button><Button icon="star" busy={order.busy} disabled={off || at === 0} onClick={makeMain}>Make main</Button></> : null}{addButton}</>}
      </footer>
      {asking && now ? <Sheet title="Delete this photo?" icon="delete" danger onClose={() => setAsking(false)} onSubmit={() => void del.run(now.id)} footer={<><Button onClick={() => setAsking(false)}>Cancel</Button><Button look="danger" type="submit" busy={del.busy} disabled={!canSave}>Delete</Button></>}><p>You can't get it back.</p>{del.error ? <Notice look="out">{del.error.message}</Notice> : null}</Sheet> : null}
    </div>
  );
}
