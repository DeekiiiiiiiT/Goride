/**
 * A7 — Saved, ported from docs/stitch/dominion-add-parts-self-serve/saved_confirmation_next_steps/code.html.
 * Dropped (audit A7): "Committed", batch codes, "Fast track", "30 days", checksum, session audit trail.
 */
import { PartsButton } from "../../PartsButton";
import { MaterialIcon } from "../../import/MaterialIcon";
import type { CatalogPageDraft, PartTypeRow } from "../addPartsTypes";
import { savedPartName } from "../addPartsShared";
import { D_CARD, D_MONO, D_MUTED, D_TXT, DPill } from "./dominionKit";

export function CatalogSaved({
  saveResult,
  draft,
  types = [],
  onAddMoreFromPage,
  onSameCarsNewPage,
  onFindParts,
  onHome,
  onUndo,
}: {
  saveResult: Record<string, unknown>;
  draft: CatalogPageDraft;
  types?: PartTypeRow[];
  onAddMoreFromPage: () => void;
  onSameCarsNewPage: () => void;
  onFindParts: () => void;
  onHome: () => void;
  onUndo: () => void;
}) {
  const rows = draft.partRows.filter((r) => r.partNumber.trim());
  const partCount = Number(saveResult.partCount ?? rows.length ?? 0);
  const carCount = Number(saveResult.carCount ?? draft.vehicleListings.length ?? 0);
  // F-07: the names the database actually wrote, in input order.
  const savedNames = Array.isArray(saveResult.savedNames)
    ? (saveResult.savedNames as unknown[]).map((n) => String(n ?? ""))
    : [];
  const carsLine = draft.vehicleListings
    .map((v) => `${v.model ?? v.label ?? "Car"}${v.diffLabel ? ` ${v.diffLabel.split(" · ")[0]}` : ""}`)
    .join(" + ");

  function savedName(r: CatalogPageDraft["partRows"][number], index: number): string {
    const fromServer = savedNames[index];
    if (fromServer && fromServer.trim()) return fromServer;
    const t = r.partType ?? types.find((x) => x.id === r.partTypeId);
    return t ? savedPartName(t, r) : "Part";
  }

  const nextCard = (opts: { icon: string; title: string; body: string; onClick: () => void; primary?: boolean }) => (
    <button
      type="button"
      onClick={opts.onClick}
      className={`group flex w-full items-center gap-4 rounded-xl border p-5 text-left transition-all ${
        opts.primary
          ? "border-[var(--pdb-primary)] bg-[var(--pdb-primary)] text-white hover:bg-[#0147bd]"
          : "border-[var(--pdb-border)] bg-[var(--pdb-raised)] hover:border-[var(--pdb-primary)]  "
      }`}
    >
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${opts.primary ? "bg-white/15" : "bg-[var(--pdb-solid)] "}`}>
        <MaterialIcon name={opts.icon} className={`text-[22px] ${opts.primary ? "text-white" : "text-[var(--pdb-text)] "}`} />
      </span>
      <span className="flex-1">
        <span className={`block text-[18px] font-semibold ${opts.primary ? "text-white" : D_TXT}`}>{opts.title}</span>
        <span className={`block text-[14px] ${opts.primary ? "text-white/85" : D_MUTED}`}>{opts.body}</span>
      </span>
      <MaterialIcon name="arrow_forward" className={`text-[22px] ${opts.primary ? "text-white" : "text-[var(--pdb-muted)]"}`} />
    </button>
  );

  return (
    <div className="mx-auto w-full max-w-[900px] py-6">
      <div className={`${D_CARD} flex flex-col gap-8 p-6 sm:p-10`}>
        <div className="flex items-start gap-5">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] ">
            <MaterialIcon name="check" className="text-[36px] text-[var(--pdb-ok)] " />
          </span>
          <div>
            <h2 className={`text-[28px] font-semibold tracking-tight ${D_TXT}`}>
              {partCount} part{partCount === 1 ? "" : "s"} saved to {carCount} car{carCount === 1 ? "" : "s"}
            </h2>
            <p className={`mt-1 text-[16px] ${D_MUTED}`}>Every part and car is in. You can undo the whole save from Recently added.</p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className={`text-[14px] font-semibold ${D_MUTED}`}>Saved</p>
          <div className="flex flex-col gap-2 rounded-xl bg-[var(--pdb-raised)] p-2 ">
            {rows.map((r, index) => (
              <div key={r.clientId} className="flex flex-wrap items-center gap-3 rounded-lg bg-[var(--pdb-solid)] px-4 py-3 ">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] ">
                  <MaterialIcon name="check" className="text-[18px] text-[var(--pdb-ok)] " />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[16px] font-semibold ${D_TXT}`}>{savedName(r, index)}</p>
                  <p className={`text-[14px] ${D_MONO} ${D_MUTED}`}>{r.partNumber}</p>
                </div>
                {carsLine ? <DPill tone="blue">{r.existingPartId ? "Cars added: " : ""}{carsLine}</DPill> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <p className={`text-[14px] font-semibold ${D_MUTED}`}>What next?</p>
          {nextCard({
            icon: "playlist_add",
            title: "Add more from this page",
            body: "Keeps the page and the cars, clears the part rows.",
            onClick: onAddMoreFromPage,
            primary: true,
          })}
          {nextCard({
            icon: "restart_alt",
            title: "Same cars, new page",
            body: "Keeps the cars and asks for a new catalogue page.",
            onClick: onSameCarsNewPage,
          })}
          {nextCard({
            icon: "manage_search",
            title: "See them in Find parts",
            body: "Open the parts you just saved.",
            onClick: onFindParts,
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--pdb-raised)] px-5 py-4 ">
          <span className={`flex items-center gap-2 text-[15px] ${D_MUTED}`}>
            <MaterialIcon name="history" className="text-[20px]" /> Changed your mind? Undo from Recently added.
          </span>
          <div className="flex flex-wrap gap-2">
            <PartsButton variant="secondary" onClick={onHome}>Back to Add parts</PartsButton>
            <PartsButton variant="danger" onClick={onUndo}>
              <MaterialIcon name="undo" className="text-[18px]" /> Undo save
            </PartsButton>
          </div>
        </div>
      </div>
    </div>
  );
}
