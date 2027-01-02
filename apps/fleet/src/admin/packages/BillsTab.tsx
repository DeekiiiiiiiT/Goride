/** Bills: everybody's, and one of them with its payments, its history and what can be done to it (screen A6). */
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, FilterPills, Icon, SearchBox, useViewOnly } from '../revamp/ui';
import { useIsPhone, useNarrower, usePhoneBar } from '../revamp/phoneBar';
import { dayWords, jmd, many, plainDay, today } from '../../plan/planLook';
import { downloadBillFile, useChange, usePlans, type BillAnswer, type BillLine, type BillPayment, type BillsList, type BillState, type Change, type CompanyMoney, type OneBillRow } from './packagesApi';
import { BAD_MONEY, Choices, ConfirmPop, DateField, Foot, IconBadge, Labelled, MoneyField, PhoneFoot, Pop, Problem, SmallHead, StateChip, TextField, toMinor, useBusy } from './packagesUi';
import type { Go } from './PackagesPage';
import { MoreRow } from './PackageEditor';

type Filter = 'all' | Exclude<BillState, 'gone'>;
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'waiting', label: 'Waiting' }, { id: 'late', label: 'Late' }, { id: 'paid', label: 'Paid' }, { id: 'cancelled', label: 'Cancelled' }];
export const BillMark = ({ b }: { b: Pick<BillLine, 'state' | 'dueOn'> }) => <StateChip is={`bill_${b.state}`} word={b.state === 'waiting' ? `Due ${plainDay(b.dueOn)}` : undefined} />;
const box = 'inline-flex h-16 w-16 items-center justify-center rounded-[18px]';
const Nothing = ({ say }: { say: string }) => <div className="fa-card flex flex-col items-center gap-4 px-6 py-14 text-center"><span aria-hidden className={cx(box, 'bg-[#99f6e4] text-[#0f766e]')}><Icon name="receipt_long" className="text-[30px]" /></span><h3 className="fa-head text-[18px] font-bold text-[#0f172a]">{say}</h3></div>;
const Waiting = ({ rows = 4 }: { rows?: number }) => <div className="fa-card space-y-3 p-4 md:p-6" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="fa-shimmer h-12 rounded-[14px]" />)}</div>;
const Trouble = ({ say, again }: { say: string; again: () => void }) => <div className="fa-card flex flex-col items-center gap-4 px-4 py-12 text-center"><span aria-hidden className={cx(box, 'bg-[#fef3c7] text-[#b45309]')}><Icon name={/signal|internet|connection/i.test(say) ? 'cloud_off' : 'receipt_long'} className="text-[30px]" /></span><p role="alert" className="max-w-[300px] text-[16px] md:max-w-md font-semibold text-[#0f172a]">{say}</p><Button className="max-md:w-full" onClick={again}>Try again</Button></div>;
const DOT = 'inline-flex h-12 w-12 items-center justify-center rounded-full text-[#0f172a] hover:bg-[#f1f5f9]';
let kept: Filter = 'all'; // Back from a bill comes back to the same list

export function BillsTab({ token, go, setAction }: { token: string; go: Go; setAction: (n: React.ReactNode) => void }) {
  const phone = useIsPhone(), narrow = useNarrower(1280);
  const [at, setAt] = useState<Filter>(kept), [typed, setTyped] = useState(''), [q, setQ] = useState(''), [from, setFrom] = useState(0), [making, setMaking] = useState(false), [menu, setMenu] = useState(false), [finding, setFinding] = useState(false);
  const viewOnly = useViewOnly();
  useEffect(() => { const t = window.setTimeout(() => { setQ(typed.trim()); setFrom(0); }, 250); return () => window.clearTimeout(t); }, [typed]);
  const read = usePlans<BillsList>(token, 'bills', { state: at === 'all' ? undefined : at, q, from });
  const change = useChange(token), d = read.data, started = !!d?.started;
  useEffect(() => {
    setAction(!phone ? started ? <Button change icon="receipt_long" onClick={() => setMaking(true)}>Make bills now</Button> : null : started ? <><button type="button" aria-label={finding ? 'Close search' : 'Search'} className={DOT} onClick={() => { if (finding) setTyped(''); setFinding(!finding); }}><Icon name={finding ? 'close' : 'search'} className="text-[24px]" /></button>{viewOnly ? null : <button type="button" aria-label="More" aria-haspopup="dialog" className={DOT} onClick={() => setMenu(true)}><Icon name="more_vert" className="text-[24px]" /></button>}</> : null);
    return () => setAction(null);
  }, [started, phone, finding, viewOnly, setAction]);
  if (!d) return read.error ? <Trouble say={read.error} again={read.reload} /> : <Waiting rows={6} />;
  const open = (b: BillLine) => go({ page: 'packages', tab: 'bills', item: b.id });
  const total = (say: string, minor: number, ink = 'text-[#0f172a]') => <div className="min-w-0 rounded-[18px] border border-[#e2e8f0] bg-white px-6 py-5 shadow-sm"><p className="text-[15px] font-semibold text-[#475569]">{say}</p><p className={cx('fa-head fa-nums mt-0.5 break-words text-[28px] font-extrabold leading-9', ink)}>{jmd(minor)}</p></div>;
  const none = at === 'all' && !q;
  return (
    <div className="space-y-5 md:space-y-6">
      {phone ? (
        <section aria-label="Totals" className="fa-card p-5">
          <p className="text-[14px] font-semibold text-[#475569]">Late now</p><p className={cx('fa-head fa-nums text-[26px] font-extrabold leading-9', d.lateMinor ? 'text-[#be123c]' : 'text-[#0f172a]')}>{jmd(d.lateMinor)}</p>
          <div className="mt-3 grid grid-cols-2 gap-4 border-t border-[#e2e8f0] pt-3">{([['Billed this month', d.billedMinor], ['Received this month', d.receivedMinor]] as const).map(([say, minor]) => <div key={say} className="min-w-0"><p className="text-[13px] text-[#475569]">{say}</p><p className="fa-nums break-words text-[17px] font-bold text-[#0f172a]">{jmd(minor)}</p></div>)}</div>
        </section>
      ) : <section aria-label="Totals" className="grid grid-cols-3 gap-4">{total('Billed this month', d.billedMinor)}{total('Received this month', d.receivedMinor)}{total('Late now', d.lateMinor, d.lateMinor ? 'text-[#be123c]' : undefined)}</section>}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className={cx(phone && '-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&>div]:!flex-nowrap [&_button]:!h-12 [&_button]:shrink-0')}><FilterPills value={at} onChange={(v) => { kept = v; setAt(v); setFrom(0); }} options={FILTERS.map((f) => ({ ...f, count: f.id === 'all' ? undefined : d.counts[f.id] }))} /></div>
        {phone && !finding && !typed ? null : <SearchBox value={typed} onChange={setTyped} placeholder="Company or number" autoFocus={phone} className="max-md:!max-w-none lg:!max-w-[280px]" />}
      </div>
      {read.error ? <Problem say={read.error} /> : null}
      {d.bills.length === 0 ? <Nothing say={none ? 'No bills yet' : 'No bills here'} /> : narrow ? (
        <ul className="space-y-3" aria-label="Bills" aria-busy={read.loading}>
          {d.bills.map((b) => (
            <li key={b.id}><button type="button" aria-label={`Open ${b.number}`} onClick={() => open(b)} className="fa-card flex min-h-[80px] w-full items-center gap-3 p-4 text-left">
              <CompanyAvatar id={b.organizationId ?? b.id} name={b.company} size={40} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[16px] font-bold text-[#0f172a]">{b.company}</span><span className="fa-nums block text-[14px] text-[#475569]">{`${b.number}, ${b.for}`}</span></span>
              <span className="flex flex-col items-end gap-1.5"><span className="fa-nums text-[16px] font-bold text-[#0f172a]">{jmd(b.totalMinor)}</span><BillMark b={b} /></span>
            </button></li>
          ))}
        </ul>
      ) : (
        <div className="fa-card overflow-hidden"><table className="w-full text-left text-[15px]" aria-label="Bills" aria-busy={read.loading}>
          <thead className="bg-[#f8fafc] text-[14px] text-[#475569]"><tr>{['Company', 'Number', 'For', 'Amount', 'Still to pay', ''].map((h, i) => <th key={h || i} scope="col" className={cx('px-5 py-3.5 font-semibold', (i === 3 || i === 4) && 'text-right')}>{h || <span className="sr-only">State</span>}</th>)}</tr></thead>
          <tbody className="divide-y divide-[#e2e8f0]">{d.bills.map((b) => (
            <tr key={b.id} className="relative hover:bg-[#f8fafc]">
              <td className="px-5 py-3"><button type="button" aria-label={`Open ${b.number}`} onClick={() => open(b)} className="flex min-h-[48px] items-center gap-3 text-left font-bold text-[#0f172a] after:absolute after:inset-0"><CompanyAvatar id={b.organizationId ?? b.id} name={b.company} size={40} /><span className="max-w-[240px] truncate">{b.company}</span></button></td>
              <td className="fa-nums whitespace-nowrap px-5 text-[#334155]">{b.number}</td><td className="px-5 text-[#334155]">{b.for}</td>
              <td className="fa-nums px-5 text-right font-semibold text-[#0f172a]">{jmd(b.totalMinor)}</td><td className={cx('fa-nums px-5 text-right font-semibold', b.state === 'late' ? 'text-[#be123c]' : 'text-[#334155]')}>{jmd(b.needMinor)}</td><td className="px-5 text-right"><BillMark b={b} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {d.count > 50 ? <div className="flex items-center justify-between gap-3"><Button disabled={from === 0} onClick={() => setFrom(Math.max(0, from - 50))}>Newer</Button><span className="fa-nums text-[14px] text-[#475569]">{`${from + 1} to ${Math.min(from + 50, d.count)} of ${d.count.toLocaleString('en-US')}`}</span><Button disabled={from + 50 >= d.count} onClick={() => setFrom(from + 50)}>Older</Button></div> : null}
      {menu ? <Pop title="More" onClose={() => setMenu(false)} footer={<Foot main={<Button onClick={() => setMenu(false)}>Close</Button>} />}><MoreRow icon="receipt_long" onClick={() => { setMenu(false); setMaking(true); }}>Make bills now</MoreRow></Pop> : null}
      {making ? (
        <ConfirmPop title="Make bills now?" lead={<IconBadge icon="receipt_long" tone="teal" />} yes="Make bills" no="Not now" onClose={() => setMaking(false)} body={<p>They are made by themselves every night. This makes any that were missed, and never one twice.</p>}
          onYes={async () => { const r = await change<{ made: number; failed: number }>('bills_make', {}); setMaking(false); read.reload(); if (r.failed) toast.error(`${many(r.failed, 'company', 'companies')} couldn’t be worked out. The rest are done.`); else toast.success(r.made ? `${many(r.made, 'bill')} made` : 'Nothing was missing'); }} />
      ) : null}
    </div>
  );
}

type Job = 'pay' | 'time' | 'cancel' | 'again' | 'monthly' | { payment: BillPayment };
export function OneBill({ token, id, go }: { token: string; id: string; go: Go }) {
  const phone = useIsPhone(), viewOnly = useViewOnly(), [menu, setMenu] = useState(false);
  const read = usePlans<BillAnswer>(token, 'bills', { billId: id });
  const [job, setJob] = useState<Job | null>(null);
  const change = useChange(token), file = useBusy();
  const b = read.data?.bill, back = () => go({ page: 'packages', tab: 'bills' });
  const acts = !b ? [] : [ // the rest of what can be done: a list behind More on a phone
    ...(b.organizationId && b.needMinor > 0 && !viewOnly ? [{ id: 'time', icon: 'more_time', say: 'Give more time' }] as const : []),
    ...(b.canMonthly && !viewOnly ? [{ id: 'monthly', icon: 'calendar_month', say: 'Back to monthly' }] as const : []),
    { id: 'file', icon: 'download', say: file.busy ? 'Getting it…' : 'Download' } as const,
    ...(b.organizationId && b.state !== 'cancelled' && !viewOnly ? [{ id: 'cancel', icon: 'cancel', say: 'Cancel this bill' }] as const : []),
  ];
  const act = (x: (typeof acts)[number]['id']) => { if (x !== 'file') { setMenu(false); setJob(x); } else if (!file.busy) void file.run(async () => { await downloadBillFile(token, b!.id, b!.number); setMenu(false); }); };
  const more = acts.length > 1;
  usePhoneBar({ title: b?.number ?? 'Bill', onBack: back, action: more ? <button type="button" aria-label="More" aria-haspopup="dialog" className={DOT} onClick={() => { file.clear(); setMenu(true); }}><Icon name="more_horiz" className="text-[24px]" /></button> : null }, [b?.number, more]);
  const head = phone ? null : <div className="mb-6 flex flex-wrap items-center gap-4"><Button icon="arrow_back" onClick={back}>Bills</Button><h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0f172a]">{b?.number ?? 'Bill'}</h1>{b ? <BillMark b={b} /> : null}</div>;
  if (!b) return <>{head}{read.error ? <Trouble say={read.error} again={read.reload} /> : <Waiting rows={6} />}</>;
  const org = b.organizationId, credit = read.data?.money?.creditMinor ?? 0, owed = !!org && b.needMinor > 0, off = b.state === 'cancelled';
  const done = (say: string, to?: string) => { setJob(null); toast.success(say); if (to && to !== id) go({ page: 'packages', tab: 'bills', item: to }, { replace: true }); else read.reload(); };
  const row = (what: string, minor: number, strong?: boolean) => <div className={cx('flex items-baseline justify-between gap-4', strong && 'font-bold')}><dt className="text-[#475569]">{what}</dt><dd className="fa-nums text-[#0f172a]">{jmd(minor)}</dd></div>;
  const pay = org && !off ? <Button change kind={owed ? 'primary' : 'secondary'} icon="payments" className="w-full" onClick={() => setJob('pay')}>Record a payment</Button> : null;
  const stands = (
    <section className="fa-card space-y-3 p-4 text-[15px] md:p-6" aria-label="Where it stands">
      <dl className="space-y-3">{row('Paid', b.paidMinor)}{row('Still to pay', b.needMinor, true)}{credit ? row('Their credit', credit) : null}</dl>
      {owed ? <p className="border-t border-[#e2e8f0] pt-3 text-[#334155]">{`Due ${plainDay(b.dueOn)}. Look only after ${plainDay(b.until)}.`}</p> : null}
    </section>
  );
  return (
    <div className="pb-4">
      {head}
      <div className={cx('grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(290px,1fr)]', read.loading && 'opacity-70')} aria-busy={read.loading}>
        <div className="space-y-5">
          <section className="fa-card space-y-5 p-4 md:p-6" aria-label="The bill">
            <div><button type="button" disabled={!org} aria-label={`Open ${b.company}`} onClick={() => org && go({ page: 'company', orgId: org, tab: 'plan' })} className="-m-1 flex min-h-[52px] w-full items-center gap-3 rounded-[14px] p-1 text-left enabled:hover:bg-[#f8fafc]"><CompanyAvatar id={org ?? b.id} name={b.company} size={48} /><span className="min-w-0 flex-1"><span className="block break-words text-[18px] font-bold text-[#0f172a]">{b.company}</span><span className="block text-[14px] text-[#475569]">{`${b.for}, ${b.package}`}</span>{phone ? <span className="mt-2 flex"><BillMark b={b} /></span> : null}</span>{org ? <Icon name={phone ? 'chevron_right' : 'arrow_forward'} /> : null}</button></div>
            <dl className="space-y-3 rounded-[18px] bg-[#f8fafc] p-4 text-[15px] md:p-5" aria-label="What it comes to">
              {b.rows.map((r, i) => <div key={`${r.what}${i}`} className="flex items-start justify-between gap-4"><dt className="min-w-0 text-[#0f172a]">{r.what}{r.small ? <span className="block text-[14px] text-[#475569]">{r.small}</span> : null}</dt><dd className="fa-nums shrink-0 font-semibold text-[#0f172a]">{jmd(r.minor)}</dd></div>)}
              {b.taxMinor ? row('GCT', b.taxMinor) : null}
              <div className="flex items-baseline justify-between gap-4 border-t border-dashed border-[#cbd5e1] pt-3"><dt className="font-bold text-[#0f172a]">Total</dt><dd className="fa-head fa-nums text-[26px] font-extrabold text-[#0f172a]">{jmd(b.totalMinor)}</dd></div>
            </dl>
            {off ? <p className="rounded-[14px] bg-[#f1f5f9] px-4 py-3 text-[15px] text-[#334155]"><span className="font-bold">Cancelled. </span><span className="break-words">{b.cancelledWhy}</span></p> : null}
            {b.again ? <Button icon="receipt_long" onClick={() => go({ page: 'packages', tab: 'bills', item: b.again!.id })}>{`Made again: ${b.again.number}`}</Button> : null}
          </section>
          {phone ? stands : null}
          {b.payments.length ? <section className="fa-card p-4 md:p-6"><SmallHead>Payments</SmallHead><Payments list={b.payments} onCancel={(payment) => setJob({ payment })} /></section> : null}
          <section className="fa-card p-4 md:p-6"><SmallHead>What happened</SmallHead>
            <ul className="mt-1 divide-y divide-[#e2e8f0]" aria-label="What happened">{b.history.map((h, i) => <li key={`${h.at}${h.what}${i}`} className="flex items-baseline justify-between gap-4 py-3"><span className="min-w-0 text-[15px] text-[#0f172a]"><span className="break-words">{said(h, b.payments)}</span>{h.why ? <span className="block break-words text-[14px] text-[#64748b]">{h.why}</span> : null}</span><span className="shrink-0 text-[13px] text-[#64748b]">{dayWords(h.at)}</span></li>)}</ul>
          </section>
        </div>
        <div className="space-y-4">
          {phone ? null : stands}
          <div className="flex flex-col gap-3">
            {phone ? null : pay}
            {b.canAgain ? <Button change kind="primary" icon="restart_alt" className="w-full" onClick={() => setJob('again')}>Make it again</Button> : null}
            {phone && more ? null : acts.map((a) => <Button key={a.id} kind={a.id === 'cancel' ? 'danger' : 'secondary'} className="w-full" disabled={a.id === 'file' && file.busy} onClick={() => act(a.id)}>{a.say}</Button>)}
            {phone && more ? null : <Problem say={file.error} />}
          </div>
        </div>
      </div>
      {phone && pay && owed ? <><div className="h-20" /><PhoneFoot>{pay}</PhoneFoot></> : phone ? <div className="mt-3">{pay}</div> : null}
      {menu ? <Pop title={b.number} onClose={() => setMenu(false)} footer={<Foot main={<Button onClick={() => setMenu(false)}>Close</Button>} />}><div className="space-y-1">{acts.map((a) => <MoreRow key={a.id} icon={a.icon} danger={a.id === 'cancel'} onClick={() => act(a.id)}>{a.say}</MoreRow>)}</div><Problem say={file.error} /></Pop> : null}
      {job === null || !org ? null : typeof job === 'object' ? <CancelPayment change={change} org={org} p={job.payment} onClose={() => setJob(null)} onDone={() => done('The payment is cancelled')} />
        : job === 'pay' ? <RecordPayment change={change} org={org} company={b.company} needMinor={b.needMinor} onClose={() => setJob(null)} onDone={() => done('The payment is recorded')} />
        : job === 'time' ? <BillTime change={change} org={org} b={b} onClose={() => setJob(null)} onDone={(until) => done(`They have until ${plainDay(until)}`)} />
        : job === 'again' ? (
          <ConfirmPop title="Make this bill again?" lead={<IconBadge icon="restart_alt" tone="teal" />} yes="Make it again" no="Not now" onClose={() => setJob(null)} body={<p>It gets a new number and 14 new days to pay. The vehicles are the ones counted the first time.</p>}
            onYes={async () => { const r = await change<{ billId: string; number: string }>('bill_again', { billId: b.id }, org); done(`${r.number} is made`, r.billId); }} />
        ) : job === 'monthly' ? (
          <Why title="Back to monthly?" lead={<IconBadge icon="calendar_month" tone="amber" />} yes="Back to monthly" onClose={() => setJob(null)} body="The year’s bill is cancelled and each month since it began is billed. What they paid is used on those, and the rest is credit."
            onYes={async (why) => { await change('back_to_monthly', { billId: b.id, why }, org); done(`${b.company} pays monthly now`); }} />
        ) : (
          <Why title={`Cancel ${b.number}?`} lead={<IconBadge icon="cancel" tone="rose" />} yes="Cancel this bill" danger onClose={() => setJob(null)} body={b.paidMinor ? `${jmd(b.paidMinor)} paid on it goes to their other bills, or becomes credit.` : 'They don’t have to pay it. It isn’t made again unless you do it.'}
            onYes={async (why) => { await change('bill_cancel', { billId: b.id, why }, org); done(`${b.number} is cancelled`); }} />
        )}
    </div>
  );
}

/** Payments with what each was used on. Only one that still counts can be cancelled. */
export function Payments({ list, onCancel }: { list: BillPayment[]; onCancel: (p: BillPayment) => void }) {
  return (
    <ul className="mt-1 divide-y divide-[#e2e8f0]" aria-label="Payments">
      {list.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
          <span className="min-w-0 flex-1 basis-[130px]"><span className={cx('fa-nums block text-[16px] font-bold text-[#0f172a]', p.cancelledBy && 'text-[#64748b] line-through')}>{jmd(p.minor)}{p.ofMinor && p.ofMinor !== p.minor ? ` of ${jmd(p.ofMinor)}` : ''}</span><span className="block break-words text-[14px] text-[#475569]">{`${plainDay(p.receivedOn)}, ${p.how}, ${p.reference}`}</span>
            {p.cancelledBy ? <span className="block break-words text-[14px] text-[#64748b]">{`Cancelled by ${p.cancelledBy}: ${p.cancelledWhy}`}</span> : p.bills?.length || p.freeMinor ? <span className="fa-nums block break-words text-[14px] text-[#475569]">{[...(p.bills ?? []).map((b) => `${b.number} ${jmd(b.minor)}`), ...(p.freeMinor ? [`${jmd(p.freeMinor)} credit`] : [])].join(', ')}</span> : null}</span>
          {p.cancelledBy ? null : <Button change aria-label={`Cancel payment ${p.reference}`} onClick={() => onCancel(p)}>Cancel payment</Button>}
        </li>
      ))}
    </ul>
  );
}

function said(h: OneBillRow['history'][number], payments: BillPayment[]): string {
  const whole = h.what === 'paid' ? payments.find((p) => p.reference === h.reference)?.ofMinor : undefined;
  const money = h.minor == null ? '' : jmd(h.minor);
  switch (h.what) {
    case 'made': return `${h.by} made it, ${money}`;
    case 'paid': return `${h.by} recorded a payment, ${money}${!whole ? ' used here' : whole === h.minor ? '' : ` of ${jmd(whole)}`}, ${h.reference}`;
    case 'payment_cancelled': return `${h.by} cancelled payment ${h.reference}: ${money} is owed again`;
    case 'more_time': return `${h.by} gave them until ${plainDay(h.until ?? '')}`;
    case 'bill_week': return 'Reminded a week after it was made';
    case 'bill_due': return 'Reminded on the day it was due';
    case 'bill_late': return 'Reminded a week late';
    default: return `${h.by} cancelled the bill`;
  }
}

/** A question that needs a reason. */
function Why({ title, lead, body, yes, danger, onYes, onClose }: { title: string; lead: React.ReactNode; body: string; yes: string; danger?: boolean; onYes: (why: string) => Promise<void>; onClose: () => void }) {
  const [why, setWhy] = useState(''), [bad, setBad] = useState(false);
  const { busy, error, fieldError, run } = useBusy();
  const go = () => { if (!why.trim()) { setBad(true); return; } void run(() => onYes(why.trim())); };
  return (
    <Pop typing title={title} lead={lead} width={520} onClose={onClose} busy={busy} footer={<Foot other={<Button disabled={busy} onClick={onClose}>Not now</Button>} main={<Button kind={danger ? 'dangerSolid' : 'primary'} disabled={busy} onClick={go}>{busy ? 'Saving…' : yes}</Button>} />}>
      <p>{body}</p>
      <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad(false); }} error={bad ? 'Say why.' : fieldError('why')} />
      <Problem say={error} />
    </Pop>
  );
}
export const CancelPayment = ({ change, org, p, onClose, onDone }: { change: Change; org: string; p: BillPayment; onClose: () => void; onDone: () => void }) => (
  <Why title="Cancel this payment?" lead={<IconBadge icon="money_off" tone="rose" />} yes="Cancel the payment" danger onClose={onClose} body={`${jmd(p.ofMinor ?? p.minor)}, ${p.reference}. The bills it paid are owed again, with at least 7 days before look only.`}
    onYes={async (why) => { await change('payment_cancel', { paymentId: p.id, why }, org); onDone(); }} />
);

type Uses = { creditMinor: number; uses: { billId: string; number: string; minor: number; needMinor: number }[] };
/** It says which bills the money will pay before it is recorded: the oldest first. */
export function RecordPayment({ change, org, company, needMinor, onClose, onDone }: { change: Change; org: string; company: string; needMinor: number; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(''), [on, setOn] = useState(today()), [how, setHow] = useState<'transfer' | 'cash' | 'cheque'>('transfer'), [reference, setReference] = useState('');
  const [bad, setBad] = useState<{ amount?: string; on?: string; reference?: string }>({}), [look, setLook] = useState<Uses | null>(null);
  const { busy, error, fieldError, run, clear } = useBusy();
  const minor = toMinor(amount), ok = typeof minor === 'number' && minor > 0;
  const ask = useRef(change);
  useEffect(() => { ask.current = change; });
  useEffect(() => {
    setLook(null);
    if (!ok) return;
    let here = true;
    const t = window.setTimeout(() => void ask.current<Uses>('payment_add', { amountMinor: minor, receivedOn: today(), reference: `look ${Date.now()}`, preview: true }, org).then((r) => here && setLook(r), () => undefined), 350);
    return () => { here = false; window.clearTimeout(t); };
  }, [minor, ok, org]);
  const save = () => {
    const b = { ...(ok ? {} : { amount: BAD_MONEY }), ...(on && on <= today() ? {} : { on: 'Pick today or a day before it.' }), ...(/[a-z0-9]/i.test(reference) ? {} : { reference: how === 'cash' ? 'Type the receipt number.' : 'Type the reference.' }) };
    setBad(b);
    if (Object.keys(b).length) return;
    void run(async () => { await change('payment_add', { amountMinor: minor, receivedOn: on, how, reference: reference.trim() }, org); onDone(); });
  };
  const typing = <T,>(set: (v: T) => void) => (v: T) => { set(v); setBad({}); clear(); };
  return (
    <Pop typing title="Record a payment" lead={<IconBadge icon="payments" tone="teal" />} onClose={onClose} busy={busy} footer={<Foot other={<Button disabled={busy} onClick={onClose}>Not now</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : ok ? `Record ${jmd(minor)}` : 'Record'}</Button>} />}>
      <p className="font-semibold text-[#0f172a]">{company}</p>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2"><MoneyField label="Amount" placeholder="0" value={amount} onChange={typing(setAmount)} error={bad.amount ?? fieldError('amountMinor')} />{needMinor > 0 && minor !== needMinor ? <Button size="sm" className="!min-h-[48px] md:!min-h-[44px]" onClick={() => typing(setAmount)((needMinor / 100).toLocaleString('en-US', { minimumFractionDigits: needMinor % 100 ? 2 : 0 }))}>{`All of this bill, ${jmd(needMinor)}`}</Button> : null}</div>
        <DateField label="Came in on" value={on} onChange={typing(setOn)} error={bad.on ?? fieldError('receivedOn')} />
      </div>
      <Labelled label="How">{() => <Choices label="How" look="bar" columns={3} value={how} onChange={typing(setHow)} options={[{ id: 'transfer', label: 'Transfer' }, { id: 'cash', label: 'Cash' }, { id: 'cheque', label: 'Cheque' }]} />}</Labelled>
      <TextField label={how === 'cash' ? 'Receipt number' : how === 'cheque' ? 'Cheque number' : 'Bank reference'} max={60} value={reference} onChange={typing(setReference)} error={bad.reference ?? fieldError('reference')} />
      {look ? (
        <section className="space-y-2.5 rounded-[18px] bg-[#f0fdfa] p-4 text-[15px]" aria-label="What it pays"><SmallHead>It pays the oldest first</SmallHead>
          {look.uses.map((u) => <p key={u.billId} className="fa-nums flex justify-between gap-4 text-[#0f172a]"><span>{u.number}{u.needMinor ? <span className="block text-[14px] text-[#b45309]">{`${jmd(u.needMinor)} still to pay`}</span> : null}</span><span className="font-semibold">{jmd(u.minor)}</span></p>)}
          {look.creditMinor ? <p className="fa-nums flex justify-between gap-4 text-[#0f172a]"><span>Their credit after</span><span className="font-semibold">{jmd(look.creditMinor)}</span></p> : null}
        </section>
      ) : null}
      <Problem say={error} />
    </Pop>
  );
}

/** For this bill only: another late one still counts. */
export function BillTime({ change, org, b, onClose, onDone }: { change: Change; org: string; b: Pick<BillLine, 'id' | 'number' | 'until'>; onClose: () => void; onDone: (until: string) => void }) {
  const after = [today(), b.until].sort()[1], min = new Date(new Date(`${after}T12:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
  const [until, setUntil] = useState(''), [why, setWhy] = useState(''), [bad, setBad] = useState<{ until?: string; why?: string }>({});
  const { busy, error, fieldError, run } = useBusy();
  const save = () => {
    const x = { ...(until >= min ? {} : { until: `Pick a day after ${plainDay(after)}.` }), ...(why.trim() ? {} : { why: 'Say why.' }) };
    setBad(x);
    if (Object.keys(x).length) return;
    void run(async () => { await change('company_more_time', { billId: b.id, until, why: why.trim() }, org); onDone(until); });
  };
  return (
    <Pop typing title="Give more time" lead={<IconBadge icon="schedule" tone="teal" />} width={520} onClose={onClose} busy={busy} footer={<Foot other={<Button disabled={busy} onClick={onClose}>Not now</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Give more time'}</Button>} />}>
      <p>{`${b.number} won’t make them look only until after that day. Any other late bill still does.`}</p>
      <DateField label="Until" min={min} value={until} onChange={(v) => { setUntil(v); setBad({}); }} error={bad.until ?? fieldError('until')} />
      <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad({}); }} error={bad.why ?? fieldError('why')} />
      <Problem say={error} />
    </Pop>
  );
}

/** On a company's Plan tab: what it owes, its credit, and every payment. */
export function CompanyBills({ token, org, company, stamp, go, onChanged }: { token: string; org: string; company: string; /** Read again when the plan changes. */ stamp: string; go: Go; onChanged: () => void }) {
  const read = usePlans<CompanyMoney & { stamp?: string }>(token, 'bills', { organizationId: org });
  const change = useChange(token);
  const [job, setJob] = useState<'pay' | BillPayment | null>(null), [all, setAll] = useState(false);
  const was = useRef(stamp), { reload } = read;
  useEffect(() => { if (was.current !== stamp) { was.current = stamp; reload(); } }, [stamp, reload]);
  const d = read.data;
  const done = (say: string) => { setJob(null); toast.success(say); read.reload(); onChanged(); };
  return (
    <section className="fa-card space-y-4 p-4 md:p-6" aria-label="Bills">
      <div className="flex flex-wrap items-center gap-3"><h2 className="flex-1 text-[18px] font-bold text-[#0f172a]">Bills</h2>{d ? <Button change kind={d.owed.length ? 'primary' : 'secondary'} className="max-md:w-full" onClick={() => setJob('pay')}>Record a payment</Button> : null}</div>
      {!d ? read.error ? <Trouble say={read.error} again={read.reload} /> : <Waiting rows={2} /> : (
        <>
          {d.owed.length ? <ul className="space-y-2.5" aria-label="Owed">{d.owed.map((b) => <li key={b.id}><button type="button" aria-label={`Open ${b.number}`} onClick={() => go({ page: 'packages', tab: 'bills', item: b.id })} className="flex min-h-[64px] w-full items-center gap-3 rounded-[16px] border border-[#e2e8f0] bg-white p-3 text-left hover:shadow-md"><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold text-[#0f172a]">{b.for}</span><span className="fa-nums block text-[14px] text-[#475569]">{b.number}</span></span><span className="flex flex-col items-end gap-1"><span className="fa-nums font-bold text-[#0f172a]">{jmd(b.needMinor)}</span><BillMark b={b} /></span><Icon name="chevron_right" /></button></li>)}</ul> : <p className="text-[15px] text-[#475569]">Nothing to pay now</p>}
          {d.creditMinor ? <p className="fa-nums flex justify-between gap-4 rounded-[14px] bg-[#ecfdf5] px-4 py-3 text-[15px] font-semibold text-[#047857]"><span>Credit</span><span>{jmd(d.creditMinor)}</span></p> : null}
          {d.payments.length ? <div><SmallHead>Payments</SmallHead><Payments list={all ? d.payments : d.payments.slice(0, 3)} onCancel={setJob} />{d.payments.length > 3 && !all ? <Button onClick={() => setAll(true)}>{`Show all ${d.payments.length}`}</Button> : null}</div> : null}
        </>
      )}
      {job === 'pay' ? <RecordPayment change={change} org={org} company={company} needMinor={d?.owed.length === 1 ? d.owed[0].needMinor : 0} onClose={() => setJob(null)} onDone={() => done('The payment is recorded')} /> : job ? <CancelPayment change={change} org={org} p={job} onClose={() => setJob(null)} onDone={() => done('The payment is cancelled')} /> : null}
    </section>
  );
}
