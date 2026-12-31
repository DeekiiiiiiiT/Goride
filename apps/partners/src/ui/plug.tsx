import { useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { useShopFront } from '../lib/photos';
import { photoUrl } from '../lib/photoUrl';
import { useBusiness, useSave } from '../lib/session';
import type { Photo, Shop, ShopPlug } from '../lib/types';
import { Badge, Button, cx, Icon, Notice, Switch, TextField, Tip } from './kit';
import { Sheet, useToast } from './overlay';
import { PickFiles, SendingBox } from './photos';

const LOOK: Record<ShopPlug['state'], ['ok' | 'low' | 'out' | 'plain', string]> = {
  showing: ['ok', 'Showing'], waiting: ['low', "Waiting for Roam's check"], no: ['out', 'Roam said no'], no_pin: ['low', 'Needs a pin'], off: ['plain', 'Off'], paused: ['plain', 'Not showing'],
};
export const PlugBadge = ({ plug, short }: { plug: ShopPlug; short?: boolean }) => <Badge look={LOOK[plug.state][0]}>{short ? `Roam Plug: ${LOOK[plug.state][1].replace("Waiting for Roam's check", 'waiting')}` : LOOK[plug.state][1]}</Badge>;

const seen = (parts: boolean, garage: boolean): [string, string][] => [['storefront', 'Name, address and hours'], ['call', 'Phone and WhatsApp'], ...(garage ? [['build', 'Services and prices'] as [string, string]] : []), ...(parts ? [['sell', 'Parts and prices'] as [string, string]] : []), ['photo_library', 'Photos Roam checked'], ...(parts ? [['inventory_2', 'In stock, never how many'] as [string, string]] : [])];

export type PlugValues = { on: boolean; whatsapp: string };
/** "On Roam Plug", in the shop's form. It saves with the rest of the form. */
export function PlugCard({ plug, value, set, error, readOnly, front }: { /** The shop front's photo. It saves by itself. */ front?: ReactNode; plug: ShopPlug; value: PlugValues; set: (v: PlugValues) => void; error?: string; readOnly?: boolean }) {
  const { sells, fixes } = useBusiness();
  return (
    <section aria-label="On Roam Plug" className="card flex h-fit flex-col gap-3 p-4 md:p-6">
      <div className="flex min-h-12 items-center gap-2"><h2>On Roam Plug</h2><Tip>Car owners find this shop{sells ? ' and its parts' : ''} in the Roam Plug app.</Tip>{readOnly ? null : <span className="ml-auto"><Switch label="On Roam Plug" on={value.on} onChange={(on) => set({ ...value, on })} /></span>}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><PlugBadge plug={plug} />{plug.shownAs ? <span className="text-[13px] text-muted">Customers still see “{plug.shownAs}”</span> : null}</div>
      {plug.why ? <p className="text-[14px]">{plug.why}</p> : null}
      {front}
      {readOnly && !plug.whatsapp ? null : <TextField label="WhatsApp number" tip="Customers can message this number. Leave it empty for calls only." type="tel" inputMode="tel" maxLength={30} readOnly={readOnly} value={value.whatsapp} error={error} onChange={(e) => set({ ...value, whatsapp: e.target.value })} />}
      <div><p className="mb-1 text-[13px] font-medium text-muted">Customers see</p><ul>{seen(sells, fixes).map(([icon, text]) => <li key={text} className="flex min-h-11 items-center gap-3 border-b border-line text-[14px] last:border-0"><Icon name={icon} size={20} className="text-primary" />{text}</li>)}</ul></div>
    </section>
  );
}
const CHECK: Record<NonNullable<Photo['plug']>, ['ok' | 'low' | 'out', string, string]> = { yes: ['ok', 'check', 'Roam checked it'], waiting: ['low', 'schedule', "Waiting for Roam's check"], no: ['out', 'visibility_off', 'Roam said no'] };
/** The photo at the top of the shop's page in Roam Plug. */
export function FrontPhoto({ shop, readOnly }: { shop: Shop; readOnly?: boolean }) {
  const phone = usePhone(); const { open } = useActions(); const { canSave, path } = useBusiness(); const toast = useToast(); const { sending, add, put, retry, drop } = useShopFront(shop);
  const [asking, setAsking] = useState(false); const [bad, setBad] = useState<string | null>(null); const p = shop.front; const box = 'relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-raised';
  const del = useSave<void>((_a, key) => api(path(`/shops/${shop.id}/photo`), { method: 'DELETE', key }), () => { put(shop.id, null); setAsking(false); toast('Photo deleted'); });
  if (readOnly && !p) return null;
  const pick = (go: () => void) => <Button icon="add_a_photo" className="flex-1" disabled={!canSave || !!sending} onClick={go}>{p ? 'Replace' : 'Add photo'}</Button>;
  return (
    <div className="flex flex-col gap-2.5"><p className="text-[13px] font-medium text-muted">Photo of the shop front</p>
      {sending ? <SendingBox s={sending} className={cx(box, '!grid')} retry={retry} drop={drop} />
        : p ? <div className={box}>{bad === p.id ? <span className="absolute inset-0 grid place-items-center text-[14px] text-muted">Couldn't load this photo</span> : <img src={photoUrl(p.key)} alt="The shop front" onError={() => setBad(p.id)} className="h-full w-full object-cover" />}
          {p.plug ? <span className="absolute bottom-2.5 left-2.5 rounded-full bg-canvas/90"><Badge look={CHECK[p.plug][0]} icon={CHECK[p.plug][1]}>{CHECK[p.plug][2]}</Badge></span> : null}</div>
          : <div className={cx(box, 'grid place-items-center text-muted')}><Icon name="storefront" size={40} /></div>}
      {p?.plug === 'no' && p.why && !sending ? <p className="text-[14px]">{p.why}</p> : null}
      {readOnly ? null : <><div className="flex gap-3">{phone ? pick(() => open({ do: 'add-front', shop: shop.id })) : <PickFiles one onFiles={add}>{pick}</PickFiles>}{p ? <Button look="danger" icon="delete" className="flex-1" disabled={!canSave || !!sending} onClick={() => setAsking(true)}>Delete</Button> : null}</div>
        <p className="text-[13px] text-muted">The shop front only. No people.</p></>}
      {asking ? <Sheet title="Delete this photo?" icon="delete" danger onClose={() => setAsking(false)} onSubmit={() => void del.run()} footer={<><Button onClick={() => setAsking(false)}>Cancel</Button><Button look="danger" type="submit" busy={del.busy} disabled={!canSave}>Delete</Button></>}><p>You can't get it back.</p>{del.error ? <Notice look="out">{del.error.message}</Notice> : null}</Sheet> : null}
    </div>
  );
}
/** 8765550100 → 876-555-0100 */
export const localNumber = (v: string | null) => (v && /^\d{10}$/.test(v) ? `${v.slice(0, 3)}-${v.slice(3, 6)}-${v.slice(6)}` : v ?? '');
