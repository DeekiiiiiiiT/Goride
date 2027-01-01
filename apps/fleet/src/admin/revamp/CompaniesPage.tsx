/**
 * Roam Fleet Admin revamp — Companies (Stitch: companies).
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { FleetAdminCustomer } from '../fleetAdminService';
import type { AdminRoute } from './adminRoute';
import { useAdminData } from './adminData';
import { companyId, companyName, companyStatus, type CompanyStatus } from './adminApi';
import {
  Button,
  Chip,
  companyGradient,
  CompanyAvatar,
  EmptyState,
  ErrorState,
  FilterPills,
  LoadingRows,
  PageHeader,
  SearchBox,
  Select,
  StatTile,
  whenLabel,
  type Tone,
} from './ui';

export const STATUS_CHIP: Record<CompanyStatus, { tone: Tone; label: string }> = {
  active: { tone: 'emerald', label: 'Active' },
  waiting: { tone: 'amber', label: 'Waiting' },
  suspended: { tone: 'rose', label: 'Suspended' },
  rejected: { tone: 'neutral', label: 'Rejected' },
};

export const LINE_LABEL: Record<string, string> = { rideshare: 'Rideshare', rush_delivery: 'Delivery', rental: 'Rental' };

type Filter = 'all' | 'active' | 'waiting' | 'suspended';

export function CompaniesPage({ go }: { go: (r: AdminRoute) => void }) {
  const { customers, counts, team, reloadCustomers } = useAdminData();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [line, setLine] = useState('all');

  // The top-bar search lands here.
  useEffect(() => {
    const onSearch = (e: Event) => setQ(String((e as CustomEvent).detail ?? ''));
    window.addEventListener('fa-search', onSearch);
    return () => window.removeEventListener('fa-search', onSearch);
  }, []);

  const list = useMemo(() => customers.data.filter((c) => companyStatus(c) !== 'rejected'), [customers.data]);
  const tally = useMemo(() => {
    const t = { active: 0, waiting: 0, suspended: 0 };
    for (const c of list) {
      const s = companyStatus(c);
      if (s !== 'rejected') t[s] += 1;
    }
    return t;
  }, [list]);

  const staffByOrg = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of team.data) if (p.organizationId) m.set(p.organizationId, (m.get(p.organizationId) ?? 0) + 1);
    return m;
  }, [team.data]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list
      .filter((c) => filter === 'all' || companyStatus(c) === filter)
      .filter((c) => line === 'all' || (c.serviceLines?.length ? c.serviceLines : ['rideshare']).includes(line as 'rideshare'))
      .filter((c) => !needle || [companyName(c), c.name, c.email].some((s) => (s || '').toLowerCase().includes(needle)))
      .sort((a, b) => {
        // Waiting first (they need a decision), then by name.
        const w = Number(companyStatus(b) === 'waiting') - Number(companyStatus(a) === 'waiting');
        return w || companyName(a).localeCompare(companyName(b));
      });
  }, [list, filter, line, q]);

  return (
    <div>
      <PageHeader title="Companies" subtitle="Every company using Roam Fleet." />

      <section aria-label="Company totals" className="mb-8 grid grid-cols-3 gap-6">
        <StatTile value={customers.loading ? '—' : tally.active} label="Active" tone="emerald" icon="verified" onClick={() => setFilter('active')} active={filter === 'active'} />
        <StatTile value={customers.loading ? '—' : tally.waiting} label="Waiting for approval" tone="amber" icon="hourglass_top" onClick={() => setFilter('waiting')} active={filter === 'waiting'} />
        <StatTile value={customers.loading ? '—' : tally.suspended} label="Suspended" tone="rose" icon="block" onClick={() => setFilter('suspended')} active={filter === 'suspended'} />
      </section>

      <section aria-label="Filter companies" className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <SearchBox value={q} onChange={setQ} placeholder="Search company, owner or email" className="max-w-[320px]" />
        <FilterPills<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All' },
            { id: 'active', label: 'Active' },
            { id: 'waiting', label: 'Waiting' },
            { id: 'suspended', label: 'Suspended' },
          ]}
        />
        <Select
          label="Service line"
          value={line}
          onChange={setLine}
          options={[
            { value: 'all', label: 'Service line: All' },
            { value: 'rideshare', label: 'Service line: Rideshare' },
            { value: 'rush_delivery', label: 'Service line: Delivery' },
            { value: 'rental', label: 'Service line: Rental' },
          ]}
        />
      </section>

      {customers.loading && customers.data.length === 0 ? (
        <LoadingRows rows={6} />
      ) : customers.error ? (
        <ErrorState title={customers.error} onRetry={() => void reloadCustomers()} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon="business"
          title={list.length === 0 ? 'No companies yet' : 'No companies match'}
          body={list.length === 0 ? 'Companies show here once they sign up to Roam Fleet.' : 'Try another search or filter.'}
          action={
            list.length > 0 ? (
              <Button
                onClick={() => {
                  setQ('');
                  setFilter('all');
                  setLine('all');
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <section aria-label="Companies list" className="grid grid-cols-3 gap-6">
          {shown.map((c) => {
            const id = companyId(c);
            const count = counts.get(id);
            const people = count ? 1 + (staffByOrg.get(id) ?? 0) + count.drivers : null;
            return <CompanyCard key={c.id} c={c} cars={count?.cars ?? null} people={people} go={go} />;
          })}
        </section>
      )}
    </div>
  );
}

function CompanyCard({ c, cars, people, go }: { c: FleetAdminCustomer; cars: number | null; people: number | null; go: (r: AdminRoute) => void }) {
  const id = companyId(c);
  const status = companyStatus(c);
  const chip = STATUS_CHIP[status];
  const g = companyGradient(id);
  const waiting = status === 'waiting';
  const lines = c.serviceLines?.length ? c.serviceLines : ['rideshare'];
  const open = () => (waiting ? go({ page: 'sign-ups' }) : go({ page: 'company', orgId: id, tab: 'overview' }));
  return (
    <article
      className="relative flex min-h-[220px] flex-col justify-between overflow-hidden rounded-[20px] border border-[#e2e8f0] bg-white p-6 transition-transform duration-200 hover:-translate-y-0.5"
      style={{ boxShadow: `0 16px 36px -18px ${g.from}55` }}
    >
      <div className="absolute inset-x-0 top-0 h-[6px]" style={{ background: g.css }} />
      <div>
        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="flex min-w-0 items-center gap-3.5">
            <CompanyAvatar id={id} name={companyName(c)} size={48} />
            <div className="min-w-0">
              <h2 className="fa-head break-words text-[18px] font-bold leading-[26px] text-[#0f172a]">
                {companyName(c)}
              </h2>
              <p className="break-all text-[13px] text-[#64748b]">
                {c.email}
              </p>
            </div>
          </div>
          <Chip tone={chip.tone}>{chip.label}</Chip>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[#e2e8f0] pt-4">
          <div>
            <div className="text-[13px] font-semibold text-[#64748b]">Cars</div>
            <div className="fa-nums mt-0.5 text-[15px] font-semibold text-[#0f172a]">{waiting || cars == null ? '—' : cars}</div>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-[#64748b]">People</div>
            <div className="fa-nums mt-0.5 text-[15px] font-semibold text-[#0f172a]">{waiting || people == null ? '—' : people}</div>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-[#64748b]">Last active</div>
            <div className="mt-0.5 text-[13px] text-[#0f172a]">{waiting ? `Signed up ${whenLabel(c.createdAt).toLowerCase()}` : whenLabel(c.lastSignIn)}</div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {lines.map((l) => (
            <Chip key={l} tone="neutral" dot={false}>
              {LINE_LABEL[l] ?? l}
            </Chip>
          ))}
        </div>
      </div>
      <Button kind={waiting ? 'primary' : 'secondary'} className="mt-5 w-full" onClick={open}>
        {waiting ? 'Review sign-up' : 'Open company'}
      </Button>
    </article>
  );
}
