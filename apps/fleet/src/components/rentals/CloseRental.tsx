/** Finishing a rental once the car is back (S7): the bill, the deposit, then Close. */
import React, { useState } from 'react';
import { Check as Tick, FileText, MoreHorizontal, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Rental } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { InfoTip } from '../phone/InfoTip';
import { BarIcon, NotOnPhone, PhoneActions, PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { sharePaper } from './sharePaper';
import type { Sheet } from './RentalPage';
import { btn, Busy, cardCls, headingFont, Note, OutAndBack, Problem, roundBtn, Row, StatusChip } from './rentalLook';
import { dayText, money, plural, rNumber } from './rentalTime';
import { chargeName } from './RentalMoneySheets';
import { useSave } from './rentalUse';

/** Every line of the bill. */
export function Bill({ rental: r, big }: { rental: Rental; big?: boolean }) {
  const m = r.money, live = r.charges.filter((c) => !c.undoes && !c.undone && !(c.pending && c.settled));
  const groups = [...live.filter((c) => !c.pending).reduce((a, c) => { const k = `${c.kind}|${chargeName(c)}`; a.set(k, { name: chargeName(c), kind: c.kind, minor: (a.get(k)?.minor ?? 0) + c.amountMinor, n: (a.get(k)?.n ?? 0) + 1 }); return a; }, new Map<string, { name: string; kind: string; minor: number; n: number }>()).values()];
  const mix = r.mix, lines: Array<[string, number]> = [];
  const whole = mix.total === m.hireMinor;
  if (whole && mix.months) lines.push([`${plural(mix.months * 30, 'day')} at ${money(r.monthMinor)} for 30`, mix.months * (r.monthMinor ?? 0)]);
  if (whole && mix.weeks) lines.push([`${plural(mix.weeks, 'week')} at ${money(r.weekMinor)}`, mix.weeks * (r.weekMinor ?? 0)]);
  if (whole && mix.days) lines.push([`${plural(mix.days, 'day')} at ${money(r.dayMinor)}`, mix.days * r.dayMinor]);
  if (!whole) lines.push([`Rental, ${plural(r.days, 'day')}`, m.hireMinor]);
  return (
    <div className="space-y-2.5">
      {lines.map(([k, v]) => <Row key={k} label={k}>{money(v)}</Row>)}
      {groups.map((g) => <Row key={g.kind + g.name} label={g.n > 1 ? `${g.name} × ${g.n}` : g.name} tone={g.kind === 'discount' ? 'good' : undefined}>{money(g.kind === 'discount' ? -g.minor : g.minor)}</Row>)}
      {live.filter((c) => c.pending).map((c) => <Row key={c.id} label={chargeName(c)}><span className="text-[#92400e]">To come</span></Row>)}
      <div className="space-y-2.5 border-t border-[#eef0f6] pt-2.5">
        <Row label="Total">{money(m.hireMinor + m.extrasMinor - m.discountsMinor)}</Row>
        <Row label="Paid">{money(m.paidMinor)}</Row>
        {m.refundedMinor ? <Row label="Given back">{money(m.refundedMinor)}</Row> : null}
        {m.depositUsedMinor ? <Row label="Paid from deposit">{money(m.depositUsedMinor)}</Row> : null}
        {m.writtenOffMinor ? <Row label="Written off">{money(m.writtenOffMinor)}</Row> : null}
        <Row label={m.owedMinor < 0 ? 'Paid ahead' : m.owedMinor > 0 ? 'Owes' : 'Paid up'} big={big !== false} tone={m.owedMinor > 0 ? 'bad' : 'good'}>{money(Math.abs(m.owedMinor))}</Row>
      </div>
    </div>
  );
}

export function CloseRental({ rental: r, onBack, open }: { rental: Rental; onBack: () => void; open: (s: Sheet) => void }) {
  const { can } = usePermissions();
  const phone = useIsMobile();
  const { save, busy, error } = useSave('close');
  const [sharing, setSharing] = useState(false);
  const m = r.money, owed = m.owedMinor, held = m.depositHeldMinor, canMoney = can('rentals.money');
  const waiting = r.charges.some((c) => c.pending && !c.settled && !c.undone && !c.undoes);
  const close = async () => { if (!(await save({ id: r.id, version: r.version }))) return; toast.success(`${rNumber(r.number)} is closed.`); onBack(); };
  const share = async () => { setSharing(true); await sharePaper(`/${r.id}/bill.pdf`, `Bill ${rNumber(r.number)}`); setSharing(false); };
  // One job at a time: pay what is owed, give the rest back, then close.
  const at = owed > 0 ? 1 : owed < 0 || held > 0 ? 2 : 3;
  const main = !canMoney ? null
    : owed > 0 ? (held > 0 ? <button type="button" className={btn.primary} onClick={() => open({ is: 'use_deposit' })}>Use deposit, {money(Math.min(owed, held))}</button> : <button type="button" className={btn.primary} onClick={() => open({ is: 'pay' })}>Take payment</button>)
      : owed < 0 ? <button type="button" className={btn.primary} onClick={() => open({ is: 'give_back' })}>Give back {money(-owed)}</button>
        : held > 0 ? <button type="button" className={btn.primary} onClick={() => open({ is: 'give_back', purpose: 'deposit' })}>Return deposit, {money(held)}</button>
          : <button type="button" className={btn.primary} disabled={busy || waiting} onClick={() => void close()}><Busy on={busy}>Close rental</Busy></button>;
  const more = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{phone ? <BarIcon label="More" icon={MoreHorizontal} /> : <button type="button" className={btn.secondary}><MoreHorizontal className="h-5 w-5" aria-hidden />More</button>}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[230px] rounded-2xl p-2 [&>*]:min-h-12 [&>*]:rounded-xl [&>*]:px-3 [&>*]:text-[15px] [&>*]:font-semibold">
        <DropdownMenuItem onSelect={() => void share()}>Share final bill</DropdownMenuItem>
        {canMoney ? <><DropdownMenuItem onSelect={() => open({ is: 'pay' })}>Take payment</DropdownMenuItem><DropdownMenuItem onSelect={() => open({ is: 'charge' })}>Add charge</DropdownMenuItem><DropdownMenuItem onSelect={() => open({ is: 'charge', start: 'discount' })}>Add discount</DropdownMenuItem></> : null}
        {canMoney && held > 0 && owed > 0 ? null : canMoney && held > 0 ? <DropdownMenuItem onSelect={() => open({ is: 'give_back', purpose: 'deposit' })}>Return deposit</DropdownMenuItem> : null}
        {can('rentals.override') && owed > 0 ? <DropdownMenuItem className="!text-[#be123c]" onSelect={() => open({ is: 'write_off' })}>Write off what is owed</DropdownMenuItem> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return (
    <div className="mx-auto max-w-[1000px] space-y-5" data-testid="close-rental">
      <PhoneTitle title="Close rental" cross onBack={onBack} nav={false} /><PhoneActions>{more}</PhoneActions>
      <NotOnPhone><div className="flex items-center gap-4"><button type="button" aria-label="Close" className={roundBtn} onClick={onBack}><X className="h-5 w-5" aria-hidden /></button><h1 className="flex-1 text-[32px] font-extrabold leading-10" style={headingFont}>Close rental {rNumber(r.number)}</h1>{more}</div></NotOnPhone>
      <section className={cn(cardCls, 'space-y-3')}><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-[17px]">{r.car.plate} {r.car.name} {r.car.year}</strong><StatusChip status={r.status === 'returned' ? 'returned' : r.status} /></div><OutAndBack startAt={r.outAt ?? r.startAt} dueAt={r.backAt ?? r.dueAt} /><Row label="Renter">{r.renter.name}</Row></section>
      <div className="grid items-start gap-5 md:grid-cols-[1.4fr_1fr]">
        <section className={cardCls}><h2 className="mb-4 text-[18px] font-bold" style={headingFont}>Final bill</h2><Bill rental={r} /></section>
        <div className="space-y-4">
          <section className="space-y-1 rounded-[24px] bg-[#f3f0ff] p-5"><h2 className="flex items-center gap-2 text-[16px] font-bold text-[#5b21b6]"><ShieldCheck className="h-5 w-5" aria-hidden />Deposit held</h2><p className="text-[28px] font-extrabold leading-9 tabular-nums" style={headingFont}>{money(held)}</p>{held > 0 && owed > 0 ? <p className="text-[14px] text-[#475569]">{held > owed ? `After the bill, ${money(held - owed)} goes back` : 'All of it goes to the bill'}</p> : null}</section>
          {r.tollsUntil ? <p className="flex items-center gap-2 px-1 text-[14px] text-[#475569]">Tolls can still arrive until {dayText(r.tollsUntil)}<InfoTip label="About late tolls">Keep the deposit until then if this renter used the highway. A toll that comes after closing opens the rental again.</InfoTip></p> : null}
          {waiting ? <Note tone="amber">A damage cost is still to come. Enter it before you close.</Note> : null}
          <ol className="space-y-2">{['Pay what is owed', 'Return the deposit', 'Close'].map((s, i) => <li key={s} aria-current={at === i + 1 ? 'step' : undefined} className={cn('flex min-h-12 items-center gap-3 rounded-2xl border px-4 text-[15px] font-semibold', at === i + 1 ? 'border-[#4f46e5] bg-[#eef0ff] text-[#3730a3]' : 'border-[#e2e6f0] bg-white text-[#475569]')}><span aria-hidden className={cn('flex h-6 w-6 items-center justify-center rounded-full text-[13px]', at > i + 1 ? 'bg-[#d1fae5] text-[#065f46]' : 'bg-white')}>{at > i + 1 ? <Tick className="h-4 w-4" /> : i + 1}</span>{s}</li>)}</ol>
          {canMoney ? null : <Note tone="amber">Someone who handles money closes the rental.</Note>}
          <Problem fail={error} onRetry={() => void close()} />
          {phone ? null : <div className="grid gap-3">{main}<button type="button" className={btn.secondary} disabled={sharing} onClick={() => void share()}><FileText className="h-5 w-5" aria-hidden />{sharing ? 'Getting it…' : 'Share final bill'}</button></div>}
        </div>
      </div>
      {phone && main ? <PhoneFooter><div className="grid w-full">{main}</div></PhoneFooter> : null}
    </div>
  );
}
