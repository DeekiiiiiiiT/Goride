/** Who has which car and when (S1). Big screens: a row for each car. Phones: one day at a time, a card for each car. */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlarmClock, ChevronLeft, ChevronRight, CircleSlash2, KeyRound, ListFilter, Plus, Sparkles, TriangleAlert, Undo2, MoreHorizontal, type LucideIcon } from 'lucide-react';
import type { Bar, CalendarCar, CalendarRead, Counts } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { BarIcon, PhoneActions, PhoneFixed, PhoneFooter, PhoneSearch } from '../phone/PhoneFrame';
import { PhoneFilters } from '../phone/PhoneStats';
import { StateError, StateLoading, StateNoMatch } from '../vehicles/maintenance-logging/maintLook';
import { HoldSheet, OffRoadSheet } from './RentalActionSheets';
import { btn, Card, cardCls, CarPicture, headingFont, LOOK, Plate, roundBtn, rowStatus, smallBtn, StatusChip, Tag, type Shown } from './rentalLook';
import { addDays, atTime, dayOf, daysApart, dayText, monthText, timeText, today } from './rentalTime';
import { useRental, useRentalRoute, useSave } from './rentalUse';

export type TabProps = { onNavigate: (page: string) => void; actions: HTMLElement | null; counts?: Counts };
const KINDS: Shown[] = ['booked', 'out', 'overdue', 'shop', 'off_road'];
const FILL: Record<Shown, string> = {
  booked: 'bg-[#dfe3ff] text-[#312e81] hover:bg-[#d0d6ff]', out: 'bg-[#bbf0d8] text-[#064e3b] hover:bg-[#a5e8c9]', overdue: 'bg-[#fecdd3] text-[#881337] hover:bg-[#fdb8c1]', returned: 'bg-[#d3edfd] text-[#0c4a6e] hover:bg-[#bfe4fc]',
  closed: 'bg-[#e6eaf1] text-[#334155] hover:bg-[#dbe1ea]', cancelled: 'bg-[#e6eaf1] text-[#334155]', no_show: 'bg-[#e6eaf1] text-[#334155]', shop: 'bg-[#fde68a] text-[#78350f] hover:bg-[#fcdc62]', off_road: 'bg-[#ddd6fe] text-[#4c1d95] hover:bg-[#cfc5fd]', free: '',
};
export const barStatus = (b: Bar): Shown => (b.rental ? rowStatus(b.rental) : b.kind === 'shop' ? 'shop' : 'off_road');
const barName = (b: Bar) => b.rental?.renter.name ?? LOOK[barStatus(b)].name;
const barUntil = (b: Bar, now: string) => (barStatus(b) === 'overdue' ? now : b.until);
const say = (car: CalendarCar, b: Bar) => `${car.plate ?? ''} ${car.name}, ${LOOK[barStatus(b)].name}${b.rental ? `, ${b.rental.renter.name}` : ''}, ${dayText(b.from)} ${timeText(b.from)} to ${b.until ? `${dayText(b.until)} ${timeText(b.until)}` : 'not known yet'}`;

export function useCalendarView() {
  const { at } = useRentalRoute();
  const span = at.get('days') === '30' ? 30 : 14;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(at.get('from') ?? '') ? at.get('from')! : today();
  return { span, from };
}

export function RentalCalendar({ onNavigate, actions, counts }: TabProps) {
  const { at, go } = useRentalRoute();
  const { can } = usePermissions();
  const phone = useIsMobile();
  const { span, from } = useCalendarView();
  const read = useRental('calendar', { from, to: addDays(from, phone ? 20 : span - 1) }, { keep: true, every: 60_000 });
  const [offRoad, setOffRoad] = useState<{ vehicleId?: string } | null>(null);
  const [hold, setHold] = useState<{ car: CalendarCar; bar: Bar } | null>(null);
  const q = at.get('q') ?? '', only = (at.get('show') ?? '').split(',').filter(Boolean) as Shown[];
  const data = read.data;
  const cars = useMemo(() => {
    const words = q.toLowerCase().trim();
    return (data?.cars ?? []).filter((c) => (!words || `${c.plate} ${c.name} ${c.year} ${c.bars.map(barName).join(' ')}`.toLowerCase().includes(words)) && (!only.length || c.bars.some((b) => only.includes(barStatus(b)))));
  }, [data, q, only.join()]); // eslint-disable-line react-hooks/exhaustive-deps -- `only` is a new list each time; its words are what matter
  const manage = can('rentals.manage');
  const start = (car?: CalendarCar, day?: string) => manage && go({ new: '1', vehicle: car?.id, day });
  const open = (car: CalendarCar, b: Bar) => (b.rental ? go({ rental: b.rental.id }) : setHold({ car, bar: b }));
  const setQ = (v: string) => go({ q: v }, { keep: true, replace: true });
  const filters = (
    <div role="group" aria-label="Show only" className="flex flex-wrap gap-2">
      {KINDS.map((k) => {
        const on = only.includes(k), L = LOOK[k];
        return (
          <button key={k} type="button" aria-pressed={on} onClick={() => go({ show: (on ? only.filter((x) => x !== k) : [...only, k]).join(',') }, { keep: true, replace: true })}
            className={cn('inline-flex min-h-12 items-center gap-2 rounded-full border-[1.5px] px-4 text-[14px] font-semibold md:min-h-11', on ? 'border-[#4f46e5] bg-[#eef0ff] text-[#3730a3]' : 'border-[#d7dbe8] bg-white text-[#0b1026]')}>
            <L.icon className="h-4 w-4" aria-hidden />{L.name}
          </button>
        );
      })}
    </div>
  );

  if (read.isPending) return <StateLoading label="Loading the calendar" />;
  if (read.isError && !data) return <StateError title="The calendar didn't load" message={read.error.message} onRetry={() => void read.refetch()} />;
  if (!data!.cars.length) return <NoCars owned={data!.carsOwned} onNavigate={onNavigate} />;
  const shared = { data: data!, cars, open, start: manage ? start : null };
  return (
    <>
      {actions && manage ? createPortal(<><button type="button" className={btn.secondary} onClick={() => setOffRoad({})}><CircleSlash2 className="h-5 w-5" aria-hidden />Off the road</button><button type="button" className={btn.primary} onClick={() => start()}><Plus className="h-5 w-5" aria-hidden />New booking</button></>, actions) : null}
      <PhoneSearch value={q} onChange={setQ} label="Search cars and renters" />
      {phone ? <PhoneFilters active={only.length > 0} onClear={() => go({ show: null }, { keep: true, replace: true })}>{filters}</PhoneFilters> : null}
      {manage ? (
        <PhoneActions order={6}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><BarIcon label="More" icon={MoreHorizontal} /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-2xl p-2"><DropdownMenuItem className="min-h-12 gap-3 rounded-xl px-3 text-[15px] font-semibold" onSelect={() => setOffRoad({})}><CircleSlash2 className="h-5 w-5" aria-hidden />Off the road</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
        </PhoneActions>
      ) : null}
      <TodayCards counts={counts ?? data!.counts} />
      {phone ? <DayCards {...shared} from={from} /> : <Grid {...shared} from={from} span={span} q={q} setQ={setQ} filters={filters} filtering={only.length} />}
      {manage && phone ? <PhoneFooter><button type="button" className={cn(btn.primary, 'w-full')} onClick={() => start()}><Plus className="h-5 w-5" aria-hidden />New booking</button></PhoneFooter> : null}
      {offRoad ? <OffRoadSheet cars={data!.cars} vehicleId={offRoad.vehicleId} onClose={() => setOffRoad(null)} /> : null}
      {hold ? <HoldSheet car={hold.car} hold={{ id: hold.bar.holdId!, kind: hold.bar.kind as 'shop' | 'off_road', from: hold.bar.from, until: hold.bar.until, reason: hold.bar.reason ?? null, clash: hold.bar.clash }} onNavigate={onNavigate} onClose={() => setHold(null)} /> : null}
    </>
  );
}

export function TodayCards({ counts }: { counts: Counts }) {
  const { go } = useRentalRoute();
  const items: Array<{ n: number; name: string; icon: LucideIcon; colour: string; soft: string; to: Record<string, string> }> = [
    { n: counts.goingOut, name: 'Going out today', icon: KeyRound, colour: 'text-[#4338ca]', soft: 'md:bg-[#e0e7ff]', to: { when: 'going_out' } },
    { n: counts.dueBack, name: 'Due back today', icon: Undo2, colour: 'text-[#0369a1]', soft: 'md:bg-[#e0f2fe]', to: { when: 'due_back' } },
    { n: counts.overdue, name: 'Overdue', icon: AlarmClock, colour: 'text-[#be123c]', soft: 'md:bg-[#ffe4e6]', to: { status: 'overdue' } },
  ];
  return (
    <PhoneFixed>
      <div className="grid grid-cols-3 gap-2.5 md:gap-5">
        {items.map(({ n, name, icon: Icon, colour, soft, to }) => (
          <button key={name} type="button" onClick={() => go({ tab: 'bookings', ...to })} className={cn(cardCls, '!rounded-[18px] !p-3 text-left hover:border-[#c7cdf0] focus-visible:outline-2 focus-visible:outline-indigo-600 md:!rounded-[24px] md:!p-5')}>
            <span className="flex items-center justify-between">
              <span className={cn('text-[24px] font-extrabold leading-8 tabular-nums md:text-[32px] md:leading-10', colour)} style={headingFont}>{n}</span>
              <span aria-hidden className={cn('flex items-center justify-center rounded-xl md:h-11 md:w-11', colour, soft)}><Icon className="h-5 w-5" /></span>
            </span>
            <span className="block text-[13px] font-medium leading-[17px] text-[#334155] md:text-[14px]">{name}</span>
          </button>
        ))}
      </div>
    </PhoneFixed>
  );
}

type Shared = { data: CalendarRead; cars: CalendarCar[]; open: (c: CalendarCar, b: Bar) => void; start: ((c?: CalendarCar, day?: string) => void) | null; from: string };

/** It came back needing a clean: one tap when that is done. */
function CleanButton({ car, className }: { car: CalendarCar; className?: string }) {
  const { save, busy } = useSave('car_ready');
  const { can } = usePermissions();
  if (car.nextUse !== 'clean' || car.bars.some((b) => b.rental?.status === 'out')) return null;
  if (!can('rentals.manage')) return <Tag tone="sky" icon={Sparkles}>Needs cleaning</Tag>;
  return <button type="button" disabled={busy} aria-label={`${car.plate ?? car.name} needs cleaning. Mark it cleaned`} onClick={() => void save({ vehicleId: car.id, ready: true })} className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#bae6fd] bg-[#f0f9ff] px-3 text-[13px] font-semibold text-[#075985]', className)}><Sparkles className="h-4 w-4 shrink-0" aria-hidden />Mark cleaned</button>;
}

/** Bars that overlap (a clash) sit under each other. */
function lanes(car: CalendarCar, now: string) {
  const ends: number[] = [];
  return car.bars.map((b) => {
    const s = Date.parse(b.from), e = b.until ? Math.max(s + 1, Date.parse(barUntil(b, now)!)) : Infinity;
    let i = ends.findIndex((x) => x <= s);
    if (i < 0) i = ends.length;
    ends[i] = e;
    return { b, lane: i, s, e };
  });
}

function Grid({ data, cars, open, start, from, span, q, setQ, filters, filtering }: Shared & { span: number; q: string; setQ: (v: string) => void; filters: React.ReactNode; filtering: number }) {
  const { go } = useRentalRoute();
  const [show, setShow] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(900);
  useLayoutEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => setWide(e!.contentRect.width));
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const NAME = 232, min = span === 30 ? 40 : 56;
  const col = Math.max(min, (wide - NAME) / span);
  const days = Array.from({ length: span }, (_, i) => addDays(from, i));
  const t0 = Date.parse(atTime(from, 0)), px = (t: number) => ((t - t0) / 86_400_000) * col;
  const nowAt = px(Date.parse(data.now)), full = col * span;
  const last = days[span - 1]!;
  const jump = (n: number) => go({ from: addDays(from, n) }, { keep: true, replace: true });
  const heading = from.slice(0, 7) === last.slice(0, 7) ? `${+from.slice(8)} – ${+last.slice(8)} ${monthText(last)}` : `${dayText(from).split(' ').slice(1).join(' ')} – ${+last.slice(8)} ${monthText(last)}`;
  return (
    <Card data-testid="rental-calendar">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[20px] font-bold leading-7 text-[#0b1026]" style={headingFont} aria-live="polite">{heading}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={smallBtn} onClick={() => go({ from: null }, { keep: true, replace: true })}>Today</button>
          <button type="button" aria-label="Earlier" className={cn(roundBtn, 'rounded-xl')} onClick={() => jump(-7)}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
          <button type="button" aria-label="Later" className={cn(roundBtn, 'rounded-xl')} onClick={() => jump(7)}><ChevronRight className="h-5 w-5" aria-hidden /></button>
          <div role="group" aria-label="Days shown" className="flex rounded-xl border border-[#e2e6f0] bg-[#f3f5fa] p-1">
            {[14, 30].map((n) => <button key={n} type="button" aria-pressed={span === n} onClick={() => go({ days: n === 14 ? null : '30' }, { keep: true, replace: true })} className={cn('min-h-11 rounded-lg px-3 text-[14px] font-semibold', span === n ? 'bg-white text-[#0b1026] shadow-sm' : 'text-[#475569]')}>{n} days</button>)}
          </div>
          <button type="button" aria-expanded={show} className={cn(smallBtn, filtering && 'border-[#4f46e5] text-[#3730a3]')} onClick={() => setShow(!show)}><ListFilter className="h-4 w-4" aria-hidden />Filter{filtering ? ` (${filtering})` : ''}</button>
        </div>
      </div>
      {show || filtering || q ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-[#f7f8fd] p-3">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Car or renter" aria-label="Search cars and renters" className="h-11 w-56 rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] outline-none focus:border-[#4f46e5]" />
          {filters}
          {filtering || q ? <button type="button" className={smallBtn} onClick={() => go({ q: null, show: null }, { keep: true, replace: true })}>Clear</button> : null}
        </div>
      ) : null}
      {!cars.length ? <StateNoMatch onClear={() => go({ q: null, show: null }, { keep: true, replace: true })} /> : (
        <div ref={box} className="overflow-x-auto rounded-2xl border border-[#e6e9f3]" tabIndex={0} role="region" aria-label="Calendar of cars">
          <div style={{ width: NAME + full }} className="relative">
            <div className="flex border-b border-[#e6e9f3] bg-[#f7f8fd]">
              <div style={{ width: NAME }} className="sticky left-0 z-20 flex shrink-0 items-center border-r border-[#e6e9f3] bg-[#f7f8fd] px-4 text-[13px] font-semibold text-[#475569]">Car</div>
              {days.map((d) => {
                const [w, n] = dayText(d).split(' ');
                return <div key={d} style={{ width: col }} className={cn('shrink-0 border-r border-[#eef0f6] py-2 text-center text-[13px] leading-[18px] text-[#475569] last:border-r-0', d === data.today && 'bg-[#e4e7ff] font-semibold text-[#3730a3]')} aria-current={d === data.today ? 'date' : undefined}>{span === 30 ? w![0] : w}<span className="block font-bold text-[#0b1026]">{n}</span></div>;
              })}
            </div>
            {cars.map((car) => {
              const rows = lanes(car, data.now), deep = Math.max(1, ...rows.map((r) => r.lane + 1));
              return (
                <div key={car.id} data-testid={`cal-${car.id}`} className="group flex border-b border-[#eef0f6] last:border-b-0">
                  <div style={{ width: NAME }} className="sticky left-0 z-20 flex shrink-0 items-center gap-2 border-r border-[#e6e9f3] bg-white px-4 py-2">
                    <Plate>{car.plate}</Plate>
                    <span className="min-w-0 text-[14px] font-semibold leading-5 text-[#0b1026]"><span className="block">{car.name}</span><CleanButton car={car} className="!min-h-11 !px-2" /></span>
                  </div>
                  <div className="relative" style={{ width: full, height: 12 + deep * 52 }}>
                    <div className="absolute inset-0 flex">
                      {days.map((d) => (
                        <button key={d} type="button" tabIndex={-1} disabled={!start || d < data.today} aria-label={`Book ${car.plate ?? car.name} on ${dayText(d)}`} onClick={() => start?.(car, d)} style={{ width: col }}
                          className={cn('group/day flex shrink-0 items-center justify-center border-r border-[#f1f3f9] last:border-r-0', d === data.today && 'bg-[#f6f7ff]')}>
                          <span aria-hidden className="hidden h-11 w-[calc(100%-6px)] items-center justify-center rounded-xl border-2 border-dashed border-[#4f46e5] text-[#4f46e5] group-hover/day:flex group-disabled/day:!hidden"><Plus className="h-4 w-4" /></span>
                        </button>
                      ))}
                    </div>
                    {rows.map(({ b, lane, s, e }) => {
                      const L = LOOK[barStatus(b)], left = Math.max(0, px(s)), right = Math.min(full, e === Infinity ? full : px(e)), w = Math.max(24, right - left);
                      if (right <= 0 && barStatus(b) !== 'overdue') return null;
                      const roomy = w > 96, warn = b.clash || (b.rental as { carNotBack?: boolean } | null)?.carNotBack || b.rental?.clash;
                      const gap = Math.min(full, ...rows.filter((r) => r.lane === lane && r.s >= e).map((r) => px(r.s))) - (left + w);
                      return (
                        <React.Fragment key={b.holdId ?? b.rental?.id}>
                          <button type="button" title={say(car, b)} aria-label={say(car, b)} onClick={() => open(car, b)} style={{ left: left + 1, width: w - 2, top: 8 + lane * 52 }}
                            className={cn('absolute z-10 flex h-11 items-center gap-1.5 overflow-hidden rounded-xl px-2 text-left text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-600', FILL[barStatus(b)], px(s) < 0 && 'rounded-l-none', (e === Infinity || px(e) > full) && 'rounded-r-none')}>
                            <L.icon className="h-4 w-4 shrink-0" aria-hidden />
                            {roomy ? <span className="min-w-0 flex-1 truncate">{barName(b)}</span> : null}
                            {warn && roomy ? <TriangleAlert className="h-4 w-4 shrink-0 text-[#be123c]" aria-hidden /> : null}
                          </button>
                          {!roomy && gap > 70 ? <span aria-hidden style={{ left: left + w + 4, top: 8 + lane * 52, maxWidth: gap - 8 }} className="pointer-events-none absolute z-10 flex h-11 items-center truncate text-[13px] font-semibold text-[#334155]">{barName(b)}</span> : null}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {nowAt >= 0 && nowAt <= full ? <span aria-hidden className="pointer-events-none absolute bottom-0 top-[52px] z-[15] w-0.5 bg-[#4f46e5]" style={{ left: NAME + nowAt }}><i className="absolute -left-[3px] -top-1 h-2 w-2 rounded-full bg-[#4f46e5]" /></span> : null}
          </div>
        </div>
      )}
      <ul aria-label="Colours" className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-[#475569]">
        {([...KINDS, 'returned'] as Shown[]).map((k) => <li key={k} className="flex items-center gap-2"><span aria-hidden className={cn('h-3 w-3 rounded-full', FILL[k].split(' ')[0])} />{LOOK[k].name}</li>)}
      </ul>
    </Card>
  );
}

/** What a car is doing on one day, for its card. */
export function onDay(car: CalendarCar, day: string, now: string): { bar: Bar | null; status: Shown; text: string } {
  const a = Date.parse(atTime(day, 0)), z = a + 86_400_000, isToday = day === dayOf(now), from = isToday ? Date.parse(now) : a;
  const late = day >= dayOf(now) ? car.bars.find((b) => barStatus(b) === 'overdue') : undefined;
  const here = car.bars.filter((b) => b !== late && Date.parse(b.from) < z && (!b.until || Date.parse(b.until) > from));
  const b = late ?? here.find((x) => x.rental?.status === 'out') ?? here.find((x) => x.rental) ?? here[0];
  if (b) {
    const st = barStatus(b), who = b.rental?.renter.name, starts = b.rental?.status === 'booked' && dayOf(b.from) === day;
    const until = b.until ? (dayOf(b.until) === day ? `until ${timeText(b.until)}` : `until ${dayText(b.until)}`) : 'until it is ready';
    return { bar: b, status: st, text: st === 'overdue' ? `${who}, due ${dayText(b.until!)}` : who ? `${who}, ${starts ? `from ${timeText(b.from)}` : until}` : `${b.reason ?? ''}${b.reason ? ', ' : ''}${until}`.replace(/^u/, 'U') };
  }
  const next = car.bars.filter((x) => Date.parse(x.from) >= z).sort((x, y) => x.from.localeCompare(y.from))[0];
  return { bar: null, status: 'free', text: next ? `Free until ${dayText(next.from)}` : 'Free' };
}

function DayCards({ data, cars, open, start, from }: Shared) {
  const { at, go } = useRentalRoute();
  const picked = at.get('on') && at.get('on')! >= from && at.get('on')! <= addDays(from, 6) ? at.get('on')! : from;
  const week = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const move = (n: number) => go({ from: addDays(from, n) === data.today ? null : addDays(from, n), on: null }, { keep: true, replace: true });
  return (
    <>
      <PhoneFixed order={5}>
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-bold text-[#0b1026]" style={headingFont} aria-live="polite">{monthText(picked)}</h2>
          <span className="flex items-center gap-1">
            {daysApart(data.today, from) ? <button type="button" className={cn(smallBtn, '!px-3')} onClick={() => go({ from: null, on: null }, { keep: true, replace: true })}>Today</button> : null}
            <button type="button" aria-label="Week before" className={cn(roundBtn, 'border-transparent bg-transparent')} onClick={() => move(-7)}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
            <button type="button" aria-label="Next week" className={cn(roundBtn, 'border-transparent bg-transparent')} onClick={() => move(7)}><ChevronRight className="h-5 w-5" aria-hidden /></button>
          </span>
        </div>
        <div role="tablist" aria-label="Day" className="grid grid-cols-7 gap-1.5">
          {week.map((d) => {
            const [w, n] = dayText(d).split(' '), on = d === picked;
            return (
              <button key={d} type="button" role="tab" aria-selected={on} aria-label={dayText(d)} onClick={() => go({ on: d }, { keep: true, replace: true })}
                className={cn('flex h-[54px] flex-col items-center justify-center rounded-2xl border text-[12px] leading-4', on ? 'border-transparent bg-gradient-to-br from-[#4f46e5] to-[#0284c7] text-white' : 'border-[#e6e9f3] bg-white text-[#475569]', !on && d === data.today && 'border-[#4f46e5]')}>
                {w}<span className={cn('text-[16px] font-bold leading-5', !on && 'text-[#0b1026]')}>{n}</span>
              </button>
            );
          })}
        </div>
      </PhoneFixed>
      {!cars.length ? <StateNoMatch onClear={() => go({ q: null, show: null }, { keep: true, replace: true })} /> : (
        <ul className="space-y-2.5">
          {cars.map((car) => {
            const x = onDay(car, picked, data.now), clash = x.bar?.clash || x.bar?.rental?.carNotBack || x.bar?.rental?.clash;
            const dead = !x.bar && (!start || picked < data.today);
            return (
              <li key={car.id}>
                <button type="button" disabled={dead} onClick={() => (x.bar ? open(car, x.bar) : start?.(car, picked))} data-testid={`day-${car.id}`} className={cn(cardCls, 'flex w-full items-center gap-3 !rounded-[20px] !p-3.5 text-left active:bg-[#f8f9fe]')}>
                  <CarPicture car={car} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2"><Plate>{car.plate}</Plate><StatusChip status={x.status} /></span>
                    <span className="mt-1 block text-[15px] font-bold leading-5 text-[#0b1026]">{car.name} {car.year}</span>
                    <span className="block text-[14px] leading-5 text-[#475569]">{x.text}</span>
                    {clash ? <Tag tone="amber" icon={TriangleAlert} className="mt-1.5">{x.bar?.rental?.carNotBack ? 'Car not back yet' : 'Two things on this day'}</Tag> : null}
                  </span>
                </button>
                <CleanButton car={car} className="mt-1.5 !min-h-12 w-full justify-center" />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Nothing to rent yet (P49, W43). */
export function NoCars({ owned, onNavigate }: { owned: number; onNavigate: (page: string) => void }) {
  const { go } = useRentalRoute();
  const { can } = usePermissions();
  const offer = <button type="button" className={btn.primary} onClick={() => go({ tab: 'prices', offer: '1' })}><KeyRound className="h-5 w-5" aria-hidden />Offer a car for rent</button>;
  const add = <button type="button" className={owned ? btn.secondary : btn.primary} onClick={() => onNavigate('vehicles')}><Plus className="h-5 w-5" aria-hidden />Add a new car</button>;
  return (
    <div className="flex min-h-[46dvh] flex-col items-center justify-center gap-6 rounded-[24px] text-center md:border md:border-[#eef0f6] md:bg-white md:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)]" data-testid="no-rental-cars">
      <span aria-hidden className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br from-[#e0e7ff] to-[#e0f2fe]">
        <svg viewBox="0 0 96 64" className="h-16 w-24" fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
          <path d="M8 10h80v14a8 8 0 0 0 0 16v14H8V40a8 8 0 0 0 0-16z" fill="#fff" /><path d="M62 12v40" strokeDasharray="4 6" /><circle cx="28" cy="32" r="8" stroke="#0284c7" /><path d="M36 32h18m-6 0v7m-6-7v5" stroke="#0284c7" />
        </svg>
      </span>
      <h2 className="text-[22px] font-bold text-[#0b1026]" style={headingFont}>No cars to rent yet</h2>
      <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row">
        {can('rentals.settings') && owned ? offer : null}
        {can('nav.vehicles') ? add : null}
      </div>
    </div>
  );
}
