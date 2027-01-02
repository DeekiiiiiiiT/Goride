/** Bills from Roam: the list, and one of them with its sum, how to pay it and Download (screen F5). The owner, on the website. */
import React, { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { btn, headingFont } from '../components/money/moneyLook';
import { Chip, SCard } from '../components/settings/settingsLook';
import { OPEN_SETTINGS_TAB_EVENT } from '../components/settings/settingsEvents';
import { PhoneFooter, PhoneTitle } from '../components/phone/PhoneFrame';
import { useIsMobile } from '../components/ui/use-mobile';
import { cn } from '../components/ui/utils';
import { wentOut } from '../utils/saveFile';
import { jmd, plainDay } from './planLook';
import { Sym } from './AskPlan';
import { TornEdge } from './PlanSum';
import { MINE_KEY } from './PlanContext';
import { downloadBill, readBill, readBills, type Bank, type BillRow, type OneBill } from './planClient';

const openNow = () => new URLSearchParams(window.location.search).get('bill');
const ink = 'text-[#0b1026] dark:text-slate-50', soft = 'text-[#475569] dark:text-slate-300';
const inner = 'rounded-2xl bg-[#f5f6fe] p-4 md:p-5 dark:bg-slate-800/60';

/** Paid, Late, or the day it is due. */
export function BillChip({ b }: { b: Pick<BillRow, 'state' | 'dueOn'> }) {
  const [tone, icon, word] = ({ paid: ['emerald', 'check_circle', 'Paid'], late: ['rose', 'error', 'Late'], cancelled: ['neutral', 'cancel', 'Cancelled'], waiting: ['amber', 'schedule', `Due ${plainDay(b.dueOn)}`] } as const)[b.state];
  return <Chip tone={tone} icon={<Sym name={icon} className="!text-[16px]" />}>{word}</Chip>;
}

/** Waiting, and couldn't load: as drawn for these pages. */
const Waiting = () => <SCard className="space-y-3"><div role="status" aria-label="Loading…" className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-[#eef0f8] dark:bg-slate-800/60" />)}</div></SCard>;
const tile = 'inline-flex h-16 w-16 items-center justify-center rounded-[20px]';
function Trouble({ error, again }: { error: unknown; again: () => void }) {
  const say = (error as Error).message, signal = /signal|internet/i.test(say);
  return <SCard className="flex flex-col items-center gap-3 !py-12 text-center"><span aria-hidden className={cn(tile, 'bg-[#fef3c7] text-[#b45309]')}><Sym name={signal ? 'cloud_off' : 'receipt_long'} className="!text-[32px]" /></span><p role="alert" className={cn('max-w-[280px] text-[16px] md:max-w-md font-semibold', ink)}>{say}</p><button type="button" className={cn(btn.secondary, 'max-md:w-full')} onClick={again}>Try again</button></SCard>;
}

export function Bills({ onBack }: { onBack: () => void }) {
  const phone = useIsMobile();
  const [open, setOpen] = useState(openNow);
  useEffect(() => {
    const look = () => setOpen(openNow());
    window.addEventListener('popstate', look);
    window.addEventListener(OPEN_SETTINGS_TAB_EVENT, look);
    return () => { window.removeEventListener('popstate', look); window.removeEventListener(OPEN_SETTINGS_TAB_EVENT, look); };
  }, []);
  const go = (id: string | null) => {
    setOpen(id);
    window.history.pushState({ page: 'settings' }, '', `/settings?tab=bills${id ? `&bill=${encodeURIComponent(id)}` : ''}`);
    window.scrollTo(0, 0);
  };
  const top = (say: string, back: string, onClick: () => void) => (phone ? null : <div className="flex flex-wrap items-center gap-4 lg:gap-5"><button type="button" className={btn.secondary} onClick={onClick}><ArrowLeft className="h-5 w-5" aria-hidden />{back}</button><h1 className={cn('text-[28px] font-extrabold leading-[44px] tracking-[-0.02em] lg:text-[36px]', ink)} style={headingFont}>{say}</h1></div>);
  return open ? <One key={open} id={open} onBack={() => go(null)} top={top} /> : <List onOpen={go} top={top('Bills', 'Your plan', onBack)} />;
}

function List({ onOpen, top }: { onOpen: (id: string) => void; top: React.ReactNode }) {
  const q = useInfiniteQuery({
    queryKey: [...MINE_KEY, 'bills'], queryFn: ({ pageParam }) => readBills(pageParam), initialPageParam: 0, staleTime: 30_000, retry: 1,
    getNextPageParam: (last, all) => { const n = all.reduce((s, p) => s + p.bills.length, 0); return last.bills.length && n < last.count ? n : undefined; },
  });
  const first = q.data?.pages[0], all = q.data?.pages.flatMap((p) => p.bills) ?? [];
  return (
    <div className="space-y-6 pb-4 md:pt-4" data-testid="bills">
      {top}
      {!first ? q.error ? <Trouble error={q.error} again={() => void q.refetch()} /> : <Waiting /> : (
        <>
          {first.next || first.creditMinor ? (
            <section aria-label="Coming" className={cn('grid gap-3 md:gap-5', first.next && first.creditMinor ? 'grid-cols-2' : 'max-w-xl')}>
              {first.next ? <SCard className="!p-4 md:!p-6"><p className={cn('text-[14px] font-semibold', soft)}>{`Next bill, ${plainDay(first.next.on)}`}</p><p className={cn('mt-1 text-[20px] font-extrabold tabular-nums md:text-[28px]', ink)} style={headingFont}>{jmd(first.next.minor)}</p></SCard> : null}
              {first.creditMinor ? <SCard className="!p-4 md:!p-6"><p className={cn('text-[14px] font-semibold', soft)}>Paid ahead</p><p className="mt-1 text-[20px] font-extrabold tabular-nums text-[#047857] md:text-[28px] dark:text-emerald-300" style={headingFont}>{jmd(first.creditMinor)}</p></SCard> : null}
            </section>
          ) : null}
          {all.length === 0 ? (
            <SCard className="flex flex-col items-center gap-3 !py-12 text-center"><span aria-hidden className={cn(tile, 'bg-[#e0e7ff] text-[#4338ca]')}><Sym name="receipt_long" className="!text-[32px]" /></span><p className={cn('text-[18px] font-bold', ink)} style={headingFont}>No bills yet</p></SCard>
          ) : (
            <ul className="space-y-3" aria-label="Bills">
              {all.map((b) => (
                <li key={b.id}>
                  <button type="button" aria-label={`Open ${b.number}`} onClick={() => onOpen(b.id)} className="flex min-h-[76px] w-full items-center gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-4 text-left shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] transition-shadow hover:shadow-[0_16px_32px_-16px_rgba(79,70,229,0.4)] md:gap-5 md:px-6 dark:border-slate-800 dark:bg-slate-900">
                    <span className="min-w-0 flex-1"><span className={cn('block text-[16px] font-bold', ink)}>{b.for}</span><span className={cn('block text-[14px] tabular-nums', soft)}>{b.number}</span></span>
                    <span className="flex flex-col items-end gap-1 md:flex-row md:items-center md:gap-5">
                      <span className={cn('text-right text-[17px] font-bold tabular-nums md:min-w-[120px]', b.state === 'cancelled' ? 'text-[#64748b] line-through' : ink)} style={headingFont}>{jmd(b.totalMinor)}</span>
                      <span className="md:flex md:w-[160px]"><BillChip b={b} /></span>
                    </span>
                    <Sym name="chevron_right" className="text-[#64748b]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {q.hasNextPage ? <button type="button" disabled={q.isFetchingNextPage} className={cn(btn.secondary, 'max-md:w-full')} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading…' : 'Show older bills'}</button> : null}
        </>
      )}
    </div>
  );
}

function One({ id, onBack, top }: { id: string; onBack: () => void; top: (say: string, back: string, onClick: () => void) => React.ReactNode }) {
  const phone = useIsMobile();
  const { data, error, refetch } = useQuery({ queryKey: [...MINE_KEY, 'bill', id], queryFn: () => readBill(id), staleTime: 30_000, retry: false });
  const [busy, setBusy] = useState(false);
  const b = data?.bill, name = b ? b.number : 'Bill';
  const save = async () => {
    setBusy(true);
    try {
      if (wentOut(await downloadBill(id, name))) toast.success('The bill is saved');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const button = <button type="button" disabled={busy} className={cn(btn.primary, 'w-full')} onClick={() => void save()}>{busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Download className="h-5 w-5" aria-hidden />}{busy ? 'Getting it…' : 'Download'}</button>;
  return (
    <div className="space-y-6 pb-4 md:pt-4" data-testid="bill">
      {phone ? <PhoneTitle title={name} level={2} onBack={onBack} /> : top(name, 'Bills', onBack)}
      {!b ? error ? <Trouble error={error} again={() => void refetch()} /> : <Waiting /> : (
        <div className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
          <Sum b={b} />
          <div className="space-y-5">
            {b.needMinor > 0 && data.bank ? <HowToPay b={b} bank={data.bank} /> : null}
            {phone ? <PhoneFooter>{button}</PhoneFooter> : button}
          </div>
        </div>
      )}
    </div>
  );
}

function Sum({ b }: { b: OneBill }) {
  const row = 'flex items-start justify-between gap-4', part = b.paidMinor > 0 && b.needMinor > 0;
  return (
    <section aria-label="The bill" className="drop-shadow-[0_16px_20px_rgba(79,70,229,0.14)]">
    <div className="space-y-5 rounded-t-[24px] bg-white p-5 md:p-6 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><div className="min-w-0 flex-1"><h2 className={cn('text-[20px] font-bold leading-7', ink)} style={headingFont}>{b.for}</h2><p className={cn('text-[14px]', soft)}>{b.package}</p></div><BillChip b={b} /></div>
      <dl className={cn(inner, 'space-y-3.5 text-[15px] tabular-nums')} aria-label="What it comes to">
        {b.rows.map((r, i) => <div key={`${r.what}${i}`} className={row}><dt className={cn('min-w-0', ink)}>{r.what}{r.small ? <span className={cn('block text-[14px]', soft)}>{r.small}</span> : null}</dt><dd className={cn('shrink-0 font-semibold', ink)}>{jmd(r.minor)}</dd></div>)}
        {b.taxMinor ? <div className={row}><dt className={ink}>GCT</dt><dd className={cn('font-semibold', ink)}>{jmd(b.taxMinor)}</dd></div> : null}
        <div className={cn(row, 'items-baseline border-t border-[#dfe3f2] pt-3.5 dark:border-slate-700')}><dt className={cn('font-semibold', ink)}>Total</dt><dd className={cn('text-[24px] font-extrabold', ink)} style={headingFont}>{jmd(b.totalMinor)}</dd></div>
      </dl>
      {b.payments.length ? (
        <div className="space-y-3 text-[15px] tabular-nums">
          <h3 className={cn('text-[16px] font-bold', ink)}>Paid</h3>
          <ul className="space-y-2.5" aria-label="Paid">{b.payments.map((p, i) => <li key={`${p.reference}${i}`} className={row}><span className={cn('min-w-0', soft)}>{plainDay(p.receivedOn)}<span className="block break-words text-[14px]">{p.reference}</span></span><span className={cn('shrink-0 font-semibold', ink)}>{jmd(p.minor)}</span></li>)}</ul>
          {part ? <p className={cn(row, 'border-t border-[#e9ecf5] pt-3 font-semibold dark:border-slate-800', ink)}><span>Still to pay</span><span>{jmd(b.needMinor)}</span></p> : null}
        </div>
      ) : null}
    </div>
    <TornEdge />
    </section>
  );
}

/** A bank transfer only. The reference is the bill's own number, so Roam knows whose it is. */
function HowToPay({ b, bank }: { b: OneBill; bank: Bank }) {
  const copy = async (what: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${what} copied`);
    } catch {
      toast.error('That couldn’t be copied. Write it down.');
    }
  };
  const rows: [string, string, boolean][] = [['Bank', bank.bank, false], ['Branch', bank.branch, false], ['Name', bank.name, false], [bank.type ? `${bank.type} account` : 'Account', bank.number, true], ['Reference', b.number, true]];
  return (
    <SCard className={cn('space-y-4', b.state === 'late' && '!border-[#fecdd3] dark:!border-rose-900')}>
      <div><h2 className={cn('text-[18px] font-bold', ink)} style={headingFont}>Pay by bank transfer</h2><p className={cn('mt-1 text-[26px] font-extrabold tabular-nums leading-9', ink)} style={headingFont}>{jmd(b.needMinor)}</p><p className={cn('text-[15px] font-semibold', b.state === 'late' ? 'text-[#be123c] dark:text-rose-300' : soft)}>{b.state === 'late' ? `It was due ${plainDay(b.dueOn)}` : `By ${plainDay(b.dueOn)}`}</p></div>
      <dl className={cn(inner, 'max-md:space-y-1 !py-2 md:divide-y md:divide-[#dfe3f2] dark:md:divide-slate-700')}>
        {rows.map(([what, value, take]) => (
          <div key={what} className="flex min-h-[48px] items-center gap-3 md:py-2">
            <div className="min-w-0 flex-1"><dt className={cn('text-[13px]', soft)}>{what}</dt><dd className={cn('break-words text-[16px] font-semibold tabular-nums', ink)}>{value}</dd></div>
            {take ? <button type="button" aria-label={`Copy ${what.toLowerCase()}`} className={cn(btn.secondary, '!px-4 !text-[14px]')} onClick={() => void copy(what, value)}>Copy</button> : null}
          </div>
        ))}
      </dl>
    </SCard>
  );
}
