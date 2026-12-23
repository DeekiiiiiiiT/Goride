/**
 * Org preference: dual-approval spend threshold + auto-close / UI modes (this organization).
 */
import React, { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { fetchWithRetry } from '../../services/api';
import { requireAuthHeaders } from '../../utils/authHeaders';
import { toast } from 'sonner';
import {
  FUEL_SECOND_APPROVER_THRESHOLD,
  resolveFuelAutoCloseDualApprovalMode,
  resolveFuelDualApprovalUiMode,
  resolveFuelSecondApproverThreshold,
  type FuelAutoCloseDualApprovalMode,
  type FuelDualApprovalUiMode,
} from '../../utils/fuelDualApproval';
import { formatFuelMoney } from '../../utils/formatFuelMoney';
import { PhoneFooter, PhoneHelp, usePhoneFrame } from '../phone/PhoneFrame';
import { SCard, btn, inputCls, labelCls } from '../money/moneyLook';

export function FuelDualApprovalSettingsPanel() {
  const phone = usePhoneFrame() !== null;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [threshold, setThreshold] = useState(String(FUEL_SECOND_APPROVER_THRESHOLD));
  const [autoCloseMode, setAutoCloseMode] = useState<FuelAutoCloseDualApprovalMode>('skip');
  const [uiMode, setUiMode] = useState<FuelDualApprovalUiMode>('human');
  const [prefs, setPrefs] = useState<Record<string, unknown>>({});

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/fuel/dual-approval`, {
          headers: await requireAuthHeaders(null),
        });
        const p = response.ok
          ? ((await response.json()) as { threshold?: number; autoCloseMode?: string; uiMode?: string })
          : {};
        if (cancelled) return;
        setPrefs(p || {});
        setThreshold(String(resolveFuelSecondApproverThreshold(p?.threshold as number)));
        setAutoCloseMode(resolveFuelAutoCloseDualApprovalMode(p?.autoCloseMode));
        setUiMode(resolveFuelDualApprovalUiMode(p?.uiMode));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const n = Number(threshold);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error('Enter a non-negative amount (0 turns dual approval off)');
      }
      const next = { threshold: n, autoCloseMode, uiMode };
      const response = await fetchWithRetry(`${API_ENDPOINTS.fleetCore}/fuel/dual-approval`, {
        method: 'POST',
        headers: await requireAuthHeaders(),
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error('Could not save dual-approval settings');
      setPrefs(next);
      toast.success(
        n === 0
          ? 'Dual approval turned off for this organization'
          : `Second approval settings saved for this organization (threshold ${formatFuelMoney(n)})`,
      );
    } catch (e: any) {
      toast.error(e?.message || 'Could not save dual-approval settings');
    } finally {
      setSaving(false);
    }
  };

  const panelHeading = (
    <div>
      <h4 className="text-sm font-semibold text-slate-900">Dual approval (this organization)</h4>
      <p className="text-xs text-slate-500 mt-0.5">Applies to both service lines.</p>
      <p className="text-xs text-slate-500 mt-0.5">
        Weeks with total spend above this amount need a second identity before Finalize can lock.
        Set to 0 to disable. Settings apply only to your organization.
      </p>
    </div>
  );

  if (phone) {
    const choice = (name: string, on: boolean, pick: () => void, title: string, sub: string) => (
      <label className="flex min-h-12 items-center gap-3 py-2.5">
        <input type="radio" name={name} className="h-5 w-5 shrink-0 accent-indigo-600" checked={on} onChange={pick} />
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold text-slate-900">{title}</span>
          <span className="block text-[13px] leading-[18px] text-slate-600">{sub}</span>
        </span>
      </label>
    );
    return (
      <div className="space-y-3" aria-busy={loading}>
        <PhoneHelp text="A week that costs more than this needs a second person before it can be locked. Put 0 to turn it off." />
        {loading ? (
          <>
            <Skeleton className="h-28 w-full rounded-[20px]" />
            <Skeleton className="h-40 w-full rounded-[20px]" />
          </>
        ) : (
          <>
            <SCard className="p-4">
              <label className={labelCls} htmlFor="fuel-second-threshold">Second approval over (J$)</label>
              <input id="fuel-second-threshold" className={inputCls} inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
            </SCard>
            {Number(threshold) > 0 ? (
              <>
                <SCard className="px-4 py-3">
                  <fieldset className="divide-y divide-[#eef0f6]">
                    <legend className="text-[15px] font-bold text-slate-900">When a week locks by itself</legend>
                    {choice('fuel-auto-close', autoCloseMode === 'skip', () => setAutoCloseMode('skip'), 'Skip it', 'It waits for a second person')}
                    {choice('fuel-auto-close', autoCloseMode === 'service_approve', () => setAutoCloseMode('service_approve'), 'Approve it', 'It is approved and locked')}
                  </fieldset>
                </SCard>
                <SCard className="px-4 py-3">
                  <fieldset className="divide-y divide-[#eef0f6]">
                    <legend className="text-[15px] font-bold text-slate-900">When you lock a week</legend>
                    {choice('fuel-in-app', uiMode === 'human', () => setUiMode('human'), 'Ask a second person', 'Another admin approves first')}
                    {choice('fuel-in-app', uiMode === 'service_only', () => setUiMode('service_only'), 'I approve alone', 'You still see a warning')}
                  </fieldset>
                </SCard>
              </>
            ) : null}
            <PhoneFooter>
              <button type="button" className={`${btn.primary} w-full`} disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>
            </PhoneFooter>
          </>
        )}
      </div>
    );
  }

  if (loading) {
    // Heading stays; placeholders where the threshold box and options go.
    return (
      <div className="rounded-lg border border-slate-200 p-4 space-y-4" aria-busy="true">
        {panelHeading}
        <div className="space-y-1">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-11 w-40" />
        </div>
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  const thrOn = Number(threshold) > 0;

  return (
    <div className="rounded-lg border border-slate-200 p-4 space-y-4">
      {panelHeading}
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <label className="text-xs text-slate-600" htmlFor="fuel-second-threshold">
            Threshold (JMD)
          </label>
          <Input
            id="fuel-second-threshold"
            className="min-h-11 w-40"
            inputMode="decimal"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </div>
      </div>

      {thrOn && (
        <>
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-700">Scheduled auto-close</legend>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                className="mt-1"
                checked={autoCloseMode === 'skip'}
                onChange={() => setAutoCloseMode('skip')}
              />
              <span>
                <strong>Skip</strong> high-spend weeks (default — needs a human second approver in
                the app first).
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                className="mt-1"
                checked={autoCloseMode === 'service_approve'}
                onChange={() => setAutoCloseMode('service_approve')}
              />
              <span>
                <strong>System approve</strong> then auto-lock (system approver ≠ system finalizer).
              </span>
            </label>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-700">In-app Finalize</legend>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                className="mt-1"
                checked={uiMode === 'human'}
                onChange={() => setUiMode('human')}
              />
              <span>
                <strong>Human</strong> second admin must record approval (default).
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                className="mt-1"
                checked={uiMode === 'service_only'}
                onChange={() => setUiMode('service_only')}
              />
              <span>
                <strong>You are the only approver. There is no second person.</strong> A week over
                the limit still shows a warning. It does not invent a second approver.
              </span>
            </label>
          </fieldset>
        </>
      )}

      <Button type="button" className="min-h-11" disabled={saving} onClick={() => void save()}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}
