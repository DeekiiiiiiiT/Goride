/**
 * Nightly fuel check warning (fleet.fuel_drift_check_all, 00:35 Jamaica).
 * Shows only when last night's check found fuel numbers that no longer agree,
 * the check failed, or it has not run for 2 days. Hidden for users who can't see finance.
 */
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../../utils/supabase/client';
import { isTollReadAccessRefusal } from '../fleet-financials/recon/tolls-v2/tollV2ReadAccess';
import { Button } from '../ui/button';
import { bannerState, findingLine, shortDate, type FuelDriftStatus } from './fuelDriftModel';
import { PhoneAlert, usePhoneFrame } from '../phone/PhoneFrame';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogDescription, ResponsiveDialogFooter, ResponsiveDialogHeader, ResponsiveDialogTitle } from '../ui/responsive-dialog';

export const FUEL_DRIFT_KEY = ['fuel-drift-status'] as const;

async function fetchFuelDrift(): Promise<FuelDriftStatus> {
  const { data, error } = await supabase.rpc('fuel_drift_status');
  if (error) throw error;
  return data as FuelDriftStatus;
}

export function FuelDriftBanner() {
  const qc = useQueryClient();
  const phone = usePhoneFrame() !== null;
  const [open, setOpen] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [rerunError, setRerunError] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: FUEL_DRIFT_KEY,
    queryFn: fetchFuelDrift,
    staleTime: 5 * 60_000,
    retry: (count, error) => !isTollReadAccessRefusal(error) && count < 1,
  });

  const state = bannerState(data);
  if (state === 'hidden' || !data) return null;

  const findings = data.findings ?? [];
  const checked = data.checkedAt ? shortDate(data.checkedAt.slice(0, 10)) : '—';

  const checkAgain = async () => {
    setRerunning(true);
    setRerunError(null);
    const { data: fresh, error } = await supabase.rpc('fuel_drift_run_now');
    setRerunning(false);
    if (error) {
      setRerunError('The check could not run. Try again in a minute.');
      return;
    }
    qc.setQueryData(FUEL_DRIFT_KEY, fresh as FuelDriftStatus);
  };

  const headline =
    state === 'mismatch'
      ? `Fuel numbers don't match (${findings.length})`
      : state === 'error'
        ? "Last night's fuel check could not finish"
        : `The nightly fuel check hasn't run since ${checked}`;

  const sub =
    state === 'mismatch'
      ? `Checked ${checked}. Each closed week's driver share should be the same in the week report, the books and the driver wallets, and each month's booked fuel should equal its fuel fills.`
      : state === 'error'
        ? `Checked ${checked}. The numbers were not compared, so a problem could be hidden.`
        : 'Fuel numbers have not been compared since then.';

  const details = (
    <ul className="mt-3 space-y-2 border-t border-amber-200 pt-3 max-md:mt-0 max-md:border-0 max-md:pt-0">
      {findings.map((f, i) => {
        const line = findingLine(f);
        return (
          <li key={`${f.kind}-${i}`} className="rounded-lg bg-white px-3 py-2 text-sm shadow-sm max-md:border max-md:border-amber-200">
            <span className="font-semibold">{line.title}</span>
            <span className="block text-slate-600">{line.detail}</span>
          </li>
        );
      })}
    </ul>
  );

  if (phone) {
    return (
      <>
        <PhoneAlert id="fuel-drift" tone="warning" title={headline} body={`Checked ${checked}.`} actionLabel="Open" onAction={() => setOpen(true)} />
        <ResponsiveDialog open={open} onOpenChange={setOpen}>
          <ResponsiveDialogContent className="rfu">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>{headline}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{sub}</ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            {state === 'mismatch' ? details : null}
            {rerunError ? <p className="text-sm text-red-700">{rerunError}</p> : null}
            <ResponsiveDialogFooter>
              <Button type="button" className="min-h-12 bg-amber-600 text-white hover:bg-amber-700" onClick={checkAgain} disabled={rerunning}>
                {rerunning ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
                Check again
              </Button>
            </ResponsiveDialogFooter>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      </>
    );
  }

  return (
    <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
          <div>
            <p className="text-sm font-semibold">{headline}</p>
            <p className="mt-1 text-sm text-amber-900">{sub}</p>
            {rerunError ? <p className="mt-1 text-sm text-red-700">{rerunError}</p> : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {state === 'mismatch' ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 border-amber-300 bg-white"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
            >
              <ChevronDown className={`mr-1 h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
              {open ? 'Hide details' : 'Show details'}
            </Button>
          ) : null}
          <Button
            type="button"
            className="min-h-11 bg-amber-600 text-white hover:bg-amber-700"
            onClick={checkAgain}
            disabled={rerunning}
          >
            {rerunning ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
            Check again
          </Button>
        </div>
      </div>
      {open && state === 'mismatch' ? details : null}
   </div>
  );
}
