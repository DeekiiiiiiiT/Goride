/**
 * Roam Fleet Admin → Health → Storage (Stitch `storage` + `run_cleanup_overlay`).
 * Same reads and clean-up calls as the old StorageCenterPage; company names come from the admin data already loaded.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchFleetStorageByOrg,
  fetchFleetStorageOrgDetail,
  fetchFleetStorageOverview,
  runFleetEvidenceCleanup,
  type FleetEvidenceSummary,
  type FleetStorageByOrgResult,
  type FleetStorageOrgDetail,
  type FleetStorageOverview,
} from '../fleetAdminService';
import type { AdminRoute } from './adminRoute';
import { useAdminData } from './adminData';
import { companyId, companyName } from './adminApi';
import { formatBytes } from './HealthPage';
import {
  companyGradient,
  Button,
  Card,
  Chip,
  CompanyAvatar,
  EmptyState,
  ErrorState,
  Icon,
  IconCircle,
  LoadingRows,
  Overlay,
  PageHeader,
  SearchBox,
  StatTile,
  whenLabel,
} from './ui';

type Notice = { tone: 'ok' | 'bad'; text: string } | null;

function NoticeBar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  if (!notice) return null;
  return (
    <div
      role={notice.tone === 'bad' ? 'alert' : 'status'}
      className={`mb-6 flex items-center justify-between gap-3 rounded-[14px] px-4 py-3 text-[14px] font-medium ${
        notice.tone === 'ok' ? 'bg-[#ecfdf5] text-[#047857]' : 'bg-[#fff1f2] text-[#be123c]'
      }`}
    >
      <span>{notice.text}</span>
      <Button size="sm" icon="close" onClick={onClose}>
        Close
      </Button>
    </div>
  );
}

function Lifecycle({ evidence }: { evidence: FleetEvidenceSummary }) {
  return (
    <Card title="Receipt and proof lifecycle" titleIcon={<IconCircle tone="teal" icon="autorenew" size={32} />}>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ['Kept', evidence.activeCount],
          ['On hold', evidence.pendingHoldCount],
          ['Set to delete', evidence.scheduledCount],
          ['Deleting within 7 days', evidence.expiringWithin7Days],
        ].map(([label, n]) => (
          <div key={label as string} className="rounded-[14px] bg-[#f8fafc] p-4">
            <div className="fa-head fa-nums text-[24px] font-extrabold text-[#0f172a]">{Number(n).toLocaleString()}</div>
            <div className="text-[13px] font-semibold text-[#64748b]">{label}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function StoragePage({ token, go }: { token: string; go: (r: AdminRoute) => void }) {
  const { customers } = useAdminData();
  const [overview, setOverview] = useState<FleetStorageOverview | null>(null);
  const [byOrg, setByOrg] = useState<FleetStorageByOrgResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [orgId, setOrgId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FleetStorageOrgDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<'dry' | 'live' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  /** Clean-up pop-up: which scope, and what the dry run said would go. */
  const [cleanup, setCleanup] = useState<{ orgId?: string; wouldPurge: number | null; error?: string } | null>(null);

  const nameFor = useMemo(() => {
    const m = new Map<string, { name: string; email: string }>();
    for (const c of customers.data) m.set(companyId(c), { name: companyName(c), email: c.email });
    return m;
  }, [customers.data]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, rollup] = await Promise.all([fetchFleetStorageOverview(token), fetchFleetStorageByOrg(token)]);
      setOverview(ov);
      setByOrg(rollup);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load storage.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadDetail = useCallback(
    async (id: string) => {
      setDetailLoading(true);
      try {
        setDetail(await fetchFleetStorageOrgDetail(token, id));
      } catch (e) {
        setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Could not load this company’s storage.' });
        setDetail(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (orgId) void loadDetail(orgId);
    else setDetail(null);
  }, [orgId, loadDetail]);

  const rows = useMemo(() => {
    const all = byOrg?.orgs ?? [];
    const q = search.trim().toLowerCase();
    const sorted = [...all].sort((a, b) => b.totalBytes - a.totalBytes);
    if (!q) return sorted;
    return sorted.filter((r) => {
      const n = nameFor.get(r.orgId);
      return (n?.name || '').toLowerCase().includes(q) || (n?.email || '').toLowerCase().includes(q) || r.orgId.toLowerCase().includes(q);
    });
  }, [byOrg, search, nameFor]);
  // Bars are measured against the biggest company, so the largest fills the bar.
  const biggest = Math.max(0, ...(byOrg?.orgs ?? []).map((r) => r.totalBytes));

  const dryRun = async (scope?: string) => {
    setBusy('dry');
    try {
      const res = await runFleetEvidenceCleanup(token, true, scope);
      setNotice({
        tone: 'ok',
        text: res.wouldPurge != null ? `Check done: ${res.wouldPurge} ${res.wouldPurge === 1 ? 'file' : 'files'} would be removed. Nothing was deleted.` : 'Check done. Nothing was deleted.',
      });
      void load();
      if (scope) void loadDetail(scope);
    } catch (e) {
      setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'The check failed.' });
    } finally {
      setBusy(null);
    }
  };

  /** Opens the pop-up and asks the server (dry run) how much would go. */
  const openCleanup = async (scope?: string) => {
    setCleanup({ orgId: scope, wouldPurge: null });
    try {
      const res = await runFleetEvidenceCleanup(token, true, scope);
      setCleanup({ orgId: scope, wouldPurge: res.wouldPurge ?? 0 });
    } catch (e) {
      setCleanup({ orgId: scope, wouldPurge: null, error: e instanceof Error ? e.message : 'Could not count the files.' });
    }
  };

  const runLive = async () => {
    if (!cleanup) return;
    const scope = cleanup.orgId;
    setBusy('live');
    try {
      const res = await runFleetEvidenceCleanup(token, false, scope);
      setNotice({ tone: 'ok', text: `Clean-up done: ${res.purged} ${res.purged === 1 ? 'file' : 'files'} removed.` });
      setCleanup(null);
      void load();
      if (scope) void loadDetail(scope);
    } catch (e) {
      setCleanup({ ...cleanup, error: e instanceof Error ? e.message : 'Clean-up failed.' });
    } finally {
      setBusy(null);
    }
  };

  const backToHealth = (
    <Button size="sm" icon="arrow_back" onClick={() => go({ page: 'health' })}>
      Health
    </Button>
  );

  if (loading && !overview) {
    return (
      <div>
        <PageHeader title="Storage" subtitle="Receipts and proofs stored in Cloudflare R2." back={backToHealth} />
        <LoadingRows rows={4} />
      </div>
    );
  }
  if (!overview) {
    return (
      <div>
        <PageHeader title="Storage" subtitle="Receipts and proofs stored in Cloudflare R2." back={backToHealth} />
        <ErrorState title={error || 'Could not load storage.'} onRetry={() => void load()} />
      </div>
    );
  }

  const ttlOn = overview.ttlEnabled;
  const fileCount = overview.buckets.reduce((n, b) => n + (b.fileCount || 0), 0);
  const cleanupButtons = (scope?: string) => (
    <>
      <Button change icon="search" disabled={!!busy} onClick={() => void dryRun(scope)}>
        {busy === 'dry' ? 'Checking…' : 'Check what cleanup would remove'}
      </Button>
      {overview.canPurge ? (
        <Button change kind="primary" icon="cleaning_services" disabled={!!busy || !ttlOn} onClick={() => void openCleanup(scope)}>
          Run cleanup
        </Button>
      ) : null}
    </>
  );

  const cleanupOverlay = cleanup ? (
    <Overlay
      title={cleanup.orgId ? 'Run cleanup for this company?' : 'Run cleanup?'}
      icon="cleaning_services"
      tone="rose"
      onClose={() => setCleanup(null)}
      footer={
        <>
          <Button onClick={() => setCleanup(null)}>Cancel</Button>
          <Button kind="dangerSolid" disabled={busy === 'live' || cleanup.wouldPurge == null || cleanup.wouldPurge === 0} onClick={() => void runLive()}>
            {busy === 'live' ? 'Removing…' : 'Run cleanup'}
          </Button>
        </>
      }
    >
      <p>
        Removes receipts and proofs whose 14 days after approval are up{cleanup.orgId ? ', for this company only' : ''}. Anything still on hold is never removed.
      </p>
      <div className="rounded-[16px] bg-[#f8fafc] p-5 text-center">
        {cleanup.wouldPurge == null && !cleanup.error ? (
          <p className="text-[#64748b]">Counting…</p>
        ) : cleanup.wouldPurge != null ? (
          <>
            <p className="fa-head fa-nums text-[32px] font-extrabold text-[#0f172a]">
              {cleanup.wouldPurge.toLocaleString()} {cleanup.wouldPurge === 1 ? 'file' : 'files'}
            </p>
            <p className="text-[14px] text-[#64748b]">{cleanup.wouldPurge === 0 ? 'Nothing is due to be removed.' : 'would be removed'}</p>
          </>
        ) : null}
      </div>
      {cleanup.error ? (
        <p role="alert" className="text-[#be123c]">
          {cleanup.error}
        </p>
      ) : null}
    </Overlay>
  ) : null;

  /* ── One company ── */
  if (orgId) {
    const n = nameFor.get(orgId);
    return (
      <div>
        <PageHeader
          title={n?.name || 'Company storage'}
          subtitle={n?.email || orgId}
          back={
            <Button size="sm" icon="arrow_back" onClick={() => setOrgId(null)}>
              Storage
            </Button>
          }
          actions={cleanupButtons(orgId)}
        />
        <NoticeBar notice={notice} onClose={() => setNotice(null)} />
        {detailLoading && !detail ? (
          <LoadingRows rows={4} />
        ) : detail ? (
          <div className="space-y-6">
            <section className="grid gap-6 md:grid-cols-2">
              <StatTile value={formatBytes(detail.totals.totalBytes)} label="Total" tone="sky" icon="hard_drive" />
              <StatTile value={Object.values(detail.ephemeral.byStatus || {}).reduce((s, v) => s + v.count, 0).toLocaleString()} label="Files" tone="teal" icon="description" />
            </section>
            <Lifecycle evidence={detail.evidence} />
            <Card title="Latest files" titleIcon={<IconCircle tone="indigo" icon="history" size={32} />}>
              {(detail.ephemeral.recent || []).length === 0 ? (
                <p className="text-[14px] text-[#64748b]">No files for this company yet.</p>
              ) : (
                <ul className="divide-y divide-[#e2e8f0]">
                  {detail.ephemeral.recent.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-4 py-3 text-[14px]">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0f172a]">{r.evidence_type.replace(/_/g, ' ')}</p>
                        <p className="truncate text-[13px] text-[#64748b]" title={r.storage_path}>
                          {r.status.replace(/_/g, ' ')} · {whenLabel(r.uploaded_at)}
                        </p>
                      </div>
                      <span className="fa-nums shrink-0 text-[#475569]">{formatBytes(r.size)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        ) : (
          <ErrorState title="Could not load this company's storage." onRetry={() => void loadDetail(orgId)} />
        )}
        {cleanupOverlay}
      </div>
    );
  }

  /* ── All companies ── */
  const unknown = byOrg?.unattributed.ephemeralUnknown;
  return (
    <div>
      <PageHeader title="Storage" subtitle="Receipts and proofs stored in Cloudflare R2." back={backToHealth} actions={cleanupButtons()} />
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      {!ttlOn ? (
        <p className="mb-6 rounded-[14px] bg-[#fffbeb] px-4 py-3 text-[14px] text-[#92400e]">
          Automatic clean-up is off, so Run cleanup is turned off too. Checking what it would remove still works.
        </p>
      ) : null}

      <section className="mb-6 grid gap-6 md:grid-cols-3">
        <StatTile value={formatBytes(overview.totalBytes)} label="Total" tone="sky" icon="hard_drive" />
        <StatTile value={fileCount.toLocaleString()} label="Files" tone="teal" icon="description" />
        <StatTile
          value={overview.status === 'healthy' ? 'Healthy' : 'Clean-up off'}
          label={
            overview.evidence.lastCleanupAt
              ? `Last clean-up ${whenLabel(overview.evidence.lastCleanupAt)}${overview.evidence.lastCleanupPurged > 0 ? ` · ${overview.evidence.lastCleanupPurged} removed` : ''}`
              : 'Receipts delete 14 days after approval'
          }
          tone={overview.status === 'healthy' ? 'emerald' : 'amber'}
          icon={overview.status === 'healthy' ? 'check_circle' : 'warning'}
        />
      </section>

      <div className="grid gap-6">
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">By company</h2>
            <SearchBox value={search} onChange={setSearch} placeholder="Search company or email" className="w-[260px]" />
          </div>
          {rows.length === 0 && !unknown?.count ? (
            <EmptyState icon="folder_off" title={search ? 'No company matches' : 'No company files yet'} />
          ) : (
            <ul className="divide-y divide-[#e2e8f0]">
              {rows.map((r) => {
                const share = biggest > 0 ? Math.max(2, Math.round((r.totalBytes / biggest) * 100)) : 0;
                const n = nameFor.get(r.orgId);
                const name = n?.name || 'Unknown company';
                return (
                  <li key={r.orgId} className="flex items-center gap-4 py-3">
                    <CompanyAvatar id={r.orgId} name={name} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[#0f172a]">{name}</p>
                      <p className="fa-nums text-[13px] text-[#64748b]">
                        {r.ephemeral.fileCount.toLocaleString()} files · {formatBytes(r.totalBytes)}
                      </p>
                    </div>
                    <div className="hidden h-2 w-[200px] shrink-0 overflow-hidden rounded-full bg-[#e2e8f0] md:block" aria-hidden>
                      <div className="h-full rounded-full" style={{ width: `${share}%`, background: companyGradient(r.orgId).css }} />
                    </div>
                    <Button size="sm" onClick={() => setOrgId(r.orgId)}>
                      Open
                    </Button>
                  </li>
                );
              })}
              {unknown && unknown.count > 0 ? (
                <li className="flex items-center gap-4 py-3">
                  <IconCircle tone="neutral" icon="link_off" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#0f172a]">Not linked to a company</p>
                    <p className="fa-nums text-[13px] text-[#64748b]">
                      {unknown.count.toLocaleString()} files · {formatBytes(unknown.bytes)}
                    </p>
                  </div>
                </li>
              ) : null}
            </ul>
          )}
        </Card>

        <Card title="By kind">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {overview.buckets.map((b) => (
              <li key={b.id} className="flex items-center gap-3 rounded-[14px] border border-[#e2e8f0] bg-[#f8fafc] p-3">
                <IconCircle tone={b.reachable ? 'teal' : 'rose'} icon={b.reachable ? 'folder' : 'cloud_off'} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#0f172a]">{b.label}</p>
                  <p className="text-[13px] text-[#64748b]">{b.reachable ? b.purpose : "Can't reach this folder"}</p>
                  <p className="fa-nums mt-0.5 text-[13px] text-[#475569]">
                    {b.fileCount.toLocaleString()} · {formatBytes(b.totalBytes)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {!ttlOn ? null : (
            <p className="mt-4 flex items-center gap-2 text-[13px] text-[#64748b]">
              <Icon name="info" className="text-[18px]" /> Old receipts clear themselves 14 days after approval.
            </p>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <Lifecycle evidence={overview.evidence} />
      </div>
      {cleanupOverlay}
    </div>
  );
}
