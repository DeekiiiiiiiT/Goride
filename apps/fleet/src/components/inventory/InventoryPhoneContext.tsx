import { createContext, useContext, type ReactNode } from 'react';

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

/** Phone header of a section: "Back to Inventory", big title, plain line, optional button on the right. */
export function InventoryPhoneSectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  const { backToHome } = useInventoryPhone();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={backToHome}
          className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
          Back to Inventory
        </button>
        {action ?? null}
      </div>
      <div>
        <h1 className="font-headline-xl text-headline-xl text-on-surface">{title}</h1>
        {subtitle ? <p className="text-[15px] leading-[22px] text-on-surface-variant mt-1">{subtitle}</p> : null}
      </div>
    </div>
  );
}
