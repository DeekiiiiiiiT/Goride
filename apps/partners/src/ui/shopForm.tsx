import { useRef, useState, type ReactNode } from 'react';
import { clock, PARISHES } from '../lib/format';
import type { Hours, Shop } from '../lib/types';
import { SelectField, Switch, TextField } from './kit';
import { isApp } from '../lib/phone';
import { ShopMap, UseMyLocation } from './map';

export type ShopValues = { name: string; address: string; parish: string; phone: string; hours: Hours; /** null until the pin is put down. */ lat: number | null; lng: number | null };
export const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']] as const;
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri'];
export const newShop = (name = '', parish = '', phone = ''): ShopValues => ({ name, address: '', parish, phone, lat: null, lng: null, hours: { ...Object.fromEntries(WEEK.map((d) => [d, ['08:00', '17:00']])), sat: ['08:00', '14:00'], sun: null } as Hours });
export const fromShop = (s: Shop): ShopValues => ({ name: s.name, address: s.address, parish: s.parish, phone: s.phone, hours: s.hours, lat: s.lat, lng: s.lng });
export function shopErrors(v: ShopValues): Record<string, string> {
  const e: Record<string, string> = {};
  if (v.name.trim().length < 2) e.name = 'Enter the shop name.';
  if (v.address.trim().length < 3) e.address = 'Enter the address.';
  if (!v.parish) e.parish = 'Choose a parish.';
  if (v.phone.replace(/\D/g, '').length < 7) e.phone = 'Enter a phone number.';
  if (v.lat === null || v.lng === null) e.lat = 'Put the pin on the shop.';
  for (const [d, label] of DAYS) { const h = v.hours[d]; if (h && !(h[0] && h[1] && h[0] < h[1])) e.hours = `${label}: closing time must be after opening time.`; }
  return e;
}
/** After a refused Next or Save: the first message comes on screen, even when its box is far up or down the form. */
export const showError = () => requestAnimationFrame(() => document.querySelector('main [role="alert"], form [role="alert"], [role="alert"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
export const ParishField = ({ value, onChange, error, disabled }: { value: string; onChange: (v: string) => void; error?: string; disabled?: boolean }) => <SelectField label="Parish" value={value} disabled={disabled} error={error} onChange={(e) => onChange(e.target.value)}><option value="" disabled>Choose a parish</option>{PARISHES.map((p) => <option key={p}>{p}</option>)}</SelectField>;
const same = (h: Hours) => WEEK.every((d) => JSON.stringify(h[d]) === JSON.stringify(h.mon));

export function ShopFields({ value, set, errors, readOnly, plug }: { value: ShopValues; set: (v: ShopValues) => void; errors: Record<string, string>; readOnly?: boolean; /** On Roam Plug: the card, or the line that says it. */ plug?: ReactNode }) {
  const [weekday, setWeekday] = useState(() => same(value.hours));
  // The location can take seconds to arrive: it joins what the form holds then.
  const now = useRef({ value, set }); now.current = { value, set };
  const put = (p: Partial<ShopValues>) => now.current.set({ ...now.current.value, ...p });
  const putDay = (days: readonly string[], h: [string, string] | null) => put({ hours: { ...value.hours, ...Object.fromEntries(days.map((d) => [d, h])) } });
  const rows: { key: string; label: string; days: readonly string[] }[] = weekday ? [{ key: 'mon', label: 'Mon–Fri', days: WEEK }, { key: 'sat', label: 'Sat', days: ['sat'] }, { key: 'sun', label: 'Sun', days: ['sun'] }] : DAYS.map(([d, label]) => ({ key: d, label, days: [d] }));
  return (
    <div className="grid gap-4 md:grid-cols-[7fr_5fr] md:gap-6">
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        <section className="card grid gap-4 p-4 md:grid-cols-2 md:p-6">
          <TextField label="Shop name" wrapClass="md:col-span-2" maxLength={80} readOnly={readOnly} value={value.name} error={errors.name} onChange={(e) => put({ name: e.target.value })} />
          <TextField label="Address" wrapClass="md:col-span-2" maxLength={200} autoComplete="street-address" readOnly={readOnly} value={value.address} error={errors.address} onChange={(e) => put({ address: e.target.value })} />
          <ParishField value={value.parish} disabled={readOnly} error={errors.parish} onChange={(parish) => put({ parish })} />
          <TextField label="Phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} readOnly={readOnly} value={value.phone} error={errors.phone} onChange={(e) => put({ phone: e.target.value })} />
        </section>
        <section className="card flex flex-col p-4 md:p-6">
          <h2>Opening hours</h2>
          {readOnly ? null : <div className="flex items-center justify-between"><span className="text-[14px]">Same every weekday</span><Switch label="Same every weekday" on={weekday} onChange={(on) => { setWeekday(on); if (on) putDay(WEEK, value.hours.mon); }} /></div>}
          {rows.map((r) => { const h = value.hours[r.key]; return (
            <div key={r.key} className="flex min-h-[60px] flex-wrap items-center gap-2 border-t border-line py-1.5 md:border-t-0 md:[&:nth-of-type(2)]:border-t">
              <span className="w-14 shrink-0 text-[14px] text-muted md:text-ink">{r.label}</span>
              {readOnly ? <span className="ml-auto text-[14px]">{h ? `${clock(h[0])} – ${clock(h[1])}` : 'Closed'}</span> : <>
                <Switch label={`${r.label}: open`} on={!!h} onChange={(on) => putDay(r.days, on ? ['08:00', '17:00'] : null)} />
                {h ? <span className="flex w-full items-center gap-1.5 sm:ml-auto sm:w-auto"><input type="time" aria-label={`${r.label} opens`} value={h[0]} onChange={(e) => putDay(r.days, [e.target.value, h[1]])} className="field min-w-0 flex-1 !px-2 !text-[15px] sm:!w-[134px] sm:flex-none md:!min-h-11" /><span className="text-muted">–</span><input type="time" aria-label={`${r.label} closes`} value={h[1]} onChange={(e) => putDay(r.days, [h[0], e.target.value])} className="field min-w-0 flex-1 !px-2 !text-[15px] sm:!w-[134px] sm:flex-none md:!min-h-11" /></span> : <span className="ml-auto text-[14px] text-muted">Closed</span>}
              </>}
            </div>); })}
          {errors.hours ? <p role="alert" className="text-[13px] text-danger">{errors.hours}</p> : null}
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
      <section className="card flex h-fit flex-col gap-3 p-4 md:p-6">
        <ShopMap label="Where the shop is" height={300} lat={value.lat} lng={value.lng} onMove={readOnly ? undefined : (lat, lng) => put({ lat, lng })} />
        {readOnly ? null : <>{/* The Android app doesn't ask for location: the map is tapped there. */}{isApp ? null : <UseMyLocation onFound={(lat, lng) => put({ lat, lng })} />}<p className="text-center text-[13px] text-muted">{value.lat === null ? isApp ? 'Tap the map where the shop is' : 'Or tap the map where the shop is' : 'Drag the pin to the shop door'}</p></>}
        {errors.lat || errors.lng ? <p role="alert" className="text-[13px] text-danger">Put the pin on the shop.</p> : null}
      </section>
      {plug}
      </div>
    </div>
  );
}
/** `shop.lat` → `lat`, for one part of a form. */
export const errorsFor = (all: Record<string, string>, part: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(`${part}.`)).map(([k, v]) => [k.slice(part.length + 1).split('.')[0], v]));
