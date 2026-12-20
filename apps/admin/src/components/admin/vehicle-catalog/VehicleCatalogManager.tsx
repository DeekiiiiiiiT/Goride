// Stitch: dominion-redesign/d955104c499d440581c90e8a17bfc573
// Stitch: vehicles desktop 29–34 / phone 32–37 — Import and tools (theme dominion-aurora).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { CatalogOrphansPanel } from "./CatalogOrphansPanel";
import {
  bulkUpsertVehicleCatalog,
  createVehicleCatalog,
  deleteVehicleCatalog,
  getVehicleCatalogDependencies,
  listVehicleCatalog,
  type CatalogDependencyCounts,
  undoVehicleCatalogImportBatch,
  updateVehicleCatalog,
  VEHICLE_CATALOG_UNDO_BATCH_CONFIRM_PHRASE,
} from "../../../services/vehicleCatalogService";
import {
  formatCatalogProductionWindow,
  type VehicleCatalogRecord,
} from "../../../types/vehicleCatalog";
import { VEHICLE_CATALOG_CSV_COLUMNS } from "../../../types/csv-schemas";
import { downloadBlob, jsonToCsv } from "../../../utils/csv-helper";
import {
  parseVehicleCatalogCsvWithPapa,
  VEHICLE_CATALOG_BULK_MAX_ROWS,
  classifyCatalogImportRows,
  catalogImportNonBlankPatch,
  type CatalogImportOnExisting,
  type ParsedCatalogImportRow,
} from "../../../utils/vehicleCatalogCsvImport";
import { catalogCreateDriftFieldNames } from "../../../utils/vehicleCatalogWriteDrift";
import {
  clearCatalogImportCheckpoint,
  loadCatalogImportCheckpoint,
  saveCatalogImportCheckpoint,
} from "../../../utils/catalogImportCheckpoint";
import { toast } from "sonner";
import {
  Btn,
  CouldNotLoad,
  Dialog,
  Empty,
  FIELD,
  LoadingTiles,
  NoMatch,
  PIcon,
  Pill,
  SearchBox,
} from "../parts-database/kit/pdbKit";
import { ErrorLine, MenuRow, PhoneBottom, VehiclesFrame } from "./vehicles-stitch/vehKit";
import {
  VehicleCatalogEditDialog,
  emptyForm,
  recordToForm,
  toCreatePayload,
  toPatchPayload,
  resolveMake,
  type FormState,
} from "./VehicleCatalogEditDialog";
import {
  VehicleCatalogImportDialog,
  type VehicleCatalogImportOutcome,
  type VehicleCatalogImportStep,
} from "./VehicleCatalogImportDialog";
import { VehicleCatalogTable } from "./VehicleCatalogTable";
import { VehicleSpecificationSheet } from "./VehicleSpecificationSheet";
import { VehiclesStitchFlow } from "./VehiclesStitchFlow";

/** Typed word that unlocks "Delete anyway" when a car still has records linked to it. */
const FORCE_DELETE_WORD = "DELETE";

function hasLinks(d: CatalogDependencyCounts | null): boolean {
  return Boolean(d && (d.maintenanceTemplates > 0 || d.partFitments > 0 || d.fleetVehicles > 0));
}

/** "Service jobs 6 / Part matches 41 / Fleet cars 2" card used by Delete and Undo import. */
function LinkedCard({ title, deps, loading }: { title: string; deps: CatalogDependencyCounts | null; loading?: boolean }) {
  const rows: Array<[string, number]> = deps
    ? [
        ["Service jobs", deps.maintenanceTemplates],
        ["Part matches", deps.partFitments],
        ["Fleet cars", deps.fleetVehicles],
      ]
    : [];
  return (
    <section className="flex flex-col gap-1 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4" data-testid="linked-card">
      <h3 className="text-[13px] font-semibold text-[var(--pdb-muted)]">{title}</h3>
      {loading ? <p className="py-2 text-[14px] text-[var(--pdb-muted)]">Loading…</p> : null}
      <ul className="flex flex-col">
        {rows.map(([label, n]) => (
          <li key={label} className="flex min-h-[48px] items-center justify-between gap-3 border-b border-[var(--pdb-border)] text-[15px] last:border-b-0">
            {label}
            <span className="pdb-num rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 py-0.5 text-[13px]">{n.toLocaleString("en-GB")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DangerCircle({ icon }: { icon: string }) {
  return (
    <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]">
      <PIcon name={icon} className="text-[30px]" />
    </span>
  );
}

function TypeToConfirm({ word, value, onChange, disabled, testId }: { word: string; value: string; onChange: (v: string) => void; disabled?: boolean; testId?: string }) {
  const ok = value.trim() === word;
  return (
    <label className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-[var(--pdb-text)]">Type {word} to confirm</span>
      <span className="relative block">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`Type ${word} to confirm`}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          data-testid={testId}
          className={`${FIELD} pr-12 font-mono`}
        />
        {ok ? <PIcon name="check_circle" fill className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[22px] text-[var(--pdb-ok)]" /> : null}
      </span>
    </label>
  );
}

function rowMatchesSearch(row: VehicleCatalogRecord, q: string): boolean {
  if (!q) return true;
  const hay = [
    row.make,
    row.model,
    row.chassis_code,
    row.engine_code,
    row.trim_series,
    row.full_model_code,
    row.catalog_trim,
    row.generation,
  ]
    .map((x) => String(x ?? "").toLowerCase())
    .join(" ");
  return hay.includes(q);
}

export function VehicleCatalogManager() {
  const { session } = useAuth();
  const token = session?.access_token;

  const [items, setItems] = useState<VehicleCatalogRecord[]>([]);
  const [listTotal, setListTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [viewRecord, setViewRecord] = useState<VehicleCatalogRecord | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingUpdatedAt, setEditingUpdatedAt] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm());

  const [classFilter, setClassFilter] = useState<"all" | "car" | "motorcycle">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [legacyTools, setLegacyTools] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VehicleCatalogRecord | null>(null);
  const [deleteDeps, setDeleteDeps] = useState<CatalogDependencyCounts | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteWord, setDeleteWord] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [importFileName, setImportFileName] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((r) => {
        if (classFilter !== "all" && (r.vehicle_class ?? "car") !== classFilter) return false;
        return rowMatchesSearch(r, q);
      })
      .sort((a, b) => {
        const makeCmp = (a.make ?? "").localeCompare(b.make ?? "", undefined, { sensitivity: "base" });
        if (makeCmp !== 0) return makeCmp;
        const modelCmp = (a.model ?? "").localeCompare(b.model ?? "", undefined, { sensitivity: "base" });
        if (modelCmp !== 0) return modelCmp;
        const ya = a.production_start_year ?? 0;
        const yb = b.production_start_year ?? 0;
        if (yb !== ya) return yb - ya;
        return (b.production_start_month ?? 0) - (a.production_start_month ?? 0);
      });
  }, [items, classFilter, searchQuery]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const { items: list, total } = await listVehicleCatalog(token);
      setItems(list);
      setListTotal(total);
      if (list.length !== total) {
        setError(`Only ${list.length.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} cars loaded. Try again.`);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't load the cars.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditingId(null);
    setEditingUpdatedAt(null);
    setForm(emptyForm());
    setEditError(null);
    setDialogOpen(true);
  };

  const openEdit = (row: VehicleCatalogRecord) => {
    setEditingId(row.id);
    setEditingUpdatedAt(row.updated_at ?? null);
    setForm(recordToForm(row));
    setEditError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!token) return;
    const make = resolveMake(form);
    const model = form.model.trim();
    const ps = parseInt(form.production_start_year, 10);
    const peStr = form.production_end_year.trim();
    const pe = peStr === "" ? null : parseInt(peStr, 10);
    if (form.makeSelection === "Other" && !form.makeOther.trim()) {
      setEditError("Type the maker's name, or pick a maker from the list.");
      return;
    }
    if (!make || !model) {
      setEditError("Pick a maker and a model.");
      return;
    }
    if (!Number.isFinite(ps) || ps < 1900 || ps > 2100) {
      setEditError("Pick the first year it was built (1900–2100).");
      return;
    }
    if (pe != null && (!Number.isFinite(pe) || pe < 1900 || pe > 2100)) {
      setEditError("The last year must be 1900–2100, or switch on Still being made.");
      return;
    }
    if (pe != null && pe < ps) {
      setEditError("The last year can't be before the first year.");
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      if (editingId) {
        const patched = await updateVehicleCatalog(token, editingId, {
          ...toPatchPayload(form),
          ...(editingUpdatedAt ? { expected_updated_at: editingUpdatedAt } : {}),
        });
        setItems((prev) => prev.map((r) => (r.id === editingId ? patched : r)));
      } else {
        const created = await createVehicleCatalog(token, toCreatePayload(form));
        setItems((prev) => [...prev, created]);
        setListTotal((t) => (t == null ? null : t + 1));
      }
      setDialogOpen(false);
      toast.success("Saved");
    } catch (e: unknown) {
      const err = e as Error & { code?: string };
      if (err.code === "STALE_WRITE") {
        setEditError("Someone else saved this car first. The list is fresh now: open it again and redo your change.");
        toast.error("Conflict: record was updated elsewhere");
        await load();
      } else {
        setEditError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      }
    } finally {
      setSaving(false);
    }
  };

  const openDelete = async (row: VehicleCatalogRecord) => {
    if (!token) return;
    setDeleteTarget(row);
    setDeleteDeps(null);
    setDeleteLoading(true);
    setDeleteError(null);
    setDeleteWord("");
    try {
      const deps = await getVehicleCatalogDependencies(token, row.id);
      setDeleteDeps(deps);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't check what is linked to this car.");
      setDeleteTarget(null);
    } finally {
      setDeleteLoading(false);
    }
  };

  const confirmDelete = async (force: boolean) => {
    if (!token || !deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteVehicleCatalog(token, deleteTarget.id, { force });
      setItems((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setListTotal((t) => (t == null ? null : Math.max(0, t - 1)));
      setDeleteTarget(null);
      setDeleteDeps(null);
      toast.success("Car deleted");
    } catch (e: unknown) {
      const err = e as Error & { code?: string; dependencies?: CatalogDependencyCounts };
      if (err.code === "CATALOG_HAS_DEPENDENTS" && err.dependencies) {
        setDeleteDeps(err.dependencies);
        setDeleteWord("");
        toast.error("Other records still use this car. Type DELETE to delete it anyway.");
      } else {
        setDeleteError(e instanceof Error ? e.message : "Couldn't delete. Nothing was changed.");
        toast.error(e instanceof Error ? e.message : "Couldn't delete. Nothing was changed.");
      }
    } finally {
      setDeleting(false);
    }
  };

  const update =
    (key: keyof FormState) =>
    (value: string) =>
      setForm((f) => ({ ...f, [key]: value }));

  const handleExportCsv = () => {
    const csv = jsonToCsv(items, VEHICLE_CATALOG_CSV_COLUMNS);
    const today = new Date().toISOString().split("T")[0];
    downloadBlob(csv, `motor_vehicle_catalog_${today}.csv`);
  };

  const importFileRef = useRef<HTMLInputElement>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<ParsedCatalogImportRow[] | null>(null);
  const [importUnknownHeaders, setImportUnknownHeaders] = useState<string[]>([]);
  /** preview â†’ importing â†’ result */
  const [importStep, setImportStep] = useState<VehicleCatalogImportStep>("preview");
  const [importProgress, setImportProgress] = useState<{ current: number; total: number } | null>(null);
  const [importOutcome, setImportOutcome] = useState<VehicleCatalogImportOutcome | null>(null);
  /** Rows matching a car already in the catalog: skip (default) or fill blanks-safe from the file. */
  const [importOnExisting, setImportOnExisting] = useState<CatalogImportOnExisting>("skip");
  const importClasses = useMemo(
    () => (importPreview ? classifyCatalogImportRows(importPreview, items) : null),
    [importPreview, items],
  );
  const [importBatchId, setImportBatchId] = useState<string | null>(null);
  const [undoingBatch, setUndoingBatch] = useState(false);
  const [forceUndoOpen, setForceUndoOpen] = useState(false);
  const [forceUndoDeps, setForceUndoDeps] = useState<CatalogDependencyCounts | null>(null);
  const [forceUndoConfirmInput, setForceUndoConfirmInput] = useState("");

  const handleImportPick = () => importFileRef.current?.click();

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result ?? "");
        const parsed = parseVehicleCatalogCsvWithPapa(text);
        setImportPreview(parsed.rows);
        setImportOnExisting("skip");
        setImportUnknownHeaders(parsed.unknownHeaders);
        setImportStep("preview");
        setImportProgress(null);
        setImportOutcome(null);
        const existing = loadCatalogImportCheckpoint();
        setImportBatchId(existing?.importBatchId ?? crypto.randomUUID());
        setImportDialogOpen(true);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Couldn't read this file as CSV.");
      }
    };
    reader.onerror = () => toast.error("Couldn't read the file.");
    reader.readAsText(file);
  };

  const handleCloseImportDialog = () => {
    if (importStep === "importing") return;
    setImportDialogOpen(false);
    setImportPreview(null);
    setImportUnknownHeaders([]);
    setImportStep("preview");
    setImportProgress(null);
    setImportOutcome(null);
  };

  const handleRunCatalogImport = async () => {
    if (!token) return;
    if (importPreview == null) return;
    if (importUnknownHeaders.length > 0) {
      toast.error("Remove the unknown columns from the file, then pick it again.");
      return;
    }
    if (importPreview.length === 0) {
      toast.error(
        "No rows found in this file. Use a comma-separated CSV with a header row (Export CSV gives you one).",
      );
      return;
    }
    // Second copies of the same car inside this file are never sent; cars already in the catalog are
    // skipped (default) or sent as a blanks-safe update of that car. The server applies the same rules.
    const ready = importPreview.filter((r): r is ParsedCatalogImportRow & { payload: NonNullable<ParsedCatalogImportRow["payload"]> } => {
      if (!r.payload) return false;
      const k = importClasses?.get(r.rowIndex)?.kind;
      if (k === "duplicate_in_file") return false;
      if (k === "existing" && importOnExisting === "skip") return false;
      return true;
    });
    const skippedExisting = importPreview.filter(
      (r) => importClasses?.get(r.rowIndex)?.kind === "existing" && importOnExisting === "skip",
    ).length;
    const inFileDuplicates = importPreview.filter(
      (r) => importClasses?.get(r.rowIndex)?.kind === "duplicate_in_file",
    ).length;
    if (ready.length === 0 && skippedExisting + inFileDuplicates > 0) {
      setImportOutcome({
        imported: 0,
        updated: 0,
        skipped: skippedExisting,
        inFileDuplicates,
        failed: 0,
        errors: [],
        schemaWarnings: [],
      });
      setImportStep("result");
      return;
    }
    if (ready.length === 0) {
      toast.error("No rows can be imported. Fix the problems listed, then try again.");
      return;
    }
    const batchId = importBatchId ?? crypto.randomUUID();
    setImportBatchId(batchId);
    const checkpoint = loadCatalogImportCheckpoint();
    const completed = new Set(
      checkpoint?.importBatchId === batchId ? checkpoint.completedRowIndices : [],
    );
    const pending = ready.filter((r) => !completed.has(r.rowIndex));

    setImportStep("importing");
    setImportProgress({ current: ready.length - pending.length, total: ready.length });
    setImportOutcome(null);
    let imported = 0;
    let updated = 0;
    let skipped = skippedExisting;
    const apiErrors: string[] = [];
    const driftFieldSet = new Set<string>();
    let driftRowCount = 0;
    const createdItems: VehicleCatalogRecord[] = [];
    const updatedItems: VehicleCatalogRecord[] = [];

    for (let i = 0; i < pending.length; i += VEHICLE_CATALOG_BULK_MAX_ROWS) {
      const slice = pending.slice(i, i + VEHICLE_CATALOG_BULK_MAX_ROWS);
      try {
        const res = await bulkUpsertVehicleCatalog(
          token,
          batchId,
          slice.map((r) => {
            const cls = importClasses?.get(r.rowIndex);
            const matchId = cls?.kind === "existing" ? cls.existingId : undefined;
            const id = r.catalogId ?? matchId;
            return {
              rowIndex: r.rowIndex,
              id,
              // Updates never blank out stored values.
              payload: (id
                ? catalogImportNonBlankPatch(r.payload as Record<string, unknown>)
                : r.payload) as typeof r.payload,
            };
          }),
          importOnExisting,
        );
        for (const result of res.results) {
          if (!result.ok) {
            apiErrors.push(`Row ${result.rowIndex}: ${result.error || "failed"}`);
            continue;
          }
          completed.add(result.rowIndex);
          if (result.action === "skipped") {
            skipped++;
            continue;
          }
          if (result.action === "created") imported++;
          else updated++;
          if (result.item) {
            const src = slice.find((s) => s.rowIndex === result.rowIndex);
            if (src) {
              const drift = catalogCreateDriftFieldNames(src.payload, result.item);
              if (drift.length) {
                driftRowCount++;
                drift.forEach((f) => driftFieldSet.add(f));
              }
            }
            if (result.action === "created") createdItems.push(result.item);
            else updatedItems.push(result.item);
          }
        }
      } catch (err) {
        for (const r of slice) {
          apiErrors.push(`Row ${r.rowIndex}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      saveCatalogImportCheckpoint({
        importBatchId: batchId,
        completedRowIndices: [...completed],
        updatedAt: new Date().toISOString(),
      });
      setImportProgress({ current: completed.size, total: ready.length });
    }

    const schemaWarnings: string[] = [];
    if (driftFieldSet.size > 0) {
      const fields = [...driftFieldSet].sort().join(", ");
      schemaWarnings.push(
        `${driftRowCount} of ${ready.length} row(s) had CSV data for: ${fields}, but the API response still had blanks. If you already added columns in SQL, run the three PostgREST reload statements from supabase/scripts/repair_vehicle_catalog_for_csv_import.sql (end of file: pg_sleep, NOTIFY pgrst, NOTIFY with reload), wait 30 seconds, purge catalog rows, then import again—or restart the project from Supabase Dashboard if reload still fails.`,
      );
    }
    if (apiErrors.length === 0) clearCatalogImportCheckpoint();

    setItems((prev) => {
      const byId = new Map(prev.map((r) => [r.id, r]));
      for (const u of updatedItems) byId.set(u.id, u);
      for (const c of createdItems) byId.set(c.id, c);
      return [...byId.values()];
    });
    if (createdItems.length) {
      setListTotal((t) => (t == null ? null : t + createdItems.length));
    }

    setImportOutcome({
      imported,
      updated,
      skipped,
      inFileDuplicates,
      failed: apiErrors.length,
      errors: apiErrors,
      schemaWarnings,
      importBatchId: batchId,
    });
    setImportStep("result");
  };

  const handleUndoImportBatch = async (force = false) => {
    if (!token || !importBatchId) return;
    setUndoingBatch(true);
    try {
      const { deleted } = await undoVehicleCatalogImportBatch(token, importBatchId, { force });
      clearCatalogImportCheckpoint();
      setForceUndoOpen(false);
      setForceUndoDeps(null);
      setForceUndoConfirmInput("");
      toast.success(`Import undone. Removed ${deleted} car${deleted === 1 ? "" : "s"}.`);
      setImportDialogOpen(false);
      await load();
    } catch (e: unknown) {
      const err = e as Error & { code?: string; dependencies?: CatalogDependencyCounts };
      if (err.code === "CATALOG_HAS_DEPENDENTS") {
        setForceUndoDeps(
          err.dependencies ?? { maintenanceTemplates: 0, partFitments: 0, fleetVehicles: 0 },
        );
        setForceUndoConfirmInput("");
        setForceUndoOpen(true);
      } else {
        toast.error(e instanceof Error ? e.message : "Couldn't undo. Nothing was changed.");
      }
    } finally {
      setUndoingBatch(false);
    }
  };

  const confirmForceUndoBatch = async () => {
    if (forceUndoConfirmInput.trim() !== VEHICLE_CATALOG_UNDO_BATCH_CONFIRM_PHRASE) return;
    await handleUndoImportBatch(true);
  };

  if (!token) {
    return <p className="text-sm text-slate-500">Sign in to manage the vehicle catalog.</p>;
  }

  if (!legacyTools) {
    return <VehiclesStitchFlow token={token} onOpenLegacy={() => setLegacyTools(true)} />;
  }

  const backToVehicles = () => setLegacyTools(false);
  const clearFilters = () => {
    setSearchQuery("");
    setClassFilter("all");
  };
  const countLine =
    listTotal == null
      ? ""
      : listTotal !== filteredItems.length
        ? `${filteredItems.length.toLocaleString("en-GB")} of ${listTotal.toLocaleString("en-GB")} car versions`
        : `${listTotal.toLocaleString("en-GB")} car version${listTotal === 1 ? "" : "s"}`;
  const exportTitle =
    items.length === 0
      ? "Gives a file with the column headers only: add cars or import to fill rows."
      : "Download every car version, with build months, engine code and engine type.";
  const deleteLinked = hasLinks(deleteDeps);
  const deleteName = deleteTarget
    ? `${deleteTarget.make} ${deleteTarget.model} ${formatCatalogProductionWindow(deleteTarget)}`
    : "";
  const closeDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteDeps(null);
    setDeleteError(null);
    setDeleteWord("");
  };
  const closeForceUndo = () => {
    if (undoingBatch) return;
    setForceUndoOpen(false);
    setForceUndoDeps(null);
    setForceUndoConfirmInput("");
  };

  let list: React.ReactNode;
  if (loading) {
    list = <LoadingTiles count={6} testId="tools-loading" />;
  } else if (error && items.length === 0) {
    list = (
      <div className="flex flex-col gap-3">
        <ErrorLine>{error}</ErrorLine>
        <CouldNotLoad onRetry={() => void load()} />
      </div>
    );
  } else if (items.length === 0) {
    list = (
      <Empty
        title="No cars yet."
        action={
          <>
            <Btn icon="upload" onClick={handleImportPick}>Import CSV</Btn>
            <Btn kind="primary" icon="add" onClick={openCreate}>Add a car</Btn>
          </>
        }
      />
    );
  } else if (filteredItems.length === 0) {
    list = <NoMatch text="No car matches." onClear={clearFilters} clearLabel={classFilter !== "all" ? "Clear filters" : "Clear search"} />;
  } else {
    list = (
      <VehicleCatalogTable
        items={filteredItems}
        pageKey={`${classFilter}|${searchQuery.trim().toLowerCase()}`}
        viewingId={viewRecord?.id ?? null}
        onView={(row) => setViewRecord((prev) => (prev?.id === row.id ? null : row))}
        onEdit={openEdit}
        onDelete={openDelete}
      />
    );
  }

  return (
    <VehiclesFrame
      testId="import-and-tools"
      crumbs={[{ label: "Vehicles", onClick: backToVehicles }, { label: "Import and tools" }]}
      title={
        <>
          Import and tools
          {countLine ? (
            <span className="ml-3 align-middle text-[15px] font-normal tracking-normal text-[var(--pdb-muted)] md:text-[17px]" data-testid="tools-count">
              {countLine}
            </span>
          ) : null}
        </>
      }
      info="Every car version on file. Import or export a CSV file, add a car, or open one to read its specs. Rows with a valid ID in an imported file update that car."
      actions={
        <>
          <Btn icon="download" onClick={handleExportCsv} disabled={loading} title={exportTitle} data-testid="tools-export">
            Export CSV
          </Btn>
          <Btn icon="upload" onClick={handleImportPick} disabled={loading || importStep === "importing"} title="Import rows from a CSV file (export first for a file in the right shape)" data-testid="tools-import">
            Import CSV
          </Btn>
          <Btn kind="primary" icon="add" onClick={openCreate} data-testid="tools-add">
            Add a car
          </Btn>
        </>
      }
      phoneMenu={() => setToolsMenuOpen(true)}
    >
      <input
        ref={importFileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={handleImportFileChange}
      />

      <CatalogOrphansPanel />

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="w-full md:max-w-[560px]">
          <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder="Search maker or model" label="Search maker or model" testId="tools-search" />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          <Pill on={classFilter === "all"} onClick={() => setClassFilter("all")} testId="tools-filter-all">All</Pill>
          <Pill on={classFilter === "car"} onClick={() => setClassFilter("car")} testId="tools-filter-car">Cars</Pill>
          <Pill on={classFilter === "motorcycle"} onClick={() => setClassFilter("motorcycle")} testId="tools-filter-motorcycle">Motorbikes</Pill>
        </div>
      </div>

      {error && items.length > 0 && !loading ? (
        <div className="flex flex-wrap items-center gap-3" data-testid="tools-list-warning">
          <ErrorLine>{error}</ErrorLine>
          <Btn icon="refresh" onClick={() => void load()}>Try again</Btn>
        </div>
      ) : null}

      {list}


      <PhoneBottom>
        <Btn kind="primary" icon="add" className="w-full" onClick={openCreate} data-testid="tools-add-phone">
          Add a car
        </Btn>
      </PhoneBottom>

      {toolsMenuOpen ? (
        <Dialog title="Import and tools" onClose={() => setToolsMenuOpen(false)} width={480} testId="tools-menu">
          <div className="flex flex-col gap-2 pb-2">
            <MenuRow
              icon="upload"
              title="Import CSV"
              line="Add or update cars from a file"
              disabled={loading || importStep === "importing"}
              onClick={() => {
                setToolsMenuOpen(false);
                handleImportPick();
              }}
              testId="tools-menu-import"
            />
            <MenuRow
              icon="download"
              title="Export CSV"
              line={items.length === 0 ? "Headers only, no cars yet" : "Every car version as a file"}
              disabled={loading}
              onClick={() => {
                setToolsMenuOpen(false);
                handleExportCsv();
              }}
              testId="tools-menu-export"
            />
          </div>
        </Dialog>
      ) : null}

      {viewRecord ? (
        <VehicleSpecificationSheet record={viewRecord} onClose={() => setViewRecord(null)} />
      ) : null}

      <VehicleCatalogEditDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingId={editingId}
        form={form}
        setForm={setForm}
        update={update}
        saving={saving}
        error={editError}
        onSave={handleSave}
      />

      <VehicleCatalogImportDialog
        open={importDialogOpen}
        importStep={importStep}
        importPreview={importPreview}
        unknownHeaders={importUnknownHeaders}
        importProgress={importProgress}
        importOutcome={importOutcome}
        importBatchId={importBatchId}
        undoingBatch={undoingBatch}
        onOpenChange={(open) => {
          if (!open) handleCloseImportDialog();
        }}
        onClose={handleCloseImportDialog}
        onRunImport={handleRunCatalogImport}
        importClasses={importClasses}
        importOnExisting={importOnExisting}
        onImportOnExistingChange={setImportOnExisting}
        onUndoBatch={() => void handleUndoImportBatch(false)}
        fileName={importFileName}
      />

      {deleteTarget ? (
        <Dialog
          title={`Delete ${deleteName}?`}
          onClose={closeDelete}
          busy={deleting}
          width={560}
          testId="delete-car"
          footer={
            <>
              <Btn onClick={closeDelete} disabled={deleting} data-testid="delete-keep">
                Keep it
              </Btn>
              {deleteLinked ? (
                <Btn
                  kind="dangerSolid"
                  busy={deleting}
                  disabled={deleteLoading || deleteWord.trim() !== FORCE_DELETE_WORD}
                  onClick={() => void confirmDelete(true)}
                  data-testid="delete-anyway"
                >
                  {deleting ? "Deleting…" : "Delete anyway"}
                </Btn>
              ) : (
                <Btn kind="dangerSolid" busy={deleting} disabled={deleteLoading} onClick={() => void confirmDelete(false)} data-testid="delete-confirm">
                  {deleting ? "Deleting…" : "Delete"}
                </Btn>
              )}
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <DangerCircle icon="delete" />
            <LinkedCard title="Still linked to it" deps={deleteDeps} loading={deleteLoading} />
            {deleteLinked ? (
              <>
                <p className="flex items-start gap-2 rounded-[16px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] px-4 py-3 text-[14px] leading-5 text-[var(--pdb-danger)]">
                  <PIcon name="info" className="mt-0.5 text-[18px]" />
                  Deleting also removes its service jobs and part matches. Fleet cars lose their link until matched again.
                </p>
                <TypeToConfirm word={FORCE_DELETE_WORD} value={deleteWord} onChange={setDeleteWord} disabled={deleting} testId="delete-type" />
              </>
            ) : null}
            {deleteError ? <ErrorLine>{deleteError}</ErrorLine> : null}
          </div>
        </Dialog>
      ) : null}

      {forceUndoOpen ? (
        <Dialog
          title="Undo this import?"
          onClose={closeForceUndo}
          busy={undoingBatch}
          width={560}
          testId="undo-import"
          footer={
            <>
              <Btn onClick={closeForceUndo} disabled={undoingBatch}>
                Cancel
              </Btn>
              <Btn
                kind="dangerSolid"
                busy={undoingBatch}
                disabled={forceUndoConfirmInput.trim() !== VEHICLE_CATALOG_UNDO_BATCH_CONFIRM_PHRASE}
                onClick={() => void confirmForceUndoBatch()}
                data-testid="undo-import-confirm"
              >
                Undo import
              </Btn>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <DangerCircle icon="undo" />
            <p className="flex items-center gap-1 text-[14px] text-[var(--pdb-muted)]">
              Every car this import added is deleted, with its service jobs and part matches.
            </p>
            <LinkedCard title="Other records use these cars" deps={forceUndoDeps} />
            <TypeToConfirm
              word={VEHICLE_CATALOG_UNDO_BATCH_CONFIRM_PHRASE}
              value={forceUndoConfirmInput}
              onChange={setForceUndoConfirmInput}
              disabled={undoingBatch}
              testId="undo-import-type"
            />
          </div>
        </Dialog>
      ) : null}
    </VehiclesFrame>
  );
}
