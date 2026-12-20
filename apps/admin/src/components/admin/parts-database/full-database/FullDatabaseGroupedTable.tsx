// Stitch: desktop screen 13 (All parts list); phone screen 13 cards. Plan P1.
import { useState } from "react";
import type { MasterPartRow, SisterFamilyRow, UniversalCatalogRow } from "../partsDatabaseApi";
import { Btn, Card, Chip, GroupTitle, PIcon, StatusChip } from "../kit/pdbKit";

export const MATCH_GROUPS = [
  { id: "oem", title: "Made for this car", dot: "#6d4aff" },
  { id: "sister", title: "Same car, other badge", dot: "#e11d48" },
  { id: "engine", title: "Fits the same engine", dot: "#0e7490" },
  { id: "aftermarket", title: "Other brands", dot: "#14b8a6" },
  { id: "universal", title: "Fits by size", dot: "#1d4ed8" },
] as const;
type GroupId = (typeof MATCH_GROUPS)[number]["id"];

function hostLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Source";
  }
}

function RowMenu({ items }: { items: Array<{ label: string; danger?: boolean; onClick: () => void }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Row actions" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--pdb-raised)]">
        <PIcon name="more_horiz" className="text-[22px]" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-12 z-30 flex w-60 flex-col rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
          {items.map((it) => (
            <button key={it.label} role="menuitem" type="button" onClick={() => { setOpen(false); it.onClick(); }} className={`min-h-[44px] rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)] ${it.danger ? "text-[var(--pdb-danger)]" : ""}`}>
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function FullDatabaseGroupedTable({
  match,
  parts,
  sisters,
  universals,
  counts,
  emptyTiers,
  total,
  page,
  pageSize,
  owner,
  onPage,
  onView,
  onEdit,
  onDelete,
  onNewFamily,
  onAddCar,
  onAddUniversal,
  onEditUniversal,
  onDeleteUniversal,
  onViewUniversal,
  onAddEngine,
}: {
  match: string;
  parts: { oem: MasterPartRow[]; engine: MasterPartRow[]; aftermarket: MasterPartRow[] };
  sisters: SisterFamilyRow[];
  universals: UniversalCatalogRow[];
  counts: Record<string, number>;
  emptyTiers: string[];
  total: number;
  page: number;
  pageSize: number;
  owner: boolean;
  onPage: (page: number) => void;
  onView: (partId: string) => void;
  onEdit: (row: MasterPartRow) => void;
  onDelete: (row: MasterPartRow) => void;
  onNewFamily: () => void;
  onAddCar: (family: SisterFamilyRow) => void;
  onRemoveCar?: (family: SisterFamilyRow) => void;
  onAddUniversal: () => void;
  onEditUniversal: (row: UniversalCatalogRow) => void;
  onDeleteUniversal: (row: UniversalCatalogRow) => void;
  onViewUniversal: (row: UniversalCatalogRow) => void;
  onAddEngine: () => void;
}) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const visible = MATCH_GROUPS.filter((g) => match === "all" || match === g.id);
  const shown = visible.reduce((sum, g) => sum + (g.id === "sister" ? sisters.length : g.id === "universal" ? universals.length : parts[g.id].length), 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-5" data-testid="all-parts-groups">
      {visible.map((g) => {
        const count = counts[g.id] ?? 0;
        const always = owner && (g.id === "sister" || g.id === "universal");
        if (match === "all" && count === 0 && !always) return null;
        const open = !closed[g.id];
        const action = owner && g.id === "sister"
          ? <Btn icon="add" onClick={onNewFamily}>New family</Btn>
          : owner && g.id === "universal"
          ? <Btn icon="add" onClick={onAddUniversal}>Add a size-based part</Btn>
          : null;
        return (
          <Card key={g.id} className="flex flex-col gap-4" testId={`all-parts-group-${g.id}`}>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" aria-expanded={open} onClick={() => setClosed((c) => ({ ...c, [g.id]: open }))} className="flex min-h-[44px] flex-1 items-center gap-2 text-left">
                <GroupTitle dot={g.dot}>{g.title} · {count}</GroupTitle>
                <PIcon name={open ? "expand_less" : "expand_more"} className="text-[22px] text-[var(--pdb-faint)]" />
              </button>
              {action}
            </div>
            {open ? (
              g.id === "sister" ? <Families rows={sisters} owner={owner} onChange={onAddCar} />
                : g.id === "universal" ? <SizeBased rows={universals} owner={owner} onView={onViewUniversal} onEdit={onEditUniversal} onDelete={onDeleteUniversal} />
                : <PartRows rows={parts[g.id as Exclude<GroupId, "sister" | "universal">]} owner={owner} onView={onView} onEdit={onEdit} onDelete={onDelete} />
            ) : null}
          </Card>
        );
      })}

      {match === "all" && emptyTiers.length ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[16px] bg-[var(--pdb-raised)] px-4 py-3 text-[14px] text-[var(--pdb-muted)]">
          <span className="flex-1">Nothing on file yet for: {emptyTiers.join(", ")}.</span>
          {owner && emptyTiers.some((t) => /engine/i.test(t)) ? <Btn icon="add" onClick={onAddEngine}>Add an engine fit</Btn> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3" data-testid="all-parts-pager">
        <span className="text-[14px] text-[var(--pdb-muted)]">Showing <span className="pdb-num font-semibold text-[var(--pdb-text)]">{shown}</span> of <span className="pdb-num font-semibold text-[var(--pdb-text)]">{total}</span></span>
        <div className="flex items-center gap-2">
          <Btn icon="chevron_left" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Btn>
          <span className="pdb-num min-w-[72px] text-center text-[14px] font-semibold">{page} of {pages}</span>
          <Btn disabled={page >= pages} onClick={() => onPage(page + 1)}>Next<PIcon name="chevron_right" className="text-[18px]" /></Btn>
        </div>
      </div>
    </div>
  );
}

function PartRows({ rows, owner, onView, onEdit, onDelete }: { rows: MasterPartRow[]; owner: boolean; onView: (id: string) => void; onEdit: (r: MasterPartRow) => void; onDelete: (r: MasterPartRow) => void }) {
  if (!rows.length) return <p className="text-[14px] text-[var(--pdb-muted)]">None on this page.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="hidden grid-cols-[1.4fr_1fr_0.8fr_1fr_1.2fr_auto_44px] gap-3 px-4 text-[12px] font-semibold text-[var(--pdb-muted)] lg:grid">
        <span>Part</span><span>Number</span><span>Brand</span><span>Area</span><span>Cars it fits</span><span>Status</span><span />
      </div>
      {rows.map((r) => (
        <div
          key={r.partId}
          role="button"
          tabIndex={0}
          data-testid="all-parts-row"
          onClick={() => onView(r.partId)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onView(r.partId); } }}
          className="flex cursor-pointer flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3 transition hover:border-[var(--pdb-control)] lg:grid lg:grid-cols-[1.4fr_1fr_0.8fr_1fr_1.2fr_auto_44px] lg:items-center lg:gap-3"
        >
          <span className="text-[15px] font-semibold">{r.name || "Part"}</span>
          <span className="pdb-num text-[15px] text-[var(--pdb-accent)]">{r.number || "No number"}</span>
          <span className="text-[14px]">{r.brand || "—"}</span>
          <span className="text-[14px] text-[var(--pdb-muted)]">{r.assembly || "—"}</span>
          <span className="text-[13px] text-[var(--pdb-muted)]">{r.fittedCars || "No car yet"}{r.versionCount ? ` · ${r.versionCount} version${r.versionCount === 1 ? "" : "s"}` : ""}</span>
          <span className="flex items-center justify-between gap-2 lg:block">
            <StatusChip status={r.status} />
            {owner ? <span className="lg:hidden"><RowMenu items={[{ label: "Edit", onClick: () => onEdit(r) }, { label: "Remove from the catalogue", danger: true, onClick: () => onDelete(r) }]} /></span> : null}
          </span>
          <span className="hidden lg:block">
            {owner ? <RowMenu items={[{ label: "Edit", onClick: () => onEdit(r) }, { label: "Remove from the catalogue", danger: true, onClick: () => onDelete(r) }]} /> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

function Families({ rows, owner, onChange }: { rows: SisterFamilyRow[]; owner: boolean; onChange: (f: SisterFamilyRow) => void }) {
  if (!rows.length) return <p className="text-[14px] text-[var(--pdb-muted)]">No car families on file yet.</p>;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((f) => (
        <div key={f.id} data-testid="all-parts-family" className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3 md:flex-row md:items-center md:gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">{f.label || "Car family"}</p>
            {f.chassisCodes ? <p className="pdb-num text-[13px] text-[var(--pdb-muted)]">{f.chassisCodes}</p> : null}
          </div>
          <div className="flex flex-wrap gap-1.5">{(f.cars ?? []).map((c) => <Chip key={c} tone="plain">{c}</Chip>)}</div>
          {owner ? <Btn icon="edit" onClick={() => onChange(f)}>Change cars</Btn> : null}
        </div>
      ))}
    </div>
  );
}

function SizeBased({ rows, owner, onView, onEdit, onDelete }: { rows: UniversalCatalogRow[]; owner: boolean; onView: (r: UniversalCatalogRow) => void; onEdit: (r: UniversalCatalogRow) => void; onDelete: (r: UniversalCatalogRow) => void }) {
  if (!rows.length) return <p className="text-[14px] text-[var(--pdb-muted)]">No size-based parts on file yet.</p>;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r) => (
        <div
          key={r.id}
          role="button"
          tabIndex={0}
          data-testid="all-parts-size-row"
          onClick={() => onView(r)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onView(r); } }}
          className="flex cursor-pointer flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3 hover:border-[var(--pdb-control)] md:flex-row md:items-center md:gap-4"
        >
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">{r.name || "Part"}</p>
            <p className="text-[13px] text-[var(--pdb-muted)]"><span className="pdb-num">{r.number || "No number"}</span>{r.brand ? ` · ${r.brand}` : ""}</p>
          </div>
          <Chip tone="violet">Fits cars with {r.fits || "—"}</Chip>
          {r.source ? (
            <a href={r.source} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex min-h-[44px] items-center gap-1 rounded-[14px] px-3 text-[13px] font-semibold text-[var(--pdb-accent)] hover:bg-[var(--pdb-raised)]">
              {hostLabel(r.source)}<PIcon name="open_in_new" className="text-[16px]" />
            </a>
          ) : null}
          {owner ? <RowMenu items={[{ label: "Edit", onClick: () => onEdit(r) }, { label: "Delete", danger: true, onClick: () => onDelete(r) }]} /> : null}
        </div>
      ))}
    </div>
  );
}
