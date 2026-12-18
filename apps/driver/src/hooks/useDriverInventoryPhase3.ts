import { useEffect, useState } from 'react';
import { API_ENDPOINTS } from '@roam/api-client';
import { getPlatformFlagsHeaders } from '../utils/authHeaders';

const SAVED_KEY = 'roam:driver:car-kit-on';

/** Driver app — gate car kit on fleet_inventory_phase3_kits (R3-08 / R5-16). */
export function useDriverInventoryPhase3Enabled(): boolean {
  const raw = import.meta.env.VITE_FLEET_INVENTORY_PHASE3_KITS;
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;

  // Driver offline P1.2: the last answer is kept on the phone, so My car kit (and Check my kit)
  // stays reachable with no signal. A failed read keeps it; only a real "off" turns it off.
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(SAVED_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const headers = await getPlatformFlagsHeaders();
        const r = await fetch(`${API_ENDPOINTS.fleetCore}/platform-feature-flags`, { headers });
        if (!r.ok) return;
        const body = await r.json();
        if (cancelled) return;
        const modules = (body?.enabledModules ?? {}) as Record<string, boolean>;
        const on = modules.fleet_inventory_phase3_kits === true;
        setEnabled(on);
        try {
          localStorage.setItem(SAVED_KEY, on ? '1' : '0');
        } catch {
          /* ignore */
        }
      } catch {
        /* no signal: keep the last answer */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return enabled;
}
