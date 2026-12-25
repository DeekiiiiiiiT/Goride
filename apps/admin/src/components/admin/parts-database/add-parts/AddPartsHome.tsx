// Stitch: Add parts screen A1 (desktop + phone). Plan §5.3 A1.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { writeCatalogSearch } from "../partsCatalogUrl";
import { Btn, Card, Chip, ConfirmDanger, CouldNotLoad, Empty, GroupTitle, LoadingTiles, PIcon } from "../kit/pdbKit";
import { fetchRecentSelfServeParts, fetchShopPartRequests, fetchSwapGroups, undoSelfServePart } from "./addPartsApi";

function when(iso: unknown): string {
  if (!iso) return "";
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

type Choice = { icon: string; title: string; text: string; action: string; onClick: () => void; recommended?: boolean; testId: string };

export function AddPartsHome({
  onCatalog,
  onExtend,
  onFluid,
  onJustOne,
  onBulk,
  onPartTypes,
  onShopRequests,
  onSwaps,
  owner,
}: {
  onCatalog: () => void;
  onExtend: () => void;
  onFluid: () => void;
  onJustOne: () => void;
  onBulk: () => void;
  onPartTypes: () => void;
  onShopRequests: () => void;
  onSwaps: () => void;
  owner: boolean;
}) {
  const qc = useQueryClient();
  const recent = useQuery({ queryKey: ["self-serve-recent"], queryFn: fetchRecentSelfServeParts });
  const asked = useQuery({ queryKey: ["shop-part-requests", "waiting"], queryFn: () => fetchShopPartRequests("waiting") }).data?.totals?.waiting ?? 0;
  const swapTotals = useQuery({ queryKey: ["swap-groups", "check"], queryFn: () => fetchSwapGroups("check") }).data?.totals;
  const swaps = swapTotals ? swapTotals.check + swapTotals.changed : 0;
  const items = (recent.data?.items ?? []).slice(0, 5);
  const [undoTarget, setUndoTarget] = useState<Record<string, unknown> | null>(null);
  const [undoing, setUndoing] = useState(false);

  const choices: Choice[] = [
    { icon: "menu_book", title: "Parts from a catalogue page", text: "Several parts from one page, for the same cars. One save.", action: "Start", onClick: onCatalog, recommended: true, testId: "ap-choice-catalog" },
    { icon: "directions_car", title: "Add cars to a part on file", text: "Type its number, then tick the new cars.", action: "Find the part", onClick: onExtend, testId: "ap-choice-extend" },
    { icon: "water_drop", title: "A fluid, oil or size part", text: "Oil, brake fluid, wipers, bulbs, batteries, and which cars use them.", action: "Start", onClick: onFluid, testId: "ap-choice-fluid" },
    { icon: "upload_file", title: "Bulk upload", text: "A spreadsheet of many parts for one area.", action: "Upload a file", onClick: onBulk, testId: "ap-choice-bulk" },
  ];

  function openSave(r: Record<string, unknown>) {
    const number = String(r.partNumber ?? "").trim();
    writeCatalogSearch({ tab: "All parts", fp: null, q: number || null, make: null, model: null, car: null, part: null }, "push");
    window.dispatchEvent(new PopStateEvent("popstate"));
  }

  async function undo() {
    const id = String(undoTarget?.batchId ?? "");
    if (!id) return;
    setUndoing(true);
    try {
      await undoSelfServePart(id);
      toast.success("Save undone");
      setUndoTarget(null);
      void qc.invalidateQueries({ queryKey: ["self-serve-recent"] });
      void qc.invalidateQueries({ queryKey: ["parts-overview"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't undo. Nothing was changed.");
    } finally {
      setUndoing(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-8" data-testid="add-parts-home">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="pdb-head text-[28px] font-bold tracking-tight md:text-[32px]">What are you adding?</h2>
          <p className="mt-1 text-[15px] text-[var(--pdb-muted)]">Pick how you found the part.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Btn icon="storefront" onClick={onShopRequests} data-testid="ap-shop-requests">Parts shops asked for{asked ? <Chip tone="violet">{asked}</Chip> : null}</Btn>
          <Btn icon="swap_horiz" onClick={onSwaps} data-testid="ap-swaps">Swaps to check{swaps ? <Chip tone="violet">{swaps}</Chip> : null}</Btn>
          <Btn icon="edit_note" onClick={onJustOne} data-testid="ap-just-one">Just one part</Btn>
          {owner ? <Btn icon="category" onClick={onPartTypes} data-testid="ap-part-types">Part types</Btn> : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {choices.map((c) => (
          <Card key={c.title} testId={c.testId} className={`relative flex flex-col gap-4 p-6 ${c.recommended ? "ring-2 ring-[var(--pdb-primary)]" : ""}`}>
            {c.recommended ? <div className="absolute -top-3 left-6"><Chip tone="violet" icon="star">Recommended</Chip></div> : null}
            <span className={`flex h-14 w-14 items-center justify-center rounded-[18px] ${c.recommended ? "bg-gradient-to-br from-[#6d4aff] to-[#8127cf] text-white" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"}`}>
              <PIcon name={c.icon} className="text-[28px]" />
            </span>
            <div className="flex-1">
              <h3 className="pdb-head text-[19px] font-bold leading-snug">{c.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--pdb-muted)]">{c.text}</p>
            </div>
            <Btn kind={c.recommended ? "primary" : "secondary"} className="w-full" onClick={c.onClick}>{c.action}</Btn>
          </Card>
        ))}
      </div>

      <Card className="flex flex-col gap-4 p-6" testId="ap-recent">
        <GroupTitle>Recently added</GroupTitle>
        <p className="-mt-2 text-[14px] text-[var(--pdb-muted)]">The last 5 saves. Undo removes the whole save.</p>
        {recent.isLoading ? <LoadingTiles count={3} /> : null}
        {recent.isError ? <CouldNotLoad onRetry={() => { void recent.refetch(); }} /> : null}
        {!recent.isLoading && !recent.isError && items.length === 0 ? <Empty title="Nothing saved yet." /> : null}
        {items.length ? (
          <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
            {items.map((row) => {
              const r = row as Record<string, unknown>;
              const summary = String(r.summaryLine ?? r.plainWordsSentence ?? `${r.brand ?? ""} ${r.partNumber ?? "Part"}`).trim();
              const car = String(r.vehicleHint ?? "").trim();
              const by = String(r.promotedByName ?? r.savedBy ?? "").trim();
              return (
                <li key={String(r.batchId)} className="flex flex-col gap-3 py-4 md:flex-row md:items-center">
                  <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[var(--pdb-tint)] text-[var(--pdb-accent)] md:flex">
                    <PIcon name="inventory_2" className="text-[22px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold">{summary}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[var(--pdb-muted)]">
                      {car ? <Chip tone="violet">{car}</Chip> : null}
                      <span>{when(r.promotedAt)}</span>
                      {by ? <span>· {by}</span> : null}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Btn icon="visibility" onClick={() => openSave(r)}>Open</Btn>
                    {r.undoEligible ? <Btn kind="danger" icon="undo" onClick={() => setUndoTarget(r)}>Undo</Btn> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Card>

      {undoTarget ? (
        <ConfirmDanger
          title="Undo this save?"
          body="The parts and car matches from this save will be removed."
          confirmLabel="Undo save"
          keepLabel="Keep it"
          busy={undoing}
          onConfirm={() => { void undo(); }}
          onClose={() => { if (!undoing) setUndoTarget(null); }}
        />
      ) : null}
    </div>
  );
}
