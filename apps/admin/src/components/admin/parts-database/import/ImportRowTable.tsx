// Stitch: Add parts screen 19 (Bulk upload: check rows list). Table on desktop, cards on phone.
import { Fragment, useState } from "react";
import { ImportRowExpanded } from "./ImportRowExpanded";
import { Btn, Chip, PIcon, RowBtn } from "../kit/pdbKit";

function statusChip(status: string) {
  switch (status) {
    case "valid":
      return <Chip tone="ok" icon="check">Ready</Chip>;
    case "labelled":
      return <Chip tone="ok">Ready, needs a label</Chip>;
    case "error":
      return <Chip tone="warn" icon="error">Problem</Chip>;
    case "duplicate":
      return <Chip tone="slate">Repeated row</Chip>;
    case "unchanged":
      return <Chip>Unchanged</Chip>;
    default:
      return <Chip>{status || "—"}</Chip>;
  }
}

function matchLabel(matchType: string | undefined) {
  const v = matchType?.trim().toLowerCase();
  if (!v) return "—";
  if (v.includes("oem")) return "Maker part";
  if (v.includes("after")) return "Aftermarket";
  return v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, " ");
}

const CHECKBOX = "h-5 w-5 accent-[var(--pdb-primary)]";

export function ImportRowTable({
  rows,
  total,
  onPatchRow,
  onToggleAccepted,
  onInspectLine,
  onPagePrev,
  onPageNext,
  pageOffset,
  pageLimit,
}: {
  rows: Array<Record<string, unknown>>;
  total?: number;
  onPatchRow?: (lineNo: number) => void;
  onToggleAccepted?: (lineNo: number, accepted: boolean) => void;
  onInspectLine?: (lineNo: number) => void;
  onPagePrev?: () => void;
  onPageNext?: () => void;
  pageOffset?: number;
  pageLimit?: number;
}) {
  const [expanded, setExpanded] = useState<number | null>(null);
  const allAccepted = rows.length > 0 && rows.every((r) => r.accepted !== false);
  const atEnd = total != null && pageOffset != null && pageLimit != null && pageOffset + pageLimit >= total;

  function toggleAll() {
    const next = !allAccepted;
    for (const row of rows) {
      const lineNo = Number(row.line_no);
      if (Number.isFinite(lineNo)) onToggleAccepted?.(lineNo, next);
    }
  }

  const view = rows.map((row) => {
    const raw = row.raw as Record<string, string> | undefined;
    const normalized = row.normalized as Record<string, unknown> | undefined;
    const issues = row.issues as Array<{ code?: string; message?: string }> | undefined;
    const lineNo = Number(row.line_no);
    const status = String(row.status ?? "");
    const vehicleLabel =
      (normalized?.vehicle_label as string | undefined) ?? (row.vehicle_label as string | undefined) ?? raw?.vehicle ?? "—";
    return {
      row,
      raw,
      issues,
      lineNo,
      status,
      vehicleLabel,
      unresolved: !row.vehicle_catalog_id && status === "error",
      canTick: status === "valid" || status === "labelled",
      place: [raw?.position, raw?.side].filter(Boolean).join(" · "),
      note: issues?.[0]?.message ?? issues?.[0]?.code ?? "",
    };
  });

  if (rows.length === 0) {
    return (
      <div className="rounded-[24px] border-2 border-dashed border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-6 py-10 text-center text-[15px] text-[var(--pdb-muted)]">
        No rows match this filter.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Phone: one card per row. */}
      <div className="flex flex-col gap-3 md:hidden">
        <label className="flex min-h-[48px] items-center gap-3 px-1 text-[15px] font-semibold text-[var(--pdb-text)]">
          <input type="checkbox" className={CHECKBOX} checked={allAccepted} onChange={toggleAll} aria-label="Select all rows" />
          Tick all rows on this page
        </label>
        {view.map((v) => (
          <article
            key={String(v.row.line_no)}
            className={`flex flex-col gap-3 rounded-[24px] border bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)] ${
              v.status === "error" ? "border-[var(--pdb-warn)]" : "border-[var(--pdb-border)]"
            } ${v.status === "duplicate" ? "opacity-70" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <label className="flex min-h-[48px] items-center gap-3">
                <input
                  type="checkbox"
                  className={CHECKBOX}
                  checked={v.row.accepted !== false}
                  disabled={!v.canTick}
                  onChange={(e) => onToggleAccepted?.(v.lineNo, e.target.checked)}
                  aria-label={`Include row ${v.lineNo}`}
                />
                <span className="text-[14px] text-[var(--pdb-muted)]">Row {String(v.row.line_no)}</span>
              </label>
              {statusChip(v.status)}
            </div>
            <div className="flex flex-col gap-1">
              <span className={`flex items-center gap-1 text-[15px] font-semibold ${v.unresolved ? "text-[var(--pdb-danger)]" : "text-[var(--pdb-text)]"}`}>
                {v.unresolved ? <PIcon name="link_off" className="text-[18px]" /> : null}
                {v.vehicleLabel}
              </span>
              <span className="text-[14px] text-[var(--pdb-muted)]">
                {[v.raw?.part_type ?? v.raw?.job, [v.raw?.brand, v.raw?.part_number].filter(Boolean).join(" "), matchLabel(v.raw?.match_type), v.place]
                  .filter((x) => x && x !== "—")
                  .join(" · ")}
              </span>
              {v.note ? <span className="text-[14px] text-[var(--pdb-warn)]">{v.note}</span> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {v.issues?.length ? (
                <RowBtn aria-expanded={expanded === v.lineNo} onClick={() => setExpanded(expanded === v.lineNo ? null : v.lineNo)}>
                  {expanded === v.lineNo ? "Hide problem" : "Show problem"}
                </RowBtn>
              ) : null}
              {onInspectLine ? (
                <RowBtn aria-label={`Inspect line ${v.lineNo}`} onClick={() => onInspectLine(v.lineNo)}>
                  Row details
                </RowBtn>
              ) : null}
            </div>
            {expanded === v.lineNo && v.issues?.length ? (
              <ImportRowExpanded issues={v.issues} onCheckRow={onPatchRow ? () => onPatchRow(v.lineNo) : undefined} />
            ) : null}
          </article>
        ))}
      </div>

      {/* Tablet and desktop: table. */}
      <div className="hidden overflow-x-auto rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] shadow-[var(--pdb-shadow)] md:block">
        <table className="w-full text-left text-[14px]">
          <thead className="bg-[var(--pdb-raised)] font-semibold text-[var(--pdb-muted)]">
            <tr>
              <th className="w-12 px-3 py-3">
                <input type="checkbox" className={CHECKBOX} checked={allAccepted} onChange={toggleAll} aria-label="Select all rows" />
              </th>
              <th className="px-3 py-3">Row</th>
              <th className="px-3 py-3">Car</th>
              <th className="px-3 py-3">Part type</th>
              <th className="px-3 py-3">Brand and number</th>
              <th className="px-3 py-3">Kind</th>
              <th className="px-3 py-3">Position</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Note</th>
              <th className="px-3 py-3"><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            {view.map((v) => (
              <Fragment key={String(v.row.line_no)}>
                <tr
                  className={`cursor-pointer border-t border-[var(--pdb-border)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)] ${
                    v.status === "error" ? "bg-[var(--pdb-warn-bg)]" : v.status === "duplicate" ? "opacity-70" : ""
                  }`}
                  onClick={() => setExpanded(expanded === v.lineNo ? null : v.lineNo)}
                >
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      className={CHECKBOX}
                      checked={v.row.accepted !== false}
                      disabled={!v.canTick}
                      onChange={(e) => onToggleAccepted?.(v.lineNo, e.target.checked)}
                      aria-label={`Include row ${v.lineNo}`}
                    />
                  </td>
                  <td className="px-3 py-2">{String(v.row.line_no)}</td>
                  <td className="max-w-[200px] px-3 py-2">
                    <span
                      className={`flex items-center gap-1 truncate ${v.unresolved ? "text-[var(--pdb-danger)]" : ""}`}
                      title={v.vehicleLabel}
                    >
                      {v.unresolved ? <PIcon name="link_off" className="shrink-0 text-[16px]" /> : null}
                      {v.vehicleLabel}
                    </span>
                  </td>
                  <td className="px-3 py-2">{v.raw?.part_type ?? v.raw?.job ?? "—"}</td>
                  <td className="px-3 py-2">{[v.raw?.brand, v.raw?.part_number].filter(Boolean).join(" ") || "—"}</td>
                  <td className="px-3 py-2">{matchLabel(v.raw?.match_type)}</td>
                  <td className="px-3 py-2">{v.place || "—"}</td>
                  <td className="px-3 py-2">{statusChip(v.status)}</td>
                  <td className="max-w-[200px] truncate px-3 py-2 text-[var(--pdb-muted)]" title={v.note}>
                    {v.note || "—"}
                  </td>
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    {onInspectLine ? (
                      <RowBtn aria-label={`Inspect line ${v.lineNo}`} onClick={() => onInspectLine(v.lineNo)}>
                        Details
                      </RowBtn>
                    ) : null}
                  </td>
                </tr>
                {expanded === v.lineNo && v.issues?.length ? (
                  <tr>
                    <td colSpan={10} className="px-3 pb-3">
                      <ImportRowExpanded issues={v.issues} onCheckRow={onPatchRow ? () => onPatchRow(v.lineNo) : undefined} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-[14px] text-[var(--pdb-muted)]">
          Showing {rows.length} of {total ?? rows.length} rows
        </span>
        {onPagePrev || onPageNext ? (
          <div className="flex gap-2">
            <Btn icon="chevron_left" disabled={!pageOffset} onClick={onPagePrev}>
              Previous
            </Btn>
            <Btn disabled={atEnd} onClick={onPageNext}>
              Next
              <PIcon name="chevron_right" className="text-[18px]" />
            </Btn>
          </div>
        ) : null}
      </div>
    </div>
  );
}
