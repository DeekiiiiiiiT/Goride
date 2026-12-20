// Pending catalog frame (Stitch: docs/stitch/pending-catalog-dominion-web-prompt.txt screens 1–2, phone file screen 40).
// Same Dominion Aurora look as the Parts database frame (parts-database/PartsFrame.tsx). The real Dominion sidebar and
// top bar are unchanged; no invented status badges.
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "../../../auth/AuthContext";
import { researchApi } from "../../../../services/researchEngineService";
import { Btn, Crumbs, IconBtn, InfoTip, PIcon, Sheet } from "../../parts-database/kit/pdbKit";
import { ResearchNoticeBanners } from "../../research-engine/ResearchNoticeBanners";
import "../../parts-database/kit/pdb.css";

export type PendingCatalogTabId = "vehicles" | "parts" | "conflicts" | "settings";

export function PendingCatalogShell({
  catalogTab,
  onTabChange,
  vehiclesCount,
  partsCount,
  conflictsCount,
  conflictsHeaderActions,
  engineOff,
  onAfterRerun,
  onOpenSettings,
  onOpenTrustedSources,
  onVehicles,
  children,
}: {
  catalogTab: PendingCatalogTabId;
  onTabChange: (tab: PendingCatalogTabId) => void;
  vehiclesCount: number;
  partsCount: number;
  conflictsCount: number;
  /** @deprecated kept for callers; the header shows no sync clock. */
  syncSeconds?: number;
  conflictsHeaderActions?: ReactNode;
  /** PC-9: the research engine is switched off (Settings → Engine). */
  engineOff?: boolean;
  onRefreshVehicles?: () => void;
  vehiclesRefreshing?: boolean;
  onAfterRerun?: () => void;
  onOpenSettings?: () => void;
  onOpenTrustedSources?: () => void;
  onVehicles?: () => void;
  children: ReactNode;
}) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const openSettings = onOpenSettings ?? (() => onTabChange("settings"));

  async function exportCsv() {
    setBusy(true);
    try {
      await researchApi.exportCsv(token);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't export");
    } finally {
      setBusy(false);
      setMenuOpen(false);
    }
  }

  async function rerun() {
    setBusy(true);
    try {
      const r = await researchApi.reprocessQueued(token);
      toast.success(`${r.requeued} waiting ${r.requeued === 1 ? "job" : "jobs"} sent again`);
      onAfterRerun?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't re-run");
    } finally {
      setBusy(false);
      setMenuOpen(false);
    }
  }

  const tabs: Array<{ id: PendingCatalogTabId; label: string; count: number | null; red?: boolean }> = [
    { id: "parts", label: "Parts", count: partsCount },
    { id: "vehicles", label: "Vehicles", count: vehiclesCount },
    { id: "conflicts", label: "Matches to check", count: conflictsCount, red: true },
    { id: "settings", label: "Settings", count: null },
  ];
  const queueButtons = catalogTab !== "conflicts";

  return (
    <div className="pdb relative w-full overflow-clip" style={{ background: "var(--pdb-hero)" }} data-testid="pending-catalog-frame">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-b)" }} />
      <div className="pointer-events-none absolute bottom-0 left-1/3 h-[360px] w-[360px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-c)" }} />
      <div className="relative mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 pb-28 pt-6 md:px-8 md:pb-12 md:pt-8">
        <header className="flex flex-col gap-4">
          <Crumbs parts={[{ label: "Vehicles", onClick: onVehicles }, { label: "Pending catalog" }]} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="pdb-head text-[28px] font-extrabold leading-tight tracking-tight md:text-[40px]">Pending catalog</h1>
              <span className="hidden md:inline-flex">
                <InfoTip text="What Roam is researching on trusted catalogue sites, and what needs you before it goes into the Parts database." />
              </span>
            </div>
            {queueButtons ? (
              <>
                <div className="hidden items-center gap-3 md:flex">
                  <Btn icon="sync" disabled={busy} onClick={() => void rerun()} data-testid="rerun-waiting" title="Sends up to 50 waiting jobs again">
                    Re-run waiting jobs
                  </Btn>
                  <Btn icon="download" disabled={busy} onClick={() => void exportCsv()} data-testid="export-csv">
                    Export CSV
                  </Btn>
                </div>
                <span className="md:hidden" data-testid="pending-more">
                  <IconBtn icon="more_horiz" label="More" onClick={() => setMenuOpen(true)} />
                </span>
              </>
            ) : conflictsHeaderActions ? (
              <div className="flex flex-wrap items-center gap-3">{conflictsHeaderActions}</div>
            ) : null}
          </div>
          <nav aria-label="Pending catalog sections" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
            <div className="pdb-glass inline-flex items-center gap-1.5 rounded-full p-1.5" role="tablist">
              {tabs.map((t) => {
                const on = catalogTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    data-testid={`pending-tab-${t.id}`}
                    onClick={() => onTabChange(t.id)}
                    className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full px-5 text-[13px] font-semibold transition ${
                      on
                        ? "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
                        : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-text)]"
                    }`}
                  >
                    {t.label}
                    {t.count != null ? (
                      <span
                        className={`pdb-num rounded-full px-2 py-0.5 text-[12px] ${
                          on
                            ? "bg-[#ffffff]/25 text-[#ffffff]"
                            : t.red && t.count > 0
                              ? "bg-[#f97316] text-[#ffffff]"
                              : "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]"
                        }`}
                      >
                        {t.count.toLocaleString("en-GB")}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {engineOff && (catalogTab === "parts" || catalogTab === "vehicles") ? (
          <div className="pdb-glass flex flex-col gap-3 rounded-[16px] p-4 md:flex-row md:items-center" data-testid="engine-off-banner">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]">
              <PIcon name="power_settings_new" className="text-[20px]" />
            </span>
            <p className="min-w-0 flex-1 text-[14px] text-[var(--pdb-text)]">Research engine is off. Nothing new is researched until you turn it on.</p>
            <Btn kind="primary" onClick={openSettings} className="w-full md:w-auto">
              Open settings
            </Btn>
          </div>
        ) : null}

        <ResearchNoticeBanners onOpenSettings={openSettings} onOpenTrustedSources={onOpenTrustedSources} />

        {children}
      </div>

      {menuOpen ? (
        <Sheet label="More" onClose={() => setMenuOpen(false)} testId="pending-more-sheet" footer={<Btn onClick={() => setMenuOpen(false)}>Close</Btn>}>
          <div className="flex flex-col gap-2">
            <MenuRow icon="sync" title="Re-run waiting jobs" line="Sends up to 50 again" disabled={busy} onClick={() => void rerun()} />
            <MenuRow icon="download" title="Export CSV" disabled={busy} onClick={() => void exportCsv()} />
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}

function MenuRow({ icon, title, line, onClick, disabled }: { icon: string; title: string; line?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-[56px] w-full items-center gap-3 rounded-[16px] bg-[var(--pdb-solid)] px-4 py-2 text-left transition hover:bg-[var(--pdb-raised)] disabled:text-[var(--pdb-disabled)]"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
        <PIcon name={icon} className="text-[20px]" />
      </span>
      <span className="flex flex-col">
        <span className="text-[15px] font-semibold text-[var(--pdb-text)]">{title}</span>
        {line ? <span className="text-[13px] text-[var(--pdb-muted)]">{line}</span> : null}
      </span>
    </button>
  );
}
