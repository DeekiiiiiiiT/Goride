/**
 * Roam Fleet Admin → Overview (Stitch `overview`): greeting, four tiles, Needs you, System, Recent staff actions.
 * Reads only what the other pages already read; every list here is short.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { fetchFleetStorageOverview, fetchWeekCalculator, type FleetStorageOverview, type WeekCalculatorStatus } from '../fleetAdminService';
import { fetchTrackers, type TrackersRead } from '../trackers/trackersService';
import type { AdminRoute } from './adminRoute';
import { useAdminData } from './adminData';
import { companyId, companyName, companyStatus, fetchStaff, type StaffMember } from './adminApi';
import { AuditList, useAuditFeed } from './AuditLogPage';
import { formatBytes } from './HealthPage';
import { Button, Card, Chip, CompanyAvatar, EmptyState, IconCircle, PlateBox, StatTile, whenLabel, type Tone } from './ui';

type Need = { key: string; lead: React.ReactNode; text: React.ReactNode; action: React.ReactNode };

function greeting(nowMs = Date.now()): string {
  const h = Number(new Date(nowMs).toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Jamaica' }));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function OverviewPage({ token, staffName, go }: { token: string; staffName: string; go: (r: AdminRoute) => void }) {
  const { customers, counts } = useAdminData();
  const [tracking, setTracking] = useState<TrackersRead | null | 'error'>(null);
  const [week, setWeek] = useState<WeekCalculatorStatus | null | 'error'>(null);
  const [storage, setStorage] = useState<FleetStorageOverview | null | 'error'>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const recent = useAuditFeed(token, {}, 5);

  useEffect(() => {
    let stop = false;
    fetchTrackers(token).then((d) => !stop && setTracking(d)).catch(() => !stop && setTracking('error'));
    fetchWeekCalculator(token).then((d) => !stop && setWeek(d)).catch(() => !stop && setWeek('error'));
    fetchFleetStorageOverview(token).then((d) => !stop && setStorage(d)).catch(() => !stop && setStorage('error'));
    fetchStaff(token).then((d) => !stop && setStaff(d.staff)).catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [token]);

  const byStatus = useMemo(() => {
    const n = { active: 0, waiting: 0, suspended: 0 };
    for (const c of customers.data) {
      const s = companyStatus(c);
      if (s === 'active' || s === 'waiting' || s === 'suspended') n[s] += 1;
    }
    return n;
  }, [customers.data]);
  const cars = useMemo(() => (counts.size ? [...counts.values()].reduce((s, c) => s + (c.cars || 0), 0) : null), [counts]);
  const offline = tracking && tracking !== 'error' ? tracking.rows.filter((r) => r.state === 'offline') : [];

  const needs: Need[] = [];
  for (const c of customers.data.filter((x) => companyStatus(x) === 'waiting').slice(0, 5)) {
    needs.push({
      key: `s-${c.id}`,
      lead: <CompanyAvatar id={companyId(c)} name={companyName(c)} size={40} />,
      text: (
        <>
          <strong className="text-[#0f172a]">{companyName(c)}</strong> signed up {c.createdAt ? whenLabel(c.createdAt).toLowerCase() : 'recently'} and is waiting for approval.
        </>
      ),
      action: (
        <Button size="sm" kind="primary" onClick={() => go({ page: 'sign-ups', filter: 'waiting' })}>
          Review
        </Button>
      ),
    });
  }
  for (const t of offline.slice(0, 5)) {
    needs.push({
      key: `t-${t.trackerId}`,
      lead: <IconCircle tone="rose" icon="satellite_alt" />,
      text: (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          Tracker on {t.plate ? <PlateBox plate={t.plate} /> : 'a car'} {t.car ?? ''}
          {t.company ? ` (${t.company})` : ''} has been offline since {whenLabel(t.lastReportAt).toLowerCase()}.
        </span>
      ),
      action: (
        <Button size="sm" onClick={() => go({ page: 'trackers' })}>
          Open trackers
        </Button>
      ),
    });
  }
  for (const s of staff.filter((x) => !x.lastSignIn).slice(0, 3)) {
    needs.push({
      key: `p-${s.id}`,
      lead: <IconCircle tone="indigo" icon="shield" />,
      text: (
        <>
          <strong className="text-[#0f172a]">{s.name || s.email}</strong> was invited {s.invitedAt ? whenLabel(s.invitedAt).toLowerCase() : ''} and has not signed in yet.
        </>
      ),
      action: (
        <Button size="sm" onClick={() => go({ page: 'staff' })}>
          Open staff
        </Button>
      ),
    });
  }

  const weekOk = week && week !== 'error' && ['working', 'idle', 'ready', 'starting', 'checking'].includes(week.state);
  const nightsClean =
    week && week !== 'error' && Array.isArray(week.nights) && week.nights.length > 0 && week.nights.every((n) => n.kind === 'shadow_ok' && !Number(n.mismatches || 0));
  const system: Array<{ icon: string; tone: Tone; name: string; sub: string; chip: string; chipTone: Tone }> = [
    {
      icon: 'calculate',
      tone: 'teal',
      name: 'Week calculator',
      sub: week === 'error' ? "Couldn't read it" : week ? (nightsClean ? 'Last 7 nights clean' : week.message || '') : 'Checking…',
      chip: week === 'error' ? 'Not connected' : week ? (week.state === 'stopped' ? 'Stopped' : weekOk ? 'Running' : 'Needs a look') : '…',
      chipTone: week === 'error' || (week && week.state === 'stopped') ? 'rose' : weekOk ? 'emerald' : 'amber',
    },
    {
      icon: 'cloud_done',
      tone: 'sky',
      name: 'Storage',
      sub: storage === 'error' ? "Couldn't read it" : storage ? `${formatBytes(storage.totalBytes)} of receipts and proofs` : 'Checking…',
      chip: storage === 'error' ? "Can't read" : storage ? (storage.status === 'healthy' ? 'Healthy' : 'Clean-up off') : '…',
      chipTone: storage === 'error' ? 'rose' : storage && storage.status === 'healthy' ? 'emerald' : 'amber',
    },
    {
      icon: 'dns',
      tone: 'indigo',
      name: 'Tracking server',
      sub: tracking === 'error' ? "Couldn't read it" : tracking ? `${tracking.counts.online} reporting now` : 'Checking…',
      chip: tracking === 'error' ? "Can't read" : tracking ? (tracking.trackingNotSetUp ? 'Not set up' : tracking.trackingServerUp ? 'Online' : 'Down') : '…',
      chipTone: tracking === 'error' || (tracking && !tracking.trackingServerUp && !tracking.trackingNotSetUp) ? 'rose' : tracking && tracking.trackingServerUp ? 'emerald' : 'neutral',
    },
  ];
  const systemProblems = system.filter((s) => s.chipTone === 'rose' || s.chipTone === 'amber').length;
  const total = needs.length + systemProblems;
  const first = (staffName || '').trim().split(/\s+/)[0];
  const loadingCompanies = customers.loading;

  return (
    <div>
      {/* Hero: greeting, the four tiles and the picture (Stitch overview) */}
      <section className="fa-card mb-6 grid overflow-hidden lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="p-8">
          <h1 className="fa-head text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0f172a]">{`${greeting()}${first ? `, ${first}` : ''}`}</h1>
          <p className="mt-1 text-[15px] text-[#475569]">
            {total === 0
              ? 'Nothing needs you today. Everything is running by itself.'
              : `${total} ${total === 1 ? 'thing needs' : 'things need'} you today. Everything else is running by itself.`}
          </p>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              value={loadingCompanies ? '—' : byStatus.active + byStatus.suspended}
              label="Companies"
              sub={loadingCompanies ? undefined : `${byStatus.active} active · ${byStatus.suspended} suspended`}
              tone="teal"
              icon="business"
              onClick={() => go({ page: 'companies' })}
            />
            <StatTile value={loadingCompanies ? '—' : byStatus.waiting} label="Sign-ups waiting" tone="amber" icon="person_add" onClick={() => go({ page: 'sign-ups', filter: 'waiting' })} />
            <StatTile value={cars ?? '—'} label="Cars on Roam Fleet" tone="sky" icon="directions_car" onClick={() => go({ page: 'companies' })} />
            <StatTile
              value={tracking === null || tracking === 'error' ? '—' : offline.length}
              label={offline.length === 1 ? 'Tracker offline' : 'Trackers offline'}
              tone="rose"
              icon="gps_off"
              onClick={() => go({ page: 'trackers' })}
            />
          </div>
        </div>
        <div className="hidden items-center justify-center bg-gradient-to-br from-[#ecfeff] via-[#f0f9ff] to-[#ecfdf5] p-6 lg:flex" aria-hidden>
          <FleetPicture />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Needs you" titleIcon={<IconCircle tone="amber" icon="inbox" size={32} />}>
          {needs.length === 0 ? (
            <EmptyState icon="task_alt" title="All clear" body="No sign-ups waiting, no trackers offline, no unused invites." />
          ) : (
            <ul className="divide-y divide-[#e2e8f0]">
              {needs.map((n) => (
                <li key={n.key} className="flex items-center gap-4 py-3">
                  {n.lead}
                  <p className="min-w-0 flex-1 text-[15px] text-[#334155]">{n.text}</p>
                  <div className="shrink-0">{n.action}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="System" titleIcon={<IconCircle tone="sky" icon="monitor_heart" size={32} />} className="self-start">
          <ul className="divide-y divide-[#e2e8f0]">
            {system.map((s) => (
              <li key={s.name} className="flex items-center gap-3 py-3">
                <IconCircle tone={s.tone} icon={s.icon} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#0f172a]">{s.name}</p>
                  <p className="truncate text-[13px] text-[#64748b]">{s.sub}</p>
                </div>
                <Chip tone={s.chipTone}>{s.chip}</Chip>
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-3" icon="arrow_forward" onClick={() => go({ page: 'health' })}>
            Open health
          </Button>
        </Card>
      </div>

      <Card title="Recent staff actions" titleIcon={<IconCircle tone="teal" icon="history" size={32} />} className="mt-6">
        {recent.loading ? (
          <div className="fa-shimmer h-32 rounded-[14px]" />
        ) : recent.error ? (
          <p className="text-[14px] text-[#64748b]">The audit log didn't answer. Open it to try again.</p>
        ) : recent.entries.length === 0 ? (
          <p className="text-[14px] text-[#64748b]">No staff actions yet.</p>
        ) : (
          <AuditList entries={recent.entries} grouped={false} go={go} />
        )}
        <Button size="sm" className="mt-4" icon="arrow_forward" onClick={() => go({ page: 'audit-log' })}>
          Open audit log
        </Button>
      </Card>
    </div>
  );
}

/** Cars on a road with tracker signals above them, drawn in code so no picture file is needed. */
function FleetPicture() {
  return (
    <svg viewBox="0 0 260 170" className="h-auto w-full max-w-[260px]" role="img">
      <defs>
        <linearGradient id="fa-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e0f2fe" />
          <stop offset="1" stopColor="#f0fdfa" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="260" height="170" rx="18" fill="url(#fa-sky)" />
      <circle cx="214" cy="34" r="14" fill="#fde68a" />
      <path d="M0 112 Q 60 80 120 104 T 260 96 V170 H0Z" fill="#bbf7d0" />
      <path d="M0 128 Q 80 104 150 124 T 260 118 V170 H0Z" fill="#86efac" />
      <path d="M-4 162 C 60 136, 120 150, 170 132 S 240 118, 266 124" stroke="#94a3b8" strokeWidth="18" fill="none" strokeLinecap="round" />
      <path d="M-4 162 C 60 136, 120 150, 170 132 S 240 118, 266 124" stroke="#f8fafc" strokeWidth="1.5" strokeDasharray="8 7" fill="none" />
      {[
        { x: 40, y: 138, c: '#0d9488' },
        { x: 112, y: 134, c: '#0ea5e9' },
        { x: 184, y: 120, c: '#f59e0b' },
      ].map((car) => (
        <g key={car.x} transform={`translate(${car.x} ${car.y})`}>
          <path d="M-11 -26 a 14 14 0 0 1 22 0" stroke="#14b8a6" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.9" />
          <path d="M-17 -32 a 22 22 0 0 1 34 0" stroke="#38bdf8" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.6" />
          <rect x="-16" y="-14" width="32" height="12" rx="6" fill={car.c} />
          <rect x="-9" y="-20" width="18" height="9" rx="4" fill={car.c} />
          <rect x="-6" y="-18" width="12" height="5" rx="2" fill="#e0f2fe" />
          <circle cx="-8" cy="-2" r="3.5" fill="#1e293b" />
          <circle cx="8" cy="-2" r="3.5" fill="#1e293b" />
        </g>
      ))}
    </svg>
  );
}
