// Stitch: vehicles desktop 30–32 / phone 33–35 — Import a file: check it → importing → done.
import React, { useEffect, useId, useRef, type ReactNode } from "react";
import type {
  CatalogImportOnExisting,
  CatalogImportRowClass,
  ParsedCatalogImportRow,
} from "../../../utils/vehicleCatalogCsvImport";
import { Btn, CloseX, InfoTip, PIcon } from "../parts-database/kit/pdbKit";
import { Bar, Code } from "./vehicles-stitch/vehKit";

export type VehicleCatalogImportStep = "preview" | "importing" | "result";

export type VehicleCatalogImportOutcome = {
  imported: number;
  updated: number;
  /** Rows matching a car already in the catalog that were left untouched. */
  skipped?: number;
  /** Second copies of the same car inside the file (never sent). */
  inFileDuplicates?: number;
  failed: number;
  errors: string[];
  /** Present when API accepted rows but omitted columns the CSV had (remote DB / Edge out of date). */
  schemaWarnings: string[];
  importBatchId?: string;
};

export type VehicleCatalogImportDialogProps = {
  open: boolean;
  importStep: VehicleCatalogImportStep;
  importPreview: ParsedCatalogImportRow[] | null;
  /** Headers with no alias — blocks Import until removed or aliases registered. */
  unknownHeaders: string[];
  importProgress: { current: number; total: number } | null;
  importOutcome: VehicleCatalogImportOutcome | null;
  importBatchId?: string | null;
  undoingBatch?: boolean;
  onOpenChange: (open: boolean) => void;
  onClose: () => void;
  onRunImport: () => void;
  onUndoBatch?: () => void;
  /** Per-row duplicate check against the file and the loaded catalog. */
  importClasses?: Map<number, CatalogImportRowClass> | null;
  importOnExisting?: CatalogImportOnExisting;
  onImportOnExistingChange?: (v: CatalogImportOnExisting) => void;
  /** The picked file's name, shown under the title. */
  fileName?: string | null;
};

const fmt = (n: number) => n.toLocaleString("en-GB");

function CountTile({ label, value, dot, testId }: { label: string; value: number; dot: string; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4">
      <span className="flex items-center gap-2 text-[12px] font-semibold text-[var(--pdb-muted)]">
        {dot ? <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: dot }} /> : null}
        {label}
      </span>
      <span className="pdb-num text-[28px] font-bold leading-none text-[var(--pdb-text)]">{fmt(value)}</span>
    </div>
  );
}

function CountRow({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex min-h-[40px] items-center justify-between gap-3 border-b border-[var(--pdb-border)] text-[14px] last:border-b-0">
      <span>{label}</span>
      <span className="pdb-num font-semibold">{fmt(value)}</span>
    </li>
  );
}

function RaisedCard({ title, children, tone = "plain", testId, right }: { title: ReactNode; children: ReactNode; tone?: "plain" | "warn" | "danger"; testId?: string; right?: ReactNode }) {
  const look =
    tone === "warn"
      ? "border-transparent bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]"
      : tone === "danger"
        ? "border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]"
        : "border-[var(--pdb-border)] bg-[var(--pdb-raised)] text-[var(--pdb-text)]";
  return (
    <section data-testid={testId} className={`flex flex-col gap-2 rounded-[20px] border p-4 ${look}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="pdb-head flex items-center gap-2 text-[15px] font-bold">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Circle({ tone, icon, spin }: { tone: "ok" | "warn" | "danger" | "violet"; icon: string; spin?: boolean }) {
  const look =
    tone === "ok"
      ? "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"
      : tone === "warn"
        ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]"
        : tone === "danger"
          ? "bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]"
          : "bg-gradient-to-br from-[#6d4aff] to-[#a855f7] text-[#ffffff]";
  return (
    <span className={`relative mx-auto flex h-20 w-20 items-center justify-center rounded-full ${look}`}>
      {spin ? <span className="absolute inset-[-6px] animate-spin rounded-full border-4 border-transparent border-t-[var(--pdb-primary)] motion-reduce:animate-none" /> : null}
      <PIcon name={icon} className="text-[36px]" />
    </span>
  );
}

function SwitchRow({ label, on, onChange, tip, testId }: { label: string; on: boolean; onChange: (on: boolean) => void; tip?: string; testId?: string }) {
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-3 px-1">
      <span className="flex items-center gap-1 text-[14px] text-[var(--pdb-text)]">
        {label}
        {tip ? <InfoTip text={tip} /> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        data-testid={testId}
        onClick={() => onChange(!on)}
        className="flex h-12 w-14 shrink-0 items-center justify-center"
      >
        <span className={`relative block h-7 w-12 rounded-full transition ${on ? "bg-[var(--pdb-primary)]" : "bg-[var(--pdb-border)]"}`}>
          <span className={`absolute top-1 block h-5 w-5 rounded-full bg-[#ffffff] shadow transition-all ${on ? "left-6" : "left-1"}`} />
        </span>
      </button>
    </div>
  );
}

export function VehicleCatalogImportDialog({
  open,
  importStep,
  importPreview,
  unknownHeaders,
  importProgress,
  importOutcome,
  undoingBatch,
  onOpenChange,
  onClose,
  onRunImport,
  onUndoBatch,
  importClasses,
  importOnExisting = "skip",
  onImportOnExistingChange,
  fileName,
}: VehicleCatalogImportDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const locked = importStep === "importing" || Boolean(undoingBatch);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const modals = document.querySelectorAll("[aria-modal=\"true\"]");
      if (modals.length && modals[modals.length - 1] !== panelRef.current) return; // e.g. the Undo import dialog on top
      e.stopPropagation();
      if (!locked) onOpenChange(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, locked, onOpenChange]);

  if (!open) return null;

  const hasUnknown = unknownHeaders.length > 0;
  const classCount = (kind: CatalogImportRowClass["kind"]) =>
    importClasses ? [...importClasses.values()].filter((c) => c.kind === kind).length : 0;
  const newCount = classCount("new");
  const existingCount = classCount("existing");
  const inFileDupCount = classCount("duplicate_in_file");
  const withIdCount = classCount("has_id");
  const parseErrors = importPreview?.filter((r) => r.parseError) ?? [];
  const willSend =
    importPreview?.filter((r) => {
      if (!r.payload) return false;
      const k = importClasses?.get(r.rowIndex)?.kind;
      if (k === "duplicate_in_file") return false;
      if (k === "existing" && importOnExisting === "skip") return false;
      return true;
    }).length ?? 0;
  const willUpdate = withIdCount + (importOnExisting === "update" ? existingCount : 0);
  const skippedCount = parseErrors.length + inFileDupCount + (importOnExisting === "skip" ? existingCount : 0);

  let body: ReactNode = null;
  let footer: ReactNode = null;
  let header: ReactNode = null;

  if (importStep === "preview" && importPreview) {
    header = (
      <div className="flex items-start justify-between gap-4 px-6 pt-6 md:px-8 md:pt-8">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h2 id={titleId} className="pdb-head text-[22px] font-bold leading-7">
              Import cars
            </h2>
            <InfoTip text="The file needs Make, Model and Production start year. Vehicle class (car or motorcycle) is optional and defaults to car. Use Export CSV for a file in the right shape. Rows that carry an ID update that car." />
          </div>
          {fileName ? <p className="truncate text-[13px] text-[var(--pdb-muted)]">{fileName}</p> : null}
        </div>
        <CloseX onClick={onClose} />
      </div>
    );
    body = (
      <div className="flex flex-col gap-4" data-testid="import-check">
        {hasUnknown ? (
          <RaisedCard
            tone="danger"
            testId="import-unknown-columns"
            title={
              <>
                <PIcon name="block" className="text-[18px]" />
                Columns we don't know — can't import yet
              </>
            }
            right={<InfoTip text="These column names aren't recognised, so their values would be lost. Remove them from the file (or have the names added), then pick the file again." />}
          >
            <div className="flex flex-wrap gap-2">
              {unknownHeaders.map((h) => (
                <Code key={h}>{h}</Code>
              ))}
            </div>
          </RaisedCard>
        ) : null}
        <div className="grid grid-cols-3 gap-3">
          <CountTile label="Ready" value={willSend} dot="#10b981" testId="import-ready" />
          <CountTile label="Will update" value={willUpdate} dot="#0ea5e9" testId="import-will-update" />
          <CountTile label="Skipped" value={skippedCount} dot="#94a3b8" testId="import-skipped" />
        </div>
        {importClasses ? (
          <RaisedCard title="Already on file?" testId="import-duplicates">
            <ul className="flex flex-col">
              <CountRow label="New" value={newCount} />
              <CountRow label="Already on file" value={existingCount} />
              <CountRow label="Twice in this file" value={inFileDupCount} />
              {withIdCount > 0 ? <CountRow label="Has its own ID (updates that car)" value={withIdCount} /> : null}
            </ul>
            <p className="flex items-center gap-1 text-[12px] text-[var(--pdb-muted)]">
              <PIcon name="info" className="text-[16px]" />
              Same car = same maker, model, update, trim, frame code, engine code and first year.
            </p>
          </RaisedCard>
        ) : null}
        {importClasses && existingCount > 0 && onImportOnExistingChange ? (
          <SwitchRow
            label="Update cars already on file with this file's values"
            tip="Blank cells keep the value already on file. Off: cars already on file are skipped."
            on={importOnExisting === "update"}
            onChange={(on) => onImportOnExistingChange(on ? "update" : "skip")}
            testId="import-update-switch"
          />
        ) : null}
        {parseErrors.length ? (
          <RaisedCard title="Problems" testId="import-problems">
            <ul className="flex max-h-[min(200px,40vh)] flex-col overflow-y-auto">
              {parseErrors.map((r) => (
                <li key={r.rowIndex} className="flex min-h-[40px] items-center gap-2 border-b border-[var(--pdb-border)] text-[14px] last:border-b-0">
                  <PIcon name="error" className="text-[18px] text-[var(--pdb-danger)]" />
                  Line {r.rowIndex}: {r.parseError}
                </li>
              ))}
            </ul>
          </RaisedCard>
        ) : null}
      </div>
    );
    footer = (
      <>
        <Btn onClick={onClose} data-testid="import-cancel">
          Cancel
        </Btn>
        <Btn
          kind="primary"
          onClick={() => void onRunImport()}
          disabled={hasUnknown || !importPreview.some((r) => r.payload)}
          data-testid="import-run"
        >
          {willSend > 0 ? `Import ${fmt(willSend)}` : "Import"}
        </Btn>
      </>
    );
  } else if (importStep === "importing") {
    const cur = importProgress?.current ?? 0;
    const total = importProgress?.total ?? 0;
    header = (
      <h2 id={titleId} className="sr-only">
        Importing…
      </h2>
    );
    body = (
      <div className="flex flex-col items-center gap-5 py-6 text-center md:py-4" data-testid="import-progress" aria-live="polite">
        <Circle tone="violet" icon="upload" spin />
        <p className="pdb-head text-[22px] font-bold">Importing…</p>
        {total > 0 ? (
          <>
            <p className="pdb-num text-[40px] font-extrabold leading-none">
              {fmt(cur)} of {fmt(total)}
            </p>
            <div className="w-full max-w-[400px]">
              <Bar value={cur} total={total} colour="linear-gradient(90deg,#6d4aff,#a855f7)" />
            </div>
          </>
        ) : null}
        <p className="flex items-center gap-1 text-[14px] text-[var(--pdb-muted)]">
          Keep this window open.
          <InfoTip text="Progress is saved as it goes: if it stops, pick the same file again to carry on where it left off." />
        </p>
      </div>
    );
  } else if (importStep === "result" && importOutcome) {
    const o = importOutcome;
    const changed = o.imported + o.updated;
    const variant: "done" | "nothing" | "partial" | "failed" =
      o.failed === 0 ? (changed > 0 ? "done" : "nothing") : changed > 0 ? "partial" : "failed";
    const head = {
      done: { tone: "ok" as const, icon: "check", title: "Import done" },
      nothing: { tone: "warn" as const, icon: "info", title: "Nothing new to add" },
      partial: { tone: "warn" as const, icon: "warning", title: "Partly imported" },
      failed: { tone: "danger" as const, icon: "close", title: "Import failed" },
    }[variant];
    const skippedAll = (o.skipped ?? 0) + (o.inFileDuplicates ?? 0);
    header = <h2 id={titleId} className="sr-only">{head.title}</h2>;
    body = (
      <div className="flex flex-col gap-4 pt-2" data-testid={`import-result-${variant}`}>
        <Circle tone={head.tone} icon={head.icon} />
        <p className="pdb-head text-center text-[22px] font-bold">{head.title}</p>
        <div className="grid grid-cols-3 gap-3">
          <CountTile label="Added" value={o.imported} dot="" testId="import-added" />
          <CountTile label="Updated" value={o.updated} dot="" testId="import-updated" />
          <CountTile label="Skipped" value={skippedAll} dot="" testId="import-result-skipped" />
        </div>
        {variant === "nothing" ? (
          <p className="text-center text-[14px] text-[var(--pdb-muted)]">
            {fmt(o.skipped ?? 0)} car{(o.skipped ?? 0) === 1 ? " was" : "s were"} already on file and left as they were
            {(o.inFileDuplicates ?? 0) > 0 ? `; ${fmt(o.inFileDuplicates ?? 0)} repeated row${o.inFileDuplicates === 1 ? "" : "s"} in the file were ignored` : ""}.
          </p>
        ) : null}
        {o.schemaWarnings.length > 0 ? (
          <RaisedCard
            tone="warn"
            testId="import-columns-not-stored"
            title={
              <>
                <PIcon name="warning" className="text-[18px]" />
                Some columns weren't saved
              </>
            }
            right={<InfoTip text={o.schemaWarnings.join(" ")} label="How to fix it" />}
          >
            <p className="text-[13px]">The cars were saved, but some of the file's values came back empty. The (i) says how to fix it.</p>
          </RaisedCard>
        ) : null}
        {o.errors.length > 0 ? (
          <RaisedCard
            tone={variant === "failed" ? "danger" : "warn"}
            testId="import-errors"
            title={
              <>
                <PIcon name="warning" className="text-[18px]" />
                {fmt(o.failed)} row{o.failed === 1 ? " wasn't" : "s weren't"} added
              </>
            }
          >
            <ul className="flex max-h-[min(220px,40vh)] list-disc flex-col gap-1 overflow-y-auto pl-5 text-[13px]">
              {o.errors.map((line, idx) => (
                <li key={`${idx}-${line.slice(0, 24)}`}>{line}</li>
              ))}
            </ul>
          </RaisedCard>
        ) : null}
      </div>
    );
    footer = (
      <>
        {onUndoBatch && changed > 0 ? (
          <Btn kind="danger" busy={undoingBatch} onClick={() => onUndoBatch()} className="md:mr-auto" data-testid="import-undo">
            {undoingBatch ? "Undoing…" : "Undo this import"}
          </Btn>
        ) : null}
        <Btn kind="primary" onClick={onClose} disabled={undoingBatch} data-testid="import-done">
          Done
        </Btn>
      </>
    );
  }

  return (
    <div className="pdb fixed inset-0 z-[70] flex bg-[var(--pdb-overlay)] backdrop-blur-sm md:items-center md:justify-center md:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={importStep === "importing" || undefined}
        ref={panelRef}
        data-testid="import-dialog"
        className={`flex h-full w-full flex-col bg-[var(--pdb-solid)] text-[var(--pdb-text)] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] md:h-auto md:max-h-[92vh] md:rounded-[32px] ${
          importStep === "preview" ? "md:max-w-[720px]" : "md:max-w-[560px]"
        }`}
      >
        {header}
        <div className={`flex-1 overflow-y-auto px-6 py-4 md:px-8 ${importStep === "preview" ? "" : "flex flex-col justify-center md:block md:pt-8"}`}>{body}</div>
        {footer ? (
          <div className="flex flex-col-reverse gap-3 border-t border-[var(--pdb-border)] px-6 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-4 md:flex-row md:justify-end md:border-t-0 md:px-8 md:pb-8">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
