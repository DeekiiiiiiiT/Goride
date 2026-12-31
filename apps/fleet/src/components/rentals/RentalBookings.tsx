/** Every booking (S2), and what needs checking. Phones: cards. Big screens: a table. */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Clock, Download, ListFilter, Plus, Search, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { readRental, type Counts, type RentalRow } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { PhoneFixed, PhoneFooter, PhoneSearch } from '../phone/PhoneFrame';
import { PhoneFilters } from '../phone/PhoneStats';
import { StateEmpty, StateError, StateLoading, StateNoMatch } from '../vehicles/maintenance-logging/maintLook';
import type { TabProps } from './RentalCalendar';
import { RentalToCheck } from './RentalToCheck';
import { btn, Card, cardCls, Initials, LOOK, Plate, rowStatus, RSheet, smallBtn, StatusChip, Tag, type Shown } from './rentalLook';
import { dayText, initials, money, rangeText, rNumber, STATUS_NAME } from './rentalTime';
import { useLater, useRental, useRentalRoute } from './rentalUse';

type Filter = { id: string; name: string; n?: (c: Counts) => number };
const FILTERS: Filter[] = [
  { id: 'booked', name: 'Booked', n: (c) => c.booked },
  { id: 'out', name: 'Out', n: (c) => c.out },
  { id: 'overdue', name: 'Overdue', n: (c) => c.overdue },
  { id: 'returned', name: 'Returned', n: (c) => c.returned },
  { id: 'closed', name: 'Closed', n: (c) => c.closed },
  { id: 'cancelled', name: 'Cancelled', n: (c) => c.cancelled },
  { id: 'no_show', name: 'Not picked up', n: (c) => c.noShow },
];
const MONEY: Filter[] = [{ id: 'owed', name: 'Money owed', n: (c) => c.owing }, { id: 'to_settle', name: 'Money to settle', n: (c) => c.toSettle }];

/** What to say about the money on a row. */
export function MoneySay({ r, className }: { r: RentalRow; className?: string }) {
  const owed = r.owedMinor ?? 0, held = r.depositHeldMinor ?? 0, ended = r.status === 'cancelled' || r.status === 'no_show';
  const s = 'text-[14px] font-semibold tabular-nums';
  if (ended && (owed < 0 || held > 0)) return <span className={cn(s, 'text-[#92400e]', className)}>{money(Math.max(0, -owed) + held)} to settle</span>;
  if (owed > 0 && r.status !== 'closed') return <span className={cn(s, 'text-[#be123c]', className)}>owes {money(owed)}</span>;
  if (r.status === 'returned' && held > 0) return <span className={cn(s, 'inline-flex items-center gap-1 text-[#5b21b6]', className)}><ShieldCheck className="h-4 w-4" aria-hidden />Deposit held {money(held)}</span>;
  if (ended || (r.status === 'booked' && !(r.paidMinor ?? 0))) return <span className={cn(s, 'text-[#64748b]', className)}>{ended ? 'Nothing owed' : `${money(r.hireMinor)} to pay`}</span>;
  return <span className={cn(s, 'text-[#047857]', className)}>Paid up</span>;
}
const NotBack = ({ r }: { r: RentalRow }) => (r.carNotBack || r.clash ? <Tag tone="amber" icon={Clock}>{r.carNotBack ? 'Car not back yet' : r.clash === 'shop' ? 'Car in the shop' : 'Car off the road'}</Tag> : null);

export function RentalBookings({ actions, counts }: TabProps) {
  const { at, go } = useRentalRoute();
  const { can } = usePermissions();
  const phone = useIsMobile();
  const status = at.get('status') ?? '', when = at.get('when'), q = at.get('q') ?? '';
  const words = useLater(q);
  const [filtering, setFiltering] = useState(false);
  // One "before" for each page passed, so Previous can go back.
  const [pages, setPages] = useState<number[]>([]);
  const key = `${status}|${when}|${words}`;
  useEffect(() => setPages([]), [key]);
  const [older, setOlder] = useState<{ key: string; rows: RentalRow[]; more: boolean } | null>(null);
  const checking = status === 'to_check';
  const ask = { status: status && !checking ? status.split(',') : [], ...(when ? { when } : {}), ...(words.trim() ? { q: words.trim() } : {}) };
  const read = useRental('bookings', { ...ask, ...(pages.length && !phone ? { before: pages[pages.length - 1] } : {}) }, { keep: true, on: !checking, every: 60_000 });
  const [loadingMore, setLoadingMore] = useState(false);
  const extra = phone && older?.key === key ? older : null;
  const rows = [...(read.data?.rows ?? []), ...(extra?.rows.filter((r) => !read.data?.rows.some((x) => x.id === r.id)) ?? [])];
  const more = extra ? extra.more : read.data?.more ?? false;
  const manage = can('rentals.manage');
  const pick = (id: string) => go({ tab: 'bookings', status: id || null, q: q || null });
  const total = words.trim() || when ? null : !status ? counts?.all : [...FILTERS, ...MONEY].find((f) => f.id === status)?.n?.(counts ?? ({} as Counts));

  const showMore = async () => {
    setLoadingMore(true);
    try {
      const next = await readRental('bookings', { ...ask, before: rows[rows.length - 1]!.number });
      setOlder({ key, rows: [...(extra?.rows ?? []), ...next.rows], more: next.more });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The next ones did not load. Try again.');
    } finally {
      setLoadingMore(false);
    }
  };
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try {
      const { rows: all, more: cut } = await readRental('bookings', { ...ask, limit: 5000 });
      if (!all.length) return void toast.info('There is nothing in this list to download.');
      saveCsv(all);
      if (cut) toast.warning('The list is long: the newest 5,000 are in the file.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The list did not download. Try again.');
    } finally {
      setDownloading(false);
    }
  };

  const chip = (id: string, name: string, n?: number, tone?: string) => {
    const on = status === id && !when;
    return (
      <button key={id} type="button" aria-pressed={on} onClick={() => pick(id)} className={cn('inline-flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold md:min-h-11 md:px-3.5', on ? 'border-[#0b1026] bg-[#0b1026] text-white' : cn('border-[#e2e6f0] bg-white text-[#0b1026] hover:bg-[#f5f6fe]', tone))}>
        {name}{n == null ? null : <span className="tabular-nums opacity-80">{n}</span>}
      </button>
    );
  };
  const chips = (
    <div role="group" aria-label="Which bookings" className="flex gap-2 overflow-x-auto [scrollbar-width:none] max-md:-mx-1 max-md:px-1 md:flex-wrap">
      {when ? <button type="button" aria-pressed onClick={() => pick('')} className="inline-flex min-h-12 shrink-0 items-center rounded-full bg-[#0b1026] px-4 text-[14px] font-semibold text-white md:min-h-11">{when === 'going_out' ? 'Going out today' : 'Due back today'} ✕</button> : null}
      {chip('', 'All', counts?.all)}
      {counts?.toCheck || checking ? chip('to_check', 'To check', counts?.toCheck, '!border-[#fcd34d] !bg-[#fffbeb] !text-[#92400e]') : null}
      {FILTERS.slice(0, phone ? 7 : 5).map((f) => chip(f.id, f.name, counts && f.n?.(counts)))}
      {phone ? null : <button type="button" className={cn(smallBtn, '!rounded-full')} onClick={() => setFiltering(true)}><ListFilter className="h-4 w-4" aria-hidden />More filters</button>}
    </div>
  );
  const allFilters = (
    <>
      {([['Status', FILTERS], ['Money', MONEY]] as const).map(([name, list]) => (
        <div key={name}>
          <h3 className="mb-2 text-[14px] font-semibold text-[#0b1026]">{name}</h3>
          <div className="grid grid-cols-2 gap-2.5">
            {list.map((f) => {
              const on = status === f.id, Icon = LOOK[f.id as Shown]?.icon;
              return (
                <button key={f.id} type="button" aria-pressed={on} onClick={() => pick(on ? '' : f.id)} className={cn('flex min-h-[52px] items-center gap-2.5 rounded-[14px] border-[1.5px] px-3.5 text-left text-[15px] font-semibold', on ? 'border-[#4f46e5] bg-[#eef0ff] text-[#3730a3]' : 'border-[#d7dbe8] bg-white text-[#0b1026]')}>
                  {Icon ? <Icon className="h-5 w-5 shrink-0" aria-hidden /> : null}<span className="min-w-0 flex-1">{f.name}</span><span className="tabular-nums">{counts ? f.n?.(counts) : ''}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {can('rentals.money') && phone ? <button type="button" disabled={downloading} className={cn(btn.secondary, 'w-full')} onClick={() => void download()}><Download className="h-5 w-5" aria-hidden />{downloading ? 'Getting the list…' : 'Download list'}</button> : null}
    </>
  );
  const clear = () => go({ tab: 'bookings' }, { replace: true });
  const filtered = Boolean(status || when || words.trim());

  const body = checking ? <RentalToCheck />
    : read.isPending ? <StateLoading label="Loading bookings" />
      : read.isError && !read.data ? <StateError title="The bookings didn't load" message={read.error.message} onRetry={() => void read.refetch()} />
        : !rows.length ? (filtered ? <StateNoMatch onClear={clear} /> : <StateEmpty icon="event_available" title="No bookings yet" action={manage ? <button type="button" className={btn.primary} onClick={() => go({ new: '1' })}><Plus className="h-5 w-5" aria-hidden />New booking</button> : undefined} />)
          : phone ? (
            <>
              <ul className="space-y-2.5">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => go({ rental: r.id })} data-testid={`booking-${r.number}`} className={cn(cardCls, 'block w-full !rounded-[20px] !p-4 text-left active:bg-[#f8f9fe]')}>
                      <span className="flex items-start justify-between gap-2"><span className="min-w-0 text-[16px] font-bold leading-6 text-[#0b1026]">{r.renter.name}</span><StatusChip status={rowStatus(r)} /></span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[#475569]"><Plate>{r.car.plate}</Plate>{rangeText(r.startAt, r.dueAt)}<NotBack r={r} /></span>
                      <span className="mt-1.5 flex items-center justify-between gap-2"><span className="text-[13px] text-[#64748b]">{rNumber(r.number)}</span><MoneySay r={r} /></span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-center text-[13px] text-[#64748b]">{total == null ? `${rows.length} shown` : `1–${rows.length} of ${total}`}</p>
              {more ? <button type="button" disabled={loadingMore} className={cn(btn.secondary, 'mt-2 w-full')} onClick={() => void showMore()}>{loadingMore ? 'Loading…' : 'Show more'}</button> : null}
            </>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-[14px]">
                  <thead><tr className="border-b border-[#e6e9f3] text-[13px] text-[#475569]">{['Renter', 'Car', 'Out', 'Back', 'Status'].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}<th scope="col" className="px-3 py-2.5 text-right font-semibold">Money</th><th className="w-10"><span className="sr-only">Open</span></th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} data-testid={`booking-${r.number}`} onClick={() => go({ rental: r.id })} className="cursor-pointer border-b border-[#eef0f6] last:border-b-0 hover:bg-[#f8f9fe]">
                        <td className="px-3 py-2.5"><span className="flex items-center gap-3"><Initials className="h-9 w-9 text-[13px]">{initials(r.renter.name)}</Initials><span><button type="button" onClick={(e) => { e.stopPropagation(); go({ rental: r.id }); }} className="block min-h-11 text-left text-[15px] font-bold text-[#0b1026] focus-visible:outline-2 focus-visible:outline-indigo-600">{r.renter.name}<span className="block text-[13px] font-normal text-[#64748b]">{rNumber(r.number)}</span></button></span></span></td>
                        <td className="px-3 py-2.5"><span className="flex items-center gap-2"><Plate>{r.car.plate}</Plate><span>{r.car.name} {r.car.year}</span></span></td>
                        <td className="whitespace-nowrap px-3 py-2.5">{dayText(r.startAt)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">{dayText(r.dueAt)}</td>
                        <td className="px-3 py-2.5"><span className="flex flex-col items-start gap-1"><StatusChip status={rowStatus(r)} /><NotBack r={r} /></span></td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right"><MoneySay r={r} /></td>
                        <td className="pr-2"><ChevronRight className="h-5 w-5 text-[#64748b]" aria-hidden /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-[13px] text-[#475569]">{pages.length * 25 + 1}–{pages.length * 25 + rows.length}{total == null ? '' : ` of ${total}`}</span>
                {pages.length || more ? <span className="flex gap-2"><button type="button" className={smallBtn} disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>Previous</button><button type="button" className={smallBtn} disabled={!more || read.isPlaceholderData} onClick={() => setPages([...pages, rows[rows.length - 1]!.number])}>Next</button></span> : null}
              </div>
            </>
          );

  return (
    <>
      {actions ? createPortal(<>{can('rentals.money') && !checking ? <button type="button" className={btn.secondary} disabled={downloading} onClick={() => void download()}><Download className="h-5 w-5" aria-hidden />{downloading ? 'Getting the list…' : 'Download list'}</button> : null}{manage ? <button type="button" className={btn.primary} onClick={() => go({ new: '1' })}><Plus className="h-5 w-5" aria-hidden />New booking</button> : null}</>, actions) : null}
      <PhoneSearch value={q} onChange={(v) => go({ q: v, status: checking ? null : status }, { keep: true, replace: true })} label="Search name, phone, plate or number" />
      {phone ? <><PhoneFixed>{chips}</PhoneFixed><PhoneFilters title="Filter" active={Boolean(status && !checking)} onClear={clear}>{allFilters}</PhoneFilters><div className={read.isPlaceholderData ? 'opacity-60' : undefined}>{body}</div></> : (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {chips}
            {checking ? null : (
              <label className="relative block w-full max-w-[320px]">
                <span className="sr-only">Search name, phone, plate or number</span><Search aria-hidden className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" />
                <input type="search" value={q} onChange={(e) => go({ q: e.target.value }, { keep: true, replace: true })} placeholder="Name, phone, plate or number" className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-3 text-[15px] outline-none focus:border-[#4f46e5]" />
              </label>
            )}
          </div>
          <div className={read.isPlaceholderData ? 'opacity-60' : undefined}>{body}</div>
        </Card>
      )}
      {filtering ? <RSheet title="Filter" icon={ListFilter} onClose={() => setFiltering(false)} footer={<><button type="button" className={btn.secondary} disabled={!filtered} onClick={clear}>Clear</button><button type="button" className={btn.primary} onClick={() => setFiltering(false)}>Show results</button></>}>{allFilters}</RSheet> : null}
      {manage && phone && !checking ? <PhoneFooter><button type="button" className={cn(btn.primary, 'w-full')} onClick={() => go({ new: '1' })}><Plus className="h-5 w-5" aria-hidden />New booking</button></PhoneFooter> : null}
    </>
  );
}

/** A cell that starts like a sum is kept as words, so a spreadsheet never runs it. */
export const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v), safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
function saveCsv(rows: RentalRow[]) {
  const head = ['Rental', 'Status', 'Renter', 'Phone', 'Plate', 'Car', 'Out', 'Back', 'Days', 'Price J$', 'Paid J$', 'Owed J$', 'Deposit held J$'];
  const lines = rows.map((r) => [rNumber(r.number), STATUS_NAME[r.overdue ? 'overdue' : r.status], r.renter.name, r.renter.phone ?? '', r.car.plate ?? '', r.car.name, dayText(r.outAt ?? r.startAt), dayText(r.backAt ?? r.dueAt), r.days, ...[r.hireMinor, r.paidMinor, r.owedMinor, r.depositHeldMinor].map((n) => (n ?? 0) / 100)]);
  const url = URL.createObjectURL(new Blob(['\uFEFF', [head, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'Rentals.csv' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
