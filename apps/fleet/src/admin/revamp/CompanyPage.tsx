/**
 * Roam Fleet Admin revamp — one company (Stitch: company_overview / people / cars / activity).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { fetchFleetMaintLedgerOrgDetail, type FleetAdminCustomer, type FleetMaintLedgerOrgDetail } from '../fleetAdminService';
import { fetchTrackers, lastReportLabel, type TrackerRow } from '../trackers/trackersService';
import type { AdminRoute, CompanyTab } from './adminRoute';
import { useAdminData } from './adminData';
import {
  businessTypeLabel,
  companyId,
  companyName,
  companyStatus,
  fetchCompanyDetail,
  roleLabel,
  sendPasswordReset,
  signOutEverywhere,
  type CompanyCar,
  type CompanyDriver,
} from './adminApi';
import { LINE_LABEL, STATUS_CHIP } from './CompaniesPage';
import { CompanyPlanTab } from '../packages/CompanyPlanTab';
import { useIsPhone, usePhoneBar } from './phoneBar';
import { AuditDetails, AuditList, useAuditFeed } from './AuditLogPage';
import type { AuditEntry } from './adminApi';
import {
  ConfirmOverlay,
  reactivateConfirm,
  RemoveOverlay,
  ServiceLinesOverlay,
  SuspendOverlay,
} from './CompanyOverlays';
import {
  Button,
  Card,
  Chip,
  companyGradient,
  CompanyAvatar,
  dateLabel,
  EmptyState,
  ErrorState,
  FilterPills,
  Icon,
  IconCircle,
  LoadingRows,
  PersonAvatar,
  PlateBox,
  SearchBox,
  whenLabel,
  type Tone,
} from './ui';

type Detail = { cars: CompanyCar[]; drivers: CompanyDriver[] };
type Pop =
  | null
  | { kind: 'lines' | 'suspend' | 'remove' }
  | { kind: 'confirm'; props: Omit<React.ComponentProps<typeof ConfirmOverlay>, 'onClose'> };

export type Person = {
  id: string;
  name: string;
  email: string;
  role: ReturnType<typeof roleLabel>;
  lastSignIn: string | null;
  invited: boolean;
  suspended: boolean;
};

export function CompanyPage({ orgId, tab, go }: { orgId: string; tab: CompanyTab; go: (r: AdminRoute) => void }) {
  const { token, customers, team, reloadCustomers, reloadTeam } = useAdminData();
  const company = customers.data.find((c) => companyId(c) === orgId) ?? null;

  const [detail, setDetail] = useState<{ data: Detail | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [trackers, setTrackers] = useState<TrackerRow[]>([]);
  const [maint, setMaint] = useState<FleetMaintLedgerOrgDetail | null>(null);
  const [pop, setPop] = useState<Pop>(null);

  const phone = useIsPhone();
  const phoneTitle = company ? companyName(company) : 'Company';
  usePhoneBar({ title: phoneTitle, onBack: () => go({ page: 'companies' }) }, [phoneTitle]);

  const load = useCallback(async () => {
    setDetail((s) => ({ ...s, loading: true, error: null }));
    try {
      const [d, t, m] = await Promise.all([
        fetchCompanyDetail(token, orgId),
        fetchTrackers(token).then((r) => r.rows).catch(() => [] as TrackerRow[]),
        fetchFleetMaintLedgerOrgDetail(token, orgId).catch(() => null),
      ]);
      setDetail({ data: d, error: null, loading: false });
      setTrackers(t.filter((r) => r.orgId === orgId));
      setMaint(m);
    } catch {
      setDetail({ data: null, error: 'Could not load this company.', loading: false });
    }
  }, [token, orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const people = useMemo<Person[]>(() => {
    if (!company) return [];
    const list: Person[] = [
      {
        id: company.id,
        name: company.name || companyName(company),
        email: company.email,
        role: 'Owner',
        lastSignIn: company.lastSignIn,
        invited: !company.lastSignIn,
        suspended: companyStatus(company) === 'suspended',
      },
    ];
    for (const m of team.data) {
      if (m.organizationId !== orgId) continue;
      list.push({ id: m.id, name: m.name || m.email, email: m.email, role: roleLabel(m.role), lastSignIn: m.lastSignIn, invited: !m.lastSignIn, suspended: m.isSuspended });
    }
    for (const d of detail.data?.drivers ?? []) {
      list.push({
        id: d.id,
        name: d.name || d.email || 'Driver',
        email: d.email || '',
        role: 'Driver',
        lastSignIn: d.lastSignIn,
        invited: !d.lastSignIn,
        suspended: (d.status || '').toLowerCase() === 'suspended',
      });
    }
    return list;
  }, [company, team.data, detail.data, orgId]);

  const overdueByCar = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of maint?.outstanding ?? []) if (o.status === 'overdue') m.set(o.vehicleId, (m.get(o.vehicleId) ?? 0) + 1);
    return m;
  }, [maint]);
  const trackerByCar = useMemo(() => new Map(trackers.filter((t) => t.vehicleId).map((t) => [t.vehicleId as string, t])), [trackers]);

  if (customers.loading && !company) return <LoadingRows rows={6} />;
  if (customers.error) return <ErrorState title={customers.error} onRetry={() => void reloadCustomers()} />;
  // A company with no owner sign-in still has a plan.
  if (!company && tab === 'plan') return <CompanyPlanTab key={orgId} token={token} orgId={orgId} go={go} showName onBack={() => go({ page: 'packages', tab: 'companies' })} />;
  if (!company) {
    return (
      <EmptyState
        icon="business"
        title="This company is not on Roam Fleet"
        body="It may have been removed, or the link is wrong."
        action={<Button onClick={() => go({ page: 'companies' })}>Back to Companies</Button>}
      />
    );
  }

  const status = companyStatus(company);
  const chip = STATUS_CHIP[status];
  const g = companyGradient(orgId);
  const refresh = () => {
    void reloadCustomers();
    void reloadTeam();
    void load();
  };
  const cars = detail.data?.cars ?? [];
  const confirm = (props: Omit<React.ComponentProps<typeof ConfirmOverlay>, 'onClose'>) => setPop({ kind: 'confirm', props });

  return (
    <div>
      {phone ? null : (
        <Button kind="secondary" size="sm" icon="arrow_back" className="mb-5" onClick={() => go({ page: 'companies' })}>
          Companies
        </Button>
      )}

      {/* Header, in the company's own colour */}
      <section className={phone && tab === 'plan' ? 'hidden' : 'fa-card relative mb-6 overflow-hidden'}>
        <div className="h-[96px]" style={{ background: g.css }} />
        <div className="px-6 pb-6">
          <div className="-mt-10 mb-4">
            <CompanyAvatar id={orgId} name={companyName(company)} size={72} ring />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="fa-head break-words text-[32px] font-extrabold leading-[40px] tracking-[-0.01em] text-[#0f172a]">{companyName(company)}</h1>
              <Chip tone={chip.tone} dot>{chip.label}</Chip>
            </div>
            <p className="mt-1 break-all text-[15px] text-[#475569]">
              {company.email} · Joined {dateLabel(company.createdAt)} · Last active {whenLabel(company.lastSignIn)}
            </p>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button
              change
              size="sm"
              icon="lock_reset"
              onClick={() =>
                confirm({
                  title: 'Reset the owner’s password?',
                  body: <p>We email a reset link to <strong className="text-[#0f172a]">{company.email}</strong>.</p>,
                  icon: 'lock_reset',
                  yes: 'Send reset email',
                  onYes: async () => {
                    await sendPasswordReset(token, company.email);
                    toast.success(`Reset email sent to ${company.email}`);
                  },
                })
              }
            >
              Reset owner password
            </Button>
            <Button
              change
              kind="danger"
              size="sm"
              icon="devices"
              onClick={() =>
                confirm({
                  title: 'Sign the owner out of all devices?',
                  body: <p><strong className="text-[#0f172a]">{company.email}</strong> has to sign in again on every phone and computer.</p>,
                  icon: 'devices',
                  yes: 'Sign out everywhere',
                  onYes: async () => {
                    await signOutEverywhere(token, company.id);
                    toast.success(`${company.email} is signed out everywhere`);
                  },
                })
              }
            >
              Sign out of all devices
            </Button>
            {status === 'suspended' ? (
              <Button change kind="primary" size="sm" icon="play_arrow" onClick={() => confirm(reactivateConfirm(token, company, refresh))}>
                Reactivate
              </Button>
            ) : status === 'active' ? (
              <Button change kind="danger" size="sm" icon="pause" onClick={() => setPop({ kind: 'suspend' })}>
                Suspend
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      <div className={phone ? 'mb-4 -mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&>div]:flex-nowrap [&_button]:h-12 [&_button]:shrink-0' : 'mb-6'} ref={(el) => el?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })}>
        <FilterPills<CompanyTab>
          value={tab}
          onChange={(t) => go({ page: 'company', orgId, tab: t })}
          options={[
            { id: 'overview', label: 'Overview' },
            { id: 'people', label: 'People', count: detail.data ? people.length : undefined },
            { id: 'cars', label: 'Cars', count: detail.data ? cars.length : undefined },
            { id: 'activity', label: 'Activity' },
            { id: 'plan', label: 'Plan' },
          ]}
        />
      </div>

      {tab === 'plan' ? (
        <CompanyPlanTab key={orgId} token={token} orgId={orgId} go={go} />
      ) : detail.error ? (
        <ErrorState title={detail.error} onRetry={() => void load()} />
      ) : detail.loading && !detail.data ? (
        <LoadingRows rows={5} />
      ) : tab === 'overview' ? (
        <OverviewTab
          company={company}
          cars={cars}
          people={people.length}
          trackers={trackers}
          overdue={maint?.outstanding.filter((o) => o.status === 'overdue') ?? []}
          go={go}
          orgId={orgId}
          onLines={() => setPop({ kind: 'lines' })}
          onRemove={() => setPop({ kind: 'remove' })}
        />
      ) : tab === 'people' ? (
        <PeopleTab people={people} token={token} confirm={confirm} />
      ) : tab === 'cars' ? (
        <CarsTab cars={cars} trackerByCar={trackerByCar} overdueByCar={overdueByCar} go={go} />
      ) : (
        <ActivityTab token={token} orgId={orgId} ownerEmail={company.email} />
      )}

      {pop?.kind === 'lines' ? <ServiceLinesOverlay token={token} company={company} onClose={() => setPop(null)} onDone={refresh} onPlan={() => { setPop(null); go({ page: 'company', orgId, tab: 'plan' }); }} /> : null}
      {pop?.kind === 'suspend' ? <SuspendOverlay token={token} company={company} onClose={() => setPop(null)} onDone={refresh} /> : null}
      {pop?.kind === 'remove' ? (
        <RemoveOverlay
          token={token}
          company={company}
          onClose={() => setPop(null)}
          onDone={() => {
            void reloadCustomers();
            go({ page: 'companies' });
          }}
        />
      ) : null}
      {pop?.kind === 'confirm' ? <ConfirmOverlay {...pop.props} onClose={() => setPop(null)} /> : null}
    </div>
  );
}

/* ── Overview ────────────────────────────────────────────────────────────── */

function OverviewTab({
  company,
  cars,
  people,
  trackers,
  overdue,
  go,
  orgId,
  onLines,
  onRemove,
}: {
  company: FleetAdminCustomer;
  cars: CompanyCar[];
  people: number;
  trackers: TrackerRow[];
  overdue: FleetMaintLedgerOrgDetail['outstanding'];
  go: (r: AdminRoute) => void;
  orgId: string;
  onLines: () => void;
  onRemove: () => void;
}) {
  const online = trackers.filter((t) => t.vehicleId && t.state === 'online').length;
  const offline = trackers.filter((t) => t.vehicleId && (t.state === 'offline' || t.state === 'last_seen' || t.state === 'never' || t.state === 'not_connected'));
  const lines = company.serviceLines?.length ? company.serviceLines : ['rideshare'];
  const overdueCars = new Set(overdue.map((o) => o.vehicleId)).size;
  const carById = new Map(cars.map((c) => [c.vehicleId, c]));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-4 gap-6">
        <MiniStat value={cars.length} label="Cars" icon="directions_car" tone="sky" />
        <MiniStat value={people} label="People" icon="group" tone="indigo" />
        <MiniStat value={online} label="Trackers online" icon="satellite_alt" tone="emerald" />
        <MiniStat value={offline.length} label={offline.length === 1 ? 'Tracker offline' : 'Trackers offline'} icon="portable_wifi_off" tone={offline.length ? 'amber' : 'neutral'} />
      </div>

      <div className="grid grid-cols-2 gap-6">
        <Card title="Service lines" titleIcon={<IconCircle tone="teal" icon="layers" size={32} />}>
          <div className="space-y-3">
            {(['rideshare', 'rush_delivery', 'rental'] as const).map((l) => {
              const on = lines.includes(l);
              return (
                <div key={l} className="flex items-center justify-between rounded-[14px] border border-[#e2e8f0] px-4 py-3">
                  <span className="flex items-center gap-3 text-[15px] font-semibold text-[#0f172a]">
                    <Icon name={l === 'rideshare' ? 'directions_car' : l === 'rental' ? 'car_rental' : 'inventory_2'} className="text-[20px] text-[#0f766e]" />
                    {LINE_LABEL[l]}
                  </span>
                  <Chip tone={on ? 'emerald' : 'neutral'}>{on ? 'On' : 'Off'}</Chip>
                </div>
              );
            })}
          </div>
          <Button change className="mt-4 w-full" icon="tune" onClick={onLines}>
            Change service lines
          </Button>
        </Card>

        <Card title="Account" titleIcon={<IconCircle tone="indigo" icon="badge" size={32} />}>
          <dl className="space-y-3 text-[15px]">
            <Row k="Business type" v={businessTypeLabel(company.businessType)} />
            <Row k="Owner" v={`${company.name || '—'} (${company.email})`} />
            {company.phone ? <Row k="Phone" v={company.phone} /> : null}
            <Row k="Approved by" v={company.decidedBy ? `${company.decidedBy} on ${dateLabel(company.decidedAt)}` : '—'} />
          </dl>
        </Card>
      </div>

      <Card title="Needs a look" titleIcon={<IconCircle tone="amber" icon="flag" size={32} />}>
        {offline.length === 0 && overdue.length === 0 ? (
          <p className="flex items-center gap-2 text-[15px] text-[#047857]">
            <Icon name="check_circle" /> Nothing needs a look right now.
          </p>
        ) : (
          <ul className="space-y-3">
            {offline.map((t) => (
              <li key={t.trackerId} className="flex items-center justify-between gap-4 rounded-[14px] border border-[#fde68a] bg-[#fffbeb] px-4 py-3">
                <span className="flex min-w-0 items-center gap-3">
                  <IconCircle tone="amber" icon="satellite_alt" size={32} />
                  <span className="min-w-0 text-[15px] text-[#0f172a]">
                    Tracker on {t.plate ? <PlateBox plate={t.plate} /> : 'a car'} {t.car ?? ''}{' '}
                    {t.state === 'not_connected' || t.state === 'never'
                      ? 'has never reported'
                      : `offline since ${lastReportLabel(t.lastReportAt)}`}
                  </span>
                </span>
                <Button size="sm" onClick={() => go({ page: 'trackers' })}>
                  Open trackers
                </Button>
              </li>
            ))}
            {overdue.length > 0 ? (
              <li className="flex items-center justify-between gap-4 rounded-[14px] border border-[#fde68a] bg-[#fffbeb] px-4 py-3">
                <span className="flex items-center gap-3 text-[15px] text-[#0f172a]">
                  <IconCircle tone="amber" icon="build" size={32} />
                  {overdue.length} {overdue.length === 1 ? 'service' : 'services'} overdue across {overdueCars} {overdueCars === 1 ? 'car' : 'cars'}
                  {overdueCars === 1 && carById.get(overdue[0].vehicleId)?.plate ? <> on <PlateBox plate={carById.get(overdue[0].vehicleId)!.plate!} /></> : null}
                </span>
                <Button size="sm" onClick={() => go({ page: 'company', orgId, tab: 'cars' })}>
                  See cars
                </Button>
              </li>
            ) : null}
          </ul>
        )}
      </Card>

      <section className="rounded-[20px] border border-[#fecdd3] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="fa-head text-[18px] font-bold text-[#be123c]">Remove from Roam Fleet</h2>
            <p className="mt-1 text-[15px] text-[#475569]">Removes Roam Fleet access for the owner of this company. Their past records are kept.</p>
          </div>
          <Button change kind="danger" icon="delete" onClick={onRemove}>
            Remove company
          </Button>
        </div>
      </section>
    </div>
  );
}

function MiniStat({ value, label, icon, tone }: { value: number; label: string; icon: string; tone: Tone }) {
  return (
    <div className="fa-card flex items-center justify-between gap-3 p-5">
      <div>
        <div className="fa-head fa-nums text-[28px] font-extrabold leading-[36px] text-[#0f172a]">{value}</div>
        <div className="text-[14px] font-semibold text-[#475569]">{label}</div>
      </div>
      <IconCircle tone={tone} icon={icon} />
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-[#64748b]">{k}</dt>
      <dd className="text-right font-semibold text-[#0f172a]">{v}</dd>
    </div>
  );
}

/* ── People ──────────────────────────────────────────────────────────────── */

type RoleFilter = 'all' | 'Owner' | 'Manager' | 'Driver';

export function PersonActions({
  p,
  token,
  confirm,
}: {
  p: Pick<Person, 'id' | 'email' | 'name' | 'role' | 'invited'>;
  token: string;
  confirm: (props: Omit<React.ComponentProps<typeof ConfirmOverlay>, 'onClose'>) => void;
}) {
  if (!p.email) return <span className="text-[13px] text-[#64748b]">No email on file</span>;
  const app = p.role === 'Driver' ? 'driver' : 'fleet';
  const reset = () =>
    confirm({
      title: p.invited ? `Send ${p.name} a new sign-in link?` : `Reset ${p.name}’s password?`,
      body: <p>We email a link to <strong className="text-[#0f172a]">{p.email}</strong> so they can set a password.</p>,
      icon: p.invited ? 'mail' : 'lock_reset',
      yes: p.invited ? 'Send link' : 'Send reset email',
      onYes: async () => {
        await sendPasswordReset(token, p.email, app);
        toast.success(`Email sent to ${p.email}`);
      },
    });
  if (p.invited) {
    return (
      <Button change size="sm" icon="mail" onClick={reset}>
        Resend invite
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button change size="sm" icon="lock_reset" onClick={reset}>
        Reset password
      </Button>
      <Button
        change
        kind="danger"
        size="sm"
        icon="devices"
        onClick={() =>
          confirm({
            title: `Sign ${p.name} out of all devices?`,
            body: <p><strong className="text-[#0f172a]">{p.email}</strong> has to sign in again on every phone and computer.</p>,
            icon: 'devices',
            yes: 'Sign out everywhere',
            onYes: async () => {
              await signOutEverywhere(token, p.id);
              toast.success(`${p.name} is signed out everywhere`);
            },
          })
        }
      >
        Sign out of all devices
      </Button>
    </div>
  );
}

export function PersonStatus({ invited, suspended }: { invited: boolean; suspended: boolean }) {
  if (suspended) return <Chip tone="rose">Suspended</Chip>;
  if (invited) return <Chip tone="sky">Invited</Chip>;
  return <Chip tone="emerald">Active</Chip>;
}

function PeopleTab({ people, token, confirm }: { people: Person[]; token: string; confirm: (props: Omit<React.ComponentProps<typeof ConfirmOverlay>, 'onClose'>) => void }) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');
  const needle = q.trim().toLowerCase();
  const shown = people.filter(
    (p) =>
      (role === 'all' || (role === 'Manager' ? !['Owner', 'Driver'].includes(p.role) : p.role === role)) &&
      (!needle || p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle)),
  );
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <SearchBox value={q} onChange={setQ} placeholder="Search name or email" className="max-w-[320px]" />
        <FilterPills<RoleFilter>
          value={role}
          onChange={setRole}
          options={[
            { id: 'all', label: 'All' },
            { id: 'Owner', label: 'Owners' },
            { id: 'Manager', label: 'Managers' },
            { id: 'Driver', label: 'Drivers' },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState icon="group" title="No people match" body="Try another search or filter." />
      ) : (
        <div className="fa-card overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[13px] font-semibold text-[#64748b]">
                <th className="px-6 py-3">Person</th>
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
                    <Chip tone={p.role === 'Owner' ? 'indigo' : p.role === 'Driver' ? 'neutral' : 'teal'} dot={false}>
                      {p.role}
                    </Chip>
                  </td>
                  <td className="px-4 py-4 text-[14px] text-[#475569]">{p.lastSignIn ? whenLabel(p.lastSignIn) : 'Never'}</td>
                  <td className="px-4 py-4">
                    <PersonStatus invited={p.invited} suspended={p.suspended} />
                  </td>
                  <td className="px-6 py-4 text-right">
                    <PersonActions p={p} token={token} confirm={confirm} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Cars ────────────────────────────────────────────────────────────────── */

type CarFilter = 'all' | 'offline' | 'none' | 'overdue';

const TRACKER_CHIP: Record<string, { tone: Tone; label: string }> = {
  online: { tone: 'emerald', label: 'Online' },
  last_seen: { tone: 'amber', label: 'Last seen' },
  offline: { tone: 'rose', label: 'Offline' },
  never: { tone: 'neutral', label: 'Not connected' },
  not_connected: { tone: 'neutral', label: 'Not connected' },
  cant_reach: { tone: 'neutral', label: 'Can’t check' },
};

function CarsTab({
  cars,
  trackerByCar,
  overdueByCar,
  go,
}: {
  cars: CompanyCar[];
  trackerByCar: Map<string, TrackerRow>;
  overdueByCar: Map<string, number>;
  go: (r: AdminRoute) => void;
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<CarFilter>('all');
  const needle = q.trim().toLowerCase();
  const isOffline = (c: CompanyCar) => {
    const t = trackerByCar.get(c.vehicleId);
    return !!c.trackerId && (!t || t.state !== 'online');
  };
  const shown = cars.filter((c) => {
    if (filter === 'offline' && !isOffline(c)) return false;
    if (filter === 'none' && c.trackerId) return false;
    if (filter === 'overdue' && !overdueByCar.get(c.vehicleId)) return false;
    if (!needle) return true;
    return [c.plate, c.make, c.model, c.driverName].some((s) => (s || '').toLowerCase().includes(needle));
  });

  if (cars.length === 0) return <EmptyState icon="directions_car" title="No cars yet" body="Cars show here once this company adds them in Roam Fleet." />;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <SearchBox value={q} onChange={setQ} placeholder="Search plate, car or driver" className="max-w-[320px]" />
        <FilterPills<CarFilter>
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: 'All' },
            { id: 'offline', label: 'Tracker offline' },
            { id: 'none', label: 'No tracker' },
            { id: 'overdue', label: 'Service overdue' },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState icon="directions_car" title="No cars match" body="Try another search or filter." />
      ) : (
        <div className="fa-card overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[13px] font-semibold text-[#64748b]">
                <th className="px-6 py-3">Car</th>
                <th className="px-4 py-3">Driver</th>
                <th className="px-4 py-3">Tracker</th>
                <th className="px-4 py-3">Services</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const t = trackerByCar.get(c.vehicleId);
                const tc = c.trackerId ? TRACKER_CHIP[t?.state ?? 'not_connected'] : null;
                const due = overdueByCar.get(c.vehicleId) ?? 0;
                const carName = [c.make, c.model, c.year].filter(Boolean).join(' ') || 'Car';
                return (
                  <tr key={c.vehicleId} className="border-b border-[#f1f5f9] last:border-0">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <IconCircle tone="sky" icon="directions_car" size={32} />
                        <div>
                          {c.plate ? <PlateBox plate={c.plate} /> : <span className="text-[13px] text-[#64748b]">No plate</span>}
                          <div className="mt-1 text-[14px] text-[#475569]">{carName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-[15px] text-[#0f172a]">{c.driverName || <span className="text-[#64748b]">No driver</span>}</td>
                    <td className="px-4 py-4">
                      {tc ? (
                        <div>
                          <Chip tone={tc.tone}>{tc.label}</Chip>
                          {t && t.state !== 'online' && t.lastReportAt ? (
                            <div className="mt-1 text-[13px] text-[#64748b]">since {lastReportLabel(t.lastReportAt)}</div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-[14px] text-[#64748b]">No tracker</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {due > 0 ? <Chip tone="amber">{due} overdue</Chip> : <Chip tone="emerald">Up to date</Chip>}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {c.trackerId && t?.state !== 'online' ? (
                        <Button size="sm" onClick={() => go({ page: 'trackers' })}>
                          Open trackers
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}


/* ── Activity (Stitch company_activity) ── */

function ActivityTab({ token, orgId, ownerEmail }: { token: string; orgId: string; ownerEmail: string }) {
  const filter = useMemo(() => ({ org: orgId, orgEmail: ownerEmail || undefined }), [orgId, ownerEmail]);
  const feed = useAuditFeed(token, filter, 30);
  const [details, setDetails] = useState<AuditEntry | null>(null);
  if (feed.loading) return <LoadingRows rows={5} />;
  if (feed.error && feed.entries.length === 0) return <ErrorState title={feed.error} onRetry={() => void feed.reload()} />;
  if (feed.entries.length === 0) {
    return <EmptyState icon="history" title="No staff actions yet" body="Every change Roam staff make to this company shows here, newest first." />;
  }
  return (
    <div className="fa-card p-6">
      <AuditList entries={feed.entries} showCompany={false} onDetails={setDetails} />
      {feed.more ? (
        <div className="mt-6 flex justify-center">
          <Button disabled={feed.loadingMore} onClick={() => void feed.loadMore()}>
            {feed.loadingMore ? 'Loading…' : 'Show older'}
          </Button>
        </div>
      ) : null}
      {details ? <AuditDetails entry={details} onClose={() => setDetails(null)} /> : null}
    </div>
  );
}
