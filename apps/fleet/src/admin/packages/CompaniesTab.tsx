/** Who has what (screens 9 and 13 on the phone). */
import React, { useEffect, useState } from 'react';
import { Button, Card, CompanyAvatar, cx, EmptyState, ErrorState, FilterPills, Icon, LoadingRows, SearchBox, StatTile } from '../revamp/ui';
import { useIsPhone } from '../revamp/phoneBar';
import { companies, FEATURE_ORDER, jmd, many, NO_PRICE, packName, planName, shortName } from '../../plan/planLook';
import { readPlans, usePlans, type CompaniesAnswer, type CompanyRow, type FeaturesAnswer, type PackagesAnswer, type Read } from './packagesApi';
import { FeatureIcon, Foot, InfoTip, MiniLid, Pop, Problem, StateChip, Switch, useBusy } from './packagesUi';
import type { Go } from './PackagesPage';

type Filter = { packageId: string; feature: string; hasExtra: boolean; changeWaiting: boolean; noPrice: boolean };
const NONE: Filter = { packageId: '', feature: '', hasExtra: false, changeWaiting: false, noPrice: false };
const PAGE = 50;

export function CompaniesTab({ token, packages, features, go, setAction }: { token: string; packages: Read<PackagesAnswer>; features: Read<FeaturesAnswer>; go: Go; setAction: (n: React.ReactNode) => void }) {
  const phone = useIsPhone();
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>(NONE);
  const [from, setFrom] = useState(0);
  const [pop, setPop] = useState(false);
  const [searching, setSearching] = useState(false);
  const { busy, error, run } = useBusy();
  useEffect(() => {
    const t = window.setTimeout(() => { setQ(typed.trim()); setFrom(0); }, 250);
    return () => window.clearTimeout(t);
  }, [typed]);
  const read = usePlans<CompaniesAnswer>(token, 'companies', { q, ...f, from, limit: PAGE });
  const narrowed = Object.values(f).filter(Boolean).length;
  const put = (x: Filter) => { setF(x); setFrom(0); };
  const download = () => void run(async () => {
    const all = await readPlans<CompaniesAnswer>(token, 'companies', { q, ...f, limit: 5000 });
    saveCsv(all.companies);
  });
  useEffect(() => {
    setAction(phone ? (
      <button type="button" aria-label="Search" aria-expanded={searching} onClick={() => { setSearching(!searching); if (searching) setTyped(''); }} className="flex h-12 w-12 items-center justify-center rounded-full border border-[#e2e8f0] bg-white text-[#0f172a]"><Icon name={searching ? 'search_off' : 'search'} className="text-[22px]" /></button>
    ) : <Button kind="primary" icon="download" disabled={busy} onClick={download}>{busy ? 'Getting the list…' : 'Download list'}</Button>);
    return () => setAction(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- download is made fresh on every draw and only reads q and f
  }, [phone, searching, busy, q, f]);

  const d = read.data;
  const pick = f.hasExtra ? 'extra' : f.changeWaiting ? 'waiting' : f.noPrice ? 'noPrice' : 'all';
  const filterBtn = (
    <button type="button" onClick={() => setPop(true)} aria-label={narrowed ? `Filter, ${narrowed} on` : 'Filter'} className="relative inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#cbd5e1] bg-white text-[#0f172a]">
      <Icon name="tune" className="text-[22px]" />
      {narrowed ? <span className="absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0f766e] px-1 text-[12px] font-bold text-white">{narrowed}</span> : null}
    </button>
  );
  const rows = !d ? (read.error ? <ErrorState title={read.error} onRetry={read.reload} /> : <LoadingRows rows={5} />) : d.companies.length === 0 ? (
    <EmptyState icon="search" title={d.all.count ? 'No company matches' : 'No companies yet'} action={d.all.count ? <Button onClick={() => { put(NONE); setTyped(''); }}>Show all</Button> : undefined} />
  ) : (
    <ul className={cx(phone ? 'space-y-3' : 'divide-y divide-[#e2e8f0]', read.loading && 'opacity-60')} aria-label="Companies" aria-busy={read.loading}>
      {d.companies.map((c) => <li key={c.id}><Row c={c} phone={phone} open={() => go({ page: 'company', orgId: c.id, tab: 'plan' })} /></li>)}
    </ul>
  );
  const pager = d && d.count > PAGE ? (
    <div className="flex items-center justify-between gap-3 pt-4">
      <Button icon="chevron_left" disabled={from === 0} onClick={() => setFrom(Math.max(0, from - PAGE))}>Back</Button>
      <span className="fa-nums text-[14px] text-[#475569]">{`${from + 1} to ${Math.min(from + PAGE, d.count)} of ${d.count}`}</span>
      <Button disabled={from + PAGE >= d.count} onClick={() => setFrom(from + PAGE)}>Next</Button>
    </div>
  ) : null;
  const month = d ? (d.all.monthMinor === null ? NO_PRICE : jmd(d.all.monthMinor)) : '…';
  return (
    <div className="space-y-5">
      <Problem say={error} />
      {phone ? (
        <>
          {searching ? <SearchBox value={typed} onChange={setTyped} placeholder="Search company" /> : null}
          <div className="flex items-center gap-3">
            <div className="fa-card flex min-h-[64px] flex-1 items-center justify-between gap-3 px-4">
              <span className="fa-head fa-nums text-[20px] font-extrabold text-[#0f172a]">{month}{d?.all.monthMinor == null ? null : <span className="text-[14px] font-semibold text-[#475569]"> a month</span>}</span>
              <span className="text-[14px] text-[#475569]">{d ? companies(d.all.count) : ''}</span>
            </div>
            {filterBtn}
          </div>
          {rows}
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-5">
            <StatTile tone="teal" value={d?.all.count ?? '…'} label={d?.all.count === 1 ? 'Company' : 'Companies'} />
            <div className="relative"><StatTile tone="sky" value={month} label="A month" /><span className="absolute right-3 top-3"><InfoTip about="the monthly total">Every company that has a price, added up with its extras and this month’s vehicle count.</InfoTip></span></div>
            <StatTile tone="amber" value={d?.all.waiting ?? '…'} label={d?.all.waiting === 1 ? 'Change waiting' : 'Changes waiting'} />
          </div>
          <Card className="!p-5">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <SearchBox value={typed} onChange={setTyped} placeholder="Search company" className="!max-w-[260px]" />
              <FilterPills value={pick} onChange={(v) => put({ ...NONE, packageId: f.packageId, feature: f.feature, hasExtra: v === 'extra', changeWaiting: v === 'waiting', noPrice: v === 'noPrice' })}
                options={[{ id: 'all', label: 'All' }, { id: 'extra', label: 'Has an extra' }, { id: 'waiting', label: 'Change waiting' }, { id: 'noPrice', label: 'No price yet' }]} />
              <Button icon="tune" size="sm" onClick={() => setPop(true)}>{f.packageId || f.feature ? `More filters (${Number(!!f.packageId) + Number(!!f.feature)})` : 'More filters'}</Button>
            </div>
            {rows}
          </Card>
        </>
      )}
      {pager}
      {pop ? <FilterPop token={token} q={q} now={f} packages={packages.data} features={features.data} phone={phone} onClose={() => setPop(false)} onUse={(x) => { put(x); setPop(false); }} onDownload={phone ? () => { setPop(false); download(); } : undefined} /> : null}
    </div>
  );
}

function Row({ c, phone, open }: { c: CompanyRow; phone: boolean; open: () => void }) {
  const move = c.changes.find((x) => x.kind === 'package');
  const extras = (
    <>
      {c.extras.map((e) => <span key={e.key} role="img" aria-label={`${e.name}${e.kind === 'free' ? ', given free' : ''}`} title={e.name}><FeatureIcon feature={e.key} size={32} /></span>)}
      {c.extraReads > 0 ? <span className="inline-flex h-8 items-center gap-1 rounded-[10px] bg-[#e0e7ff] px-2 text-[13px] font-bold text-[#4338ca]" title="More photo reads"><Icon name="photo_camera" className="text-[18px]" />{`+${c.extraReads.toLocaleString('en-US')}`}</span> : null}
    </>
  );
  const waiting = c.changes.length ? <StateChip is="waiting" word={move && move.name !== c.package ? `Moving to ${move.name}` : 'Change waiting'} /> : null;
  const amount = c.total.totalMinor === null ? <StateChip is="noPrice" /> : <span className="fa-head fa-nums text-[17px] font-bold text-[#0f172a]">{jmd(c.total.totalMinor)}</span>;
  if (phone) {
    return (
      <button type="button" onClick={open} className="fa-card flex min-h-[104px] w-full items-center gap-3 p-4 text-left">
        <CompanyAvatar id={c.id} name={c.name} size={48} />
        <span className="min-w-0 flex-1 space-y-2">
          <span className="block truncate text-[16px] font-bold text-[#0f172a]">{c.name}</span>
          <span className="flex flex-wrap items-center gap-1.5"><MiniLid name={planName(c.package, c.lines)} staffOnly={c.staffOnly} custom={c.level === 'custom'} />{extras}</span>
          {waiting}
        </span>
        <span className="shrink-0">{amount}</span>
      </button>
    );
  }
  return (
    <button type="button" onClick={open} className="grid min-h-[76px] w-full grid-cols-[minmax(0,1.5fr)_minmax(0,2fr)_96px_auto_24px] items-center gap-4 rounded-[14px] px-2 text-left hover:bg-[#f8fafc]">
      <span className="flex min-w-0 items-center gap-3"><CompanyAvatar id={c.id} name={c.name} size={40} /><span className="truncate font-bold text-[#0f172a]">{c.name}</span></span>
      <span className="flex flex-wrap items-center gap-2 py-2"><MiniLid name={planName(c.package, c.lines)} staffOnly={c.staffOnly} custom={c.level === 'custom'} />{extras}{waiting}</span>
      <span className="fa-nums text-[14px] text-[#475569]">{many(c.total.vehicles, 'vehicle')}</span>
      <span className="text-right">{amount}</span>
      <Icon name="chevron_right" />
    </button>
  );
}

function FilterPop({ token, q, now, packages, features, phone, onClose, onUse, onDownload }: { token: string; q: string; now: Filter; packages: PackagesAnswer | null; features: FeaturesAnswer | null; phone: boolean; onClose: () => void; onUse: (f: Filter) => void; onDownload?: () => void }) {
  const [f, setF] = useState(now);
  const count = usePlans<CompaniesAnswer>(token, 'companies', { q, ...f, limit: 1 });
  const n = count.data && !count.loading ? count.data.count : null;
  const main = (features?.features ?? []).filter((x) => x.partOf === null && FEATURE_ORDER.includes(x.key) && x.key !== 'base');
  const pill = (on: boolean) => cx('inline-flex min-h-[48px] items-center gap-2 rounded-full border-2 px-4 text-[15px] font-semibold', on ? 'border-[#0d9488] bg-[#f0fdfa] text-[#0f766e]' : 'border-[#e2e8f0] bg-white text-[#334155]');
  return (
    <Pop title="Filter" onClose={onClose} footer={<Foot other={<Button onClick={() => onUse(NONE)}>Clear</Button>} main={<Button kind="primary" onClick={() => onUse(f)}>{n === null ? 'Show companies' : `Show ${companies(n)}`}</Button>} />}>
      <div><h3 className="mb-2 font-bold text-[#0f172a]">Package</h3><div className="flex flex-wrap gap-2">{(packages?.packages ?? []).filter((p) => p.companies > 0 || p.state === 'live').map((p) => <button key={p.id} type="button" aria-pressed={f.packageId === p.id} onClick={() => setF({ ...f, packageId: f.packageId === p.id ? '' : p.id })} className={pill(f.packageId === p.id)}>{packName(p)}</button>)}</div></div>
      <div><h3 className="mb-2 font-bold text-[#0f172a]">Has</h3><div className="flex flex-wrap gap-2">{main.map((x) => <button key={x.key} type="button" aria-pressed={f.feature === x.key} onClick={() => setF({ ...f, feature: f.feature === x.key ? '' : x.key })} className={cx(pill(f.feature === x.key), '!pl-1.5')}><FeatureIcon feature={x.key} size={32} className="!rounded-full" />{shortName(x.key, x.name)}</button>)}</div></div>
      {phone ? (
        <div className="divide-y divide-[#e2e8f0]">
          {([['hasExtra', 'Has an extra'], ['changeWaiting', 'Change waiting'], ['noPrice', NO_PRICE]] as const).map(([k, label]) => <div key={k} className="flex items-center justify-between"><span className="font-semibold text-[#0f172a]">{label}</span><Switch label={label} on={f[k]} onChange={(v) => setF({ ...f, [k]: v })} /></div>)}
        </div>
      ) : null}
      {onDownload ? <Button icon="download" className="w-full" onClick={onDownload}>Download list</Button> : null}
    </Pop>
  );
}

function saveCsv(list: CompanyRow[]) {
  const safe = (v: string | number) => { const s = String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const rows = [['Company', 'Package', 'Extras', 'Given free', 'More photo reads', 'Vehicles', 'A month (J$)', 'Change waiting'], ...list.map((c) => [c.name, planName(c.package, c.lines), c.extras.filter((e) => e.kind === 'extra').map((e) => e.name).join('; '), c.extras.filter((e) => e.kind === 'free').map((e) => e.name).join('; '), c.extraReads, c.total.vehicles, c.total.totalMinor === null ? NO_PRICE : (c.total.totalMinor / 100).toFixed(2), c.changes.map((x) => `${x.name} ${x.dueOn}`).join('; ')])];
  const url = URL.createObjectURL(new Blob([`\uFEFF${rows.map((r) => r.map(safe).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `fleet-packages-${new Date().toLocaleDateString('en-CA')}.csv` });
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
