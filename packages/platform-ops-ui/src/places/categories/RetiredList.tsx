// Stitch: dominion-redesign/categories_tree_tab_gas_station_selected
import { ArchiveRestore } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { KIND_ICON, iconFor } from "../look/placeIcons";
import { type AdminTaxonomy, type SelectedRef } from "./categoriesFormat";

export type RetiredRow = { table: SelectedRef["table"]; id: string; label: string; parent: string | null; icon?: string | null };

const KIND: Record<SelectedRef["table"], string> = { category_group: "Group", category: "Category", place_type: "Place type", facility_type: "Facility", brand: "Brand" };

export function retiredRows(tree: AdminTaxonomy): RetiredRow[] {
  const rows: RetiredRow[] = [];
  for (const row of tree.groups) if (!row.active) rows.push({ table: "category_group", id: row.code, label: row.label, parent: null, icon: iconFor("category_group", row.slug) });
  for (const row of tree.categories) if (!row.active) rows.push({ table: "category", id: row.code, label: row.label, parent: row.parent_active ? null : row.parent_label, icon: iconFor("category", row.slug) });
  for (const row of tree.placeTypes) if (!row.active) rows.push({ table: "place_type", id: row.slug, label: row.label, parent: row.parent_restore_label, icon: iconFor("place_type", row.slug) });
  for (const row of tree.facilityTypes) if (!row.active) rows.push({ table: "facility_type", id: row.slug, label: row.label, parent: row.parent_restore_label, icon: iconFor("facility_type", row.slug) });
  for (const row of tree.brands) if (!row.active) rows.push({ table: "brand", id: row.id, label: row.name, parent: null, icon: KIND_ICON.brand });
  return rows;
}

export function RetiredList({
  rows,
  canWrite,
  onRestore,
}: {
  rows: RetiredRow[];
  canWrite: boolean;
  onRestore: (row: RetiredRow) => void;
}) {
  if (!rows.length) {
    return (
      <div className="pm-panel pm-empty">
        <PlaceIcon name={KIND_ICON.category} size="hero" />
        <h3>Nothing is retired</h3>
        <p>Items you retire wait here, ready to bring back.</p>
      </div>
    );
  }
  return (
    <section className="pm-panel" aria-label="Retired">
      <ul className="pm-list">
        {rows.map((row) => (
          <li key={`${row.table}-${row.id}`} className="pm-item">
            <PlaceIcon name={row.icon ?? null} />
            <div className="pm-itemtext"><strong>{row.label}</strong><small>{KIND[row.table]}</small></div>
            {canWrite && (
              <div className="pm-itemactions">
                <button type="button" className="pm-btn" aria-label={`Restore ${row.label}`} onClick={() => onRestore(row)}><ArchiveRestore size={18} aria-hidden="true" />Restore…</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
