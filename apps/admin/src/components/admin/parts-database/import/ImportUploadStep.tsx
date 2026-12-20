// Stitch: Add parts screen 17 (Bulk upload: upload a file).
import { useState } from "react";
import { materialIconForArea } from "./importAreaIcons";
import { headerAlignmentSummary, type ImportColumnRow } from "./importCsvHeader";
import { ImportRemediationGuide } from "./ImportRemediationGuide";
import { ImportTemplateColumns } from "./ImportTemplateColumns";
import { Blob, Btn, FIELD, IconBtn, PIcon, areaWorld } from "../kit/pdbKit";

const CARD = "flex flex-col gap-4 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)] md:p-6";
const DOWNLOAD =
  "flex min-h-[48px] flex-col gap-1 rounded-[16px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] p-4 text-left transition hover:bg-[var(--pdb-raised)]";

export function ImportUploadStep({
  areaName,
  iconKey,
  partTypes,
  columnRows,
  onBackToAreas,
  onDownloadTemplate,
  onDownloadVehicles,
  onFile,
  onClearFile,
  onPasteCsv,
  onUploadAndCheck,
  checking,
  headerError,
  headerBlocked,
  fileName,
  rowCount,
  fileBytes,
  remediation,
}: {
  areaName: string;
  areaCode: string;
  iconKey?: string | null;
  sortOrder?: number;
  partTypes?: string[];
  templateVersion: number;
  columnRows: ImportColumnRow[];
  onBackToAreas?: () => void;
  onDownloadTemplate: () => void;
  onDownloadVehicles: () => void;
  onFile: (file: File) => void;
  onClearFile?: () => void;
  onPasteCsv?: (text: string) => void;
  onUploadAndCheck?: () => void;
  onRefreshHeaderCompare?: () => void;
  checking: boolean;
  headerError: string | null;
  headerBlocked?: boolean;
  fileName?: string | null;
  rowCount?: number;
  fileBytes?: number;
  remediation?: string[];
}) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const typesLine = partTypes?.length ? partTypes.join(" · ") : "None yet";
  const world = areaWorld(areaName, materialIconForArea(iconKey, areaName));
  const alignment = headerAlignmentSummary(
    columnRows,
    columnRows.filter((r) => r.status === "in_file" || r.status === "extra").map((r) => r.name),
  );
  const kb = fileBytes != null ? Math.max(1, Math.round(fileBytes / 1024)) : null;
  const missingOptional = columnRows.some((r) => r.status === "missing_optional");
  const hasPositions = columnRows.some((r) => r.name === "position" && r.status === "in_file");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {onBackToAreas ? (
          <Btn kind="quiet" icon="arrow_back" onClick={onBackToAreas}>
            All areas
          </Btn>
        ) : null}
        <div className="flex min-w-0 items-center gap-3">
          <Blob from={world.from} to={world.to} icon={world.icon} size={48} />
          <div className="flex min-w-0 flex-col">
            <h2 className="pdb-head truncate text-[22px] font-bold text-[var(--pdb-text)]">{areaName} import</h2>
            <p className="text-[14px] text-[var(--pdb-muted)]">Part types: {typesLine}</p>
          </div>
        </div>
      </div>

      <section className={CARD}>
        <div className="flex flex-col gap-1">
          <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">1. Get the template</h3>
          <p className="text-[14px] text-[var(--pdb-muted)]">Fill it in, then save the file as CSV (UTF-8).</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" className={DOWNLOAD} onClick={onDownloadTemplate}>
            <span className="flex items-center gap-2 text-[15px] font-semibold text-[var(--pdb-accent)]">
              <PIcon name="download" className="text-[20px]" />
              {areaName} template
            </span>
            <span className="text-[14px] text-[var(--pdb-muted)]">Column names, 3 example rows and help notes</span>
          </button>
          <button type="button" className={DOWNLOAD} onClick={onDownloadVehicles}>
            <span className="flex items-center gap-2 text-[15px] font-semibold text-[var(--pdb-accent)]">
              <PIcon name="download" className="text-[20px]" />
              Car list
            </span>
            <span className="text-[14px] text-[var(--pdb-muted)]">Every car version with its id. Use the ids to avoid wrong matches.</span>
          </button>
        </div>
        <ImportTemplateColumns rows={columnRows} areaName={areaName} />
      </section>

      <section className={CARD}>
        <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">2. Upload your file</h3>

        {!fileName ? (
          <label className="flex min-h-[48px] cursor-pointer flex-col items-center gap-2 rounded-[24px] border-2 border-dashed border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-8 text-center transition hover:border-[var(--pdb-primary)]">
            <PIcon name="cloud_upload" className="text-[32px] text-[var(--pdb-accent)]" />
            <span className="text-[15px] font-semibold text-[var(--pdb-text)]">Drop your {areaName} CSV file here, or tap to choose one</span>
            <span className="text-[14px] text-[var(--pdb-muted)]">Up to 5,000 rows and 5 MB</span>
            <input
              className="sr-only"
              type="file"
              accept=".csv,text/csv"
              disabled={checking}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = "";
              }}
            />
          </label>
        ) : (
          <div
            className={`flex items-center gap-3 rounded-[16px] border px-4 py-2 ${
              headerBlocked ? "border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)]" : "border-[var(--pdb-border)] bg-[var(--pdb-raised)]"
            }`}
          >
            <PIcon name="description" className="shrink-0 text-[22px] text-[var(--pdb-muted)]" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] font-semibold text-[var(--pdb-text)]">{fileName}</span>
              <span className="text-[14px] text-[var(--pdb-muted)]">
                {[kb != null ? `${kb} KB` : null, rowCount != null ? `${rowCount} rows` : null].filter(Boolean).join(" · ")}
              </span>
            </span>
            {onClearFile ? <IconBtn icon="close" label="Remove file" onClick={onClearFile} /> : null}
          </div>
        )}

        {fileName && !headerBlocked && alignment.fileLoaded ? (
          <p className={`flex items-start gap-2 text-[14px] ${alignment.ok ? "text-[var(--pdb-ok)]" : "text-[var(--pdb-warn)]"}`}>
            <PIcon name={alignment.ok ? "check_circle" : "info"} fill={alignment.ok} className="shrink-0 text-[18px]" />
            {alignment.ok
              ? `The columns match the ${areaName} template (${alignment.inFile} columns).`
              : `${alignment.inFile} columns in your file${
                  alignment.extra ? ` · ${alignment.extra} extra column${alignment.extra === 1 ? "" : "s"}` : ""
                }${missingOptional ? " · some optional columns left out (that's fine)" : ""}`}
          </p>
        ) : null}

        {fileName && !headerBlocked ? (
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: "Rows", value: rowCount ?? "—" },
              { label: "Positions", value: hasPositions ? "In the file" : "Not in the file (optional)" },
            ].map((tile) => (
              <div key={tile.label} className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-3">
                <span className="text-[14px] text-[var(--pdb-muted)]">{tile.label}</span>
                <span className="pdb-num text-[15px] text-[var(--pdb-text)]">{tile.value}</span>
              </div>
            ))}
          </div>
        ) : null}

        {headerBlocked && headerError ? (
          <div role="alert" className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] p-4">
            <h4 className="pdb-head text-[15px] font-bold text-[var(--pdb-danger)]">The columns don&apos;t match the {areaName} template.</h4>
            <p className="whitespace-pre-wrap text-[14px] text-[var(--pdb-text)]">{headerError}</p>
            <p className="text-[14px] text-[var(--pdb-muted)]">Fix these column names in your spreadsheet, then upload the file again.</p>
          </div>
        ) : null}

        {pasteOpen ? (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-2">
              <span className="text-[14px] font-semibold text-[var(--pdb-text)]">Paste your rows, with the column names as the first row</span>
              <textarea
                className={`${FIELD} min-h-[140px] py-3`}
                placeholder="vehicle,part_type,brand,part_number,…"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
              />
            </label>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Btn
                onClick={() => {
                  setPasteOpen(false);
                  setPasteText("");
                }}
              >
                Cancel
              </Btn>
              <Btn
                kind="primary"
                onClick={() => {
                  if (pasteText.trim() && onPasteCsv) onPasteCsv(pasteText);
                  setPasteOpen(false);
                }}
              >
                Use pasted rows
              </Btn>
            </div>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
          {!pasteOpen && onPasteCsv ? (
            <Btn icon="content_paste" onClick={() => setPasteOpen(true)}>
              Paste rows instead
            </Btn>
          ) : null}
          <Btn
            kind="primary"
            className="sm:ml-auto"
            busy={checking}
            disabled={!fileName || headerBlocked}
            onClick={onUploadAndCheck}
          >
            {checking ? "Uploading…" : "Upload and check"}
          </Btn>
        </div>
      </section>

      {remediation?.length ? <ImportRemediationGuide messages={remediation} /> : null}
    </div>
  );
}
