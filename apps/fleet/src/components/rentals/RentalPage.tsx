/** One rental (S4): the boarding pass, one main button, and everything about it. */
import React, { useState } from 'react';
import { AlarmClock, Banknote, CalendarDays, CarFront, ChevronRight, CircleX, FileText, KeyRound, MapPin, MoreHorizontal, NotebookPen, Percent, Plus, Receipt, RefreshCw, Scale, Share2, ShieldCheck, Ticket, Undo2, X, XCircle, type LucideIcon } from 'lucide-react';
import type { Charge, Handover, Payment, Rental } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { BarIcon, NotOnPhone, PhoneActions, PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { Bill, CloseRental } from './CloseRental';
import { HandOver } from './HandOver';
import { openPaper, sharePaper } from './sharePaper';
import { ChangeCar, ChangeDates, EndBooking, NoteSheet, UndoHandOver } from './RentalActionSheets';
import { AddCharge, AddTicket, chargeName, EnterCost, GiveBack, payName, PhotoRow, ReceiptSheet, SettleSheet, TakePayment, UndoSheet, UseDeposit, WriteOff } from './RentalMoneySheets';
import { SwapCar } from './SwapCar';
import { TakeBack } from './TakeBack';
import { MarkList } from './CarCheckSteps';
import { SavedPhoto, btn, CallButton, Card, DepositLine, headingFont, Initials, Note, Pass, roundBtn, Row, rowStatus, RSheet, smallBtn, StatusChip, Tag, titleCls } from './rentalLook';
import { dateText, dayText, FUEL, initials, METHOD_NAME, money, plural, rNumber, whenText } from './rentalTime';
import { useRental, useRentalRoute } from './rentalUse';

export type Sheet =
  | { is: 'pay'; purpose?: 'rental' | 'deposit' } | { is: 'receipt'; id: string; fresh?: boolean } | { is: 'undo_pay'; payment: Payment } | { is: 'undo_charge'; charge: Charge } | { is: 'give_back'; purpose?: 'rental' | 'deposit' } | { is: 'charge'; start?: 'discount' }
  | { is: 'cost'; charge: Charge } | { is: 'photos'; handover: Handover }
  | { is: 'ticket' | 'use_deposit' | 'write_off' | 'settle' | 'dates' | 'car' | 'cancel' | 'no_show' | 'note' | 'undo_out' | 'more' };
type Tab = 'money' | 'trip' | 'papers' | 'tolls' | 'history';
const TABS: Array<{ id: Tab; name: string }> = [{ id: 'money', name: 'Money' }, { id: 'trip', name: 'Trip' }, { id: 'papers', name: 'Papers' }, { id: 'tolls', name: 'Tolls' }, { id: 'history', name: 'History' }];
const EVENT: Record<string, string> = {
  booked: 'Booked', dates_changed: 'Dates changed', car_changed: 'Car changed', hand_over_started: 'Hand over started', handed_over: 'Handed over', hand_over_undone: 'Hand over undone', take_back_started: 'Take back started', taken_back: 'Taken back', closed: 'Closed', opened_again: 'Opened again',
  cancelled: 'Cancelled', no_show: 'Not picked up', note_changed: 'Note changed', payment_undone: 'Payment undone', charge_undone: 'Charge taken off', charge_lowered: 'Charge lowered',
};
/** Money has its own rows in the history, with the full figures. */
const MONEY_EVENT = new Set(['payment', 'refund', 'deposit_in', 'deposit_out', 'deposit_used', 'write_off', 'charge', 'discount']);
const plainly = (detail: string | null) => detail?.replace(/\b(\d{4,7}) km/g, (_, n: string) => `${Number(n).toLocaleString('en-US')} km`).replace(/fuel (\d)\/8/g, (_, n: string) => `fuel ${FUEL[Number(n)].toLowerCase()}`) ?? null;

export function RentalPage({ id, onNavigate }: { id: string; onNavigate: (page: string) => void }) {
  const { at, go, back } = useRentalRoute();
  const { can } = usePermissions();
  const phone = useIsMobile();
  const read = useRental('rental', { id }, { every: 60_000 }), r = read.data;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const job = at.get('do');
  const home = () => back({ tab: 'bookings' });
  if (read.isPending) return <><PhoneTitle title="Rental" onBack={home} /><StateLoading label="Loading the rental" /></>;
  if (!r) return <><PhoneTitle title="Rental" onBack={home} /><StateError title="This rental didn't open" message={read.error?.message} onRetry={() => void read.refetch()} /><NotOnPhone><div className="mt-4 text-center"><button type="button" className={btn.secondary} onClick={home}>Back to Rentals</button></div></NotOnPhone></>;
  const toRental = () => go({ rental: id }, { replace: true });
  const manage = can('rentals.manage'), canMoney = can('rentals.money');
  const sheets = <Sheets r={r} sheet={sheet} set={setSheet} />;
  // Hand over shows its own "Handed over" page after the status has changed.
  if (job === 'out' && manage && (r.status === 'booked' || r.status === 'out')) return <HandOver rental={r} onClose={toRental} onOpenCar={can('nav.vehicles') ? () => onNavigate('vehicles') : undefined} />;
  if (job === 'in' && manage && r.status === 'out') return <TakeBack rental={r} onClose={toRental} onDone={(next) => { toRental(); if (next === 'shop' && can('nav.maintenance')) onNavigate('maintenance-hub'); }} />;
  if (job === 'swap' && manage && r.status === 'out') return <SwapCar rental={r} onClose={toRental} />;
  if (job === 'close' && r.status === 'returned') return <><CloseRental rental={r} onBack={toRental} open={setSheet} />{sheets}</>;

  const status = rowStatus(r), m = r.money, tab = TABS.find((t) => t.id === at.get('part'))?.id ?? 'money';
  const settle = (r.status === 'cancelled' || r.status === 'no_show') && (m.owedMinor !== 0 || m.depositHeldMinor > 0);
  const started = r.handovers.some((h) => !h.doneAt && !h.undoneAt && h.kind === (r.status === 'out' ? 'in' : 'out'));
  const main = r.status === 'booked' && manage ? <button type="button" className={btn.primary} onClick={() => go({ rental: id, do: 'out' })}><KeyRound className="h-5 w-5" aria-hidden />{started ? 'Carry on hand over' : 'Hand over'}</button>
    : r.status === 'out' && manage ? <button type="button" className={btn.primary} onClick={() => go({ rental: id, do: 'in' })}><Undo2 className="h-5 w-5" aria-hidden />{started ? 'Carry on take back' : 'Take back'}</button>
      : r.status === 'returned' ? <button type="button" className={btn.primary} onClick={() => go({ rental: id, do: 'close' })}>Close rental</button>
        : settle && canMoney ? <button type="button" className={btn.primary} onClick={() => setSheet(m.owedMinor > m.depositHeldMinor ? { is: 'pay' } : { is: 'settle' })}><Scale className="h-5 w-5" aria-hidden />Settle</button> : null;
  const tolls = r.charges.filter((c) => ['toll', 'ticket'].includes(c.kind) && !c.undoes);
  const seen = r.status === 'out' ? tolls.filter((c) => c.toll?.precision !== 'date_only' && c.toll).sort((a, b) => b.toll!.at.localeCompare(a.toll!.at))[0]?.toll : null;
  const alerts = (
    <>
      {r.overdue ? <Note tone="rose" icon={AlarmClock} role="status">Was due {whenText(r.dueAt)}.{r.nextBooking ? ` Next booking: ${rNumber(r.nextBooking.number)}, ${dayText(r.nextBooking.startAt)}.` : ''}</Note> : null}
      {r.status === 'booked' && (r.carNotBack || r.clash) ? <Note tone="amber" icon={CarFront} role="status"><span className="flex flex-wrap items-center justify-between gap-2">{r.carNotBack ? "The car isn't back yet." : r.clash === 'shop' ? 'The car is in the shop on these dates.' : 'The car is off the road on these dates.'}{manage ? <button type="button" className={smallBtn} onClick={() => setSheet({ is: 'car' })}>Change car</button> : null}</span></Note> : null}
    </>
  );
  const moneyCard = <Card title={phone ? undefined : 'Money'}><Bill rental={r} /><div className="mt-4 space-y-2 border-t border-[#eef0f6] pt-3">{m.depositHeldMinor || r.status === 'returned' ? <DepositLine right={money(m.depositHeldMinor)}>Deposit held</DepositLine> : null}{(r.status === 'booked' || r.status === 'out') && m.depositHeldMinor < r.depositDueMinor ? <DepositLine right={money(r.depositDueMinor - m.depositHeldMinor)}>Deposit to take</DepositLine> : null}</div>{canMoney && phone && r.status !== 'closed' && !settle ? <button type="button" className={cn(btn.secondary, 'mt-4 w-full')} onClick={() => setSheet({ is: 'pay' })}><Banknote className="h-5 w-5" aria-hidden />Take payment</button> : null}</Card>;
  const body: Record<Tab, React.ReactNode> = {
    money: <>{moneyCard}<Payments r={r} open={setSheet} /><Extras r={r} open={setSheet} money={canMoney} /></>,
    trip: <Trip r={r} open={setSheet} />, papers: <PapersTab r={r} go={(renter) => go({ renter })} />, tolls: <Tolls r={r} open={setSheet} money={canMoney} />, history: <History r={r} />,
  };
  const title = rNumber(r.number);
  const actions = moreActions(r, { manage, canMoney, override: can('rentals.override') });
  return (
    <div className="space-y-5" data-testid="rental-page">
      <PhoneTitle title={title} onBack={home} nav={false} />
      {actions.length ? <PhoneActions><BarIcon label="More" icon={MoreHorizontal} onClick={() => setSheet({ is: 'more' })} /></PhoneActions> : null}
      <NotOnPhone>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-label="Back to Rentals" className={roundBtn} onClick={home}><X className="h-5 w-5" aria-hidden /></button>
          <h1 className="mr-auto flex items-center gap-3 text-[32px] font-extrabold leading-10" style={headingFont}>{title}<StatusChip status={status} /></h1>
          {canMoney && r.status !== 'closed' && !settle ? <button type="button" className={btn.secondary} onClick={() => setSheet({ is: 'pay' })}><Banknote className="h-5 w-5" aria-hidden />Take payment</button> : null}
          {actions.length ? <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className={btn.secondary}><MoreHorizontal className="h-5 w-5" aria-hidden />More</button></DropdownMenuTrigger><DropdownMenuContent align="end" className="max-h-[70vh] min-w-[240px] overflow-y-auto rounded-2xl p-2">{actions.map((a) => <DropdownMenuItem key={a.name} className={cn('min-h-11 gap-3 rounded-xl px-3 text-[15px] font-semibold', a.bad && '!text-[#be123c]')} onSelect={() => a.sheet ? setSheet(a.sheet) : go({ rental: id, do: a.job! })}><a.icon className={cn('h-5 w-5', a.bad && '!text-[#be123c]')} aria-hidden />{a.name}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu> : null}
          {main}
        </div>
      </NotOnPhone>
      {phone ? (
        <Pass car={r.car} chip={<StatusChip status={status} />} startAt={r.outAt ?? r.startAt} dueAt={r.backAt ?? r.dueAt} days={r.days}>
          <div className="flex items-center gap-3"><Initials className="h-10 w-10">{initials(r.renter.name)}</Initials><button type="button" onClick={() => go({ renter: r.renter.id })} className="min-h-12 min-w-0 flex-1 text-left text-[16px] font-bold">{r.renter.name}<span className="block text-[13px] font-semibold text-[#4338ca]">Open renter</span></button><CallButton phone={r.renter.phone} name={r.renter.name} /></div>
          {seen ? <p className="mt-2 flex items-center gap-1.5 text-[13px] text-[#475569]"><MapPin className="h-4 w-4" aria-hidden />Last seen {seen.place}, {whenText(seen.at)}</p> : null}
        </Pass>
      ) : (
        <Pass slim car={r.car} startAt={r.outAt ?? r.startAt} dueAt={r.backAt ?? r.dueAt} days={r.days}>
          <Initials>{initials(r.renter.name)}</Initials><span className="min-w-0 flex-1"><button type="button" onClick={() => go({ renter: r.renter.id })} className="block min-h-11 text-left text-[16px] font-bold leading-6 hover:text-[#4338ca]">{r.renter.name}<span className="block text-[14px] font-normal text-[#475569]">{r.renter.phone}</span></button>{seen ? <span className="flex items-center gap-1 text-[13px] text-[#475569]"><MapPin className="h-4 w-4" aria-hidden />{seen.place}, {whenText(seen.at)}</span> : null}</span><CallButton phone={r.renter.phone} name={r.renter.name} />
        </Pass>
      )}
      {alerts}
      {phone ? (
        <>
          <div role="tablist" aria-label="About this rental" className="flex gap-1 rounded-2xl bg-[#e9ecf8] p-1">{TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => go({ part: t.id === 'money' ? null : t.id }, { keep: true, replace: true })} className={cn('min-h-12 flex-1 rounded-xl text-[14px] font-semibold', tab === t.id ? 'bg-white text-[#3730a3] shadow-sm' : 'text-[#475569]')}>{t.name}</button>)}</div>
          <div className="space-y-4" role="tabpanel">{body[tab]}</div>
          {main ? <PhoneFooter><div className="grid w-full">{main}</div></PhoneFooter> : null}
        </>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2"><div className="space-y-5">{body.money}{body.tolls}</div><div className="space-y-5">{body.trip}{body.papers}{body.history}</div></div>
      )}
      {sheet?.is === 'more' ? <RSheet title={title} about={r.renter.name} onClose={() => setSheet(null)}><ul className="space-y-1">{actions.map((a) => <li key={a.name}><button type="button" onClick={() => (a.sheet ? setSheet(a.sheet) : (setSheet(null), go({ rental: id, do: a.job! })))} className={cn('flex min-h-[52px] w-full items-center gap-4 rounded-2xl px-3 text-left text-[16px] font-semibold active:bg-[#f5f6fe]', a.bad ? 'text-[#be123c]' : 'text-[#0b1026]')}><a.icon className="h-5 w-5" aria-hidden />{a.name}<ChevronRight className="ml-auto h-5 w-5 text-[#94a3b8]" aria-hidden /></button></li>)}</ul></RSheet> : null}
      {sheets}
    </div>
  );
}

type Act = { name: string; icon: LucideIcon; sheet?: Sheet; job?: string; bad?: boolean };
function moreActions(r: Rental, c: { manage: boolean; canMoney: boolean; override: boolean }): Act[] {
  const s = r.status, live = s === 'booked' || s === 'out', m = r.money, out: Act[] = [];
  const add = (ok: boolean, a: Act) => { if (ok) out.push(a); };
  add(c.manage && live, { name: 'Change dates', icon: CalendarDays, sheet: { is: 'dates' } });
  add(c.manage && s === 'booked', { name: 'Change car', icon: RefreshCw, sheet: { is: 'car' } });
  add(c.manage && s === 'out', { name: 'Change car', icon: RefreshCw, job: 'swap' });
  add(c.canMoney && live && m.depositHeldMinor < r.depositDueMinor, { name: 'Take deposit', icon: ShieldCheck, sheet: { is: 'pay', purpose: 'deposit' } });
  add(c.canMoney && (live || s === 'returned') && m.owedMinor < 0, { name: 'Give money back', icon: Undo2, sheet: { is: 'give_back' } });
  add(c.canMoney && s === 'returned' && m.owedMinor <= 0 && m.depositHeldMinor > 0, { name: 'Return deposit', icon: ShieldCheck, sheet: { is: 'give_back', purpose: 'deposit' } });
  add(c.canMoney && ['booked', 'out', 'returned', 'closed'].includes(s), { name: 'Add charge', icon: Plus, sheet: { is: 'charge' } });
  add(c.canMoney && ['booked', 'out', 'returned'].includes(s), { name: 'Add discount', icon: Percent, sheet: { is: 'charge', start: 'discount' } });
  add(c.canMoney && ['out', 'returned', 'closed'].includes(s), { name: 'Add ticket', icon: Ticket, sheet: { is: 'ticket' } });
  add(c.manage, { name: 'Note and pickup place', icon: NotebookPen, sheet: { is: 'note' } });
  add(c.override && s === 'returned' && m.owedMinor > 0, { name: 'Write off', icon: XCircle, sheet: { is: 'write_off' }, bad: true });
  add(c.override && r.canUndoHandOver, { name: 'Undo hand over', icon: CircleX, sheet: { is: 'undo_out' }, bad: true });
  add(c.manage && s === 'booked', { name: 'Not picked up', icon: CarFront, sheet: { is: 'no_show' }, bad: true });
  add(c.manage && s === 'booked', { name: 'Cancel booking', icon: CircleX, sheet: { is: 'cancel' }, bad: true });
  return out;
}

function Sheets({ r, sheet, set }: { r: Rental; sheet: Sheet | null; set: (s: Sheet | null) => void }) {
  const p = { rental: r, onClose: () => set(null) };
  switch (sheet?.is) {
    case 'pay': return <TakePayment {...p} purpose={sheet.purpose} onSaved={(id) => set({ is: 'receipt', id, fresh: true })} />;
    case 'receipt': return <ReceiptSheet {...p} paymentId={sheet.id} fresh={sheet.fresh} onUndo={() => set({ is: 'undo_pay', payment: r.payments.find((x) => x.id === sheet.id)! })} />;
    case 'undo_pay': return <UndoSheet {...p} payment={sheet.payment} />;
    case 'undo_charge': return <UndoSheet {...p} charge={sheet.charge} />;
    case 'give_back': return <GiveBack {...p} purpose={sheet.purpose} />;
    case 'charge': return <AddCharge {...p} start={sheet.start} />;
    case 'cost': return <EnterCost chargeId={sheet.charge.id} about={`${rNumber(r.number)} · ${chargeName(sheet.charge)}${sheet.charge.note ? `, ${sheet.charge.note}` : ''}`} photos={sheet.charge.photos} onClose={p.onClose} />;
    case 'photos': return <PhotosSheet h={sheet.handover} onClose={p.onClose} />;
    case 'ticket': return <AddTicket {...p} />;
    case 'use_deposit': return <UseDeposit {...p} />;
    case 'write_off': return <WriteOff {...p} />;
    case 'settle': return <SettleSheet {...p} />;
    case 'dates': return <ChangeDates {...p} />;
    case 'car': return <ChangeCar {...p} />;
    case 'cancel': return <EndBooking {...p} how="cancel" />;
    case 'no_show': return <EndBooking {...p} how="no_show" />;
    case 'note': return <NoteSheet {...p} />;
    case 'undo_out': return <UndoHandOver {...p} />;
    default: return null;
  }
}

function Payments({ r, open }: { r: Rental; open: (s: Sheet) => void }) {
  return (
    <Card title="Payments">{!r.payments.length ? <p className="text-[15px] text-[#475569]">Nothing paid yet.</p> : (
      <ul>{[...r.payments].reverse().map((p) => {
        const back = (p.kind === 'refund' || p.kind === 'deposit_out') !== Boolean(p.undoes);
        return <li key={p.id}><button type="button" onClick={() => open({ is: 'receipt', id: p.id })} className="flex min-h-[60px] w-full items-center gap-3 border-b border-[#f1f3f9] py-2 text-left last:border-b-0 hover:bg-[#fafbff]"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef0ff] text-[#4338ca]">{p.receipt ? <Receipt className="h-5 w-5" /> : <Banknote className="h-5 w-5" />}</span><span className="min-w-0 flex-1"><span className={cn('block text-[15px] font-bold', p.undone && 'text-[#64748b] line-through')}>{payName(p)}</span><span className="block text-[13px] text-[#475569]">{dayText(p.paidOn)}{p.method ? ` · ${METHOD_NAME[p.method]}` : ''}{p.banked ? ' · In the bank' : ''}</span></span><span className={cn('text-[15px] font-bold tabular-nums', (p.undone || p.undoes) && 'text-[#64748b]')}>{money(back ? -p.amountMinor : p.amountMinor)}</span><ChevronRight className="h-5 w-5 text-[#94a3b8]" aria-hidden /></button></li>;
      })}</ul>
    )}</Card>
  );
}

function Extras({ r, open, money: can }: { r: Rental; open: (s: Sheet) => void; money: boolean }) {
  const list = r.charges.filter((c) => !['toll', 'ticket'].includes(c.kind) && !c.undoes);
  if (!list.length) return null;
  return <Card title="Extra charges"><ul>{list.map((c) => <ChargeRow key={c.id} c={c} open={open} can={can && r.status !== 'closed'} />)}</ul></Card>;
}
function ChargeRow({ c, open, can }: { c: Charge; open: (s: Sheet) => void; can: boolean }) {
  const sum = c.sum ?? c.note ?? c.reason;
  return (
    <li className="space-y-2 border-b border-[#f1f3f9] py-3 last:border-b-0">
      <div className="flex items-start gap-3"><span className="min-w-0 flex-1"><span className={cn('block text-[15px] font-bold', c.undone && 'text-[#64748b] line-through')}>{chargeName(c)}</span>{sum ? <span className="block text-[13px] text-[#475569]">{sum}</span> : null}<span className="block text-[13px] text-[#64748b]">{c.toll ? (c.toll.precision === 'date_only' ? dayText(c.toll.at) : whenText(c.toll.at)) : c.happenedAt ? whenText(c.happenedAt) : dayText(c.at)}{c.undone ? ' · Taken off' : ''}</span></span><span className={cn('text-[15px] font-bold tabular-nums', c.undone && 'text-[#64748b]')}>{c.pending ? (c.settled ? 'Entered' : 'To come') : money(c.kind === 'discount' ? -c.amountMinor : c.amountMinor)}</span></div>
      <PhotoRow photos={c.photos} />
      {can && !c.undone && !c.settled ? <div className="flex gap-2">{c.pending ? <button type="button" className={smallBtn} onClick={() => open({ is: 'cost', charge: c })}>Enter cost</button> : c.kind === 'toll' ? null : <button type="button" className={smallBtn} onClick={() => open({ is: 'undo_charge', charge: c })}>Take off</button>}</div> : null}
    </li>
  );
}
function Tolls({ r, open, money: can }: { r: Rental; open: (s: Sheet) => void; money: boolean }) {
  const list = r.charges.filter((c) => ['toll', 'ticket'].includes(c.kind) && !c.undoes), total = list.filter((c) => !c.undone).reduce((a, c) => a + c.amountMinor, 0);
  return <Card title="Tolls and tickets" right={total ? <strong className="tabular-nums">{money(total)}</strong> : undefined}>{list.length ? <ul>{list.map((c) => <ChargeRow key={c.id} c={c} open={open} can={can && r.status !== 'closed'} />)}</ul> : <p className="text-[15px] text-[#475569]">None yet.</p>}{can && ['out', 'returned', 'closed'].includes(r.status) ? <button type="button" className={cn(btn.secondary, 'mt-4 w-full')} onClick={() => open({ is: 'ticket' })}><Ticket className="h-5 w-5" aria-hidden />Add ticket</button> : null}</Card>;
}

function Trip({ r, open }: { r: Rental; open: (s: Sheet) => void }) {
  const done = r.handovers.filter((h) => h.doneAt), outs = done.filter((h) => !h.undoneAt);
  const km = outs.filter((h) => h.kind === 'in').reduce((a, h) => a + (h.km ?? 0) - (outs.find((o) => o.kind === 'out' && o.car.id === h.car.id)?.km ?? 0), 0);
  return (
    <Card title="Trip" right={km > 0 ? <Tag tone="slate">{km.toLocaleString('en-US')} km</Tag> : undefined}>
      <div className="space-y-4">
        {r.pickupPlace ? <Row label="Pickup place"><span className="whitespace-normal">{r.pickupPlace}</span></Row> : null}{r.note ? <Row label="Note"><span className="whitespace-normal">{r.note}</span></Row> : null}
        {done.map((h) => (
          <section key={h.id} className="rounded-2xl bg-[#f7f8fd] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[16px] font-bold">{h.kind === 'out' ? 'Picked up' : 'Returned'}{done.length > 2 ? `, ${h.car.plate}` : ''}</h3>{h.undoneAt ? <Tag tone="slate">Undone</Tag> : null}</div>
            <p className="text-[14px] text-[#475569]">{whenText(h.at!)}{h.doneBy ? ` · ${r.people[h.doneBy] ?? ''}` : ''}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-[14px]"><span><span className="block text-[13px] text-[#64748b]">Km</span><strong className="tabular-nums">{h.km?.toLocaleString('en-US')}</strong></span><span><span className="block text-[13px] text-[#64748b]">Fuel</span><strong>{h.fuelEighths == null ? '' : FUEL[h.fuelEighths]}</strong></span><span><span className="block text-[13px] text-[#64748b]">Marks</span><strong>{h.marks?.length ?? 0}</strong></span></div>
            {h.overrideReason ? <p className="mt-2 text-[13px] text-[#475569]">Allowed: {h.overrideReason}</p> : null}
            <button type="button" className={cn(smallBtn, 'mt-3 w-full')} onClick={() => open({ is: 'photos', handover: h })}>Photos and marks</button>
          </section>
        ))}
        {!done.length ? <p className="text-[15px] text-[#475569]">Not picked up yet.</p> : null}
        <Row label="Km">{r.kmPerDay ? `${plural(r.kmPerDay, 'km', 'km')} a day, then ${money(r.extraKmMinor)} a km` : 'No limit'}</Row>
      </div>
    </Card>
  );
}
function PhotosSheet({ h, onClose }: { h: Handover; onClose: () => void }) {
  return <RSheet wide title={h.kind === 'out' ? 'Pickup photos' : 'Return photos'} about={`${h.car.plate ?? ''} · ${whenText(h.at!)}`} onClose={onClose}><div className="grid grid-cols-2 gap-3 md:grid-cols-3">{h.photos.filter((p) => p.side && p.side !== 'damage').map((p) => <a key={p.id} href={p.fileUrl} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-2xl border border-[#e2e6f0] bg-white"><SavedPhoto src={p.fileUrl} alt="" className="aspect-[4/3] w-full object-cover" /><span className="block py-1.5 text-center text-[14px] font-semibold capitalize">{p.side}</span></a>)}</div><h3 className={titleCls}>Marks</h3><MarkList marks={(h.marks ?? []).map((m) => ({ ...m, pic: m.fileUrl ? { url: m.fileUrl, file: m.file ?? undefined } : null }))} /></RSheet>;
}
function PapersTab({ r, go }: { r: Rental; go: (renterId: string) => void }) {
  const signed = r.handovers.some((h) => h.kind === 'out' && h.signed && !h.undoneAt), bill = ['returned', 'closed'].includes(r.status);
  const name = `Agreement ${rNumber(r.number)}`;
  return (
    <Card title="Papers">
      <div className="space-y-3">
        {signed ? <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#f7f8fd] p-3.5"><FileText className="h-5 w-5 text-[#4338ca]" aria-hidden /><span className="min-w-[120px] flex-1 text-[15px] font-bold">Agreement<span className="block text-[13px] font-semibold text-[#047857]">Signed</span></span><button type="button" className={smallBtn} onClick={() => void openPaper(`/${r.id}/agreement.pdf`, name)}>Open</button><button type="button" className={smallBtn} onClick={() => void sharePaper(`/${r.id}/agreement.pdf`, name)}><Share2 className="h-4 w-4" aria-hidden />Share</button></div>
          : <p className="text-[15px] text-[#475569]">{r.agreement?.ready ? 'The agreement is signed at hand over.' : 'No agreement wording yet. Add it in Rental settings.'}</p>}
        {bill ? <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#f7f8fd] p-3.5"><Receipt className="h-5 w-5 text-[#4338ca]" aria-hidden /><span className="min-w-[120px] flex-1 text-[15px] font-bold">{r.status === 'closed' ? 'Final bill' : 'Bill so far'}</span><button type="button" className={smallBtn} onClick={() => void openPaper(`/${r.id}/bill.pdf`, `Bill ${rNumber(r.number)}`)}>Open</button><button type="button" className={smallBtn} onClick={() => void sharePaper(`/${r.id}/bill.pdf`, `Bill ${rNumber(r.number)}`)}><Share2 className="h-4 w-4" aria-hidden />Share</button></div> : null}
        <h3 className="pt-1 text-[16px] font-bold">Drivers</h3>
        <ul className="space-y-2">{r.drivers.map((d) => <li key={d.id}><button type="button" onClick={() => go(d.id)} className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-[#e2e6f0] px-3 py-2 text-left hover:bg-[#fafbff]"><Initials className="h-10 w-10">{initials(d.name)}</Initials><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{d.name}{d.main ? '' : ' (driver)'}</span><span className="block text-[13px] text-[#475569]">{d.licenceExpiry ? `Licence good to ${dateText(d.licenceExpiry)}` : 'Licence date missing'}</span></span><ChevronRight className="h-5 w-5 text-[#94a3b8]" aria-hidden /></button></li>)}</ul>
      </div>
    </Card>
  );
}
function History({ r }: { r: Rental }) {
  type E = { id: string; at: string; name: string; more?: string | null; by: string | null };
  const list: E[] = [
    ...r.events.filter((e) => !MONEY_EVENT.has(e.what)).map((e, i) => ({ id: `e${e.id ?? i}`, at: e.at, name: EVENT[e.what] ?? e.what.replace(/_/g, ' '), more: plainly(e.detail), by: e.by })),
    ...r.payments.filter((p) => !p.undoes).map((p) => ({ id: `p${p.id}`, at: p.at, name: `${payName(p)}, ${money(p.amountMinor)}`, more: p.reason, by: p.by })),
    ...r.charges.filter((c) => !c.undoes && !c.settlesId).map((c) => ({ id: `c${c.id}`, at: c.at, name: `${chargeName(c)}${c.pending ? ', cost to come' : `, ${money(c.amountMinor)}`}`, more: c.reason, by: c.by })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const [all, setAll] = useState(false), shown = all ? list : list.slice(0, 8);
  return <Card title="History"><ol className="space-y-4 border-l-2 border-[#e2e6f5] pl-5">{shown.map((e) => <li key={e.id} className="relative"><i aria-hidden className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-[#4f46e5]" /><span className="block text-[15px] font-bold">{e.name}</span>{e.more ? <span className="block text-[14px] text-[#475569]">{e.more}</span> : null}<span className="block text-[13px] text-[#64748b]">{whenText(e.at)}{e.by ? ` · ${r.people[e.by] ?? 'Someone who left'}` : ' · Roam'}</span></li>)}</ol>{list.length > shown.length ? <button type="button" className={cn(smallBtn, 'mt-4 w-full')} onClick={() => setAll(true)}>Show all {list.length}</button> : null}</Card>;
}
