// Stitch: Add parts screen 17 (Bulk upload: template columns). Table on desktop, cards on phone.
import type { ImportColumnRow } from "./importCsvHeader";
import { Chip, type ChipTone } from "../kit/pdbKit";

function statusLabel(row: ImportColumnRow) {
  switch (row.status) {
    case "template":
      return "In template";
    case "in_file":
      return "In your file";
    case "missing_required":
      return "Missing, needed";
    case "missing_optional":
      return "Missing, optional";
    case "extra":
      return "Not in template";
    default:
      return row.status;
  }
}

function statusTone(row: ImportColumnRow): ChipTone {
  switch (row.status) {
    case "in_file":
      return "ok";
    case "missing_optional":
      return "warn";
    case "missing_required":
    case "extra":
      return "warn";
    default:
      return "plain";
  }
}

function statusIcon(row: ImportColumnRow) {
  if (row.status === "in_file") return "check";
  if (row.status === "missing_required" || row.status === "extra") return "error";
  return undefined;
}

function rowEdge(row: ImportColumnRow) {
  switch (row.status) {
    case "in_file":
      return "border-l-4 border-l-[var(--pdb-ok)]";
    case "missing_required":
      return "border-l-4 border-l-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)]";
    case "missing_optional":
      return "border-l-4 border-l-[var(--pdb-warn)]";
    case "extra":
      return "border-l-4 border-l-[var(--pdb-danger-border)]";
    default:
      return "border-l-4 border-l-transparent";
  }
}

function needLabel(row: ImportColumnRow) {
  if (row.status === "extra") return "Remove it";
  return row.required ? "Needed" : "Optional";
}

export function ImportTemplateColumns({ rows, areaName }: { rows: ImportColumnRow[]; areaName?: string }) {
  const templateCount = rows.filter((r) => r.status !== "extra").length;
  const inFile = rows.filter((r) => r.status === "in_file").length;
  const fileLoaded = rows.some((r) => r.status !== "template");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h4 className="pdb-head text-[15px] font-bold text-[var(--pdb-text)]">Columns in this template</h4>
          {areaName ? (
            <p className="text-[14px] text-[var(--pdb-muted)]">
              {fileLoaded
                ? `Compared with your file: ${inFile} of ${templateCount} columns found.`
                : `All ${templateCount} columns. Upload a file to compare.`}
            </p>
          ) : null}
        </div>
        <Chip>{templateCount} columns</Chip>
      </div>

      {/* Phone: one card per column. */}
      <ul className="flex flex-col gap-2 md:hidden">
        {rows.map((row) => (
          <li
            key={`${row.status}-${row.name}`}
            className={`flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-3 ${rowEdge(row)}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[15px] font-semibold text-[var(--pdb-text)]">{row.name}</span>
              <Chip tone={statusTone(row)} icon={statusIcon(row)}>{statusLabel(row)}</Chip>
            </div>
            {row.rawHeader && row.rawHeader !== row.name ? (
              <span className="text-[14px] text-[var(--pdb-muted)]">Your file calls it &quot;{row.rawHeader}&quot;</span>
            ) : null}
            <span className="text-[14px] text-[var(--pdb-muted)]">
              {needLabel(row)}
              {row.format ? ` · ${row.format}` : ""}
            </span>
          </li>
        ))}
      </ul>

      {/* Tablet and desktop: table. */}
      <div className="hidden overflow-x-auto rounded-[16px] border border-[var(--pdb-border)] md:block">
        <table className="w-full text-left text-[14px]">
          <thead className="bg-[var(--pdb-raised)] text-[14px] font-semibold text-[var(--pdb-muted)]">
            <tr>
              <th className="px-4 py-3">Column</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Needed?</th>
              <th className="px-4 py-3">What to put in it</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.status}-${row.name}`} className={`border-t border-[var(--pdb-border)] ${rowEdge(row)}`}>
                <td className="px-4 py-2.5 font-semibold text-[var(--pdb-text)]">
                  {row.name}
                  {row.rawHeader && row.rawHeader !== row.name ? (
                    <span className="block text-[13px] font-normal text-[var(--pdb-muted)]">as &quot;{row.rawHeader}&quot;</span>
                  ) : null}
                </td>
                <td className="px-4 py-2.5">
                  <Chip tone={statusTone(row)} icon={statusIcon(row)}>{statusLabel(row)}</Chip>
                </td>
                <td className={`px-4 py-2.5 ${row.status === "extra" ? "font-semibold text-[var(--pdb-danger)]" : "text-[var(--pdb-text)]"}`}>
                  {needLabel(row)}
                </td>
                <td className="px-4 py-2.5 text-[var(--pdb-muted)]">{row.format}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
