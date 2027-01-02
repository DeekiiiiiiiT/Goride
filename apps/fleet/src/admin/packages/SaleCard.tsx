/** Open for sale: the switch, what is missing first, and who starts their free days (screen A7). */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, ErrorState, Icon, LoadingRows } from '../revamp/ui';
import { useIsPhone } from '../revamp/phoneBar';
import { companies, many, plainDay } from '../../plan/planLook';
import { useChange, usePlans, type Change, type SaleAnswer, type SaleBank } from './packagesApi';
import { ConfirmPop, Foot, IconBadge, NumberField, Pop, Problem, SmallHead, StateChip, Switch, TextField, toCount, useBusy } from './packagesUi';
import type { Go } from './PackagesPage';

export function SaleCard({ token, go, reload }: { token: string; go: Go; reload: () => void }) {
  const phone = useIsPhone();
  const read = usePlans<SaleAnswer>(token, 'sale');
  const [open, setOpen] = useState(false);
  const d = read.data;
  const say = !d ? '' : d.selling ? `New companies get ${many(d.trialDays, 'free day')}` : d.missing.length ? `${many(d.missing.length, 'thing')} to do first` : 'Ready to open';
  return (
    <section aria-label="Open for sale" className="fa-card flex flex-wrap items-center gap-x-4 gap-y-3 p-4 md:px-6 md:py-5">
      <span aria-hidden className={cx('inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px]', d?.selling ? 'bg-[#d1fae5] text-[#047857]' : 'bg-[#f1f5f9] text-[#334155]')}><Icon name="storefront" className="text-[26px]" /></span>
      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-[17px] font-bold text-[#0f172a] md:text-[20px]">Open for sale</h2>{d ? <StateChip is={d.selling ? 'on' : 'off'} /> : null}</div><p className="text-[14px] text-[#475569] md:text-[15px]" role={read.error ? 'alert' : undefined}>{d ? say : read.error ?? 'Loading…'}</p></div>
      {d ? <Button className={cx(phone && 'w-full')} onClick={() => setOpen(true)}>{d.selling ? 'See or change' : 'Get ready'}</Button> : read.error ? <Button onClick={read.reload}>Try again</Button> : null}
      {open && d ? <Sale token={token} d={d} loading={read.loading} error={read.error} again={() => { read.reload(); reload(); }} go={go} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

function Sale({ token, d, loading, error, again, go, onClose }: { token: string; d: SaleAnswer; loading: boolean; error: string | null; again: () => void; go: Go; onClose: () => void }) {
  const change = useChange(token);
  const [ticks, setTicks] = useState<Record<string, boolean>>({}), [sub, setSub] = useState<'bank' | 'days' | 'mode' | 'open' | 'stop' | null>(null);
  const starts = (c: SaleAnswer['companies'][number]) => c.canStart && (ticks[c.id] ?? !c.keepFree);
  const n = d.companies.filter(starts).length, stay = d.companies.length - n;
  const saved = (words: string) => { setSub(null); toast.success(words); again(); };
  const todo = (icon: string, what: string, button: React.ReactNode) => <li key={what} className="flex flex-wrap items-center gap-3 rounded-[16px] border border-[#fde68a] bg-[#fffbeb] p-3.5"><span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-[#b45309]"><Icon name={icon} className="text-[22px]" /></span><span className="min-w-0 flex-1 text-[15px] font-semibold text-[#0f172a]">{what}</span>{button}</li>;
  const fact = (what: string, value: React.ReactNode, button?: React.ReactNode) => <div className="flex items-center gap-3 rounded-[16px] border border-[#e2e8f0] p-3.5"><div className="min-w-0 flex-1"><p className="text-[14px] text-[#475569]">{what}</p><div className="break-words text-[15px] font-semibold text-[#0f172a]">{value}</div></div>{button}</div>;
  return (
    <>
      <Pop typing title="Open for sale" width={680} onClose={onClose}
        footer={<Foot other={<Button onClick={onClose}>Close</Button>} main={d.selling ? <Button change kind="danger" onClick={() => setSub('stop')}>Stop selling</Button> : <Button change kind="primary" disabled={d.missing.length > 0 || loading} onClick={() => setSub('open')}>Open for sale</Button>} />}>
        {error ? <Problem say={error} /> : null}
        {d.selling ? <p className="flex items-center gap-2.5 rounded-[16px] bg-[#ecfdf5] px-4 py-3.5 text-[15px] font-semibold text-[#047857]"><Icon name="check_circle" fill />{`On${d.soldOn ? ` since ${plainDay(d.soldOn)}` : ''}. ${companies(d.inTrial)} in free days, ${d.paying} paying`}</p> : null}
        {!d.selling && d.missing.length ? (
          <section className="space-y-2.5"><SmallHead>Do these first</SmallHead>
            <ul className="space-y-2.5" aria-label="Do these first">
              {d.missing.map((m) => m.what === 'package' ? todo('home_repair_service', `${m.name} ${m.why === 'price' ? 'has no price' : m.why === 'draft' ? 'isn’t live' : 'isn’t there'}`, m.packageId ? <Button aria-label={`Open ${m.name}`} onClick={() => go({ page: 'packages', tab: 'packages', item: m.packageId! })}>Open</Button> : null)
                : m.what === 'bank' ? todo('account_balance', 'No bank details for transfers', <Button change onClick={() => setSub('bank')}>Add them</Button>)
                : todo('visibility', 'Packages are only being watched', <Button change onClick={() => setSub('mode')}>Switch on</Button>))}
            </ul>
          </section>
        ) : null}
        <section className="space-y-2.5"><SmallHead>Details</SmallHead>
          {fact('Free days for a new company', many(d.trialDays, 'day'), <Button change aria-label="Change the free days" onClick={() => setSub('days')}>Change</Button>)}
          {d.bank ? fact('Bank details on every bill', <><span className="block">{`${d.bank.bank}, ${d.bank.branch}`}</span><span className="fa-nums block font-normal">{[d.bank.name, d.bank.number, d.bank.type].filter(Boolean).join(', ')}</span></>, <Button change aria-label="Change the bank details" onClick={() => setSub('bank')}>Change</Button>) : null}
          {d.mode === 'on' ? fact('Packages', 'On: each company gets what is in its package', <Button change aria-label="Go back to watching" disabled={d.selling} onClick={() => setSub('mode')}>Only watch</Button>) : null}
        </section>
        {!d.selling && d.companies.length ? (
          <section className="space-y-2.5"><SmallHead>On Fleet Ultra today</SmallHead>
            <ul className="space-y-2.5" aria-label="On Fleet Ultra today">
              {d.companies.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[16px] border border-[#e2e8f0] p-3">
                  <CompanyAvatar id={c.id} name={c.name} size={40} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold text-[#0f172a]">{c.name}</span><span className="block text-[14px] text-[#475569]">{!c.canStart ? 'Stays free: it has a service with no packages' : starts(c) ? c.hadDays ? 'Has to choose a package: free days already used' : `Starts ${many(d.trialDays, 'free day')}` : 'Stays free'}</span></span>
                  {c.canStart ? <Switch label={`Start ${c.name}`} on={starts(c)} onChange={(v) => setTicks({ ...ticks, [c.id]: v })} /> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {loading ? <LoadingRows rows={1} /> : null}
      </Pop>
      {sub === 'bank' ? <BankForm change={change} bank={d.bank} onClose={() => setSub(null)} onDone={() => saved('The bank details are saved')} /> : null}
      {sub === 'days' ? <DaysForm change={change} days={d.trialDays} onClose={() => setSub(null)} onDone={() => saved('The free days are saved')} /> : null}
      {sub === 'mode' ? (d.mode === 'on'
        ? <ConfirmPop title="Only watch packages?" lead={<IconBadge icon="visibility" tone="amber" />} amber yes="Only watch" no="Keep them on" onClose={() => setSub(null)} body={<p>Every company can use everything again, and nobody is look only.</p>} onYes={async () => { await change('mode', { mode: 'watch' }); saved('Packages are only watched'); }} />
        : <ConfirmPop title="Switch packages on?" lead={<IconBadge icon="bolt" tone="teal" />} yes="Switch on" no="Not now" onClose={() => setSub(null)} body={<p>Each company can use only what is in its package. Companies on Fleet Ultra keep everything.</p>} onYes={async () => { await change('mode', { mode: 'on' }); saved('Packages are on'); }} />) : null}
      {sub === 'open' ? (
        <ConfirmPop title="Open for sale?" lead={<IconBadge icon="storefront" tone="teal" />} yes="Open for sale" no="Not now" onClose={() => setSub(null)} body={<div className="space-y-2"><p className="font-semibold text-[#0f172a]">{`${companies(n)} ${n === 1 ? 'starts' : 'start'} now. ${stay} ${stay === 1 ? 'stays' : 'stay'} free.`}</p><p>New companies start their free days, and bills are made from today.</p></div>}
          onYes={async () => { await change('selling', { on: true, companies: d.companies.map((c) => ({ id: c.id, start: starts(c) })) }).catch((e: Error & { code?: string }) => { if (e.code === 'changed') again(); throw e; }); setTicks({}); saved('Packages are open for sale'); }} />
      ) : null}
      {sub === 'stop' ? <ConfirmPop title="Stop selling?" lead={<IconBadge icon="storefront" tone="amber" />} amber yes="Stop selling" no="Keep selling" onClose={() => setSub(null)} body={<p>New companies start on Fleet Ultra, free. Everyone in free days or paying carries on.</p>} onYes={async () => { await change('selling', { on: false }); saved('Packages aren’t for sale now'); }} /> : null}
    </>
  );
}

const ASKS = [['bank', 'Bank', 60], ['branch', 'Branch', 60], ['name', 'Name on the account', 80], ['number', 'Account number', 30], ['type', 'Kind of account', 30]] as const;
function BankForm({ change, bank, onClose, onDone }: { change: Change; bank: SaleBank | null; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<Record<string, string>>({ bank: bank?.bank ?? '', branch: bank?.branch ?? '', name: bank?.name ?? '', number: bank?.number ?? '', type: bank?.type ?? '' }), [bad, setBad] = useState<Record<string, string>>({});
  const { busy, error, fieldError, run } = useBusy();
  const save = () => {
    const b: Record<string, string> = {};
    for (const [k, label] of ASKS) if (k !== 'type' && !v[k].trim()) b[k] = `${label} is needed.`;
    if (!b.number && !/^\d[\d -]{3,}$/.test(v.number.trim())) b.number = 'Type only the digits.';
    setBad(b);
    if (Object.keys(b).length) return;
    void run(async () => { await change('sale_details', { bank: Object.fromEntries(ASKS.map(([k]) => [k, v[k].trim()])) }); onDone(); });
  };
  return (
    <Pop typing title="Bank details" lead={<IconBadge icon="account_balance" tone="teal" />} onClose={onClose} busy={busy} footer={<Foot other={<Button disabled={busy} onClick={onClose}>Not now</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>} />}>
      {ASKS.map(([k, label, max]) => <TextField key={k} label={k === 'type' ? `${label} (if you like)` : label} max={max} value={v[k]} onChange={(x) => { setV({ ...v, [k]: x }); setBad({}); }} error={bad[k] ?? fieldError(k)} />)}
      <Problem say={error} />
    </Pop>
  );
}
function DaysForm({ change, days, onClose, onDone }: { change: Change; days: number; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(String(days)), [bad, setBad] = useState<string | null>(null);
  const { busy, error, fieldError, run } = useBusy();
  const save = () => { const n = toCount(v); if (!n || n < 1 || n > 90) { setBad('From 1 to 90.'); return; } void run(async () => { await change('sale_details', { trialDays: n }); onDone(); }); };
  return (
    <Pop typing title="Free days" lead={<IconBadge icon="schedule" tone="teal" />} width={480} onClose={onClose} busy={busy} footer={<Foot other={<Button disabled={busy} onClick={onClose}>Not now</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>} />}>
      <NumberField label="Free days for a new company" value={v} onChange={(x) => { setV(x); setBad(null); }} error={bad ?? fieldError('trialDays')} note="Companies already in their free days keep the days they have." />
      <Problem say={error} />
    </Pop>
  );
}
