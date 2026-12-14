import React, { useEffect, useState } from 'react';
import { Fuel, Loader2 } from 'lucide-react';
import { useFuelScenarios } from '../../hooks/useFuelScenarios';
import {
  mondayYmdForDate,
  resolveDriverVersionForWeek,
} from '../../utils/fuelPolicyVersion';

/** Read-only fuel policy badge for Driver Detail (assign on Fleet Policy → Schedule). */
export function DriverFuelPolicySelect({
  driver,
  driverId,
}: {
  driver?: any;
  driverId?: string;
  onDriverUpdated?: (next: any) => void;
}) {
  const resolvedId = driverId || driver?.id;
  // Defer /scenarios until after shell requests grab HTTP/1.1 slots (Fixes ROAM-FLEET-10).
  const [scenariosReady, setScenariosReady] = useState(false);
  useEffect(() => {
    if (!resolvedId) {
      setScenariosReady(false);
      return;
    }
    setScenariosReady(false);
    const t = window.setTimeout(() => setScenariosReady(true), 1800);
    return () => window.clearTimeout(t);
  }, [resolvedId]);
  const { scenarios, loading } = useFuelScenarios(Boolean(resolvedId) && scenariosReady);

  if (!resolvedId) return null;

  const thisMonday = mondayYmdForDate(new Date());
  const hit = resolveDriverVersionForWeek(scenarios, resolvedId, thisMonday);
  const label = hit?.scenario.name || 'Default';
  const isCustom = Boolean(hit && !hit.scenario.isDefault);

  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <span className="flex items-center gap-1.5 text-[14px] text-[var(--rfd-body,#475569)]">
        <Fuel className="h-4 w-4" aria-hidden="true" />
        Fuel policy
      </span>
      {loading || !scenariosReady ? (
        <span className="flex items-center gap-2 text-[13px] text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          Loading…
        </span>
      ) : (
        <span
          className={
            isCustom
              ? 'rfd-chip rfd-chip-info max-w-[180px] truncate'
              : 'rfd-chip rfd-chip-neutral max-w-[180px] truncate'
          }
          title={`${label}${!isCustom ? ' (default)' : ''} — change it on Fleet Policy → Schedule`}
        >
          {label}
          {!isCustom ? ' (default)' : ''}
        </span>
      )}
    </div>
  );
}
