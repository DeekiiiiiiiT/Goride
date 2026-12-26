/** Where the fleet pays this driver, with the last 4 digits only. In memory only (never saved on the phone). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useDriver } from '../contexts/DriverContext';
import { api } from '../services/api';
import { useSignalStatus } from '../services/offline/signal';
import type { MyBankAccount } from '../types/driverPay';

export function useMyBankAccount() {
  const { user } = useAuth();
  const { isFleetDriver } = useDriver();
  const offline = useSignalStatus() === 'offline';
  const qc = useQueryClient();
  const key = ['my-bank-account', user?.id ?? ''];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.getMyBankAccount(),
    enabled: Boolean(user?.id) && isFleetDriver && !offline,
    staleTime: 30_000,
    retry: 1,
  });
  return { query, account: query.data ?? null, offline, put: (a: MyBankAccount) => qc.setQueryData(key, a) };
}
