import type { ShopPlug } from '../lib/types';
import { Badge, Icon, Switch, TextField, Tip } from './kit';

/** Said before a shop is made. The switch is on the shop's own page afterwards. */
export const PLUG_LINE = "Customers see this shop, its prices and what's in stock on Roam Plug. You can turn it off.";

const LOOK: Record<ShopPlug['state'], ['ok' | 'low' | 'out' | 'plain', string]> = {
  showing: ['ok', 'Showing'], waiting: ['low', "Waiting for Roam's check"], no: ['out', 'Roam said no'], no_pin: ['low', 'Needs a pin'], off: ['plain', 'Off'], paused: ['plain', 'Not showing'],
};
export const PlugBadge = ({ plug, short }: { plug: ShopPlug; short?: boolean }) => <Badge look={LOOK[plug.state][0]}>{short ? `Roam Plug: ${LOOK[plug.state][1].replace("Waiting for Roam's check", 'waiting')}` : LOOK[plug.state][1]}</Badge>;

const SEEN: [string, string][] = [['storefront', 'Name, address and hours'], ['call', 'Phone and WhatsApp'], ['sell', 'Parts and prices'], ['inventory_2', 'In stock, never how many']];

export type PlugValues = { on: boolean; whatsapp: string };
/** "On Roam Plug", in the shop's form. It saves with the rest of the form. */
export function PlugCard({ plug, value, set, error, readOnly }: { plug: ShopPlug; value: PlugValues; set: (v: PlugValues) => void; error?: string; readOnly?: boolean }) {
  return (
    <section aria-label="On Roam Plug" className="card flex h-fit flex-col gap-3 p-4 md:p-6">
      <div className="flex min-h-12 items-center gap-2"><h2>On Roam Plug</h2><Tip>Car owners find this shop and its parts in the Roam Plug app.</Tip>{readOnly ? null : <span className="ml-auto"><Switch label="On Roam Plug" on={value.on} onChange={(on) => set({ ...value, on })} /></span>}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><PlugBadge plug={plug} />{plug.shownAs ? <span className="text-[13px] text-muted">Customers still see “{plug.shownAs}”</span> : null}</div>
      {plug.why ? <p className="text-[14px]">{plug.why}</p> : null}
      {readOnly && !plug.whatsapp ? null : <TextField label="WhatsApp number" tip="Customers can message this number. Leave it empty for calls only." type="tel" inputMode="tel" maxLength={30} readOnly={readOnly} value={value.whatsapp} error={error} onChange={(e) => set({ ...value, whatsapp: e.target.value })} />}
      <div><p className="mb-1 text-[13px] font-medium text-muted">Customers see</p><ul>{SEEN.map(([icon, text]) => <li key={text} className="flex min-h-11 items-center gap-3 border-b border-line text-[14px] last:border-0"><Icon name={icon} size={20} className="text-primary" />{text}</li>)}</ul></div>
    </section>
  );
}
/** 8765550100 → 876-555-0100 */
export const localNumber = (v: string | null) => (v && /^\d{10}$/.test(v) ? `${v.slice(0, 3)}-${v.slice(3, 6)}-${v.slice(6)}` : v ?? '');
