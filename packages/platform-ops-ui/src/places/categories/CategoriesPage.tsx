// Stitch: dominion-redesign/categories_tree_tab_gas_station_selected
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, ChevronDown, CloudOff, History, ListTree, Lock, Plus, Store, X, type LucideIcon } from "lucide-react";
import { BrandsTable } from "./BrandsTable";
import { CategoriesRequestError, loadHistory, loadTaxonomy, sendLogo, saveTaxonomy } from "./categoriesApi";
import {
  emptySummary,
  type AdminTaxonomy,
  type BrandRow,
  type ChangeRow,
  type SelectedRef,
  type TaxonomyTable,
} from "./categoriesFormat";
import { RestoreDialog } from "./RestoreDialog";
import { RetireDialog } from "./RetireDialog";
import { retiredRows, RetiredList, type RetiredRow } from "./RetiredList";
import { TaxonomyDetail } from "./TaxonomyDetail";
import { TaxonomyEditDrawer } from "./TaxonomyEditDrawer";
import { TaxonomyHistory } from "./TaxonomyHistory";
import { TaxonomyTree } from "./TaxonomyTree";
import { PlaceIcon } from "../look/PlaceIcon";
import { KIND_ICON } from "../look/placeIcons";
import "../look/placesLook.css";

type Tab = "tree" | "brands" | "retired" | "history";
type Editor = { table: TaxonomyTable; id: string | null } | null;

export function CategoriesPage({
  apiBase,
  getToken,
  canWrite,
}: {
  apiBase: string;
  getToken: () => Promise<string | null>;
  canWrite: boolean;
}) {
  const queries = useQueryClient();
  const [tree, setTree] = useState<AdminTaxonomy | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [tab, setTab] = useState<Tab>("tree");
  const [menu, setMenu] = useState(false);
  const [selected, setSelected] = useState<SelectedRef | null>(null);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [history, setHistory] = useState<ChangeRow[]>([]);
  const [retire, setRetire] = useState<{ table: TaxonomyTable; id: string; label: string; blocked: AdminTaxonomy["placeTypes"][number]["blocked_by"] } | null>(null);
  const [restore, setRestore] = useState<RetiredRow | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [sheet, setSheet] = useState(false);

  const load = () => {
    setStatus("loading");
    loadTaxonomy(apiBase, getToken).then((next) => {
      setTree(next);
      // The other screens keep their own copy of these lists.
      queries.setQueryData(["places-taxonomy", apiBase], next);
      setSelected((current) => current || (next.placeTypes.some((row) => row.slug === "gas_station")
        ? { table: "place_type", id: "gas_station" }
        : next.placeTypes[0]
          ? { table: "place_type", id: next.placeTypes[0].slug }
          : null));
      setStatus("ready");
    }).catch(() => setStatus("error"));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!selected || tab !== "tree") return;
    loadHistory(apiBase, getToken, selected.table, selected.id, 10)
      .then((body) => setChanges(body.rows || []))
      .catch(() => setChanges([]));
  }, [selected, tab, tree]);

  useEffect(() => {
    if (tab !== "history") return;
    loadHistory(apiBase, getToken, "", "", 50)
      .then((body) => setHistory(body.rows || []))
      .catch(() => setHistory([]));
  }, [tab, tree]);

  const summary = tree?.summary || emptySummary();
  const retired = useMemo(() => (tree ? retiredRows(tree) : []), [tree]);

  function choose(next: SelectedRef) {
    setSelected(next);
    setSheet(true);
  }

  function openCreate(table: TaxonomyTable) {
    setMenu(false);
    setFormError("");
    setEditor({ table, id: null });
    if (table === "brand") setTab("brands");
  }

  function openEdit(table: TaxonomyTable, id: string) {
    setFormError("");
    setEditor({ table, id });
  }

  async function onSave(body: Record<string, unknown>) {
    if (!editor) return;
    setBusy(true);
    setFormError("");
    try {
      await saveTaxonomy(apiBase, getToken, editor.table, editor.id, body);
      setEditor(null);
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not update the list");
    } finally {
      setBusy(false);
    }
  }

  async function confirmRetire(reason: string) {
    if (!retire) return;
    setBusy(true);
    setFormError("");
    try {
      await saveTaxonomy(apiBase, getToken, retire.table, retire.id, { retire: true, reason });
      setRetire(null);
      load();
    } catch (err) {
      if (err instanceof CategoriesRequestError && err.status === 409 && err.blocked_by) {
        setRetire({ ...retire, blocked: err.blocked_by });
      } else {
        setFormError(err instanceof Error ? err.message : "Could not retire it. Nothing was changed.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmRestore(reason: string) {
    if (!restore) return;
    setBusy(true);
    setFormError("");
    try {
      await saveTaxonomy(apiBase, getToken, restore.table, restore.id, { restore: true, reason });
      setRestore(null);
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not restore it. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading" && !tree) {
    return (
      <div className="pm" aria-busy="true" aria-label="Loading categories">
        <div className="pm-skel" style={{ height: 64 }} />
        <div className="pm-kpis">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="pm-skel" style={{ height: 88 }} />)}</div>
        <div className="pm-split"><div className="pm-skel" style={{ height: 480 }} /><div className="pm-skel pm-wideonly" style={{ height: 480 }} /></div>
      </div>
    );
  }

  if (!tree) {
    return (
      <div className="pm">
        <div className="pm-panel pm-empty" role="alert">
          <CloudOff size={36} aria-hidden="true" />
          <h3>Could not load categories</h3>
          <p>Nothing was changed.</p>
          <button type="button" className="pm-btn pm-btn-main" onClick={load}>Try again</button>
        </div>
      </div>
    );
  }

  function editSelected() {
    if (selected) openEdit(selected.table, selected.id);
  }

  function retireSelected() {
    const row = tree && selected ? findBlocked(tree, selected) : null;
    setFormError("");
    if (row) setRetire(row);
  }

  const detail = (
    <TaxonomyDetail tree={tree} selected={selected} changes={changes} canWrite={canWrite} onEdit={editSelected} onRetire={retireSelected} onSelect={choose} />
  );

  return (
    <div className="pm">
      <header className="pm-head">
        <div>
          <h1>Categories</h1>
          <p>The lists every app reads.</p>
        </div>
        {canWrite ? <AddMenu open={menu} setOpen={setMenu} onPick={openCreate} /> : (
          <span className="pm-chip pm-readonly"><Lock size={16} aria-hidden="true" />View only: the owner makes changes</span>
        )}
      </header>
      {status === "error" && (
        <div className="pm-panel pm-note" role="alert">
          <CloudOff size={20} aria-hidden="true" /><span>Could not refresh. This may be out of date.</span>
          <button type="button" className="pm-btn" onClick={load}>Try again</button>
        </div>
      )}
      <div className="pm-kpis" tabIndex={0} role="group" aria-label="Totals">
        <Kpi table="category_group" label="Groups" value={summary.groups} />
        <Kpi table="category" label="Categories" value={summary.categories} hint={`${summary.categories_in_use} in use`} />
        <Kpi table="place_type" label="Place types" value={summary.place_types} hint={`${summary.place_types_in_use} in use`} />
        <Kpi table="facility_type" label="Facilities" value={summary.facility_types} hint={`${summary.facility_types_in_use} in use`} />
        <Kpi table="brand" label="Brands" value={summary.brands} hint={`${summary.logos} with a logo`} />
      </div>
      <div className="pm-tabs" role="tablist" aria-label="Categories">
        <TabButton icon={ListTree} active={tab === "tree"} onClick={() => setTab("tree")}>Tree</TabButton>
        <TabButton icon={Store} active={tab === "brands"} onClick={() => setTab("brands")}>Brands</TabButton>
        <TabButton icon={Archive} active={tab === "retired"} count={summary.retired} onClick={() => setTab("retired")}>Retired</TabButton>
        <TabButton icon={History} active={tab === "history"} onClick={() => setTab("history")}>History</TabButton>
      </div>
      {tab === "tree" && (
        <div className="pm-split">
          <TaxonomyTree tree={tree} selected={selected} onSelect={choose} />
          <div className="pm-wideonly">{detail}</div>
          {sheet && selected && <DetailSheet hold={Boolean(editor || retire)} onClose={() => setSheet(false)}>{detail}</DetailSheet>}
        </div>
      )}
      {tab === "brands" && (
        <BrandsTable
          tree={tree}
          canWrite={canWrite}
          onAdd={() => openCreate("brand")}
          onEdit={(row: BrandRow) => openEdit("brand", row.id)}
          onRetire={(row) => { setFormError(""); setRetire({ table: "brand", id: row.id, label: row.name, blocked: row.blocked_by }); }}
        />
      )}
      {tab === "retired" && (
        <RetiredList rows={retired} canWrite={canWrite} onRestore={(row) => { setFormError(""); setRestore(row); }} />
      )}
      {tab === "history" && <TaxonomyHistory rows={history} />}
      {retire && (
        <RetireDialog
          error={formError}
          label={retire.label}
          table={retire.table}
          id={retire.id}
          blocked={retire.blocked}
          busy={busy}
          onClose={() => setRetire(null)}
          onRetire={confirmRetire}
        />
      )}
      {restore && (
        <RestoreDialog
          error={formError}
          table={restore.table}
          label={restore.label}
          parentLabel={restore.parent}
          busy={busy}
          onClose={() => setRestore(null)}
          onRestore={confirmRestore}
        />
      )}
      {editor && (
        <TaxonomyEditDrawer
          table={editor.table}
          id={editor.id}
          tree={tree}
          busy={busy}
          error={formError}
          onLogo={(file) => sendLogo(apiBase, getToken, file)}
          onClose={() => setEditor(null)}
          onSave={onSave}
        />
      )}
    </div>
  );
}

function findBlocked(tree: AdminTaxonomy, selected: SelectedRef) {
  if (selected.table === "place_type") {
    const row = tree.placeTypes.find((item) => item.slug === selected.id);
    return row ? { table: selected.table, id: row.slug, label: row.label, blocked: row.blocked_by } : null;
  }
  if (selected.table === "facility_type") {
    const row = tree.facilityTypes.find((item) => item.slug === selected.id);
    return row ? { table: selected.table, id: row.slug, label: row.label, blocked: row.blocked_by } : null;
  }
  if (selected.table === "category") {
    const row = tree.categories.find((item) => item.code === selected.id);
    return row ? { table: selected.table, id: row.code, label: row.label, blocked: row.blocked_by } : null;
  }
  const row = tree.groups.find((item) => item.code === selected.id);
  return row ? { table: selected.table, id: row.code, label: row.label, blocked: row.blocked_by } : null;
}

function Kpi({ table, label, value, hint }: { table: TaxonomyTable; label: string; value: number; hint?: string }) {
  return (
    <div className="pm-panel pm-kpi">
      <PlaceIcon name={KIND_ICON[table]} size="card" />
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </div>
    </div>
  );
}

function TabButton({ icon: Icon, active, count, onClick, children }: { icon: LucideIcon; active: boolean; count?: number; onClick: () => void; children: string }) {
  return (
    <button type="button" role="tab" aria-selected={active} className="pm-tab" onClick={onClick}>
      <Icon size={18} aria-hidden="true" />
      <span>{children}</span>
      {count ? <span className="pm-tabcount">{count}</span> : null}
    </button>
  );
}

const ADD: { table: TaxonomyTable; label: string }[] = [
  { table: "category_group", label: "Group" },
  { table: "category", label: "Category" },
  { table: "place_type", label: "Place type" },
  { table: "facility_type", label: "Facility" },
  { table: "brand", label: "Brand" },
];

function AddMenu({ open, setOpen, onPick }: { open: boolean; setOpen: (open: boolean) => void; onPick: (table: TaxonomyTable) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector("button")?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);
  return (
    <div className="pm-add" ref={box}>
      <button type="button" className="pm-btn pm-btn-main" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Plus size={20} aria-hidden="true" />Add<ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <>
          <div className="pm-scrim" onClick={() => setOpen(false)} />
          <div className="pm-menu" role="menu" aria-label="Add">
            {ADD.map((row) => (
              <button key={row.table} type="button" role="menuitem" onClick={() => onPick(row.table)}>
                <PlaceIcon name={KIND_ICON[row.table]} size="small" />{row.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Phone and tablet: the details open over the list. On a wide screen CSS hides it and the side panel shows instead. */
function DetailSheet({ hold, onClose, children }: { hold: boolean; onClose: () => void; children: React.ReactNode }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    close.current?.focus({ preventScroll: true });
    return () => back?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !hold) onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [hold, onClose]);
  return (
    <div className="pm-sheetwrap">
      <div className="pm-scrim pm-scrim-on" onClick={onClose} />
      <div className="pm-sheet" role="dialog" aria-modal="true" aria-label="Details">
        <button ref={close} type="button" className="pm-iconbtn pm-sheetclose" aria-label="Close" onClick={onClose}><X size={22} /></button>
        {children}
      </div>
    </div>
  );
}
