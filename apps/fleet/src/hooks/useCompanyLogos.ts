import { useQuery } from '@tanstack/react-query';
import { logoOf, type LogoGroup } from '@roam/roam-shared';
import { api } from '../services/api';

/** Logos from Dominion → Logos. Nothing waits for them: until they load, or if they can't, screens show their own icon. */
export function useCompanyLogos() {
  const { data } = useQuery({ queryKey: ['company-logos'], queryFn: () => api.companyLogos(), staleTime: 60 * 60_000, retry: 1 });
  return (group: LogoGroup, name: string | null | undefined) => logoOf(data, group, name);
}
