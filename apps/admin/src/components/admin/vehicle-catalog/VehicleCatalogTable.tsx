// Stitch: vehicles desktop 29 / phone 32 — Import and tools car list (glass list on desktop, cards on phone).
import React, { useEffect, useState } from "react";
import { formatCatalogProductionWindow, type VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import { Btn, Chip, Dialog, Empty, IconBtn, PIcon } from "../parts-database/kit/pdbKit";
import { MakerDot, MenuRow } from "./vehicles-stitch/vehKit";

export type VehicleCatalogTableProps = {
  items: VehicleCatalogRecord[];
  viewingId?: string | null;
  onView: (row: VehicleCatalogRecord) => void;
  onEdit: (row: VehicleCatalogRecord) => void;
  onDelete: (row: VehicleCatalogRecord) => void;
  /** Changes when the search or filter changes: the list goes back to its first page. */
  pageKey?: string;
};

const PAGE_SIZE = 25;
const PHONE_STEP = 20;

function fuelLabel(row: VehicleCatalogRecord): string {
  const parts = [row.fuel_category, row.fuel_type].filter((x) => x != null && String(x).trim() !== "");
  const uniq = [...new Set(parts.map((x) => String(x).trim()))];
  return uniq.length ? uniq.join(" · ") : "—";
}

function modelLabel(row: VehicleCatalogRecord): string {
  const trim = row.catalog_trim?.trim();
  if (trim && !row.model.toLowerCase().includes(trim.toLowerCase())) {
    return `${row.model} · ${trim}`;
  }
  return row.model;
}

export function isRetiredCatalogRow(row: VehicleCatalogRecord): boolean {
  return String((row as VehicleCatalogRecord & { status?: string | null }).status ?? "").toLowerCase() === "retired";
}

function StatusPill({ row }: { row: VehicleCatalogRecord }) {
  return isRetiredCatalogRow(row) ? <Chip tone="slate">Retired</Chip> : <Chip tone="ok">Active</Chip>;
}

function RoundBtn({ icon, label, onClick, on, danger }: { icon: string; label: string; onClick: () => void; on?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on === undefined ? undefined : on}
      onClick={onClick}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition ${
        on
          ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"
          : danger
            ? "border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] hover:border-[var(--pdb-danger-border)] hover:bg-[var(--pdb-danger-bg)] hover:text-[var(--pdb-danger)]"
            : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
      }`}
    >
      <PIcon name={icon} className="text-[20px]" />
    </button>
  );
}

function pageList(page: number, pages: number): Array<number | "gap"> {
  const want = new Set([0, pages - 1, page - 1, page, page + 1].filter((p) => p >= 0 && p < pages));
  const sorted = [...want].sort((a, b) => a - b);
  const out: Array<number | "gap"> = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

export function VehicleCatalogTable({ items, viewingId = null, onView, onEdit, onDelete, pageKey }: VehicleCatalogTableProps) {
  const [page, setPage] = useState(0);
  const [phoneCount, setPhoneCount] = useState(PHONE_STEP);
  const [menuRow, setMenuRow] = useState<VehicleCatalogRecord | null>(null);

  useEffect(() => {
    setPage(0);
    setPhoneCount(PHONE_STEP);
  }, [pageKey]);

  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const from = safePage * PAGE_SIZE;
  const pageRows = items.slice(from, from + PAGE_SIZE);
  const phoneRows = items.slice(0, phoneCount);

  if (items.length === 0) {
    return <Empty title="No cars yet." />;
  }

  const menuAction = (fn: (row: VehicleCatalogRecord) => void) => () => {
    const row = menuRow;
    setMenuRow(null);
    if (row) fn(row);
  };

  return (
    <>
      {/* Desktop: glass list */}
      <div className="hidden flex-col gap-4 md:flex">
        <div className="pdb-glass overflow-hidden rounded-[24px]">
          <table className="w-full border-collapse text-left" data-testid="tools-list">
            <thead>
              <tr className="border-b border-[var(--pdb-border)] text-[13px] font-semibold text-[var(--pdb-muted)]">
                <th className="px-6 py-4 font-semibold">Maker</th>
                <th className="px-4 py-4 font-semibold">Model</th>
                <th className="px-4 py-4 font-semibold">Years</th>
                <th className="px-4 py-4 font-semibold">Fuel</th>
                <th className="px-4 py-4 font-semibold">Body</th>
                <th className="px-4 py-4 font-semibold">Status</th>
                <th className="px-6 py-4 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="text-[15px] text-[var(--pdb-text)]">
              {pageRows.map((row) => {
                const inspecting = viewingId === row.id;
                return (
                  <tr
                    key={row.id}
                    data-testid="tools-row"
                    className={`border-b border-[var(--pdb-border)] last:border-b-0 transition ${inspecting ? "bg-[var(--pdb-tint)]" : "hover:bg-[var(--pdb-raised)]"}`}
                  >
                    <td className="px-6 py-3">
                      <span className="inline-flex items-center gap-3 font-semibold">
                        <MakerDot make={row.make} />
                        {row.make}
                      </span>
                    </td>
                    <td className="px-4 py-3">{modelLabel(row)}</td>
                    <td className="pdb-num px-4 py-3 text-[14px]">{formatCatalogProductionWindow(row)}</td>
                    <td className="px-4 py-3">{fuelLabel(row)}</td>
                    <td className="px-4 py-3">{row.body_type ?? "—"}</td>
                    <td className="px-4 py-3">
                      <StatusPill row={row} />
                    </td>
                    <td className="px-6 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <RoundBtn icon="visibility" label="Quick look" on={inspecting} onClick={() => onView(row)} />
                        <RoundBtn icon="edit" label="Edit" onClick={() => onEdit(row)} />
                        <RoundBtn icon="delete" label="Delete" danger onClick={() => onDelete(row)} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[14px] text-[var(--pdb-muted)]" data-testid="tools-showing">
            Showing {(from + 1).toLocaleString("en-GB")}–{Math.min(from + PAGE_SIZE, items.length).toLocaleString("en-GB")} of{" "}
            {items.length.toLocaleString("en-GB")}
          </p>
          {pages > 1 ? (
            <nav aria-label="Pages" className="flex flex-wrap items-center gap-2">
              <Btn onClick={() => setPage(safePage - 1)} disabled={safePage === 0}>
                Previous
              </Btn>
              {pageList(safePage, pages).map((p, i) =>
                p === "gap" ? (
                  <span key={`gap-${i}`} className="px-1 text-[var(--pdb-faint)]">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    aria-current={p === safePage ? "page" : undefined}
                    onClick={() => setPage(p)}
                    className={`pdb-num flex h-11 min-w-[44px] items-center justify-center rounded-full px-3 text-[14px] font-semibold transition ${
                      p === safePage
                        ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]"
                        : "border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
                    }`}
                  >
                    {p + 1}
                  </button>
                ),
              )}
              <Btn onClick={() => setPage(safePage + 1)} disabled={safePage >= pages - 1}>
                Next
              </Btn>
            </nav>
          ) : null}
        </div>
      </div>

      {/* Phone: cards with a ⋯ per car */}
      <div className="flex flex-col gap-3 md:hidden">
        {phoneRows.map((row) => (
          <div
            key={row.id}
            data-testid="tools-card"
            className={`pdb-glass flex items-center gap-3 rounded-[24px] p-4 ${viewingId === row.id ? "ring-2 ring-[var(--pdb-primary)]" : ""}`}
          >
            <MakerDot make={row.make} size={12} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="pdb-head truncate text-[16px] font-bold">
                {row.make} {modelLabel(row)}
              </p>
              <p className="truncate text-[13px] text-[var(--pdb-muted)]">
                {[formatCatalogProductionWindow(row), fuelLabel(row), row.body_type ?? ""].filter((x) => x && x !== "—").join(" · ")}
              </p>
              <span>
                <StatusPill row={row} />
              </span>
            </div>
            <IconBtn icon="more_horiz" label={`More for ${row.make} ${row.model}`} onClick={() => setMenuRow(row)} />
          </div>
        ))}
        <p className="text-center text-[14px] text-[var(--pdb-muted)]">
          Showing {phoneRows.length.toLocaleString("en-GB")} of {items.length.toLocaleString("en-GB")}
        </p>
        {phoneRows.length < items.length ? (
          <Btn className="w-full" onClick={() => setPhoneCount((n) => n + PHONE_STEP)} data-testid="tools-show-more">
            Show more
          </Btn>
        ) : null}
      </div>

      {menuRow ? (
        <Dialog title={`${menuRow.make} ${modelLabel(menuRow)}`} onClose={() => setMenuRow(null)} width={480} testId="tools-row-menu">
          <div className="flex flex-col gap-2 pb-2">
            <MenuRow icon="visibility" title="Quick look" onClick={menuAction(onView)} testId="tools-menu-view" />
            <MenuRow icon="edit" title="Edit" onClick={menuAction(onEdit)} testId="tools-menu-edit" />
            <MenuRow icon="delete" title="Delete" danger onClick={menuAction(onDelete)} testId="tools-menu-delete" />
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
