// Prices (plan §5.5). Look: the owner's Stitch "Fuel control room", desktop screens 18–24, phone the same set.
// Tabs: To review · Waiting on station · Published · Reporters · Settings (owner). No main button; ⋯ has Export CSV and Recalculate all.
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { X } from "lucide-react";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { FuelBoard, FuelPage, Meter, MoreMenu, OfflineBar, SheetLayer, Toast, gradeColour, useOnline } from "../fuel-kit/FuelKit";
import { PRICE_TABS, exportPublished, jmd, priceKeys, recalculateAll, useBoard, type PricesTab } from "./pricesApi";
import { PricesReview } from "./PricesReview";
import { PricesWaiting } from "./PricesWaiting";
import { PricesPublished } from "./PricesPublished";
import { PricesReporters } from "./PricesReporters";
import { PricesSettings } from "./PricesSettings";
import "./prices.css";

/** Every address-bar key a tab may own. Switching tabs clears them so each tab starts clean. */
const TAB_PARAMS = ["source", "reason", "grade", "parish", "q", "p", "report", "conf", "outdated"];
const BOARD_GRADES = ["e10_87", "e10_90", "diesel", "ulsd"] as const;
const BOARD_WORD: Record<string, string> = { e10_87: "Gasolene 87", e10_90: "Gasolene 90", diesel: "Auto diesel", ulsd: "ULSD" };

function readTab(canOwner: boolean): PricesTab {
  const t = new URLSearchParams(window.location.search).get("tab");
  const found = PRICE_TABS.find((x) => x.id === t);
  if (!found || (found.owner && !canOwner)) return "review";
  return found.id;
}

/** Opens another page with its address filled in, so Back returns here. */
function openPage(page: string, params: Record<string, string>, onNavigate?: (page: string) => void) {
  const url = new URL(window.location.href);
  const next = new URLSearchParams({ page });
  for (const [k, v] of Object.entries(params)) if (v) next.set(k, v);
  window.history.pushState({ page }, "", `${url.pathname}?${next.toString()}`);
  onNavigate?.(page);
}

export function PricesPage({ role, onNavigate }: { role: string | null | undefined; onNavigate?: (page: string) => void }) {
  const canCheck = dominionCan(role, "fuel.check");
  const canOwner = dominionCan(role, "fuel.settings");
  const [tab, setTab] = useState<PricesTab>(() => readTab(canOwner));
  const [toast, setToast] = useState<string | null>(null);
  const [recalc, setRecalc] = useState<"ask" | "busy" | null>(null);
  const [recalcError, setRecalcError] = useState<string | null>(null);
  const online = useOnline();
  const client = useQueryClient();
  const board = useBoard();
  const b = board.data;
  const tabs = useMemo(() => PRICE_TABS.filter((t) => !t.owner || canOwner), [canOwner]);

  function pickTab(next: PricesTab) {
    if (next === tab) return;
    const url = new URL(window.location.href);
    for (const k of TAB_PARAMS) url.searchParams.delete(k);
    if (next === "review") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", `${url.pathname}?${url.searchParams.toString()}`);
    setTab(next);
  }

  const openStation = (placeId: string) => openPage("fuel-stations", { station: placeId }, onNavigate);
  const openCheck = (checkId: string | null, placeId: string | null) =>
    checkId ? openPage("fuel-station-checks", { check: checkId }, onNavigate) : placeId ? openStation(placeId) : undefined;

  async function runRecalc() {
    setRecalc("busy");
    setRecalcError(null);
    try {
      const r = await recalculateAll();
      setRecalc(null);
      setToast(r.republished === 1 ? "1 price worked out again." : `${r.republished} prices worked out again.`);
      void client.invalidateQueries({ queryKey: priceKeys.all });
      void client.invalidateQueries({ queryKey: ["fuel-overview"] });
    } catch (e) {
      setRecalc("ask");
      setRecalcError(e instanceof Error ? e.message : "Couldn't recalculate. Nothing was changed.");
    }
  }

  const count = (id: PricesTab) => (id === "review" ? b?.counts?.review : id === "waiting" ? b?.counts?.waiting : undefined);

  return (
    <FuelPage wide>
      {!online ? <OfflineBar updatedAt={board.dataUpdatedAt} onRetry={() => void client.invalidateQueries({ queryKey: priceKeys.all })} /> : null}
      <FuelBoard
        crumbs={[{ label: "Fuel", page: "fuel-home" }, { label: "Prices" }]}
        title="Prices"
        tip="The average live price per grade across every station with a published price."
        onNavigate={onNavigate}
        actions={
          <MoreMenu
            onBoard
            items={[
              {
                label: "Export CSV",
                onPick: () =>
                  void exportPublished({ grade: "", confidence: "", outdated: true, q: "", page: 1 }).catch((e: unknown) =>
                    setToast(e instanceof Error ? e.message : "Couldn't export."),
                  ),
              },
              { label: "Recalculate all", onPick: () => setRecalc("ask"), hidden: !canOwner },
            ]}
          />
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4" aria-label="Average live price per grade">
          {BOARD_GRADES.map((g, i) => {
            const v = b?.avg_live?.[g];
            return (
              <div key={g} className="fd-tile pr-gradetile">
                <Meter label={BOARD_WORD[g]} value={board.isError && !b ? "—" : b ? jmd(v ?? null) : "…"} fill={1} colour={gradeColour(g)} />
                {i === 0 && v != null ? <span className="pr-avg">avg live</span> : null}
              </div>
            );
          })}
        </div>
      </FuelBoard>
      <FuelTabs current="fuel-price-engine" onNavigate={onNavigate} counts={{ "fuel-price-engine": b?.counts?.review }} />

      <div className="fd-subtabs pr-subtabs" role="tablist" aria-label="Prices views">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="fd-subtab" onClick={() => pickTab(t.id)}>
            {t.label} {count(t.id) ? <span className="fd-subtab-n">{count(t.id)}</span> : null}
          </button>
        ))}
      </div>

      {tab === "review" ? <PricesReview canCheck={canCheck} onToast={setToast} onOpenStation={openStation} /> : null}
      {tab === "waiting" ? <PricesWaiting onOpenCheck={openCheck} /> : null}
      {tab === "published" ? <PricesPublished onOpenStation={openStation} onToast={setToast} /> : null}
      {tab === "reporters" ? <PricesReporters canOwner={canOwner} onToast={setToast} /> : null}
      {tab === "settings" && canOwner ? <PricesSettings canOwner={canOwner} benchmark87={b?.benchmark?.e10_87 ?? null} onToast={setToast} /> : null}

      <SheetLayer>
        {recalc ? (
          <>
            <div className="fd-overlay" onClick={recalc === "busy" ? undefined : () => setRecalc(null)} aria-hidden />
            <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-labelledby="pr-recalc-title">
              <div className="fd-grabber" aria-hidden />
              <header className="fd-sheet-head">
                <h2 id="pr-recalc-title" className="flex-1 text-2xl font-extrabold fd-heading">
                  Recalculate all?
                </h2>
                <button type="button" className="fd-icon-btn" aria-label="Close" onClick={() => setRecalc(null)} disabled={recalc === "busy"}>
                  <X size={20} />
                </button>
              </header>
              <div className="fd-sheet-body space-y-3">
                <p>Every station's price is worked out again from its recent reports, with today's settings.</p>
                {recalcError ? (
                  <p role="alert" className="fd-note" data-tone="danger">
                    {recalcError}
                  </p>
                ) : null}
              </div>
              <footer className="fd-sheet-foot">
                <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setRecalc(null)} disabled={recalc === "busy"}>
                  Cancel
                </button>
                <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => void runRecalc()} disabled={recalc === "busy"}>
                  {recalc === "busy" ? "Working…" : "Recalculate all"}
                </button>
              </footer>
            </section>
          </>
        ) : null}
        <Toast text={toast} onDone={() => setToast(null)} />
      </SheetLayer>
    </FuelPage>
  );
}
