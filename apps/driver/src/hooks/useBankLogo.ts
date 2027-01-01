import { useQuery } from '@tanstack/react-query';
import { logoOf } from '@roam/roam-shared/logos';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import { useSignalStatus } from '../services/offline/signal';

/** The bank's logo from Dominion → Logos, or null: no signal and no logo both show the bank icon. */
export function useBankLogo(bank: string | null | undefined): string | null {
  const { user } = useAuth();
  const offline = useSignalStatus() === 'offline';
  const { data } = useQuery({ queryKey: ['company-logos'], queryFn: () => api.companyLogos(), enabled: Boolean(user?.id) && !offline, staleTime: 60 * 60_000, retry: 1 });
  return logoOf(data, 'bank', bank);
}
