import { useEffect, useState } from 'react';
import { API_ENDPOINTS } from '../services/apiConfig';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../utils/supabase/client';
import { loadSplitAllowed, saveSplitAllowed } from '../services/offline/fuelSavedCopies';

export type FuelSplitPaymentGate = {
  /** Module enabled for this org (the server's answer, or the last one saved on this phone). */
  enabled: boolean;
  /** True while the modules fetch is in flight. */
  loading: boolean;
  /**
   * Driver offline P0.5: false = never answered on this phone (no signal since this driver first
   * signed in). The fuel flow then shows Gas Card + Cash as "Needs signal to check split payment".
   */
  known: boolean;
};

/**
 * Org module — Gas Card + Cash split fills (on by default for fleet).
 * Reads the same /enterprise/me/modules shell as fleet. With no signal, the last answer saved on
 * this phone is used (plan 5.1 step 3).
 */
export function useFuelSplitPaymentEnabled(): FuelSplitPaymentGate {
  const { user } = useAuth();
  const [state, setState] = useState<FuelSplitPaymentGate>({ enabled: false, loading: true, known: false });

  useEffect(() => {
    let cancelled = false;
    const set = (next: FuelSplitPaymentGate) => {
      if (!cancelled) setState(next);
    };
    async function fromPhone() {
      const saved = await loadSplitAllowed();
      set(saved === undefined ? { enabled: false, loading: false, known: false } : { enabled: saved, loading: false, known: true });
    }
    async function load() {
      if (!user) {
        set({ enabled: false, loading: false, known: false });
        return;
      }
      set({ enabled: false, loading: true, known: false });
      // The saved answer first, so the choice is there at once; the server answer replaces it.
      const saved = await loadSplitAllowed();
      if (saved !== undefined) set({ enabled: saved, loading: true, known: true });
      try {
        let { data: { session } } = await supabase.auth.getSession();
        const expiresAt = session?.expires_at ?? 0;
        const now = Math.floor(Date.now() / 1000);
        if (session && expiresAt - now < 90) {
          const refreshed = await supabase.auth.refreshSession();
          if (!refreshed.error && refreshed.data.session) session = refreshed.data.session;
        }
        const token = session?.access_token;
        if (!token) return await fromPhone();
        const res = await fetch(`${API_ENDPOINTS.fleetCore}/enterprise/me/modules`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return await fromPhone();
        const data = await res.json();
        const on = data?.effectiveModules?.fuelSplitPayment === true;
        await saveSplitAllowed(on);
        set({ enabled: on, loading: false, known: true });
      } catch {
        // No signal: keep the last answer saved on this phone.
        await fromPhone();
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  return state;
}
