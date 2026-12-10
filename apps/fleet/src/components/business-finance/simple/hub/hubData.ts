/**
 * Expense Hub (simple) — data hooks. Same fleet-ops service and query keys as before,
 * so every Hub mutation (which invalidates expenseHubKeys.all) refreshes these too.
 */
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthContext';
import { expenseHubKeys } from '../../../../hooks/useExpenseHub';
import { expenseHubService } from '../../../../services/expenseHubService';
import { api } from '../../../../services/api';

export type HubCar = { id: string; plate: string; name: string };

/** The fleet's cars: plate + "Toyota Axio 2016". */
export function useHubCars() {
  return useQuery({
    queryKey: ['expense-hub', 'cars'],
    staleTime: 60_000,
    queryFn: async (): Promise<HubCar[]> => {
      const vehicles = await api.getVehicles();
      return (Array.isArray(vehicles) ? vehicles : [])
        .map((v: { id?: string; licensePlate?: string; make?: string; model?: string; year?: string | number }) => {
          const id = String(v.id || v.licensePlate || '');
          return {
            id,
            plate: String(v.licensePlate || id),
            name: [v.make, v.model, v.year].filter((x) => x != null && String(x).trim() !== '').join(' '),
          };
        })
        .filter((c: HubCar) => Boolean(c.id))
        .sort((a: HubCar, b: HubCar) => a.plate.localeCompare(b.plate));
    },
  });
}

export type DocListParams = {
  status?: string;
  vehicleId?: string;
  q?: string;
  limit?: number;
  offset?: number;
  startYmd?: string;
  endYmd?: string;
};

export function useHubDocuments(params: DocListParams, enabled = true) {
  return useQuery({
    queryKey: expenseHubKeys.documents(params as Record<string, unknown>),
    queryFn: () => expenseHubService.listDocuments(params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Refresh every Hub list plus the Overview counts that read the same bills. */
export function useRefreshHub() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: expenseHubKeys.all });
    void qc.invalidateQueries({ queryKey: ['bf-approvals-waiting'] });
    void qc.invalidateQueries({ queryKey: ['bf-summary'] });
  };
}

/** Who did something on a bill: the signed-in person by name, anyone else as "a team member". */
export function useActorName() {
  const { user } = useAuth();
  const meta = (user?.user_metadata || {}) as Record<string, unknown>;
  const mine =
    (typeof meta.name === 'string' && meta.name) ||
    (typeof meta.full_name === 'string' && meta.full_name) ||
    user?.email ||
    'you';
  return (actorId?: string) => (actorId && user?.id && actorId === user.id ? mine : 'a team member');
}
