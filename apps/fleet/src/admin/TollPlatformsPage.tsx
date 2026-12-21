/**
 * Roam Fleet Admin → Toll platforms (Stitch docs/stitch/fleet-admin-revamp/toll_platforms).
 * One list for every fleet; saving updates every fleet. Platform list comes from the server.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { fetchTollPlatforms, saveTollPlatforms, type TollPlatformRule } from './fleetAdminService';
import { TtagPullLogCard, TtagPullSettingsCard, type TtagPullCardControl } from './TtagPullAdminCards';
import { Button, Chip, companyGradient, cx, ErrorState, Icon, inputCls, LoadingRows, PageHeader, whenLabel, EmptyState } from './revamp/ui';

/** Same wording as the old Fleet Policy table, so staff see what fleets used to see. */
export const TOLL_PAYBACK_MODES: Array<{ value: string; label: string }> = [
  { value: 'per_trip', label: 'On each trip' },
  { value: 'adjustments', label: 'In weekly adjustments' },
  { value: 'rider_pays_driver', label: 'The rider pays the driver' },
  { value: 'native', label: 'Roam charges the rider' },
  { value: 'none', label: 'Not paid back' },
];

const NAMES: Record<string, string> = { uber: 'Uber', indrive: 'InDrive', roam: 'Roam', bolt: 'Bolt', cash: 'Cash rides' };
const platformName = (p: string) => NAMES[p] ?? p.charAt(0).toUpperCase() + p.slice(1).replace(/_/g, ' ');

type Row = Pick<TollPlatformRule, 'platform' | 'paysTollsBack' | 'paybackMode' | 'takesDisputes' | 'disputeWindowDays'>;
const pick = (r: TollPlatformRule): Row => ({
  platform: r.platform,
  paysTollsBack: r.paysTollsBack,
  paybackMode: r.paybackMode,
  takesDisputes: r.takesDisputes,
  disputeWindowDays: r.disputeWindowDays ?? null,
});

function Toggle({ on, disabled, onChange, label }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-[44px] items-center disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className={cx('flex h-7 w-12 items-center rounded-full p-1 transition-colors', on ? 'fa-harbour justify-end' : 'justify-start bg-[#cbd5e1]')}>
        <span className="h-5 w-5 rounded-full bg-white shadow" />
      </span>
    </button>
  );
}

export function TollPlatformsPage({ accessToken }: { accessToken: string }) {
  const [saved, setSaved] = useState<Row[] | null>(null);
  const [draft, setDraft] = useState<Row[] | null>(null);
  const [lastChanged, setLastChanged] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const take = (platforms: TollPlatformRule[]) => {
    const rows = platforms.map(pick);
    setSaved(rows);
    setDraft(rows);
    const latest = platforms.map((p) => p.updatedAt).filter(Boolean).sort().pop() ?? null;
    setLastChanged(latest);
  };

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetchTollPlatforms(accessToken);
      take(res.platforms);
      setCanEdit(res.canEdit);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the toll platforms.');
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const changedSet = useMemo(() => {
    const s = new Set<string>();
    if (!saved || !draft) return s;
    draft.forEach((r, i) => {
      if (JSON.stringify(r) !== JSON.stringify(saved[i])) s.add(r.platform);
    });
    return s;
  }, [saved, draft]);
  const changed = useMemo(() => (draft ?? []).filter((r) => changedSet.has(r.platform)), [draft, changedSet]);
  // The T-Tag card keeps its own settings; the top buttons include its changes too.
  const ttagControl = useRef<TtagPullCardControl | null>(null);
  const [ttagChanged, setTtagChanged] = useState(false);
  const changeCount = changed.length + (ttagChanged ? 1 : 0);

  const badDays = (draft ?? []).some(
    (r) => r.takesDisputes && (r.disputeWindowDays == null || r.disputeWindowDays < 1 || r.disputeWindowDays > 60),
  );

  const setRow = (i: number, patch: Partial<Row>) => setDraft((d) => (d ? d.map((r, j) => (j === i ? { ...r, ...patch } : r)) : d));

  const save = async () => {
    if (changeCount === 0 || badDays) return;
    if (ttagChanged && ttagControl.current) {
      const ok = await ttagControl.current.save();
      if (!ok || changed.length === 0) return;
    }
    if (changed.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveTollPlatforms(accessToken, changed);
      take(res.platforms);
      toast.success(
        res.companiesUpdated != null
          ? `Saved for every fleet (${res.companiesUpdated} ${res.companiesUpdated === 1 ? 'fleet' : 'fleets'})`
          : 'Saved for every fleet',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the toll platforms.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="toll-platforms-page">
      <PageHeader
        title="Toll platforms"
        subtitle="One set of rules for every company. Saving updates all companies."
        actions={
          draft && canEdit ? (
            <>
              <span data-testid="toll-platforms-change-count">
                {badDays ? (
                  <Chip tone="rose">Days to dispute must be 1 to 60</Chip>
                ) : changeCount === 0 ? (
                  <Chip tone="neutral" dot={false}>
                    No changes
                  </Chip>
                ) : (
                  <Chip tone="amber">
                    {changeCount} {changeCount === 1 ? 'change' : 'changes'}
                  </Chip>
                )}
              </span>
              <Button disabled={changeCount === 0 || busy} onClick={() => { setDraft(saved); ttagControl.current?.discard(); }}>
                Discard
              </Button>
              <Button kind="primary" icon="save" disabled={changeCount === 0 || badDays || busy} onClick={() => void save()} data-testid="toll-platforms-save">
                {busy ? 'Saving…' : 'Save changes'}
              </Button>
            </>
          ) : null
        }
      />

      {error ? (
        <p role="alert" className="mb-6 rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] px-5 py-4 text-[15px] text-[#be123c]">
          {error}
        </p>
      ) : null}

      <TtagPullSettingsCard accessToken={accessToken} control={ttagControl} onChangedChange={setTtagChanged} />

      {loadError && !draft ? (
        <ErrorState title={loadError} onRetry={() => void load()} />
      ) : !draft ? (
        <LoadingRows rows={4} />
      ) : draft.length === 0 ? (
        <EmptyState icon="toll" title="No toll platforms yet" />
      ) : (
        <section className="grid grid-cols-2 gap-6">
          {draft.map((p, i) => {
            const name = platformName(p.platform);
            const g = companyGradient(`platform:${p.platform}`);
            const isChanged = changedSet.has(p.platform);
            return (
              <article key={p.platform} className="fa-card relative overflow-hidden p-6" data-testid={`toll-platforms-row-${p.platform}`}>
                <div className="absolute inset-x-0 top-0 h-1" style={{ background: g.css }} />
                <div className="mb-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="fa-head flex h-10 w-10 items-center justify-center rounded-[12px] text-[16px] font-bold text-white" style={{ background: g.css }} aria-hidden>
                      {name.charAt(0)}
                    </span>
                    <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">{name}</h2>
                  </div>
                  {isChanged ? <Chip tone="amber">changed</Chip> : null}
                </div>

                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[15px] font-semibold text-[#0f172a]">Pays tolls back</span>
                    <Toggle on={p.paysTollsBack} disabled={!canEdit} onChange={(v) => setRow(i, { paysTollsBack: v })} label={`${name} pays tolls back`} />
                  </div>
                  <label className="block">
                    <span className="mb-2 block text-[14px] font-semibold text-[#475569]">How</span>
                    <span className="relative block">
                      <select
                        className={cx(inputCls, 'h-12 appearance-none py-0 pr-10 disabled:opacity-60')}
                        value={p.paybackMode}
                        disabled={!canEdit}
                        onChange={(e) => setRow(i, { paybackMode: e.target.value })}
                        aria-label={`How ${name} pays tolls back`}
                      >
                        {TOLL_PAYBACK_MODES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <Icon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[#64748b]" />
                    </span>
                  </label>
                  <div className="flex items-center justify-between gap-4 border-t border-[#e2e8f0] pt-4">
                    <span className="text-[15px] font-semibold text-[#0f172a]">Takes disputes</span>
                    <Toggle
                      on={p.takesDisputes}
                      disabled={!canEdit}
                      onChange={(v) => setRow(i, { takesDisputes: v, disputeWindowDays: v ? p.disputeWindowDays ?? 9 : p.disputeWindowDays })}
                      label={`${name} takes disputes`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[14px] font-semibold text-[#475569]">Days to dispute</span>
                    {p.takesDisputes ? (
                      <span className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={60}
                          disabled={!canEdit}
                          className={cx(inputCls, 'fa-nums h-11 w-24 py-0 text-center')}
                          value={p.disputeWindowDays ?? ''}
                          onChange={(e) => setRow(i, { disputeWindowDays: e.target.value === '' ? null : Number(e.target.value) })}
                          aria-label={`${name} days to dispute`}
                        />
                        <span className="text-[14px] text-[#64748b]">days</span>
                      </span>
                    ) : (
                      <span className="text-[#94a3b8]">—</span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {draft ? (
        <p className="mt-6 flex items-center gap-2 text-[14px] text-[#64748b]">
          <Icon name="info" className="text-[18px]" />
          {canEdit ? 'Saving changes it for every company.' : 'Only the owner can change these.'}
          {lastChanged ? ` Last changed ${whenLabel(lastChanged)}.` : ''}
        </p>
      ) : null}

      <TtagPullLogCard accessToken={accessToken} />
    </div>
  );
}
