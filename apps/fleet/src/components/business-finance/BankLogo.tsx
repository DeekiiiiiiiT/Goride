import { Landmark } from 'lucide-react';
import { LogoTile } from '@roam/roam-shared';
import { useCompanyLogos } from '../../hooks/useCompanyLogos';

/** The bank's logo, or the bank icon when it has none. */
export function BankLogo({ bank, size = 40, logoOnly = false }: { bank: string; size?: number; /** Nothing at all when it has no logo. */ logoOnly?: boolean }) {
  const logo = useCompanyLogos()('bank', bank);
  return (
    <LogoTile src={logo} size={size}>
      {logoOnly ? null : <span aria-hidden style={{ width: size, height: size }} className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5] dark:bg-indigo-500/20 dark:text-indigo-200">
        <Landmark style={{ width: size / 2, height: size / 2 }} />
      </span>}
    </LogoTile>
  );
}
