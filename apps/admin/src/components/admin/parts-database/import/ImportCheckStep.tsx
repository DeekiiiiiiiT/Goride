// Stitch: Add parts screen 19 (Bulk upload: check rows).
import { useMemo, useState } from "react";
import { ImportCheckKpis } from "./ImportCheckKpis";
import { ImportLineInspector, type ImportRowInspectPayload } from "./ImportLineInspector";
import { ImportRowTable } from "./ImportRowTable";
import { Btn, FIELD, PIcon, Pill, SearchBox } from "../kit/pdbKit";
import { fetchImportRowInspect, type ImportBatchSummary } from "./partsImportApi";

export { ImportCheckKpis } from "./ImportCheckKpis";
export { ImportRowTable } from "./ImportRowTable";
export { ImportRowExpanded } from "./ImportRowExpanded";

type BatchCounts = {
  rows_total?: number;
  rows_valid?: number;
  rows_labelled?: number;
  rows_error?: number;
  rows_duplicate?: number;
  rows_unchanged?: number;
  checked_at?: string | null;
};

const STATUS_TABS = [
  { key: "", label: "All" },
  { key: "valid", label: "Ready" },
  { key: "labelled", label: "Ready, needs a label" },
  { key: "error", label: "Problems" },
  { key: "duplicate", label: "Repeated rows" },
  { key: "unchanged", label: "Unchanged" },
] as const;

/** Issue codes come from the checker (e.g. MISSING_FIELD); show them as plain words. */
function plainIssue(code: string) {
  const t = code.replace(/_/g, " ").toLowerCase().trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function ImportCheckStep({
  batchId,
  fileName,
  areaName,
  batch,
  rows,
  total,
  importableCount,
  batchSummary,
  onSelectAllAccepted,
  priorImport,
  onFilterChange,
  onPromote,
  promoting,
  onExportRaw,
  onAuditTrail,
  onCheckAgain,
  onCancel,
  onDownloadFailed,
  onPatchRow,
  onToggleAccepted,
  onViewPriorImport,
  pageOffset,
  pageLimit,
  onPagePrev,
  onPageNext,
}: {
  batchId: string;
  batchCode: string;
  fileName?: string;
  areaName?: string;
  templateVersion?: number;
  batch?: BatchCounts;
  rows: Array<Record<string, unknown>>;
  total?: number;
  importableCount: number;
  batchSummary?: ImportBatchSummary | null;
  onSelectAllAccepted?: (accepted: boolean) => void;
  priorImport?: Record<string, unknown> | null;
  onFilterChange?: (params: { status?: string; issue?: string; q?: string }) => void;
  onPromote: () => void;
  promoting: boolean;
  onExportRaw?: () => void;
  onAuditTrail?: () => void;
  onCheckAgain?: () => void;
  /** Leave this check without importing and go back to the area picker. */
  onCancel?: () => void;
  onDownloadFailed?: () => void;
  onPatchRow?: (lineNo: number) => void;
  onToggleAccepted?: (lineNo: number, accepted: boolean) => void;
  onViewPriorImport?: () => void;
  pageOffset?: number;
  pageLimit?: number;
  onPagePrev?: () => void;
  onPageNext?: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState("");
  const [issueFilter, setIssueFilter] = useState("");
  const [search, setSearch] = useState("");
  const [inspectLine, setInspectLine] = useState<number | null>(null);
  const [inspectPayload, setInspectPayload] = useState<ImportRowInspectPayload | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  async function openInspector(lineNo: number) {
    setInspectLine(lineNo);
    setInspectLoading(true);
    setInspectPayload(null);
    try {
      const data = await fetchImportRowInspect(batchId, lineNo);
      setInspectPayload(data as ImportRowInspectPayload);
    } catch (e) {
      setInspectPayload({ error: e instanceof Error ? e.message : "Couldn't load this row." });
    } finally {
      setInspectLoading(false);
    }
  }

  const counts = useMemo(() => {
    const sc = batchSummary?.statusCounts ?? {};
    return {
      all: batchSummary?.rowsTotal ?? batch?.rows_total ?? total ?? rows.length,
      valid: Number(sc.valid ?? batch?.rows_valid ?? 0),
      labelled: Number(sc.labelled ?? batch?.rows_labelled ?? 0),
      error: Number(sc.error ?? batch?.rows_error ?? 0),
      duplicate: Number(sc.duplicate ?? batch?.rows_duplicate ?? 0),
      unchanged: Number(sc.unchanged ?? batch?.rows_unchanged ?? 0),
    };
  }, [batch, batchSummary, rows, total]);

  const issueOptions = useMemo(() => {
    if (batchSummary?.issueCounts?.length) {
      return batchSummary.issueCounts.map((i) => [i.code, i.count] as const);
    }
    const map = new Map<string, number>();
    for (const row of rows) {
      const issues = row.issues as Array<{ code?: string; message?: string }> | undefined;
      for (const issue of issues ?? []) {
        const key = issue.code ?? issue.message ?? "Issue";
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [batchSummary, rows]);

  const actions = batchSummary?.actions ?? {};
  const willCreate = Number(actions.create_part ?? 0);
  const willAddFits = Number(actions.add_fit ?? 0);
  const willUpdate = Number(actions.update_part ?? 0) + Number(actions.update_fit ?? 0);

  const titleFile = fileName || "your file";
  const checkedAt = batch?.checked_at ?? batchSummary?.checkedAt ?? null;
  const checkedLabel = checkedAt ? new Date(String(checkedAt)).toLocaleString() : null;

  function applyFilters(next: { status?: string; issue?: string; q?: string }) {
    onFilterChange?.(next);
  }

  function tabCount(key: string) {
    if (key === "") return counts.all;
    if (key === "valid") return counts.valid;
    if (key === "labelled") return counts.labelled;
    if (key === "error") return counts.error;
    if (key === "duplicate") return counts.duplicate;
    return counts.unchanged;
  }

  const hasSecondary = Boolean(onDownloadFailed || onCheckAgain || onCancel);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="pdb-head truncate text-[22px] font-bold text-[var(--pdb-text)]">Check rows in {titleFile}</h2>
          <p className="text-[14px] text-[var(--pdb-muted)]">
            {[areaName, `${counts.all} rows`, checkedLabel ? `checked ${checkedLabel}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        {onExportRaw || onAuditTrail ? (
          <div className="flex flex-wrap gap-2">
            {onExportRaw ? (
              <Btn icon="download" onClick={onExportRaw}>
                Download my file
              </Btn>
            ) : null}
            {onAuditTrail ? (
              <Btn icon="history" onClick={onAuditTrail}>
                Activity log
              </Btn>
            ) : null}
          </div>
        ) : null}
      </div>

      {priorImport?.promoted_at ? (
        <div className="flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-warn-bg)] p-4 text-[14px] text-[var(--pdb-text)] sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2">
            <PIcon name="info" className="shrink-0 text-[18px] text-[var(--pdb-warn)]" />
            This file was already imported on {new Date(String(priorImport.promoted_at)).toLocaleString()}.
          </span>
          {onViewPriorImport ? <Btn onClick={onViewPriorImport}>See that import</Btn> : null}
        </div>
      ) : null}

      <section className="flex flex-col gap-4 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)] md:p-5">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Show rows">
          {STATUS_TABS.map((tab) => (
            <Pill
              key={tab.key || "all"}
              on={statusFilter === tab.key}
              onClick={() => {
                setStatusFilter(tab.key);
                applyFilters({ status: tab.key || undefined, issue: issueFilter || undefined, q: search || undefined });
              }}
            >
              {tab.label} ({tabCount(tab.key)})
            </Pill>
          ))}
        </div>
        <p className="text-[15px] text-[var(--pdb-text)]">
          Will create {willCreate} parts · add {willAddFits} fits · update {willUpdate}
        </p>
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <label className="flex flex-col gap-1 md:w-64">
            <span className="text-[14px] font-semibold text-[var(--pdb-muted)]">Problem type</span>
            <select
              className={FIELD}
              value={issueFilter}
              onChange={(e) => {
                setIssueFilter(e.target.value);
                applyFilters({ status: statusFilter || undefined, issue: e.target.value || undefined, q: search || undefined });
              }}
            >
              <option value="">All problems ({issueOptions.reduce((s, [, c]) => s + c, 0) || counts.error})</option>
              {issueOptions.map(([code, c]) => (
                <option key={code} value={code}>
                  {plainIssue(code)} ({c})
                </option>
              ))}
            </select>
          </label>
          <div className="flex-1">
            <SearchBox
              label="Search rows"
              placeholder="Search car or part number…"
              value={search}
              onChange={setSearch}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  applyFilters({ status: statusFilter || undefined, issue: issueFilter || undefined, q: search || undefined });
                }
              }}
            />
          </div>
          {onSelectAllAccepted ? (
            <Btn icon="done_all" onClick={() => onSelectAllAccepted(true)}>
              Tick all ready rows
            </Btn>
          ) : null}
        </div>
      </section>

      <ImportCheckKpis valid={counts.valid + counts.labelled} total={counts.all} errors={counts.error} />
      <ImportRowTable
        rows={rows}
        total={total}
        onPatchRow={onPatchRow}
        onToggleAccepted={onToggleAccepted}
        onInspectLine={(lineNo) => { void openInspector(lineNo); }}
        pageOffset={pageOffset}
        pageLimit={pageLimit}
        onPagePrev={onPagePrev}
        onPageNext={onPageNext}
      />
      {inspectLine != null ? (
        <ImportLineInspector
          lineNo={inspectLine}
          payload={inspectPayload}
          loading={inspectLoading}
          onRetry={() => { void openInspector(inspectLine); }}
          onCheckRow={onPatchRow ? () => onPatchRow(inspectLine) : undefined}
          onDismiss={() => {
            setInspectLine(null);
            setInspectPayload(null);
          }}
        />
      ) : null}
      <div className="sticky bottom-0 z-10 flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)] md:flex-row md:items-center md:justify-between">
        <p className="flex items-start gap-2 text-[14px] text-[var(--pdb-muted)] md:max-w-md">
          <PIcon name="info" className="shrink-0 text-[18px] text-[var(--pdb-accent)]" />
          Rows with problems are left out. You can import the ready rows now and fix the rest later.
        </p>
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
          {hasSecondary ? (
            <div className={`${moreOpen ? "flex" : "hidden"} flex-col gap-2 md:flex md:flex-row md:flex-wrap`}>
              {onDownloadFailed ? (
                <Btn icon="download" onClick={onDownloadFailed}>
                  Download problem rows ({counts.error})
                </Btn>
              ) : null}
              {onCheckAgain ? (
                <Btn icon="sync" onClick={onCheckAgain}>
                  Check again
                </Btn>
              ) : null}
              {onCancel ? (
                <Btn disabled={promoting} onClick={onCancel}>
                  Cancel
                </Btn>
              ) : null}
            </div>
          ) : null}
          <div className="flex gap-2">
            {hasSecondary ? (
              <Btn
                kind="quiet"
                className="md:hidden"
                aria-label={moreOpen ? "Fewer actions" : "More actions"}
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                <PIcon name={moreOpen ? "expand_more" : "more_horiz"} className="text-[22px]" />
              </Btn>
            ) : null}
            <Btn kind="primary" className="flex-1" busy={promoting} disabled={importableCount === 0} onClick={onPromote}>
              {promoting ? "Importing…" : `Import ${importableCount} rows`}
              {!promoting ? <PIcon name="arrow_forward" className="text-[18px]" /> : null}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
