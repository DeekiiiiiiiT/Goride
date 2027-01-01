/** The Dashboard of a company that only rents cars out (docs/plans/fleet-rental.md S13). */
import React from 'react';
import { AlarmClock, KeyRound, Plus, Undo2, Wallet, type LucideIcon } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../ui/utils';
import { NotOnPhone, PageAlerts, PhoneTitle } from '../phone/PhoneFrame';
import { btn, CallButton, Card, cardCls, headingFont, Plate, smallBtn } from '../rentals/rentalLook';
import { dayOf, money, timeText, today } from '../rentals/rentalTime';
import { openRentals, useRental } from '../rentals/rentalUse';
import { NoCars } from '../rentals/RentalCalendar';
import { StateEmpty, StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';

export function RentalDashboard({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { user } = useAuth();
  const { can } = usePermissions();
  const day = today();
  const read = useRental('calendar', { from: day, to: day }, { on: can('rentals.view'), keep: true, every: 60_000 }), d = read.data;
  const hour = new Date(Date.now() - 5 * 3_600_000).getUTCHours(), meta = user?.user_metadata as { name?: string; full_name?: string } | undefined;
  const first = (meta?.name || meta?.full_name || '').trim().split(/\s+/)[0];
  const hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${first ? `, ${first}` : ''}`;
  const head = (
    <>
      <PhoneTitle title="Dashboard" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-extrabold leading-8 text-[#0b1026] md:text-[32px] md:leading-10" style={headingFont}>{hello}</h1>
        <NotOnPhone><div className="flex items-center gap-3"><PageAlerts />{can('rentals.manage') && d?.cars.length ? <button type="button" className={btn.primary} onClick={() => openRentals({ new: '1' })}><Plus className="h-5 w-5" aria-hidden />New booking</button> : null}</div></NotOnPhone>
      </div>
    </>
  );
  if (!can('rentals.view')) return <div className="space-y-5">{head}<StateEmpty icon="key" title="Nothing to show here" message="Ask the owner for access to Rentals." /></div>;
  if (read.isPending) return <div className="space-y-5">{head}<StateLoading label="Loading today" /></div>;
  if (!d) return <div className="space-y-5">{head}<StateError title="Today didn't load" message={read.error?.message} onRetry={() => void read.refetch()} /></div>;
  if (!d.cars.length) return <div className="space-y-5">{head}<NoCars owned={d.carsOwned} onNavigate={onNavigate} /></div>;

  const c = d.counts, now = Date.now();
  const tiles: Array<{ v: React.ReactNode; name: string; icon: LucideIcon; tone: string; to: Record<string, string> }> = [
    { v: c.goingOut, name: 'Going out today', icon: KeyRound, tone: 'bg-[#e0e7ff] text-[#4338ca]', to: { when: 'going_out' } },
    { v: c.dueBack, name: 'Due back today', icon: Undo2, tone: 'bg-[#e0f2fe] text-[#0369a1]', to: { when: 'due_back' } },
    { v: c.overdue, name: 'Overdue', icon: AlarmClock, tone: 'bg-[#ffe4e6] text-[#be123c]', to: { status: 'overdue' } },
    { v: money(c.owedMinor), name: 'Owed', icon: Wallet, tone: 'bg-[#ffe4e6] text-[#be123c]', to: { status: 'owed' } },
  ];
  const all = d.cars.flatMap((car) => car.bars.flatMap((b) => (b.rental ? [{ car, r: b.rental }] : [])));
  const jobs = [
    ...all.filter((x) => x.r.overdue).map((x) => ({ ...x, kind: 'late' as const, at: x.r.dueAt })),
    ...all.filter((x) => x.r.status === 'out' && !x.r.overdue && dayOf(x.r.dueAt) === day).map((x) => ({ ...x, kind: 'in' as const, at: x.r.dueAt })),
    ...all.filter((x) => x.r.status === 'booked' && dayOf(x.r.startAt) <= day).map((x) => ({ ...x, kind: 'out' as const, at: x.r.startAt })),
  ].sort((a, b) => Number(b.kind === 'late') - Number(a.kind === 'late') || a.at.localeCompare(b.at));
  const state = d.cars.map((car) => (car.bars.some((b) => b.rental?.status === 'out') ? 'out' : (car.bars.find((b) => !b.rental && Date.parse(b.from) <= now && (!b.until || Date.parse(b.until) > now))?.kind ?? 'free')));
  const count = (k: string) => state.filter((s) => s === k).length;
  const out = count('out'), rows = [['Out', out, '#4f46e5'], ['Free', count('free'), '#7dd3fc'], ['In the shop', count('shop'), '#f59e0b'], ['Off the road', count('off_road'), '#a78bfa']].filter(([n, v]) => n === 'Out' || n === 'Free' || v) as Array<[string, number, string]>;
  const round = 2 * Math.PI * 42;
  let from = 0;
  return (
    <div className="space-y-5" data-testid="rental-dashboard">
      {head}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
        {tiles.map(({ v, name, icon: Icon, tone, to }) => (
          <button key={name} type="button" onClick={() => openRentals({ tab: 'bookings', ...to })} className={cn(cardCls, '!p-4 text-left hover:border-[#c7cdf0] focus-visible:outline-2 focus-visible:outline-indigo-600 md:!p-5')}>
            <span aria-hidden className={cn('flex h-9 w-9 items-center justify-center rounded-xl', tone)}><Icon className="h-5 w-5" /></span>
            <span className={cn('mt-2 block font-extrabold tabular-nums', typeof v === 'number' ? 'text-[26px] leading-9' : 'text-[19px] leading-9 lg:text-[24px]', tone.split(' ')[1])} style={headingFont}>{v}</span>
            <span className="block text-[14px] text-[#334155]">{name}</span>
          </button>
        ))}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[2fr_1fr]">
        <Card title="Today">
          {jobs.length ? <ul>{jobs.map(({ car, r, kind, at }) => (
            <li key={r.id} className="flex items-center gap-3 border-b border-[#f1f3f9] py-3 last:border-b-0">
              <span className={cn('w-[68px] shrink-0 text-[14px] tabular-nums', kind === 'late' ? 'font-bold text-[#be123c]' : 'text-[#475569]')}>{kind === 'late' ? 'Now' : timeText(at)}</span>
              <button type="button" onClick={() => openRentals({ rental: r.id })} className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-left text-[15px]"><span><strong className={kind === 'late' ? 'text-[#be123c]' : ''}>{r.renter.name}</strong> {kind === 'late' ? 'is overdue' : kind === 'in' ? 'brings back' : 'picks up'}</span><Plate>{car.plate}</Plate></button>
              {kind === 'late' ? <CallButton phone={r.renter.phone} name={r.renter.name} /> : can('rentals.manage') ? <button type="button" className={smallBtn} onClick={() => openRentals({ rental: r.id, do: kind })}>{kind === 'in' ? 'Take back' : 'Hand over'}</button> : null}
            </li>
          ))}</ul> : <p className="text-[15px] text-[#475569]">Nothing going out or coming back today.</p>}
        </Card>
        <Card title="Cars">
          <div className="flex items-center gap-6 lg:flex-col">
            <div className="relative h-32 w-32 shrink-0">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>{rows.map(([n, v, col]) => { const len = (v / state.length) * round, dash = <circle key={n} cx="50" cy="50" r="42" fill="none" stroke={col} strokeWidth="11" strokeDasharray={`${len} ${round - len}`} strokeDashoffset={-from} />; from += len; return v ? dash : null; })}</svg>
              <span className="absolute inset-0 flex flex-col items-center justify-center"><strong className="text-[17px]">{out} of {state.length}</strong><span className="text-[13px] text-[#475569]">out</span></span>
            </div>
            <dl className="w-full space-y-2.5 text-[15px]">{rows.map(([n, v, col]) => <div key={n} className="flex items-center gap-2.5"><i aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: col }} /><dt className="flex-1">{n}</dt><dd className="font-bold tabular-nums">{v}</dd></div>)}</dl>
          </div>
        </Card>
      </div>
    </div>
  );
}
