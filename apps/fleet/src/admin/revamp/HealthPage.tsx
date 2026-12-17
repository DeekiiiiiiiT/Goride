/**
 * Roam Fleet Admin → Health (Stitch `health`).
 * Same week-calculator reads and stop/resume as the old WeekCalculatorPage, plus storage and tracking at a glance.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  fetchFleetStorageOverview,
  fetchLockedRecords,
  fetchWeekCalculator,
  setWeekCalculator,
  type FleetStorageOverview,
  type LockedRecord,
  type WeekCalculatorNight,
  type WeekCalculatorStatus,
} from '../fleetAdminService';
import { fetchTrackers, type TrackersRead } from '../trackers/trackersService';
import type { AdminRoute } from './adminRoute';
import { Button, Card, Chip, cx, Icon, IconCircle, Overlay, PageHeader, type Tone } from './ui';

const STATE: Record<string, { label: string; tone: Tone }> = {
  disconnected: { label: 'Not connected', tone: 'neutral' },
  stopped: { label: 'Stopped', tone: 'rose' },
  working: { label: 'Working', tone: 'emerald' },
  idle: { label: 'Idle', tone: 'emerald' },
  needs_a_look: { label: 'Needs a look', tone: 'amber' },
  off: { label: 'Off', tone: 'neutral' },
  turning_off: { label: 'Turning off', tone: 'amber' },
  starting: { label: 'Starting', tone: 'sky' },
  checking: { label: 'Checking', tone: 'sky' },
  ready: { label: 'Ready', tone: 'emerald' },
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function nightDay(at: string): string {
  return new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'America/Jamaica' }).replace(',', '');
}

function NightPill({ night }: { night: WeekCalculatorNight }) {
  const diffs = Number(night.mismatches || 0);
  const clean = night.kind === 'shadow_ok' && diffs === 0;
  return (
    <li
      className={cx(
        'flex min-w-0 flex-col items-center gap-1 rounded-[14px] border px-1 py-3 text-center',
        clean ? 'border-[#a7f3d0] bg-[#ecfdf5]' : 'border-[#fde68a] bg-[#fffbeb]',
      )}
    >
      <Icon name={clean ? 'check_circle' : 'error'} fill className={clean ? 'text-[#059669]' : 'text-[#d97706]'} />
      <span className="text-[13px] font-semibold text-[#0f172a]">{nightDay(night.at)}</span>
      <span className={cx('text-[12px] font-semibold', clean ? 'text-[#047857]' : 'text-[#b45309]')}>
        {clean ? 'Clean' : `${diffs} ${diffs === 1 ? 'difference' : 'differences'}`}
      </span>
    </li>
  );
}

type Confirming = 'stop' | 'resume' | null;

export function HealthPage({ token, go }: { token: string; go: (r: AdminRoute) => void }) {
  const [status, setStatus] = useState<WeekCalculatorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [storage, setStorage] = useState<FleetStorageOverview | null | 'error'>(null);
  const [tracking, setTracking] = useState<TrackersRead | null | 'error'>(null);
  const [locks, setLocks] = useState<LockedRecord[] | null | 'error'>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await fetchWeekCalculator(token));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the week calculator.');
    } finally {
      setLoading(false);
      setCheckedAt(Date.now());
    }
  }, [token]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 8000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [load]);

  useEffect(() => {
    let stop = false;
    fetchFleetStorageOverview(token)
      .then((d) => !stop && setStorage(d))
      .catch(() => !stop && setStorage('error'));
    fetchTrackers(token)
      .then((d) => !stop && setTracking(d))
      .catch(() => !stop && setTracking('error'));
    fetchLockedRecords(token)
      .then((d) => !stop && setLocks(d))
      .catch(() => !stop && setLocks('error'));
    return () => {
      stop = true;
    };
  }, [token]);

  const flip = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await setWeekCalculator(token, on));
      setConfirming(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : on ? 'Could not resume the week calculator.' : 'Could not stop the week calculator.');
    } finally {
      setBusy(false);
    }
  };

  const state = status?.state ?? 'disconnected';
  const stateInfo = STATE[state] ?? { label: 'Week calculator', tone: 'neutral' as Tone };
  const stopped = state === 'stopped';
  const canUse = Boolean(status?.canFlip && !busy);
  const waiting = status?.queueWaiting ?? 0;
  const nights = Array.isArray(status?.nights) ? status.nights : null;
  const dailyBytes = status?.dailyTempBytes;
  const dailyOk = status?.dailyTempOk;
  const limitMb = Math.round((status?.dailyTempLimitBytes ?? 200 * 1024 * 1024) / (1024 * 1024));
  const dailyMb = typeof dailyBytes === 'number' ? Math.round(dailyBytes / (1024 * 1024)) : null;
  const resumeBlocked = stopped && dailyOk === false;

  const storageOk = storage && storage !== 'error' ? storage.status === 'healthy' : null;
  const trackingOk = tracking && tracking !== 'error' ? tracking.trackingServerUp || Boolean(tracking.trackingNotSetUp) : null;
  const weekOk = !error && status != null && stateInfo.tone !== 'rose' && stateInfo.tone !== 'amber' && state !== 'disconnected';
  const problems = [
    !loading && !weekOk ? 'Week calculator' : null,
    storageOk === false || storage === 'error' ? 'Storage' : null,
    trackingOk === false || tracking === 'error' ? 'Tracking server' : null,
    dailyOk === false ? 'Daily disk check' : null,
  ].filter(Boolean) as string[];
  const secondsAgo = checkedAt ? Math.max(0, Math.round((now - checkedAt) / 1000)) : null;

  const fileCount = storage && storage !== 'error' ? storage.buckets.reduce((n, b) => n + (b.fileCount || 0), 0) : 0;

  return (
    <div>
      <PageHeader title="Health" subtitle="Is everything running? Checked every few seconds." />

      <section
        className={cx(
          'fa-card mb-6 flex items-center gap-4 p-6',
          loading ? '' : problems.length ? 'bg-gradient-to-r from-[#fffbeb] to-white' : 'bg-gradient-to-r from-[#ecfdf5] to-white',
        )}
        aria-live="polite"
      >
        <IconCircle tone={loading ? 'neutral' : problems.length ? 'amber' : 'emerald'} icon={loading ? 'hourglass_empty' : problems.length ? 'warning' : 'check_circle'} size={48} />
        <div className="min-w-0 flex-1">
          <p className={cx('fa-head text-[24px] font-bold leading-[32px]', loading ? 'text-[#0f172a]' : problems.length ? 'text-[#b45309]' : 'text-[#047857]')}>
            {loading ? 'Checking…' : problems.length ? `Needs a look: ${problems.join(', ')}` : 'All systems running'}
          </p>
          <p className="text-[15px] text-[#475569]">{secondsAgo == null ? 'Checking now' : `Last checked ${secondsAgo} ${secondsAgo === 1 ? 'second' : 'seconds'} ago`}</p>
        </div>
        <HealthPicture />
      </section>

      <Card className="mb-6">
        {loading ? (
          <div className="fa-shimmer h-40 rounded-[14px]" />
        ) : (
          <div className="grid gap-6 text-[15px] text-[#475569] lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]">
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <IconCircle tone="teal" icon="calculate" />
                <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Week calculator</h2>
              </div>
              <Chip tone={stateInfo.tone}>{stateInfo.label}</Chip>
              <p>Adds up each company's week in the background.</p>
              {status?.message ? <p className="text-[14px]">{status.message}</p> : null}
              {typeof status?.queueWaiting === 'number' ? (
                <p className="fa-nums text-[14px] font-semibold text-[#0f172a]">{waiting === 1 ? '1 week waiting' : `${waiting} weeks waiting`}</p>
              ) : null}
              {status?.closeRunning ? <Chip tone="sky">A week close is still running</Chip> : null}
            </div>

            <div className="min-w-0 space-y-3">
              {nights ? (
                <div>
                  <p className="mb-2 text-[13px] font-bold uppercase tracking-[0.06em] text-[#64748b]">Last seven nights</p>
                  {nights.length === 0 ? (
                    <p className="text-[14px]">No nightly check yet.</p>
                  ) : (
                    <ul className="grid grid-cols-7 gap-2">
                      {nights.map((n) => (
                        <NightPill key={`${n.at}-${n.kind}`} night={n} />
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              {status?.holdLargerFleets === true && status.holdNote ? <p className="text-[14px] text-[#b45309]">{status.holdNote}</p> : null}
              {status?.holdLargerFleets === false ? <p className="text-[14px] text-[#047857]">Seven clean nights are in. A larger fleet can close.</p> : null}
              {status?.costNote ? <p className="text-[13px] text-[#64748b]">{status.costNote}</p> : null}
            </div>

            <div className="flex flex-col items-start gap-3 lg:max-w-[220px] lg:items-end lg:text-right">
              {status?.warning ? (
                <p className="rounded-[12px] bg-[#fffbeb] px-4 py-3 text-[14px] text-[#92400e]">{status.warning}</p>
              ) : null}
              {error ? (
                <p role="alert" className="rounded-[12px] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c]">
                  {error}
                </p>
              ) : null}

              <div className="flex flex-col items-start gap-2 lg:items-end">
                {stopped ? (
                  <Button kind="primary" icon="play_arrow" disabled={!canUse || resumeBlocked} onClick={() => setConfirming('resume')}>
                    Resume
                  </Button>
                ) : (
                  <Button kind="danger" icon="stop_circle" disabled={!canUse} onClick={() => setConfirming('stop')}>
                    Emergency stop
                  </Button>
                )}
                {status && !status.canFlip ? <span className="text-[13px] text-[#64748b]">Only the owner can stop or resume this.</span> : null}
                {resumeBlocked ? <span className="text-[13px] text-[#b45309]">Resume waits until the daily disk check is under {limitMb} MB.</span> : null}
              </div>
            </div>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <IconCircle tone="sky" icon="cloud" />
              <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Storage</h2>
            </div>
            {storage === null ? null : storage === 'error' ? (
              <Chip tone="rose">Can't read</Chip>
            ) : (
              <Chip tone={storageOk ? 'emerald' : 'amber'}>{storageOk ? 'Healthy' : 'Clean-up is off'}</Chip>
            )}
          </div>
          {storage === null ? (
            <div className="fa-shimmer h-12 rounded-[12px]" />
          ) : storage === 'error' ? (
            <p className="text-[14px] text-[#64748b]">Storage didn't answer. Open it to try again.</p>
          ) : (
            <>
              <p className="fa-head fa-nums text-[28px] font-extrabold text-[#0f172a]">{formatBytes(storage.totalBytes)}</p>
              <p className="text-[14px] text-[#64748b]">Receipts and proofs · {fileCount.toLocaleString()} files</p>
            </>
          )}
          <Button size="sm" className="mt-4" icon="arrow_forward" onClick={() => go({ page: 'storage' })}>
            Open storage
          </Button>
        </Card>

        <Card>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <IconCircle tone="indigo" icon="satellite_alt" />
              <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Tracking server</h2>
            </div>
            {tracking === null ? null : tracking === 'error' ? (
              <Chip tone="rose">Can't read</Chip>
            ) : tracking.trackingNotSetUp ? (
              <Chip tone="neutral">Not set up</Chip>
            ) : (
              <Chip tone={tracking.trackingServerUp ? 'emerald' : 'rose'}>{tracking.trackingServerUp ? 'Online' : 'Down'}</Chip>
            )}
          </div>
          {tracking === null ? (
            <div className="fa-shimmer h-12 rounded-[12px]" />
          ) : tracking === 'error' ? (
            <p className="text-[14px] text-[#64748b]">Trackers didn't answer. Open them to try again.</p>
          ) : (
            <>
              <p className="fa-head fa-nums text-[28px] font-extrabold text-[#0f172a]">{tracking.counts.online}</p>
              <p className="text-[14px] text-[#64748b]">{tracking.counts.online === 1 ? 'tracker' : 'trackers'} reported in the last 10 minutes</p>
            </>
          )}
          <Button size="sm" className="mt-4" icon="arrow_forward" onClick={() => go({ page: 'trackers' })}>
            Open trackers
          </Button>
        </Card>

        <Card>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <IconCircle tone="amber" icon="speed" />
              <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Daily disk check</h2>
            </div>
            {typeof dailyOk === 'boolean' ? <Chip tone={dailyOk ? 'emerald' : 'amber'}>{dailyOk ? 'Under the limit' : 'Over the limit'}</Chip> : null}
          </div>
          {dailyMb == null ? (
            <p className="text-[14px] text-[#64748b]">{loading ? 'Checking…' : 'No reading yet.'}</p>
          ) : (
            <>
              <p className="fa-head fa-nums text-[28px] font-extrabold text-[#0f172a]">{dailyMb} MB</p>
              <p className="text-[14px] text-[#64748b]">Yesterday's reading. The limit is {limitMb} MB.</p>
              {status?.topSpillSource ? <p className="mt-1 text-[13px] text-[#64748b]">Biggest source: {status.topSpillSource}</p> : null}
            </>
          )}
        </Card>

        <Card>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <IconCircle tone="indigo" icon="lock" />
              <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Locked records</h2>
            </div>
            {Array.isArray(locks) ? <Chip tone={locks.length ? 'amber' : 'emerald'}>{locks.length ? `${locks.length} locked` : 'None'}</Chip> : null}
          </div>
          {locks === null ? (
            <div className="fa-shimmer h-12 rounded-[12px]" />
          ) : locks === 'error' ? (
            <p className="text-[14px] text-[#64748b]">Couldn't read the locked records. Reload the page to try again.</p>
          ) : locks.length === 0 ? (
            <p className="text-[14px] text-[#64748b]">Nobody is editing a locked record right now.</p>
          ) : (
            <ul className="space-y-2">
              {locks.slice(0, 8).map((lock, i) => (
                <li key={`${lock.resourceType}-${lock.resourceId}-${i}`} className="rounded-[12px] bg-[#f5f6fe] px-3 py-2 text-[14px]">
                  <p className="font-semibold text-[#0f172a]">{lock.userName || 'Someone'}</p>
                  <p className="text-[13px] text-[#64748b]">
                    {(lock.resourceType || 'Record').replace(/_/g, ' ')}
                    {lock.timestamp
                      ? ` · since ${new Date(lock.timestamp).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })}`
                      : ''}
                  </p>
                </li>
              ))}
              {locks.length > 8 ? <li className="text-[13px] text-[#64748b]">and {locks.length - 8} more</li> : null}
            </ul>
          )}
        </Card>
      </div>

      {confirming === 'stop' ? (
        <Overlay
          title="Stop the week calculator?"
          icon="stop_circle"
          tone="rose"
          onClose={() => setConfirming(null)}
          footer={
            <>
              <Button onClick={() => setConfirming(null)}>Keep it running</Button>
              <Button kind="dangerSolid" disabled={busy} onClick={() => void flip(false)}>
                {busy ? 'Stopping…' : 'Stop'}
              </Button>
            </>
          }
        >
          <p>
            {status?.closeRunning
              ? 'A week close is still running. Stopping now makes that close wait until you resume.'
              : 'Updates wait until you resume. Use this only if something is wrong.'}
          </p>
          {error ? <p role="alert" className="text-[#be123c]">{error}</p> : null}
        </Overlay>
      ) : null}
      {confirming === 'resume' ? (
        <Overlay
          title="Turn the week calculator back on?"
          icon="play_arrow"
          tone="amber"
          onClose={() => setConfirming(null)}
          footer={
            <>
              <Button onClick={() => setConfirming(null)}>Not yet</Button>
              <Button kind="primary" disabled={busy} onClick={() => void flip(true)}>
                {busy ? 'Resuming…' : 'Resume'}
              </Button>
            </>
          }
        >
          <p>Only do this after the daily disk check is under {limitMb} MB. Turning it on early can fill the disk again.</p>
          {error ? <p role="alert" className="text-[#be123c]">{error}</p> : null}
        </Overlay>
      ) : null}
    </div>
  );
}

/** Small monitor with a pulse line, drawn in code (Stitch health hero). */
function HealthPicture() {
  return (
    <svg viewBox="0 0 120 72" className="hidden h-[72px] w-[120px] shrink-0 sm:block" aria-hidden>
      <rect x="6" y="6" width="108" height="56" rx="10" fill="#ffffff" stroke="#bae6fd" strokeWidth="2" />
      <rect x="14" y="14" width="92" height="40" rx="6" fill="#ecfeff" />
      <path d="M18 36 H40 L46 24 L54 46 L60 30 L66 36 H102" stroke="#14b8a6" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="48" y="62" width="24" height="4" rx="2" fill="#bae6fd" />
    </svg>
  );
}
