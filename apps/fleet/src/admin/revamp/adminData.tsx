/**
 * Roam Fleet Admin revamp — the lists several screens share, loaded once per visit.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchFleetAdminCustomers, type FleetAdminCustomer } from '../fleetAdminService';
import { fetchCompanyCounts, fetchTeamMembers, type CompanyCounts, type TeamMember } from './adminApi';

type Load<T> = { data: T; loading: boolean; error: string | null };

type AdminData = {
  token: string;
  staffEmail: string;
  customers: Load<FleetAdminCustomer[]>;
  counts: Map<string, CompanyCounts>;
  team: Load<TeamMember[]>;
  reloadCustomers: () => Promise<void>;
  reloadTeam: () => Promise<void>;
};

const Ctx = createContext<AdminData | null>(null);

export function useAdminData(): AdminData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAdminData outside AdminDataProvider');
  return v;
}

const errText = (e: unknown, what: string) => {
  const msg = e instanceof Error ? e.message : String(e);
  if (/forbidden|admin role/i.test(msg)) return 'This login is not a Roam Fleet admin.';
  return `Could not load ${what}.`;
};

export function AdminDataProvider({ token, staffEmail, children }: { token: string; staffEmail: string; children: React.ReactNode }) {
  const [customers, setCustomers] = useState<Load<FleetAdminCustomer[]>>({ data: [], loading: true, error: null });
  const [team, setTeam] = useState<Load<TeamMember[]>>({ data: [], loading: true, error: null });
  const [countRows, setCountRows] = useState<CompanyCounts[]>([]);

  const reloadCustomers = useCallback(async () => {
    setCustomers((s) => ({ ...s, loading: true, error: null }));
    try {
      const [list, counts] = await Promise.all([
        fetchFleetAdminCustomers(token, true),
        fetchCompanyCounts(token).catch(() => [] as CompanyCounts[]),
      ]);
      setCustomers({ data: list, loading: false, error: null });
      setCountRows(counts);
    } catch (e) {
      setCustomers({ data: [], loading: false, error: errText(e, 'companies') });
    }
  }, [token]);

  const reloadTeam = useCallback(async () => {
    setTeam((s) => ({ ...s, loading: true, error: null }));
    try {
      setTeam({ data: await fetchTeamMembers(token), loading: false, error: null });
    } catch (e) {
      setTeam({ data: [], loading: false, error: errText(e, 'people') });
    }
  }, [token]);

  useEffect(() => {
    void reloadCustomers();
    void reloadTeam();
  }, [reloadCustomers, reloadTeam]);

  const counts = useMemo(() => new Map(countRows.map((r) => [r.orgId, r])), [countRows]);

  const value = useMemo<AdminData>(
    () => ({ token, staffEmail, customers, counts, team, reloadCustomers, reloadTeam }),
    [token, staffEmail, customers, counts, team, reloadCustomers, reloadTeam],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
