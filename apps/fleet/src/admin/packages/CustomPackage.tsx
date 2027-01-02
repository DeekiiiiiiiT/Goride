/** Packages made for one company: opening a new one, picking whose it is, and what they said when they asked. */
import React, { useEffect, useState } from 'react';
import { CompanyAvatar, cx, EmptyState, ErrorState, Icon, LoadingRows, SearchBox } from '../revamp/ui';
import { useIsPhone, useNarrower } from '../revamp/phoneBar';
import { many, SERVICE_NAME } from '../../plan/planLook';
import type { AdminRoute } from '../revamp/adminRoute';
import { usePlans, type CompaniesAnswer, type CompanyPlan, type PackageRow, type PlanRequest } from './packagesApi';
import type { Go } from './PackagesPage';

/** The page for a custom package that isn't saved yet: for nobody, for a company, or from what a company asked. */
export const newCustom = (org?: string, request?: string): AdminRoute => ({ page: 'packages', tab: 'packages', item: ['new', org, request].filter(Boolean).join(':') });
/** Their saved draft when there is one, so a second press never makes a second package. */
export const draftFor = (packages: PackageRow[] | undefined, org: string) => packages?.filter((p) => p.forOrg === org && p.state === 'draft').at(-1);
export const customFor = (packages: PackageRow[] | undefined, org: string, request?: string): AdminRoute => { const d = draftFor(packages, org); return d ? { page: 'packages', tab: 'packages', item: d.id } : newCustom(org, request); };
export const customWords = (packages: PackageRow[] | undefined, org: string) => (draftFor(packages, org) ? 'Open their custom package' : 'Make a custom package');
export const readNew = (item: string) => { const [word, org, request] = item.split(':'); return word === 'new' ? { org, request } : null; };

/** What the editor starts from: the biggest package of each service they have, under their own name. */
export function blankCustom(id: string, packages: PackageRow[], c: CompanyPlan, asked: PlanRequest | null): PackageRow {
  const lines = c.serviceLines ?? [], biggest = packages.filter((p) => p.level === 'complete' && p.state !== 'retired' && p.serviceLine && lines.includes(p.serviceLine));
  const taken = new Set(packages.filter((p) => p.forOrg === c.organizationId && p.state !== 'retired').map((p) => p.name.toLowerCase()));
  const named = c.name.slice(0, 36);
  let name = named;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${named} ${n}`;
  return {
    id, name, words: '', state: 'draft', serviceLine: null, level: 'custom', forOrg: c.organizationId, forCompany: c.name, version: 0, startsOn: null, note: asked?.note ?? null, comingOn: null, wasLive: false,
    charged: 'vehicle', priceMinor: null, minChargeMinor: null, readsPerDriver: null, readsMin: 500, bands: [], monthsPaid: 12, sums: [], features: [...new Set(['base', ...biggest.flatMap((p) => p.features)])], companies: 0, everUsed: false,
  };
}

/** The first step: whose package it is. */
export function PickCompany({ token, go }: { token: string; go: Go }) {
  const phone = useIsPhone();
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setQ(typed.trim()), 250);
    return () => window.clearTimeout(t);
  }, [typed]);
  const read = usePlans<CompaniesAnswer>(token, 'companies', { q, limit: 50 });
  const d = read.data;
  return (
    <div>
      {phone ? null : (
        <header className="mb-6 flex items-center gap-4">
          <button type="button" aria-label="Back to Packages" onClick={() => go({ page: 'packages', tab: 'packages' })} className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc]"><Icon name="arrow_back" className="text-[22px]" /></button>
          <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0f172a]">New custom package</h1>
        </header>
      )}
      <section className={phone ? 'space-y-4' : 'fa-card mx-auto max-w-[800px] space-y-6 p-9'} aria-label="Who is it for?">
        <h2 className="text-[20px] font-bold text-[#0f172a] md:text-[24px]">Who is it for?</h2>
        <SearchBox value={typed} onChange={setTyped} placeholder="Search companies" className="!max-w-none" />
        {!d ? (read.error ? <ErrorState title={read.error} onRetry={read.reload} /> : <LoadingRows rows={4} />) : d.companies.length === 0 ? <EmptyState icon="search" title="No company matches" /> : (
          <ul aria-label="Companies" aria-busy={read.loading} className="max-md:space-y-4 md:divide-y md:divide-[#e2e8f0]">
            {d.companies.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => go(newCustom(c.id), { replace: true })} className={cx('flex min-h-[80px] w-full items-center gap-4 text-left', phone ? 'fa-card p-4' : 'my-1 rounded-[16px] px-3 py-3.5 hover:bg-[#f8fafc]')}>
                  <CompanyAvatar id={c.id} name={c.name} size={48} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-bold text-[#0f172a] md:text-[18px]">{c.name}</span>
                    <span className="fa-nums block text-[14px] text-[#475569]">{many(c.total.vehicles, 'vehicle')}</span>
                  </span>
                  <Icon name="chevron_right" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const factsOf = (r: PlanRequest) => [many(r.vehicles ?? 0, 'vehicle'), (r.lines ?? []).map((l) => SERVICE_NAME[l] ?? l).join(' and ')].filter(Boolean).join(', ');
const CallButton = ({ r }: { r: PlanRequest }) => <a href={`tel:${(r.phone ?? '').replace(/[^\d+]/g, '')}`} aria-label={`Call ${r.contactName}`} className="inline-flex h-12 shrink-0 items-center gap-2 rounded-[14px] border-[1.5px] border-[#cbd5e1] bg-white px-4 text-[15px] font-semibold text-[#0f172a] hover:bg-[#f8fafc]"><Icon name="call" className="text-[20px]" />Call</a>;
const Said = ({ note }: { note: string }) => <p className="flex min-w-0 gap-2.5 text-[15px] text-[#334155]"><Icon name="chat_bubble" className="mt-0.5 text-[18px] text-[#64748b]" /><span className="min-w-0 break-words">{note}</span></p>;

/** Whose package it is, and what they said when they asked. */
export function WhoseIs({ p, asked, go }: { p: PackageRow; asked: PlanRequest | null; go: Go }) {
  const phone = useNarrower(1280); // beside the menu a tablet has a phone's width left
  const org = p.forOrg;
  if (!org) return null;
  const whose = (
    <button type="button" aria-label={`Open ${p.forCompany}`} onClick={() => go({ page: 'company', orgId: org, tab: 'plan' })} className={cx('-m-1 flex min-h-[48px] min-w-0 items-center gap-3 rounded-[14px] p-1 pr-2 text-left hover:bg-[#f8fafc]', phone && 'flex-1')}>
      <CompanyAvatar id={org} name={p.forCompany ?? ''} size={phone ? 48 : 40} />
      <span className="min-w-0">
        <span className="flex items-center gap-1 text-[17px] font-bold leading-[22px] text-[#0f172a]"><span className="min-w-0 break-words">{p.forCompany}</span><Icon name="chevron_right" className="text-[20px]" /></span>
        {phone && asked ? <span className="block truncate text-[15px] text-[#475569]">{asked.contactName}</span> : null}
      </span>
    </button>
  );
  return (
    <section className={cx('fa-card p-4', phone ? 'mb-4 space-y-3 md:mb-6 md:p-5' : 'mb-6 flex flex-wrap items-center gap-x-5 gap-y-3 px-5')} aria-label="Made for">
      {phone ? <div className="flex items-center gap-3">{whose}{asked ? <CallButton r={asked} /> : null}</div> : whose}
      {!asked ? null : phone ? (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2.5 text-[14px] text-[#475569]"><span className="fa-nums text-[16px] font-bold text-[#0f172a]">{asked.phone}</span>{factsOf(asked)}</p>
          {asked.note ? <div className="border-t border-[#e2e8f0] pt-3"><Said note={asked.note} /></div> : null}
        </>
      ) : (
        <>
          <span aria-hidden className="h-7 w-px bg-[#e2e8f0]" />
          <span className="text-[16px] font-bold text-[#0f172a]">{asked.contactName}</span>
          <span className="fa-nums text-[18px] font-semibold text-[#0f172a]">{asked.phone}</span>
          <span className="text-[15px] text-[#475569]">{factsOf(asked)}</span>
          <span className="ml-auto"><CallButton r={asked} /></span>
          {asked.note ? <div className="w-full rounded-[14px] bg-[#f8fafc] px-4 py-2.5"><Said note={asked.note} /></div> : null}
        </>
      )}
    </section>
  );
}

/** Who to call, how many vehicles, which services. */
export function AskedToCall({ r }: { r: PlanRequest }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[16px] border border-[#e2e8f0] bg-[#f8fafc] p-4">
      <div className="min-w-0 flex-1">
        <p className="break-words text-[16px] font-bold text-[#0f172a]">{r.contactName}</p>
        <p className="fa-nums text-[16px] font-semibold text-[#0f172a] md:text-[26px] md:font-bold md:leading-9">{r.phone}</p>
        <p className="fa-nums text-[14px] text-[#475569]">{factsOf(r)}</p>
      </div>
      <CallButton r={r} />
    </div>
  );
}
