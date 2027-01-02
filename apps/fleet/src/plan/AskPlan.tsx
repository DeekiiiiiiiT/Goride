/** Asking for a feature, a package or more photo reading (screens 2 to 4), and the pieces every plan screen shares. */
import React, { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { MoneyPopup, btn, headingFont, inputCls, labelCls } from '../components/money/moneyLook';
import { cn } from '../components/ui/utils';
import { usePermissions } from '../hooks/usePermissions';
import { CHARGED_BY, hasLid, jmd, lidCss, lookOf, shortName } from './planLook';
import { askPlan, type AskWhat, type Mine, type MineFeature, type MinePackage } from './planClient';
import { MINE_KEY, useMine } from './PlanContext';

/** What a customer gets, in a few words each. */
const GETS: Record<string, { say: string; gets: string[] }> = {
  fuel: { say: 'Every fill, checked', gets: ['Fills read from a photo', 'See who used what', 'Spot fuel that went missing'] },
  tolls: { say: 'Every toll, matched', gets: ['Tags and balances in one place', 'Tolls matched to trips', 'Passenger tolls paid back'] },
  driver_pay: { say: 'Pay drivers right, every week', gets: ['Each driver’s week worked out', 'Fuel and tolls taken into account', 'Close the week and pay'] },
  expenses: { say: 'Know where money goes', gets: ['Bills and receipts in one place', 'Repeating costs remembered', 'See each car’s costs'] },
  maintenance: { say: 'Never miss a service', gets: ['Know what each car needs next', 'Service papers read from a photo', 'The right part for your exact car'] },
  inventory: { say: 'Parts and kit, counted', gets: ['Know what you have and where', 'Each car’s kit checked', 'See what is running low'] },
  bank_cards: { say: 'Match every dollar', gets: ['Bank statements matched for you', 'Cards and balances together', 'See what is missing'] },
  statements: { say: 'Profit and loss, ready to print', gets: ['Profit and loss, ready to print', 'See what you own and owe'] },
  emailed_reports: { say: 'Reports in your inbox', gets: ['Sent by itself, every week or month', 'To anyone you choose'] },
  gas_card_updates: { say: 'Your cards, read for you', gets: ['Card balances kept up to date', 'New fills brought in each day'] },
  tracking: { say: 'See your cars’ real km', gets: ['Real km for each car', 'Was the car at the pump?'] },
  rental: { say: 'Rent out your cars', gets: ['Bookings on one calendar', 'Hand over and take back with photos', 'Deposits and payments'] },
};
export const wordsOf = (f: { key: string; words?: string }) => GETS[f.key] ?? { say: f.words ?? '', gets: f.words ? [f.words] : [] };

export function Sym({ name, className }: { name: string; className?: string }) {
  return <span aria-hidden className={cn('material-symbols-outlined', className)}>{name}</span>;
}
export function Tile({ feature, size = 44, tick, className }: { feature: string; size?: number; tick?: boolean; className?: string }) {
  const l = lookOf(feature);
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-[14px]', className)} style={{ width: size, height: size, background: l.tint, color: tick ? '#059669' : l.ink }}>
      <Sym name={tick ? 'check_circle' : l.icon} className={size >= 56 ? '!text-[32px]' : '!text-[24px]'} />
    </span>
  );
}
export function Gets({ list }: { list: string[] }) {
  return (
    <ul className="space-y-3">
      {list.map((g) => <li key={g} className="flex items-start gap-3 text-[15px] leading-6 text-[#475569] dark:text-slate-300"><Sym name="check_circle" className="!text-[24px] text-[#059669]" />{g}</li>)}
    </ul>
  );
}
/** J$4,000 a month, J$500 a tracked car, a month. Nothing at all when Roam has set no price. */
export const priceLine = (f?: MineFeature) => (f?.priceMinor == null ? null : `${jmd(f.priceMinor)}${CHARGED_BY[f.chargedBy ?? 'company']?.each ?? ''}${f.chargedBy && f.chargedBy !== 'company' ? ',' : ''} a month`);

/** What they would pay with a package: the server's sum on the cars counted now, and the extras it doesn't hold. */
function withPackage(mine: Mine, p: MinePackage): number | null {
  const t = mine.total;
  if (!t || p.comesToMinor == null) return null;
  const kept = [...t.extras, ...(t.later ?? [])].filter((e) => !p.features.includes(e.name));
  if (kept.some((e) => e.totalMinor == null)) return null;
  return p.comesToMinor + kept.reduce((a, e) => a + (e.totalMinor ?? 0), 0) + (t.readsMinor ?? 0);
}

/** Is this already with Roam (or, for staff, with their owner)? */
export const askedFor = (mine: Mine | undefined, feature: string) => !!mine && (mine.isOwner ? mine.requests : mine.team).some((r) => r.feature === feature && (r.state === 'asked' || r.state === 'team'));

export function AskPlan({ ask, name, onClose }: { ask: AskWhat; name: string; onClose: () => void }) {
  const owner = usePermissions().role === 'fleet_owner';
  const { data: mine } = useMine();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const key = useRef(crypto.randomUUID()); // pressed again after the signal dropped: the same ask, once
  const feature = ask.kind === 'feature' ? ask.feature : 'reads';
  const mineFeature = mine?.features.find((f) => f.key === feature);
  const pack = ask.kind === 'package' ? mine?.packages.find((p) => p.id === ask.packageId) : undefined;
  const have = new Set(mine?.features.filter((f) => f.state === 'on').map((f) => f.name));
  const gains = pack?.features.filter((n) => !have.has(n)) ?? [];
  const byName = new Map(mine?.features.map((f) => [f.name, f.key]));
  const total = mine && pack ? withPackage(mine, pack) : null;
  const price = priceLine(mineFeature);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await askPlan(key.current, owner ? 'ask' : 'team_ask', { ...ask, ...(note.trim() ? { note: note.trim() } : {}) });
      setSent(true);
      void qc.invalidateQueries({ queryKey: MINE_KEY });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <MoneyPopup open onOpenChange={onClose} title={owner ? 'We have your request' : 'Your owner will see this'} footer={<button type="button" className={btn.primary} onClick={onClose}>Done</button>}>
        <div className="flex justify-center"><Tile feature={feature} size={88} tick className="!rounded-[24px] [&>span]:!text-[48px]" /></div>
      </MoneyPopup>
    );
  }
  return (
    <MoneyPopup
      open
      onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}
      title={name}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Not now</button>
          <button type="button" className={btn.primary} onClick={() => void send()} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{busy ? 'Sending…' : owner ? 'Send' : 'Ask your owner'}</button>
        </>
      }
    >
      <div className="space-y-5">
        {ask.kind === 'package' ? (
          <>
            <Lid name={name} className="rounded-[18px]" />
            {gains.length ? (
              <div>
                <p className="mb-3 text-[14px] font-semibold text-[#475569] dark:text-slate-300">You get</p>
                <ul className="grid grid-cols-3 gap-3">
                  {gains.map((n) => <li key={n} className="flex flex-col items-center gap-2 text-center text-[13px] font-semibold text-[#0b1026] dark:text-slate-100"><Tile feature={byName.get(n) ?? ''} size={48} />{shortName(byName.get(n) ?? '', n)}</li>)}
                </ul>
              </div>
            ) : null}
            {total != null ? (
              <dl className="space-y-2 rounded-2xl bg-[#f5f6fe] p-4 text-[15px] tabular-nums dark:bg-slate-800/60">
                {mine?.total?.totalMinor != null ? <div className="flex justify-between gap-3"><dt>Now</dt><dd>{`${jmd(mine.total.totalMinor)} a month`}</dd></div> : null}
                <div className="flex justify-between gap-3 font-bold text-[#0b1026] dark:text-slate-50"><dt>{`With ${name}`}</dt><dd>{`${jmd(total)} a month`}</dd></div>
              </dl>
            ) : null}
          </>
        ) : (
          <>
            <Tile feature={feature} size={64} />
            {ask.kind === 'reads' ? null : <Gets list={wordsOf({ key: feature, words: mineFeature?.words }).gets} />}
            {owner && price ? <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{price}</p> : null}
          </>
        )}
        <label className="block">
          <span className={labelCls}>Anything we should know?</span>
          <input className={inputCls} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="You can leave this empty" />
        </label>
        {error ? <p role="alert" className="rounded-2xl bg-[#fff1f2] px-4 py-3 text-[15px] text-[#be123c]">{error}</p> : null}
      </div>
    </MoneyPopup>
  );
}

/** One thing that still works, or doesn't, when a plan is over. */
export function Can({ not, children }: { not?: boolean; children: React.ReactNode }) {
  return <p className="flex items-center gap-4 rounded-2xl bg-[#f5f6fe] px-5 py-4 text-[15px] leading-6 text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100"><Sym name={not ? 'cancel' : 'check_circle'} className={cn('shrink-0', not ? 'text-[#64748b] dark:text-slate-400' : 'text-[#059669]')} />{children}</p>;
}

/** The coloured lid of a package's toolbox. Their own plan always wears the Roam colours. */
export function Lid({ name, own, custom, centre, className, children }: { name: string; own?: boolean; custom?: boolean; centre?: boolean; className?: string; children?: React.ReactNode }) {
  return (
    <div className={cn('relative flex min-h-[72px] items-center gap-3 px-5 pt-1', centre ? 'justify-center pt-3' : 'justify-between', className)} style={{ background: own && !custom && !hasLid(name) ? 'linear-gradient(135deg, #4f46e5, #0ea5e9)' : lidCss(custom ? 'custom' : name, false, centre) }}>
      <span aria-hidden className="absolute left-1/2 top-2.5 h-[5px] w-11 -translate-x-1/2 rounded-full bg-white/80" />
      <h2 className="min-w-0 truncate text-[22px] font-bold text-white" style={headingFont}>{name}</h2>
      {children}
    </div>
  );
}
