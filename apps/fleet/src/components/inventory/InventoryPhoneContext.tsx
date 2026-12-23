import { createContext, useContext, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { BarIcon, PhoneActions, PhoneFooter, PhoneSearch, PhoneTitle } from '../phone/PhoneFrame';
import { InventoryOverflowMenu, type OverflowMenuItem } from './InventoryOverflowMenu';

/**
 * Phone only (Stitch phone screens): Inventory opens on a home list (Overview / Stock / Vehicle kits);
 * each one is a full-screen step with "Back to Inventory". Desktop never sets this.
 */
export type InventoryPhoneState = { isPhone: boolean; backToHome: () => void };

const Ctx = createContext<InventoryPhoneState>({ isPhone: false, backToHome: () => undefined });

export function InventoryPhoneProvider({ value, children }: { value: InventoryPhoneState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useInventoryPhone(): InventoryPhoneState {
  return useContext(Ctx);
}

/** Phone section: its name and Back go in the top bar. */
export function InventoryPhoneSectionHeader({ title }: { title: string }) {
  const { backToHome } = useInventoryPhone();
  return <PhoneTitle title={title} onBack={backToHome} level={1} />;
}

/** Search, filters and ⋯ as small icons in the phone's top bar. */
export function InventoryPhoneBar({
  search,
  filters,
  menu,
}: {
  search?: { value: string; onChange: (value: string) => void; label: string };
  filters?: { on: boolean; label?: string; onClick: () => void };
  menu?: OverflowMenuItem[];
}) {
  return (
    <>
      {search ? <PhoneSearch {...search} /> : null}
      {filters ? (
        <PhoneActions>
          <BarIcon label={filters.label ?? 'Filters'} icon={SlidersHorizontal} dot={filters.on} aria-haspopup="dialog" onClick={filters.onClick} />
        </PhoneActions>
      ) : null}
      {menu?.length ? (
        <PhoneActions>
          <InventoryOverflowMenu title="More actions" items={menu} plain />
        </PhoneActions>
      ) : null}
    </>
  );
}

/** The section's main button, fixed at the bottom of the phone. */
export function InventoryPhoneMainButton({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <PhoneFooter>
      <button type="button" onClick={onClick} className="flex h-12 w-full items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-[16px] font-semibold text-white">
        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{icon}</span>
        {label}
      </button>
    </PhoneFooter>
  );
}
