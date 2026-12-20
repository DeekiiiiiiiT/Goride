// Pending catalog → Matches to check (Stitch screens 29–31; phone 29–31 + 39 match review sheet).
// Same data and actions as before: Keep / Remove / merge with a note, Decide all open, status and type filters.
// PC-6: no made-up numbers; the drawing card shows only when the match carries a real drawing.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  conflictDetailSummary,
  conflictTypeLabel,
} from "@roam/types/partMatchConflictCopy";
import {
  buildConflictBatchResolveItems,
  firstOpenConflictType,
} from "@roam/types/conflictBatchResolve";
import { conflictGeometryVerification, conflictResolvedFooter } from "@roam/types/conflictDrawerExtras";
import { useAuth } from "../../../auth/AuthContext";
import {
  fetchAutoMatchConflicts,
  fetchConflictHeatmap,
  fetchPartMatchSchedule,
  resolveAutoMatchConflict,
  resolveAutoMatchConflictsBatch,
  unmergeSamePartConflict,
  type MatchConflictRow,
} from "../../../../services/partsAutoMatchApi";
import { Btn, Chip, CouldNotLoad, Empty, NoMatch, PIcon, SearchBox, Sheet } from "../../parts-database/kit/pdbKit";
import { ConflictReviewDrawer } from "./ConflictReviewDrawer";
import { BatchResolveRulesModal } from "./BatchResolveRulesModal";

const TYPE_CHIPS: Array<{ id: string; label: string }> = [
  { id: "oe_ambiguous", label: "Same number, two parts" },
  { id: "part_type_mismatch", label: "Wrong part type" },
  { id: "position_side_mismatch", label: "Position or side differs" },
  { id: "index_wear_sensor", label: "Wear sensor differs" },
  { id: "index_merge_proposed", label: "Group merge suggested" },
  { id: "system_link", label: "Whole-system link" },
];

const STATUS_SEGMENTS = [
  { id: "open", label: "Open" },
  { id: "kept", label: "Kept" },
  { id: "removed", label: "Removed" },
  { id: "superseded", label: "No longer applies" },
];

function minutesUntil(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.round(ms / 60000));
}

function formatFoundShort(row: MatchConflictRow): string {
  const iso = String(row.found_at || (row as { computed_at?: string }).computed_at || "");
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function partGroupCell(row: MatchConflictRow): string {
  const gc = String(row.group_code || "");
  const pn = String(row.part_name || "");
  if (gc && pn) return `${gc} · ${pn}`;
  return gc || pn || "";
}

function statusChip(status: string) {
  if (status === "open") return <Chip tone="warn">Open</Chip>;
  if (status === "kept") return <Chip tone="ok">Kept</Chip>;
  if (status === "removed") return <Chip tone="slate">Removed</Chip>;
  if (status === "superseded") return <Chip tone="slate">No longer applies</Chip>;
  return <Chip tone="plain">{status}</Chip>;
}

function DrawingThumb({ imageUrl, title }: { imageUrl?: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  const src = String(imageUrl || "").trim();
  if (!src || failed) {
    return (
      <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-[16px] bg-[var(--pdb-raised)] px-1 text-center">
        <PIcon name="image_not_supported" className="text-[28px] text-[var(--pdb-muted)]" />
        <span className="text-[11px] leading-tight text-[var(--pdb-muted)]">No drawing on file</span>
      </div>
    );
  }
  return <img src={src} alt={title} className="h-24 w-24 shrink-0 rounded-[16px] bg-[var(--pdb-raised)] object-cover" onError={() => setFailed(true)} />;
}

export function AutoMatchConflictsTab({
  onHeaderActions,
}: {
  onHeaderActions?: (node: ReactNode) => void;
}) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const owner = String(session?.user?.app_metadata?.role || "") === "platform_owner";
  const client = useQueryClient();
  const [type, setType] = useState("");
  const [typeInitialized, setTypeInitialized] = useState(false);
  const [status, setStatus] = useState("open");
  const [search, setSearch] = useState("");
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const vehicleFilter = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("vehicle") || "" : "";

  const schedule = useQuery({ queryKey: ["part-match-schedule"], queryFn: () => fetchPartMatchSchedule(token), enabled: Boolean(token) });
  const heatmap = useQuery({ queryKey: ["conflict-heatmap"], queryFn: () => fetchConflictHeatmap(token), enabled: Boolean(token) });
  const list = useQuery({
    queryKey: ["auto-match-conflicts", type, status, search, vehicleFilter],
    queryFn: () => fetchAutoMatchConflicts(token, {
      type: type || undefined,
      status,
      q: search,
      vehicleId: vehicleFilter || undefined,
    }),
    enabled: Boolean(token),
  });

  const rows = list.data?.rows ?? [];
  const totalsByType = list.data?.totalsByType ?? {};
  const totalsByStatus = list.data?.totalsByStatus ?? {};
  const openByType = heatmap.data?.byType ?? totalsByType;
  const drawer = rows.find((r: MatchConflictRow) => String(r.id) === drawerId)
    ?? rows.find((r: MatchConflictRow) => String(r.status) === "open");

  useEffect(() => {
    if (typeInitialized || !heatmap.data) return;
    const first = firstOpenConflictType(openByType, TYPE_CHIPS.map((c) => c.id));
    if (first) setType(first);
    setTypeInitialized(true);
  }, [heatmap.data, openByType, typeInitialized]);

  useEffect(() => {
    if (!drawerId && drawer?.id) setDrawerId(String(drawer.id));
  }, [drawer?.id, drawerId]);

  const nextRun = minutesUntil(schedule.data?.nextRun);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!onHeaderActions) return;
    onHeaderActions(
      <>
        {nextRun != null ? (
          <span className="pdb-glass inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-[var(--pdb-text)]" data-testid="next-match-run">
            <PIcon name="schedule" className="text-[18px] text-[var(--pdb-accent)]" />
            Next match run in {nextRun} min
          </span>
        ) : null}
        <span className="hidden md:inline-flex">
          <Btn kind="primary" icon="rule" disabled={!type} onClick={() => setBatchOpen(true)} data-testid="decide-all-open-button">
            Decide all open
          </Btn>
        </span>
        <span className="md:hidden">
          <Btn icon="more_horiz" aria-label="More" onClick={() => setMoreOpen(true)}>
            More
          </Btn>
        </span>
      </>,
    );
    return () => { onHeaderActions(null); };
  }, [onHeaderActions, nextRun, type]);

  async function resolve(action: "keep" | "remove" | "merge", id = drawerId) {
    if (!id || !note.trim()) {
      toast.message("Add a note first.");
      return;
    }
    setBusy(true);
    try {
      await resolveAutoMatchConflict(token, id, action, note.trim());
      toast.success(action === "keep" ? "Kept" : action === "merge" ? "Merged as same part" : "Removed");
      setNote("");
      setSheetOpen(false);
      await client.invalidateQueries({ queryKey: ["auto-match-conflicts"] });
      await client.invalidateQueries({ queryKey: ["conflict-heatmap"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not resolve");
    } finally {
      setBusy(false);
    }
  }

  async function unmergeSamePart(id = drawerId) {
    if (!id) return;
    setBusy(true);
    try {
      await unmergeSamePartConflict(token, id);
      toast.success("Merge undone");
      setNote("");
      setSheetOpen(false);
      await client.invalidateQueries({ queryKey: ["auto-match-conflicts"] });
      await client.invalidateQueries({ queryKey: ["conflict-heatmap"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not undo merge");
    } finally {
      setBusy(false);
    }
  }

  async function resolveBatch(action: "keep" | "remove", batchNote: string) {
    if (!type) return;
    const built = buildConflictBatchResolveItems(rows, type, action, batchNote);
    if (!built.ok) {
      toast.message(built.error);
      return;
    }
    setBusy(true);
    try {
      await resolveAutoMatchConflictsBatch(token, built.items);
      toast.success(`${action === "keep" ? "Kept" : "Removed"} ${built.items.length} matches`);
      setBatchOpen(false);
      setNote("");
      await client.invalidateQueries({ queryKey: ["auto-match-conflicts"] });
      await client.invalidateQueries({ queryKey: ["conflict-heatmap"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't apply it. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const statusCounts = useMemo(() => STATUS_SEGMENTS.map((seg) => ({
    ...seg,
    count: totalsByStatus[seg.id] ?? 0,
  })), [totalsByStatus]);

  const geometrySource = drawer ?? rows.find((r) => conflictGeometryVerification(r));
  const geometry = geometrySource ? conflictGeometryVerification(geometrySource) : null;

  const lastResolved = rows.find((r) => {
    const st = String(r.status);
    return (st === "kept" || st === "removed") && conflictResolvedFooter(r);
  });
  const lastResolvedLine = lastResolved ? conflictResolvedFooter(lastResolved) : null;
  const lastResolvedWho = lastResolved ? String((lastResolved as { resolved_by_display?: string }).resolved_by_display || "") : "";
  const lastResolvedAt = lastResolved ? String((lastResolved as { resolved_at?: string }).resolved_at || "") : "";

  const reviewPanel = (inSheet: boolean) =>
    drawer ? (
      <ConflictReviewDrawer
        row={drawer}
        note={note}
        busy={busy}
        onNote={setNote}
        onClose={() => { setDrawerId(null); setSheetOpen(false); }}
        onKeep={() => { void resolve("keep"); }}
        onRemove={() => { void resolve("remove"); }}
        onMerge={() => { void resolve("merge"); }}
        onUnmerge={() => { void unmergeSamePart(); }}
        canMergeSamePart={owner}
        inSheet={inSheet}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-6" data-testid="matches-tab">
      <BatchResolveRulesModal
        open={batchOpen}
        conflictType={type}
        rows={rows}
        busy={busy}
        onClose={() => setBatchOpen(false)}
        onSubmit={(action, batchNote) => { void resolveBatch(action, batchNote); }}
      />

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0" role="tablist" aria-label="Kind of match">
        {TYPE_CHIPS.map((chip) => {
          const count = openByType[chip.id] ?? totalsByType[chip.id] ?? 0;
          const active = type === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`match-type-${chip.id}`}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition ${
                active
                  ? "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
                  : "border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
              }`}
              onClick={() => setType(active ? "" : chip.id)}
            >
              {chip.label}
              <span className={`pdb-num rounded-full px-2 py-0.5 text-[12px] ${active ? "bg-[#ffffff]/25 text-[#ffffff]" : count > 0 ? "bg-[#f97316] text-[#ffffff]" : "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]"}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="pdb-glass flex flex-col gap-3 rounded-[24px] p-3 md:flex-row md:items-center md:justify-between">
        <div className="-mx-3 flex gap-1 overflow-x-auto px-3 md:mx-0 md:px-0">
          {statusCounts.map((seg) => (
            <button
              key={seg.id}
              type="button"
              aria-pressed={status === seg.id}
              className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition ${
                status === seg.id ? "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)]"
              }`}
              onClick={() => setStatus(seg.id)}
            >
              {seg.label} <span className="pdb-num">{seg.count}</span>
            </button>
          ))}
        </div>
        <div className="w-full md:w-[380px]">
          <SearchBox value={search} onChange={setSearch} placeholder="Search car, number or group" label="Search matches" testId="matches-search" />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-7">
          {list.isLoading ? (
            <div className="flex flex-col gap-3" data-testid="research-loading" aria-busy aria-label="Loading">
              {[0, 1, 2, 3].map((i) => <div key={i} className="pdb-skel h-[96px] rounded-[24px]" />)}
            </div>
          ) : list.isError ? (
            <CouldNotLoad onRetry={() => void list.refetch()} />
          ) : rows.length === 0 ? (
            search.trim() ? (
              <NoMatch text={`Nothing matches “${search.trim()}”`} onClear={() => setSearch("")} />
            ) : status === "open" ? (
              <div className="pdb-glass flex flex-col items-center gap-3 rounded-[24px] px-6 py-12 text-center" data-testid="nothing-to-decide">
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]">
                  <PIcon name="check" className="text-[30px]" />
                </span>
                <h2 className="pdb-head text-[22px] font-bold text-[var(--pdb-text)]">Nothing to decide</h2>
                <p className="text-[14px] text-[var(--pdb-muted)]">Every match of this kind is settled.</p>
              </div>
            ) : (
              <Empty title="Nothing here." />
            )
          ) : (
            <div className="flex flex-col gap-3" data-testid="matches-list">
              {rows.map((row: MatchConflictRow) => {
                const st = String(row.status || "");
                const active = String(row.id) === String(drawer?.id);
                return (
                  <button
                    key={String(row.id)}
                    type="button"
                    data-testid="match-card"
                    aria-pressed={active}
                    className={`relative flex w-full flex-col gap-2 overflow-hidden rounded-[24px] p-4 pl-5 text-left transition md:p-5 md:pl-6 ${
                      active ? "bg-[var(--pdb-solid)] shadow-[var(--pdb-shadow-raised)]" : "pdb-glass hover:bg-[var(--pdb-raised)]"
                    }`}
                    onClick={() => { setDrawerId(String(row.id)); setNote(""); setSheetOpen(true); }}
                  >
                    {active ? <span className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-[#6d4aff] to-[#8127cf]" /> : null}
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[15px] font-bold text-[var(--pdb-text)]">{conflictTypeLabel(String(row.conflict_type || ""))}</span>
                      {statusChip(st)}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[14px]">
                      {row.vehicle_label ? <span className="font-semibold text-[var(--pdb-text)]">{String(row.vehicle_label)}</span> : null}
                      {partGroupCell(row) ? <span className="text-[var(--pdb-muted)]">{partGroupCell(row)}</span> : null}
                      {row.matched_key ? <span className="pdb-num font-semibold text-[var(--pdb-text)]">{String(row.matched_key)}</span> : null}
                    </div>
                    <p className="line-clamp-2 text-[13px] text-[var(--pdb-muted)]">{conflictDetailSummary(row)}</p>
                    {formatFoundShort(row) ? <span className="text-[12px] text-[var(--pdb-faint)]">Found {formatFoundShort(row)}</span> : null}
                  </button>
                );
              })}
              {lastResolvedLine ? (
                <div className="pdb-glass flex flex-col gap-3 rounded-[24px] p-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex min-w-0 items-center gap-2 text-[14px] text-[var(--pdb-text)]">
                    <PIcon name="verified_user" className="shrink-0 text-[18px] text-[var(--pdb-accent)]" />
                    <span>
                      {lastResolvedWho ? (
                        <>
                          Last decided by <strong>{lastResolvedWho}</strong>
                          {lastResolvedAt ? ` on ${new Date(lastResolvedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : null}
                          {lastResolved?.resolution_note ? <span className="text-[var(--pdb-muted)]"> · “{String(lastResolved.resolution_note)}”</span> : null}
                        </>
                      ) : (
                        lastResolvedLine
                      )}
                    </span>
                  </div>
                  <Btn icon="history" onClick={() => window.location.assign("/?page=activity-log&filter=conflict")} data-testid="view-activity-log">
                    View in activity log
                  </Btn>
                </div>
              ) : null}
            </div>
          )}

          {geometry ? (
            <div className="pdb-glass flex min-w-0 items-center gap-4 rounded-[24px] p-4" data-testid="match-drawing">
              <DrawingThumb imageUrl={geometry.image_url} title={geometry.title} />
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Drawing</span>
                <span className="text-[15px] font-semibold text-[var(--pdb-text)]">{geometry.title}</span>
                <p className="text-[13px] text-[var(--pdb-muted)]">{geometry.spec_line}</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="hidden min-w-0 flex-col gap-4 xl:col-span-5 xl:flex">{reviewPanel(false)}</div>
      </div>

      {/* Below xl the review panel opens as a sheet (bottom sheet on a phone). */}
      {sheetOpen && drawer ? (
        <div className="xl:hidden">
          <Sheet label="Review match" onClose={() => setSheetOpen(false)} testId="match-review-sheet">
            {reviewPanel(true)}
          </Sheet>
        </div>
      ) : null}

      {moreOpen ? (
        <Sheet label="More" onClose={() => setMoreOpen(false)} testId="matches-more-sheet" footer={<Btn onClick={() => setMoreOpen(false)}>Close</Btn>}>
          <Btn kind="primary" icon="rule" className="w-full" disabled={!type} onClick={() => { setMoreOpen(false); setBatchOpen(true); }}>
            Decide all open
          </Btn>
        </Sheet>
      ) : null}
    </div>
  );
}
