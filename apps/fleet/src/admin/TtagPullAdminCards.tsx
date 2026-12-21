/**
 * Fleet Admin › Toll platforms: "T-Tag pulls" settings card + "Pull log" card
 * (Stitch "Roam Fleet Admin T-Tag pulls"; plan docs/plans/ttag-pull.md Screen 9).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { API_ENDPOINTS } from '../services/apiConfig';
import { authHeaders } from './fleetAdminService';
import { Button, Chip, companyGradient, cx, ErrorState, Icon, inputCls, type Tone } from './revamp/ui';

export interface TtagPullSettings {
  enabled: boolean;
  weeklyOpenDay: number;
  weeklyOpenTime: string;
  minGapMinutes: number;
  maxPerDay: number;
  maxPerWeek: number;
  maxPerMonth: number;
  maxPagesPerPull: number;
  maxStartsPerHour: number;
  maxRunning: number;
  minExtensionVersion: string;
}

interface LogItem {
  id: string;
  fleetId: string;
  fleetName: string;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  stopReason: string | null;
  result: string;
  pagesRead: number;
  tollsNew: number;
  topupsNew: number;
}

type Cursor = { beforeAt: string; beforeId: string } | null;

const base = () => `${API_ENDPOINTS.admin}/fleet-admin/ttag-pull`;

async function readJson(res: Response, fallback: string) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || fallback) as Error & { fieldErrors?: Record<string, string> };
    if (data.fieldErrors && typeof data.fieldErrors === 'object') err.fieldErrors = data.fieldErrors;
    throw err;
  }
  return data;
}

const NUM_FIELDS = ['minGapMinutes', 'maxPerDay', 'maxPerWeek', 'maxPerMonth', 'maxPagesPerPull', 'maxStartsPerHour', 'maxRunning'] as const;
type NumField = (typeof NUM_FIELDS)[number];
type Draft = Omit<TtagPullSettings, NumField> & Record<NumField, string>;

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function toDraft(s: TtagPullSettings): Draft {
  const d = { ...s } as unknown as Draft;
  NUM_FIELDS.forEach((k) => { d[k] = String(s[k]); });
  return d;
}

function check(d: Draft): Partial<Record<NumField | 'weeklyOpenTime' | 'minExtensionVersion', string>> {
  const errs: Partial<Record<NumField | 'weeklyOpenTime' | 'minExtensionVersion', string>> = {};
  const n = (k: NumField) => Number(d[k]);
  NUM_FIELDS.forEach((k) => { if (!/^\d+$/.test(d[k].trim()) || n(k) < 1) errs[k] = 'Enter a whole number above 0.'; });
  if (!errs.maxPerWeek && !errs.maxPerDay && n('maxPerWeek') < n('maxPerDay')) errs.maxPerWeek = `Per week must be at least ${n('maxPerDay')}.`;
  if (!errs.maxPerMonth && !errs.maxPerWeek && n('maxPerMonth') < n('maxPerWeek')) errs.maxPerMonth = `Per month must be at least ${n('maxPerWeek')}.`;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.weeklyOpenTime)) errs.weeklyOpenTime = 'Use a time like 06:00.';
  if (!/^\d+\.\d+\.\d+$/.test(d.minExtensionVersion.trim())) errs.minExtensionVersion = 'Use a version like 1.2.0.';
  return errs;
}

function Toggle({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className="flex min-h-[44px] items-center disabled:cursor-not-allowed disabled:opacity-50">
      <span className={cx('flex h-8 w-[52px] items-center rounded-full p-1 transition-colors', on ? 'justify-end bg-gradient-to-r from-[#0d9488] to-[#0ea5e9]' : 'justify-start bg-[#cbd5e1]')}>
        <span className="h-6 w-6 rounded-full bg-white shadow" />
      </span>
    </button>
  );
}

function NumBox({ id, label, unit, value, error, disabled, onChange }: { id: string; label: string; unit?: string; value: string; error?: string; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-2 block text-[14px] font-semibold text-[#0f172a]">{label}</span>
      <span className="relative block">
        <input
          id={id}
          inputMode="numeric"
          className={cx(inputCls, 'h-12', unit && 'pr-20', error && 'border-[#e11d48]')}
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit ? <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[13px] text-[#64748b]">{unit}</span> : null}
      </span>
      {error ? <span id={`${id}-err`} className="mt-1.5 block text-[13px] font-medium text-[#be123c]">{error}</span> : null}
    </label>
  );
}

/** Lets the page's top Save / Discard buttons include this card's changes. */
export type TtagPullCardControl = { save: () => Promise<boolean>; discard: () => void };

export function TtagPullSettingsCard({
  accessToken,
  control,
  onChangedChange,
}: {
  accessToken: string;
  control?: { current: TtagPullCardControl | null };
  onChangedChange?: (changed: boolean) => void;
}) {
  const [canEdit, setCanEdit] = useState(false);
  const [saved, setSaved] = useState<TtagPullSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(base(), { headers: authHeaders(accessToken) });
      const data = (await readJson(res, "Couldn't load T-Tag pulls.")) as TtagPullSettings & { canEdit?: boolean };
      setCanEdit(data.canEdit === true);
      setSaved(data);
      setDraft(toDraft(data));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load T-Tag pulls.");
    }
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  const isChanged = Boolean(saved && draft && JSON.stringify(toDraft(saved)) !== JSON.stringify(draft));
  useEffect(() => { onChangedChange?.(isChanged); }, [isChanged, onChangedChange]);

  if (loadError && !draft) return <div className="mb-6"><ErrorState title="Couldn't load T-Tag pulls" onRetry={() => void load()} /></div>;
  if (!draft || !saved) return <div className="fa-card mb-6 h-[420px] animate-pulse" aria-busy="true" aria-label="Loading T-Tag pulls" />;

  const errs = { ...(showErrors ? check(draft) : {}), ...serverErrors } as Record<string, string>;
  const changed = JSON.stringify(toDraft(saved)) !== JSON.stringify(draft);
  const set = (patch: Partial<Draft>) => { setDraft({ ...draft, ...patch }); setServerErrors({}); };
  const locked = !canEdit || busy;

  const save = async (): Promise<boolean> => {
    setShowErrors(true);
    if (Object.keys(check(draft)).length) return false;
    setBusy(true);
    try {
      const body: TtagPullSettings = {
        enabled: draft.enabled,
        weeklyOpenDay: draft.weeklyOpenDay,
        weeklyOpenTime: draft.weeklyOpenTime,
        minExtensionVersion: draft.minExtensionVersion.trim(),
        ...(Object.fromEntries(NUM_FIELDS.map((k) => [k, Number(draft[k])])) as Record<NumField, number>),
      };
      const res = await fetch(base(), { method: 'PUT', headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
      const data = (await readJson(res, "Couldn't save T-Tag pulls. Try again.")) as TtagPullSettings;
      setSaved(data);
      setDraft(toDraft(data));
      setShowErrors(false);
      toast.success('T-Tag pulls saved');
      return true;
    } catch (e) {
      const fe = (e as { fieldErrors?: Record<string, string> }).fieldErrors;
      if (fe) setServerErrors(fe);
      toast.error("Couldn't save T-Tag pulls. Try again.", { action: { label: 'Try again', onClick: () => void save() } });
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (control) {
    control.current = {
      save,
      discard: () => { setDraft(toDraft(saved)); setServerErrors({}); setShowErrors(false); },
    };
  }

  const box = (k: NumField, label: string, unit?: string) => (
    <NumBox id={`ttag-${k}`} label={label} unit={unit} value={draft[k]} error={errs[k]} disabled={locked} onChange={(v) => set({ [k]: v } as Partial<Draft>)} />
  );

  return (
    <section className="fa-card mb-6 p-6" data-testid="ttag-pull-settings">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-full bg-[#ccfbf1] text-[#0d9488]"><Icon name="sync" className="text-[22px]" /></span>
          <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">T-Tag pulls</h2>
        </div>
        <label className="flex items-center gap-3">
          <span className="text-[15px] font-semibold text-[#0f172a]">Allow T-Tag pulls</span>
          <Toggle on={draft.enabled} disabled={locked} onChange={(v) => set({ enabled: v })} label="Allow T-Tag pulls" />
        </label>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <span className="text-[15px] font-semibold text-[#0f172a]">Weekly pull opens</span>
        <span className="relative">
          <select aria-label="Weekly pull opens on" className={cx(inputCls, 'h-12 w-[160px] appearance-none pr-10')} value={draft.weeklyOpenDay} disabled={locked} onChange={(e) => set({ weeklyOpenDay: Number(e.target.value) })}>
            {DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
          </select>
          <Icon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[#64748b]" />
        </span>
        <input type="time" aria-label="Weekly pull opens at" className={cx(inputCls, 'h-12 w-[140px]', errs.weeklyOpenTime && 'border-[#e11d48]')} value={draft.weeklyOpenTime} disabled={locked} onChange={(e) => set({ weeklyOpenTime: e.target.value })} />
        <span className="text-[14px] text-[#64748b]">Jamaica time</span>
        {errs.weeklyOpenTime ? <span className="w-full text-[13px] font-medium text-[#be123c]">{errs.weeklyOpenTime}</span> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[16px] bg-[#f8fafc] p-5">
          <h3 className="fa-head mb-4 text-[17px] font-bold text-[#0f172a]">Limits per fleet</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {box('minGapMinutes', 'Gap between pulls', 'minutes')}
            {box('maxPerDay', 'Per day', 'pulls')}
            {box('maxPerWeek', 'Per week', 'pulls')}
            {box('maxPerMonth', 'Per month', 'pulls')}
            {box('maxPagesPerPull', 'Pages per pull', 'pages')}
          </div>
        </div>
        <div className="rounded-[16px] bg-[#f8fafc] p-5">
          <h3 className="fa-head mb-4 text-[17px] font-bold text-[#0f172a]">Limits across all fleets</h3>
          <div className="grid gap-4">
            {box('maxStartsPerHour', 'Pull starts per hour')}
            {box('maxRunning', 'Running at once')}
          </div>
        </div>
      </div>

      <div className="mt-6 max-w-[280px]">
        <label className="block" htmlFor="ttag-min-version">
          <span className="mb-2 block text-[14px] font-semibold text-[#0f172a]">Earliest extension version allowed</span>
          <input id="ttag-min-version" className={cx(inputCls, 'h-12', errs.minExtensionVersion && 'border-[#e11d48]')} value={draft.minExtensionVersion} disabled={locked} onChange={(e) => set({ minExtensionVersion: e.target.value })} />
          {errs.minExtensionVersion ? <span className="mt-1.5 block text-[13px] font-medium text-[#be123c]">{errs.minExtensionVersion}</span> : null}
        </label>
      </div>

      <div className="mt-6 flex items-center justify-between gap-4 border-t border-[#e2e8f0] pt-5">
        <span className="relative">
          <button type="button" aria-label="Rules for T-Tag pull numbers" aria-expanded={tipOpen} onClick={() => setTipOpen((v) => !v)} className="flex h-11 w-11 items-center justify-center rounded-full border border-[#cbd5e1] text-[#475569] hover:bg-[#f8fafc]">
            <Icon name="info" className="text-[20px]" />
          </button>
          {tipOpen ? (
            <span role="tooltip" className="absolute bottom-14 left-0 z-10 w-[340px] rounded-[16px] border border-[#e2e8f0] bg-white p-4 text-[14px] leading-6 text-[#0f172a] shadow-lg">
              All numbers must be whole and above 0. Per day must be no more than per week, and per week no more than per month.
            </span>
          ) : null}
        </span>
        {canEdit ? (
          <Button kind={changed ? 'primary' : undefined} disabled={!changed || busy} onClick={() => void save()} data-testid="ttag-pull-save">
            {busy ? 'Saving…' : 'Save T-Tag pulls'}
          </Button>
        ) : (
          <span className="text-[14px] text-[#64748b]">Only the owner can change these.</span>
        )}
      </div>
    </section>
  );
}

const RESULT: Record<string, { label: string; tone: Tone }> = {
  done: { label: 'Done', tone: 'emerald' },
  failed: { label: 'Failed', tone: 'rose' },
  site_changed: { label: 'Failed', tone: 'rose' },
  site_down: { label: 'Failed', tone: 'rose' },
  signed_out: { label: 'Stopped', tone: 'amber' },
};
const resultOf = (r: string) => RESULT[r] ?? (r === 'waiting_sign_in' || r === 'reading' ? { label: 'Running', tone: 'sky' as Tone } : { label: 'Stopped', tone: 'amber' as Tone });

function stamp(iso: string | null, withDay: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' }).format(d);
  if (!withDay) return time;
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Jamaica' }).format(d);
  return `${day}, ${time}`;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

const PAGE = 5;

export function TtagPullLogCard({ accessToken }: { accessToken: string }) {
  const [items, setItems] = useState<LogItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cursors, setCursors] = useState<Cursor[]>([null]);
  const [next, setNext] = useState<Cursor>(null);
  const [total, setTotal] = useState<number | null>(null);
  const page = cursors.length - 1;

  const load = useCallback(async (cursor: Cursor) => {
    setError(null);
    setItems(null);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE) });
      if (cursor) { qs.set('beforeAt', cursor.beforeAt); qs.set('beforeId', cursor.beforeId); }
      const res = await fetch(`${base()}/log?${qs}`, { headers: authHeaders(accessToken) });
      const data = await readJson(res, "Couldn't load the pull log.");
      setItems(Array.isArray(data.items) ? data.items : []);
      setNext(data.nextCursor ?? null);
      setTotal(typeof data.total === "number" ? data.total : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the pull log.");
    }
  }, [accessToken]);

  useEffect(() => { void load(cursors[cursors.length - 1]); }, [load, cursors]);

  const th = 'px-3 pb-3 text-left text-[13px] font-semibold text-[#64748b]';
  return (
    <section className="fa-card mt-6 p-6" data-testid="ttag-pull-log">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">Pull log</h2>
          <p className="text-[14px] text-[#64748b]">The last 100 pulls across every fleet.</p>
        </div>
        {total !== null && total > 0 ? (
          <span className="shrink-0 rounded-full bg-[#ccfbf1] px-3 py-1 text-[13px] font-semibold text-[#0f766e]">{total} {total === 1 ? "pull" : "pulls"}</span>
        ) : null}
      </div>
      {error ? (
        <ErrorState title="Couldn't load the pull log" onRetry={() => void load(cursors[cursors.length - 1])} />
      ) : items === null ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading the pull log">
          {Array.from({ length: PAGE }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-[12px] bg-[#f1f5f9]" />)}
        </div>
      ) : items.length === 0 && page === 0 ? (
        <p className="rounded-[16px] bg-[#f8fafc] px-5 py-8 text-center text-[15px] text-[#475569]">No pulls yet.</p>
      ) : (
        <>
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#e2e8f0]">
                <th className={th}>Fleet</th><th className={th}>Who</th><th className={th}>Started</th><th className={th}>Finished</th>
                <th className={th}>Result</th><th className={th}>Pages</th><th className={cx(th, 'text-right')}>New rows</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e8f0] text-[15px] text-[#0f172a]">
              {items.map((it) => {
                const g = companyGradient(it.fleetId);
                const r = resultOf(it.result);
                const rows = (it.tollsNew ?? 0) + (it.topupsNew ?? 0);
                return (
                  <tr key={it.id} className="h-16">
                    <td className="px-3">
                      <span className="flex items-center gap-3">
                        <span aria-hidden className="fa-head flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[13px] font-bold text-white" style={{ background: g.css }}>{initials(it.fleetName)}</span>
                        <span className="font-semibold">{it.fleetName}</span>
                      </span>
                    </td>
                    <td className="px-3 text-[#475569]">{it.startedBy}</td>
                    <td className="px-3 text-[#475569]">{stamp(it.startedAt, true)}</td>
                    <td className="px-3 text-[#475569]">{stamp(it.finishedAt, false)}</td>
                    <td className="px-3"><Chip tone={r.tone}>{r.label}</Chip></td>
                    <td className="px-3 tabular-nums text-[#475569]">{it.pagesRead} {it.pagesRead === 1 ? 'page' : 'pages'}</td>
                    <td className="px-3 text-right tabular-nums">{rows} new {rows === 1 ? 'row' : 'rows'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-5 flex items-center justify-end gap-3">
            <Button disabled={page === 0} onClick={() => setCursors((c) => c.slice(0, -1))}>Previous</Button>
            <span className="text-[14px] text-[#475569]">{page * PAGE + 1}–{page * PAGE + items.length}{total !== null ? ` of ${total}` : ""}</span>
            <Button disabled={!next} onClick={() => next && setCursors((c) => [...c, next])}>Next</Button>
          </div>
        </>
      )}
    </section>
  );
}
