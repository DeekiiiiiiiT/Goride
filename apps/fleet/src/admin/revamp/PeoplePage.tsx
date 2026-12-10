/**
 * Roam Fleet Admin revamp — People: everyone who signs in to Roam Fleet, in every company (Stitch: people).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminRoute } from './adminRoute';
import { useAdminData } from './adminData';
import { companyId, companyName, companyStatus, fetchAllDrivers, roleLabel, type CompanyDriver } from './adminApi';
import { ConfirmOverlay } from './CompanyOverlays';
import { PersonActions, PersonStatus, type Person } from './CompanyPage';
import {
  Button,
  Chip,
  CompanyAvatar,
  EmptyState,
  ErrorState,
  FilterPills,
  LoadingRows,
  PageHeader,
  PersonAvatar,
  SearchBox,
  Select,
  StatTile,
  whenLabel,
} from './ui';

type Row = Person & { orgId: string; company: string };
type RoleFilter = 'all' | 'Owner' | 'Manager' | 'Driver' | 'invited';

export function PeoplePage({ go }: { go: (r: AdminRoute) => void }) {
  const { token, customers, team, reloadCustomers, reloadTeam } = useAdminData();
  const [drivers, setDrivers] = useState<{ data: Array<CompanyDriver & { organizationId: string }>; loading: boolean; error: string | null }>({
    data: [],
    loading: true,
    error: null,
  });
  const [q, setQ] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');
  const [org, setOrg] = useState('all');
  const [pop, setPop] = useState<Omit<React.ComponentProps<typeof ConfirmOverlay>, 'onClose'> | null>(null);

  const loadDrivers = useCallback(async () => {
    setDrivers((s) => ({ ...s, loading: true, error: null }));
    try {
      setDrivers({ data: await fetchAllDrivers(token), loading: false, error: null });
    } catch {
      setDrivers({ data: [], loading: false, error: 'Could not load drivers.' });
    }
  }, [token]);
  useEffect(() => {
    void loadDrivers();
  }, [loadDrivers]);

  const companies = useMemo(
    () => customers.data.filter((c) => ['active', 'suspended'].includes(companyStatus(c))),
    [customers.data],
  );
  const nameOf = useMemo(() => new Map(companies.map((c) => [companyId(c), companyName(c)])), [companies]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const c of companies) {
      out.push({
        id: c.id,
        name: c.name || companyName(c),
        email: c.email,
        role: 'Owner',
        lastSignIn: c.lastSignIn,
        invited: !c.lastSignIn,
        suspended: companyStatus(c) === 'suspended',
        orgId: companyId(c),
        company: companyName(c),
      });
    }
    for (const m of team.data) {
      if (!m.organizationId || !nameOf.has(m.organizationId)) continue;
      out.push({
        id: m.id,
        name: m.name || m.email,
        email: m.email,
        role: roleLabel(m.role),
        lastSignIn: m.lastSignIn,
        invited: !m.lastSignIn,
        suspended: m.isSuspended,
        orgId: m.organizationId,
        company: nameOf.get(m.organizationId) as string,
      });
    }
    for (const d of drivers.data) {
      if (!nameOf.has(d.organizationId)) continue;
      out.push({
        id: d.id,
        name: d.name || d.email || 'Driver',
        email: d.email || '',
        role: 'Driver',
        lastSignIn: d.lastSignIn,
        invited: !d.lastSignIn,
        suspended: (d.status || '').toLowerCase() === 'suspended',
        orgId: d.organizationId,
        company: nameOf.get(d.organizationId) as string,
      });
    }
    // Invited first (they may need a nudge), then most recent sign-in.
    return out.sort((a, b) => Number(b.invited) - Number(a.invited) || (b.lastSignIn ?? '').localeCompare(a.lastSignIn ?? ''));
  }, [companies, team.data, drivers.data, nameOf]);

  const needle = q.trim().toLowerCase();
  const shown = rows.filter((p) => {
    if (org !== 'all' && p.orgId !== org) return false;
    if (role === 'invited' && !p.invited) return false;
    if (role === 'Manager' && ['Owner', 'Driver'].includes(p.role)) return false;
    if ((role === 'Owner' || role === 'Driver') && p.role !== role) return false;
    return !needle || p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle) || p.company.toLowerCase().includes(needle);
  });

  const loading = (customers.loading || team.loading || drivers.loading) && rows.length === 0;
  const error = customers.error || team.error || drivers.error;
  const active = rows.filter((r) => !r.invited && !r.suspended).length;
  const invited = rows.filter((r) => r.invited).length;

  return (
    <div>
      <PageHeader title="People" subtitle="Everyone who signs in to Roam Fleet, in every company." />

      <section className="mb-8 grid grid-cols-3 gap-6">
        <StatTile value={loading ? '—' : rows.length} label="People" tone="indigo" icon="group" onClick={() => setRole('all')} active={role === 'all'} />
        <StatTile value={loading ? '—' : active} label="Active" tone="emerald" icon="verified_user" />
        <StatTile value={loading ? '—' : invited} label="Invited, never signed in" tone="sky" icon="mail" onClick={() => setRole('invited')} active={role === 'invited'} />
      </section>

      <section className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, email or company" className="max-w-[320px]" />
        <FilterPills<RoleFilter>
          value={role}
          onChange={setRole}
          options={[
            { id: 'all', label: 'All' },
            { id: 'Owner', label: 'Owners' },
            { id: 'Manager', label: 'Managers' },
            { id: 'Driver', label: 'Drivers' },
            { id: 'invited', label: 'Invited' },
          ]}
        />
        <Select
          label="Company"
          value={org}
          onChange={setOrg}
          options={[{ value: 'all', label: 'Company: All' }, ...companies.map((c) => ({ value: companyId(c), label: `Company: ${companyName(c)}` }))]}
        />
      </section>

      {loading ? (
        <LoadingRows rows={8} />
      ) : error && rows.length === 0 ? (
        <ErrorState
          title={error}
          onRetry={() => {
            void reloadCustomers();
            void reloadTeam();
            void loadDrivers();
          }}
        />
      ) : shown.length === 0 ? (
        <EmptyState icon="group" title={rows.length === 0 ? 'No one has signed up yet' : 'No people match'} body={rows.length === 0 ? undefined : 'Try another search or filter.'} />
      ) : (
        <div className="fa-card overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[13px] font-semibold text-[#64748b]">
                <th className="px-6 py-3">Person</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Last signed in</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={`${p.role}:${p.id}`} className="border-b border-[#f1f5f9] last:border-0">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <PersonAvatar name={p.name} />
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-[#0f172a]">{p.name}</div>
                        <div className="text-[13px] text-[#64748b]">{p.email || '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <button
                      type="button"
                      onClick={() => go({ page: 'company', orgId: p.orgId, tab: 'people' })}
                      className="flex min-h-[44px] items-center gap-2 rounded-[10px] px-1 text-left text-[14px] font-semibold text-[#0f172a] hover:bg-[#f1f5f9]"
                    >
                      <CompanyAvatar id={p.orgId} name={p.company} size={24} />
                      {p.company}
                    </button>
                  </td>
                  <td className="px-4 py-4">
                    <Chip tone={p.role === 'Owner' ? 'indigo' : p.role === 'Driver' ? 'neutral' : 'teal'} dot={false}>
                      {p.role}
                    </Chip>
                  </td>
                  <td className="px-4 py-4 text-[14px] text-[#475569]">{p.lastSignIn ? whenLabel(p.lastSignIn) : 'Never'}</td>
                  <td className="px-4 py-4">
                    <PersonStatus invited={p.invited} suspended={p.suspended} />
                  </td>
                  <td className="px-6 py-4 text-right">
                    {p.suspended ? (
                      <Button size="sm" onClick={() => go({ page: 'company', orgId: p.orgId, tab: 'overview' })}>
                        Open company
                      </Button>
                    ) : (
                      <PersonActions p={p} token={token} confirm={setPop} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pop ? <ConfirmOverlay {...pop} onClose={() => setPop(null)} /> : null}
    </div>
  );
}
