// Stitch: parts database showroom, desktop screens 1–2 frame; phone frame (top bar ☰ lives in AdminLayout).
import type { ReactNode } from "react";
import { CATALOG_SECTION_TABS, type CatalogSectionTab } from "./partsCatalogUrl";
import { Crumbs, PIcon } from "./kit/pdbKit";

/** The Parts database frame: where-you-are pills, title, one "need checking" button, five section tabs. */
export function PartsFrame({
  activeTab,
  needChecking,
  onTab,
  onNeedChecking,
  onVehicles,
  phoneBar = false,
  children,
}: {
  activeTab: CatalogSectionTab | null;
  needChecking: number | null;
  onTab: (tab: CatalogSectionTab) => void;
  onNeedChecking: () => void;
  onVehicles: () => void;
  /** Phone: the screen has its own top bar, so the frame's title and tabs step aside. */
  phoneBar?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="pdb relative w-full overflow-clip" style={{ background: "var(--pdb-hero)" }} data-testid="parts-db-frame">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-b)" }} />
      <div className="pointer-events-none absolute bottom-0 left-1/3 h-[360px] w-[360px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-c)" }} />
      <div className="relative flex flex-col gap-6 px-4 pb-12 pt-6 md:px-8 md:pt-8">
        <header className={`flex-col gap-4 ${phoneBar ? "hidden md:flex" : "flex"}`}>
          <Crumbs parts={[{ label: "Vehicles", onClick: onVehicles }, { label: "Parts database" }]} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="pdb-head text-[28px] font-extrabold leading-tight tracking-tight md:text-[40px]">Parts database</h1>
            {needChecking != null && needChecking > 0 ? (
              <button
                type="button"
                data-testid="parts-need-checking"
                onClick={onNeedChecking}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#fcd34d] bg-[var(--pdb-warn-bg)] px-4 text-[13px] font-semibold text-[var(--pdb-warn)] transition hover:brightness-95"
              >
                <span className="h-2 w-2 rounded-full bg-[#f59e0b]" />
                {needChecking.toLocaleString()} need checking
              </button>
            ) : null}
          </div>
          <nav aria-label="Parts database sections" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
            <div className="pdb-glass inline-flex items-center gap-1.5 rounded-full p-1.5">
              {CATALOG_SECTION_TABS.map((name) => {
                const on = name === activeTab;
                return (
                  <button
                    key={name}
                    type="button"
                    aria-current={on ? "page" : undefined}
                    data-testid={`parts-tab-${name.toLowerCase().replace(/\s+/g, "-")}`}
                    onClick={() => onTab(name)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full px-5 text-[13px] font-semibold transition ${
                      on
                        ? "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
                        : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-text)]"
                    }`}
                  >
                    {name === "Trusted sources" ? <PIcon name="shield" className="text-[16px]" /> : null}
                    {name}
                  </button>
                );
              })}
            </div>
          </nav>
        </header>
        <div className={`h-px bg-[var(--pdb-border)] ${phoneBar ? "hidden md:block" : ""}`} />
        {children}
      </div>
    </div>
  );
}
