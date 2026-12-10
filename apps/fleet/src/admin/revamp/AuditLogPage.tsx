/**
 * Roam Fleet Admin → Audit log (Stitch `audit_log`), plus the pieces the Overview and a company's
 * Activity tab reuse (AuditList, auditSentence).
 */
import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { AdminRoute } from './adminRoute';
import { useAdminData } from './adminData';
import {
  AUDIT_KIND_ICON,
  AUDIT_KIND_LABEL,
  companyId,
  companyName,
  downloadAuditCsv,
  fetchAuditLog,
  fetchStaff,
  type AuditEntry,
  type AuditFilter,
  type AuditKind,
  type StaffMember,
} from './adminApi';
import {
  Button,
  CompanyAvatar,
  EmptyState,
  ErrorState,
  Icon,
  IconCircle,
  LoadingRows,
  Overlay,
  PageHeader,
  PersonAvatar,
  SearchBox,
  Select,
  whenLabel,
} from './ui';

/* ── Sentences ─────────────────────────────────────────────────────────── */

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** One plain sentence for an audit row; newer rows already carry one in `details`. */
export function auditSentence(e: AuditEntry): string {
  const who = e.targetEmail || 'an account';
  const why = e.details && e.details.trim() ? e.details.trim() : '';
  switch (e.action) {
    case 'approve_fleet_customer':
      return `Approved the sign-up for ${who}`;
    case 'reject_fleet_customer':
      return why ? `Rejected the sign-up for ${who} — ${why}` : `Rejected the sign-up for ${who}`;
    case 'suspend_fleet_customer':
      return why ? `Suspended ${who} — ${why}` : `Suspended ${who}`;
    case 'reactivate_fleet_customer':
      return `Reactivated ${who}`;
    case 'sign_out_fleet_customer':
    case 'force_logout':
      return `Signed ${who} out of every device`;
    case 'delete_fleet_customer':
      return why ? `Removed ${who} — ${why.replace(/^Fleet access removed:?\s*/i, '') || 'no reason given'}` : `Removed ${who}`;
    case 'fleet_admin_update_org_service_lines': {
      const after = /After:\s*(.*)$/.exec(why)?.[1]?.trim();
      return after ? `Changed service lines to ${after.replace(/_/g, ' ')}` : 'Changed service lines';
    }
    case 'reset_password':
    case 'reset_password_fleet':
      return `Sent a password reset email to ${who}`;
    case 'set_password':
    case 'set_password_fleet':
      return `Set a new password for ${who}`;
    case 'terminate_all_sessions':
      return why ? `Signed everyone out (${why.toLowerCase()})` : 'Signed everyone out';
    case 'update_platform_settings':
      return why ? `Changed settings: ${why}` : 'Changed settings';
    default:
      return why || cap(e.action.replace(/[_.]/g, ' '));
  }
}

/** Company for a row: its own company id, else the customer whose email it names. */
export function useCompanyLookup() {
  const { customers } = useAdminData();
  return useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    const byEmail = new Map<string, { id: string; name: string }>();
    for (const c of customers.data) {
      const v = { id: companyId(c), name: companyName(c) };
      byId.set(v.id, v);
      if (c.email) byEmail.set(c.email.toLowerCase(), v);
    }
    return (e: AuditEntry) => (e.orgId ? byId.get(e.orgId) : undefined) ?? (e.targetEmail ? byEmail.get(e.targetEmail.toLowerCase()) : undefined) ?? null;
  }, [customers.data]);
}

/* ── Rows ──────────────────────────────────────────────────────────────── */

function dayHeading(iso: string, nowMs = Date.now()): string {
  const tz = 'America/Jamaica';
  const key = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: tz });
  const d = new Date(iso);
  if (key(d) === key(new Date(nowMs))) return 'Today';
  if (key(d) === key(new Date(nowMs - 86_400_000))) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz });
}

function timeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' });
}

export function AuditList({
  entries,
  grouped = true,
  showCompany = true,
  onDetails,
  go,
}: {
  entries: AuditEntry[];
  grouped?: boolean;
  showCompany?: boolean;
  onDetails?: (e: AuditEntry) => void;
  go?: (r: AdminRoute) => void;
}) {
  const companyOf = useCompanyLookup();
  const groups = useMemo(() => {
    const out: Array<{ day: string; rows: AuditEntry[] }> = [];
    for (const e of entries) {
      const day = grouped ? dayHeading(e.at) : '';
      const last = out[out.length - 1];
      if (last && last.day === day) last.rows.push(e);
      else out.push({ day, rows: [e] });
    }
    return out;
  }, [entries, grouped]);

  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.day || 'all'}>
          {grouped ? <h3 className="mb-2 text-[13px] font-bold uppercase tracking-[0.06em] text-[#64748b]">{g.day}</h3> : null}
          <ul className="divide-y divide-[#e2e8f0]">
            {g.rows.map((e) => {
              const company = companyOf(e);
              const kind = (e.kind in AUDIT_KIND_ICON ? e.kind : 'other') as AuditKind;
              return (
                <li key={e.id} className="flex items-center gap-4 py-3">
                  <IconCircle tone="teal" icon={AUDIT_KIND_ICON[kind]} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <PersonAvatar name={e.actorName || 'Roam staff'} size={32} />
                      <span className="text-[14px] font-semibold text-[#0f172a]">{e.actorName || 'Roam staff'}</span>
                    </div>
                    <p className="mt-1 text-[15px] text-[#334155]">{auditSentence(e)}</p>
                  </div>
                  {showCompany ? (
                    company ? (
                      go ? (
                        <button
                          type="button"
                          onClick={() => go({ page: 'company', orgId: company.id, tab: 'overview' })}
                          className="hidden min-h-[44px] max-w-[220px] items-center gap-2 rounded-full border border-[#e2e8f0] bg-white px-3 text-[13px] font-semibold text-[#0f172a] hover:bg-[#f8fafc] md:inline-flex"
                        >
                          <CompanyAvatar id={company.id} name={company.name} size={24} />
                          <span className="truncate">{company.name}</span>
                        </button>
                      ) : (
                        <span className="hidden max-w-[220px] items-center gap-2 text-[13px] font-semibold text-[#0f172a] md:inline-flex">
                          <CompanyAvatar id={company.id} name={company.name} size={24} />
                          <span className="truncate">{company.name}</span>
                        </span>
                      )
                    ) : (
                      <span className="hidden items-center gap-1 text-[13px] text-[#64748b] md:inline-flex">
                        <Icon name={kind === 'staff' ? 'shield_person' : 'public'} className="text-[18px]" />
                        {kind === 'staff' ? 'Roam staff' : 'All companies'}
                      </span>
                    )
                  ) : null}
                  <span className="fa-nums w-[88px] shrink-0 text-right text-[13px] text-[#64748b]">{grouped ? timeOnly(e.at) : whenLabel(e.at)}</span>
                  {onDetails ? (
                    <Button size="sm" onClick={() => onDetails(e)}>
                      Details
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function AuditDetails({ entry, onClose }: { entry: AuditEntry; onClose: () => void }) {
  const companyOf = useCompanyLookup();
  const company = companyOf(entry);
  const rows: Array<[string, string]> = [
    ['When', `${new Date(entry.at).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Jamaica' })} (Jamaica)`],
    ['Staff member', entry.actorName || '—'],
    ['Kind', AUDIT_KIND_LABEL[(entry.kind in AUDIT_KIND_LABEL ? entry.kind : 'other') as AuditKind]],
    ['Action', auditSentence(entry)],
    ['Company', company?.name ?? '—'],
    ['Person or item', entry.targetEmail || entry.targetId || '—'],
    ['Saved note', entry.details || '—'],
  ];
  return (
    <Overlay
      title="Audit entry details"
      icon="receipt_long"
      onClose={onClose}
      footer={
        <Button kind="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <dl className="divide-y divide-[#e2e8f0]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[140px_1fr] gap-3 py-3">
            <dt className="text-[13px] font-semibold text-[#64748b]">{k}</dt>
            <dd className="break-words text-[15px] text-[#0f172a]">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[13px] text-[#64748b]">Nothing in the audit log can be edited or deleted.</p>
    </Overlay>
  );
}

/* ── Page ──────────────────────────────────────────────────────────────── */

const KIND_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Kind: All actions' },
  ...(Object.keys(AUDIT_KIND_LABEL) as AuditKind[]).map((k) => ({ value: k, label: AUDIT_KIND_LABEL[k] })),
];
const DAY_OPTIONS = [
  { value: '1', label: 'Today' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '0', label: 'All time' },
];

/** Reusable loader: one company's Activity tab passes `org`. */
export function useAuditFeed(token: string, filter: AuditFilter, pageSize = 50) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(filter);
  // Only the newest request may change the list, so a slow reply for an old filter is dropped.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    try {
      const res = await fetchAuditLog(token, JSON.parse(key) as AuditFilter, undefined, pageSize);
      if (ticket !== latest.current) return;
      setEntries(res.entries);
      setMore(res.more);
    } catch (e) {
      if (ticket !== latest.current) return;
      setError(e instanceof Error ? e.message : 'Could not load the audit log.');
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [token, key, pageSize]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async () => {
    const last = entries[entries.length - 1];
    if (!last) return;
    const ticket = ++latest.current;
    setLoadingMore(true);
    try {
      const res = await fetchAuditLog(token, JSON.parse(key) as AuditFilter, { at: last.at, id: last.id }, pageSize);
      if (ticket !== latest.current) return;
      setEntries((x) => [...x, ...res.entries]);
      setMore(res.more);
    } catch (e) {
      if (ticket !== latest.current) return;
      setError(e instanceof Error ? e.message : 'Could not load more.');
    } finally {
      if (ticket === latest.current) setLoadingMore(false);
    }
  };

  return { entries, more, loading, loadingMore, error, reload: load, loadMore };
}

export function AuditLogPage({ token, go }: { token: string; go: (r: AdminRoute) => void }) {
  const { customers } = useAdminData();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [staff, setStaff] = useState('');
  const [org, setOrg] = useState('');
  const [kind, setKind] = useState('');
  const [days, setDays] = useState('30');
  const [people, setPeople] = useState<StaffMember[]>([]);
  const [details, setDetails] = useState<AuditEntry | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Wait for typing to pause before asking the server.
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim()), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    fetchStaff(token)
      .then((r) => setPeople(r.staff))
      .catch(() => setPeople([]));
  }, [token]);

  const filter: AuditFilter = useMemo(
    () => ({ staff: staff || undefined, org: org || undefined, kind: kind || undefined, days: Number(days) || undefined, q: q || undefined }),
    [staff, org, kind, days, q],
  );
  const feed = useAuditFeed(token, filter);

  const staffOptions = useMemo(
    () => [{ value: '', label: 'Staff: Everyone' }, ...people.map((p) => ({ value: p.id, label: p.name || p.email }))],
    [people],
  );
  const companyOptions = useMemo(
    () => [
      { value: '', label: 'Company: All' },
      ...customers.data
        .map((c) => ({ value: companyId(c), label: companyName(c) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ],
    [customers.data],
  );
  const filtered = Boolean(staff || org || kind || q || days !== '30');

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadAuditCsv(token, filter);
    } catch (e) {
      setDownloadError(e instanceof Error ? e.message : 'Could not download the CSV.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Audit log"
        subtitle="Every action Roam staff took in this admin. Nothing here can be edited or deleted."
        actions={
          <Button icon="download" disabled={downloading || feed.loading} onClick={() => void download()}>
            {downloading ? 'Preparing…' : 'Download CSV'}
          </Button>
        }
      />
      {downloadError ? (
        <p role="alert" className="mb-4 rounded-[14px] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c]">
          {downloadError}
        </p>
      ) : null}

      <div className="fa-card mb-6 flex flex-wrap items-center gap-3 p-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Search actions, people or emails" className="!w-auto min-w-[200px] flex-1 basis-[200px]" />
        <Select label="Staff" value={staff} onChange={setStaff} options={staffOptions} />
        <Select label="Company" value={org} onChange={setOrg} options={companyOptions} />
        <Select label="Kind" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        <Select label="When" value={days} onChange={setDays} options={DAY_OPTIONS} />
        {filtered ? (
          <Button
            size="sm"
            onClick={() => {
              setSearch('');
              setStaff('');
              setOrg('');
              setKind('');
              setDays('30');
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {feed.loading ? (
        <LoadingRows rows={6} />
      ) : feed.error && feed.entries.length === 0 ? (
        <ErrorState title={feed.error} onRetry={() => void feed.reload()} />
      ) : feed.entries.length === 0 ? (
        <EmptyState
          icon="search_off"
          title={filtered ? 'No matching audit entries' : 'No staff actions yet'}
          body={filtered ? 'Try a different search or filter.' : 'Actions show here as soon as Roam staff make a change.'}
        />
      ) : (
        <div className="fa-card p-6">
          <AuditList entries={feed.entries} onDetails={setDetails} go={go} />
          {feed.more ? (
            <div className="mt-6 flex justify-center">
              <Button disabled={feed.loadingMore} onClick={() => void feed.loadMore()}>
                {feed.loadingMore ? 'Loading…' : 'Show older'}
              </Button>
            </div>
          ) : null}
          {feed.error ? (
            <p role="alert" className="mt-4 text-center text-[14px] text-[#be123c]">
              {feed.error}
            </p>
          ) : null}
        </div>
      )}
      {details ? <AuditDetails entry={details} onClose={() => setDetails(null)} /> : null}
    </div>
  );
}
