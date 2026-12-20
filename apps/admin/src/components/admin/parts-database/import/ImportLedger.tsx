// Stitch: Add parts screen 22 (Bulk upload: import history). Table on desktop, cards on phone.
import { useMemo, useState } from "react";
import { ImportBatchDrawer } from "./ImportBatchDrawer";
import { ImportUndoDialog } from "./ImportUndoDialog";
import { ImportStates } from "./ImportStates";
import { materialIconForArea } from "./importAreaIcons";
import { Btn, Chip, CouldNotLoad, Empty, LoadingTiles, NoMatch, PIcon, Pill, RowBtn, SearchBox } from "../kit/pdbKit";
import type { ImportAreaSummary } from "./partsImportApi";

export { ImportBatchDrawer } from "./ImportBatchDrawer";
export { ImportUndoDialog } from "./ImportUndoDialog";

function statusChip(status: string) {
  const s = status.toLowerCase();
  if (s === "imported") return <Chip tone="ok" icon="check">Imported</Chip>;
  if (s === "undone") return <Chip>Undone</Chip>;
  if (s === "failed") return <Chip tone="warn">Failed</Chip>;
  if (s === "checked") return <Chip tone="violet">Checked</Chip>;
  return <Chip>{status || "—"}</Chip>;
}

function rowsBreakdown(row: Record<string, unknown>) {
  if (row.status === "failed") return "Couldn't read this file";
  return [
    `${Number(row.rows_valid ?? 0)} ready`,
    `${Number(row.rows_error ?? 0)} problems`,
    `${Number(row.rows_duplicate ?? 0)} repeated`,
  ].join(" · ");
}

function changesCell(row: Record<string, unknown>) {
  const base = `${Number(row.parts_created ?? 0)} parts · ${Number(row.fits_created ?? 0)} fits`;
  const matchesCreated = Number(row.matches_created ?? 0);
  const matchesNeedChecking = Number(row.matches_need_checking ?? 0);
  const matchLine =
    matchesCreated > 0 || matchesNeedChecking > 0 ? `${matchesCreated} auto-matches · ${matchesNeedChecking} need checking` : null;
  const reasons = row.undo_blocked_reasons as unknown[] | undefined;
  return (
    <span>
      {base}
      {matchLine ? <> · {matchLine}</> : null}
      {Array.isArray(reasons) && reasons.length > 0 ? (
        <>
          {" "}
          <span className="text-[var(--pdb-warn)]">· {reasons.length} fits changed later</span>
        </>
      ) : null}
    </span>
  );
}

function whenLabel(row: Record<string, unknown>) {
  if (row.promoted_at) return new Date(String(row.promoted_at)).toLocaleString();
  if (row.created_at) return new Date(String(row.created_at)).toLocaleString();
  return "—";
}

export function ImportLedger({
  areas,
  items,
  onBackToAreas,
  onNewBatch,
  onExportLedger,
  onSync,
  onDownloadFailed,
  onUndoBatch,
  onLoadDrawer,
  drawerChanges,
  drawerError,
  drawerUndoBlocked,
  onConflictLink,
  loading,
  error,
  onRetry,
}: {
  areas?: ImportAreaSummary[];
  items: Array<Record<string, unknown>>;
  ledgerMeta?: { engineVersion?: string | null; integrityRatio?: number | null; workspaceId?: string | null };
  onBackToAreas?: () => void;
  onNewBatch: () => void;
  onExportLedger?: () => void;
  onSync?: () => void;
  onDownloadFailed?: (batch: Record<string, unknown>) => void;
  onUndoBatch?: (batch: Record<string, unknown>) => void;
  onLoadDrawer?: (batch: Record<string, unknown>) => void;
  drawerChanges?: { parts: Array<Record<string, unknown>>; fits: Array<Record<string, unknown>>; leftOut: Array<Record<string, unknown>> } | null;
  drawerError?: boolean;
  drawerUndoBlocked?: { batchCode: string; conflictCount: number; reasons: Array<{ line?: number | null; reason?: string }> };
  onConflictLink?: (line: number) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const [drawer, setDrawer] = useState<Record<string, unknown> | null>(null);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoTarget, setUndoTarget] = useState<Record<string, unknown> | null>(null);
  const [undoConfirming, setUndoConfirming] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [areaFilter, setAreaFilter] = useState<string>("");
  const [textFilter, setTextFilter] = useState("");

  const areaCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of items) {
      const id = String(row.area_id ?? "");
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const filtered = useMemo(() => {
    let list = items;
    if (areaFilter) list = list.filter((r) => String(r.area_id) === areaFilter);
    const q = textFilter.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          String(r.file_name ?? "").toLowerCase().includes(q) ||
          String(r.code ?? "").toLowerCase().includes(q) ||
          String(r.area_name ?? "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [items, areaFilter, textFilter]);

  function openDrawer(row: Record<string, unknown>) {
    setDrawer(row);
    onLoadDrawer?.(row);
  }

  function openUndo(batch: Record<string, unknown>) {
    setUndoTarget(batch);
    setUndoError(null);
    setUndoOpen(true);
  }

  const filteredArea = areas?.find((a) => a.id === areaFilter);
  const showAreaEmpty = Boolean(areaFilter) && filtered.length === 0 && !textFilter.trim();

  function rowActions(row: Record<string, unknown>) {
    return (
      <>
        {row.undo_open === true ? (
          <RowBtn onClick={() => openUndo(row)}>
            <span className="text-[var(--pdb-danger)]">Undo</span>
          </RowBtn>
        ) : null}
        <RowBtn onClick={() => openDrawer(row)}>Details</RowBtn>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        {onBackToAreas ? (
          <div>
            <Btn kind="quiet" icon="arrow_back" onClick={onBackToAreas}>
              All areas
            </Btn>
          </div>
        ) : null}
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="pdb-head text-[22px] font-bold text-[var(--pdb-text)]">Import history</h2>
            <p className="max-w-2xl text-[15px] text-[var(--pdb-muted)]">
              Every bulk upload, with what it added. You can undo an import while undo is still open.
            </p>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            {onExportLedger ? (
              <Btn icon="download" onClick={onExportLedger}>
                Download history
              </Btn>
            ) : null}
            {onSync ? (
              <Btn icon="refresh" onClick={onSync}>
                Refresh
              </Btn>
            ) : null}
            <Btn kind="primary" icon="add" onClick={onNewBatch}>
              New import
            </Btn>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingTiles count={3} />
      ) : error && onRetry ? (
        <CouldNotLoad onRetry={onRetry} />
      ) : items.length === 0 ? (
        <Empty
          title="No imports yet."
          action={
            <Btn kind="primary" icon="add" onClick={onNewBatch}>
              Start an import
            </Btn>
          }
        >
          Each bulk upload shows here once it is imported.
        </Empty>
      ) : (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by area">
            <Pill on={!areaFilter} onClick={() => setAreaFilter("")}>
              All areas {items.length}
            </Pill>
            {(areas ?? []).map((area) => (
              <Pill key={area.id} on={areaFilter === area.id} onClick={() => setAreaFilter(area.id)}>
                <PIcon name={materialIconForArea(area.iconKey, area.name)} className="text-[16px]" />
                {area.name} {areaCounts.get(area.id) ?? 0}
              </Pill>
            ))}
          </div>

          <div className="md:max-w-md">
            <SearchBox label="Search imports" placeholder="Search by file or import code…" value={textFilter} onChange={setTextFilter} />
          </div>

          {showAreaEmpty && filteredArea ? (
            <ImportStates
              mode="empty"
              areaName={filteredArea.name}
              partTypes={filteredArea.partTypes}
              onStartImport={onNewBatch}
            />
          ) : filtered.length === 0 ? (
            <NoMatch text="No imports match your search." onClear={() => setTextFilter("")} />
          ) : (
            <>
              {/* Phone: one card per import. */}
              <ul className="flex flex-col gap-3 md:hidden">
                {filtered.map((row) => (
                  <li
                    key={String(row.id)}
                    className="flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-col">
                        <span className="break-words text-[15px] font-semibold text-[var(--pdb-text)]">{String(row.file_name ?? "")}</span>
                        <span className="text-[14px] text-[var(--pdb-muted)]">
                          {String(row.area_name ?? "")} · {whenLabel(row)}
                        </span>
                      </div>
                      {statusChip(String(row.status ?? ""))}
                    </div>
                    <div className="flex flex-col gap-1 text-[14px] text-[var(--pdb-muted)]">
                      <span>By {String(row.promoted_by_name ?? row.imported_by ?? "—")}</span>
                      <span>{rowsBreakdown(row)}</span>
                      <span className="text-[var(--pdb-text)]">{changesCell(row)}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">{rowActions(row)}</div>
                  </li>
                ))}
              </ul>

              {/* Tablet and desktop: table. */}
              <div className="hidden overflow-x-auto rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] shadow-[var(--pdb-shadow)] md:block">
                <table className="w-full text-left text-[14px]">
                  <thead className="bg-[var(--pdb-raised)] font-semibold text-[var(--pdb-muted)]">
                    <tr>
                      <th className="px-3 py-3">When</th>
                      <th className="px-3 py-3">Area</th>
                      <th className="px-3 py-3">File</th>
                      <th className="px-3 py-3">By</th>
                      <th className="px-3 py-3">Rows</th>
                      <th className="px-3 py-3">What changed</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((row) => (
                      <tr key={String(row.id)} className="border-t border-[var(--pdb-border)] align-top text-[var(--pdb-text)]">
                        <td className="px-3 py-3 whitespace-nowrap">{whenLabel(row)}</td>
                        <td className="px-3 py-3">{String(row.area_name ?? "")}</td>
                        <td className="max-w-[220px] break-words px-3 py-3 font-semibold">{String(row.file_name ?? "")}</td>
                        <td className="px-3 py-3">{String(row.promoted_by_name ?? row.imported_by ?? "—")}</td>
                        <td className="px-3 py-3 text-[var(--pdb-muted)]">{rowsBreakdown(row)}</td>
                        <td className="px-3 py-3">{changesCell(row)}</td>
                        <td className="px-3 py-3">{statusChip(String(row.status ?? ""))}</td>
                        <td className="px-3 py-3">
                          <div className="flex justify-end gap-2">{rowActions(row)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[14px] text-[var(--pdb-muted)]">
                Showing {filtered.length} of {items.length} imports
              </p>
            </>
          )}
        </>
      )}

      <ImportBatchDrawer
        batch={drawer}
        areaName={drawer ? String(drawer.area_name ?? "") : undefined}
        iconKey={drawer ? (areas?.find((a) => a.id === String(drawer.area_id ?? ""))?.iconKey ?? null) : null}
        changes={drawerChanges ?? undefined}
        changesError={drawerError}
        onRetryChanges={drawer && onLoadDrawer ? () => onLoadDrawer(drawer) : undefined}
        undoBlocked={drawerUndoBlocked}
        onClose={() => setDrawer(null)}
        onDownloadFailed={onDownloadFailed ? () => { if (drawer) onDownloadFailed(drawer); } : undefined}
        onUndo={() => { if (drawer) openUndo(drawer); }}
        onConflictLink={onConflictLink}
      />
      <ImportUndoDialog
        open={undoOpen}
        areaName={String(undoTarget?.area_name ?? "area")}
        fileName={undoTarget?.file_name ? String(undoTarget.file_name) : undefined}
        fileDateLabel={
          undoTarget?.promoted_at
            ? new Date(String(undoTarget.promoted_at)).toLocaleDateString()
            : undoTarget?.created_at
              ? new Date(String(undoTarget.created_at)).toLocaleDateString()
              : undefined
        }
        partsCount={Number(undoTarget?.parts_created ?? 0)}
        fitsCount={Number(undoTarget?.fits_created ?? 0)}
        previousBatchCode={undoTarget?.previous_batch_code ? String(undoTarget.previous_batch_code) : null}
        errorMessage={undoError}
        confirming={undoConfirming}
        onCancel={() => {
          if (undoConfirming) return;
          setUndoOpen(false);
          setUndoTarget(null);
          setUndoError(null);
        }}
        onConfirm={() => {
          if (!undoTarget) return;
          setUndoConfirming(true);
          setUndoError(null);
          void Promise.resolve(onUndoBatch?.(undoTarget))
            .then(() => {
              setUndoOpen(false);
              setUndoTarget(null);
              setDrawer(null);
              onSync?.();
            })
            .catch((e) => {
              setUndoError(e instanceof Error ? e.message : "Couldn't undo. Nothing was changed.");
            })
            .finally(() => {
              setUndoConfirming(false);
            });
        }}
      />
    </div>
  );
}
