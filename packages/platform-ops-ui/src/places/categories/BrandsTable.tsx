import { useMemo, useState } from "react";
import { Archive, ChevronLeft, ChevronRight, Pencil, Plus, Search, SearchX } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { iconFor } from "../look/placeIcons";
import { monogram, type AdminTaxonomy, type BrandRow } from "./categoriesFormat";

const PAGE = 11;
const other = (row: BrandRow) => (row.aliases || []).filter((alias) => alias.toLowerCase() !== row.name.toLowerCase());

export function BrandsTable({
  tree,
  canWrite,
  onAdd,
  onEdit,
  onRetire,
}: {
  tree: AdminTaxonomy;
  canWrite: boolean;
  onAdd: () => void;
  onEdit: (row: BrandRow) => void;
  onRetire: (row: BrandRow) => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tree.brands.filter((row) => row.active && (!needle || row.name.toLowerCase().includes(needle) || row.slug.includes(needle)));
  }, [tree.brands, query]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const safePage = Math.min(page, pages - 1);
  const slice = rows.slice(safePage * PAGE, safePage * PAGE + PAGE);
  const typeOf = (slug: string) => tree.placeTypes.find((row) => row.slug === slug);

  return (
    <section className="pm-panel" aria-label="Brands">
      <div className="pm-tools">
        <label className="pm-search">
          <Search size={20} aria-hidden="true" />
          <input
            placeholder="Search brands"
            aria-label="Search brands"
            type="text"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(0); }}
          />
        </label>
        {canWrite && <button type="button" className="pm-btn" onClick={onAdd}><Plus size={18} aria-hidden="true" />Brand</button>}
      </div>
      {rows.length === 0 ? (
        <div className="pm-empty"><SearchX size={32} aria-hidden="true" /><h3>No brands found</h3></div>
      ) : (
        <ul className="pm-list">
          {slice.map((row) => (
            <li key={row.id} className="pm-item">
              {row.logo_url
                ? <img alt="" src={row.logo_url} className="pm-logo" />
                : <span className="pm-logo pm-logo-none" aria-hidden="true">{monogram(row.name)}</span>}
              <div className="pm-itemtext">
                <strong>{row.name}</strong>
                {other(row).length > 0 && <small>Also called {other(row).join(", ")}</small>}
              </div>
              <div className="pm-itemside">
                {(row.place_types || []).map((slug) => (
                  <span key={slug} className="pm-chip">
                    <PlaceIcon name={iconFor("place_type", slug)} colour={tree.groups.find((g) => g.code === typeOf(slug)?.group_code)?.colour} size="peek" />
                    {typeOf(slug)?.label || slug}
                  </span>
                ))}
                <span className={`pm-chip${row.places ? " pm-chip-used" : ""}`}>{row.places} {row.places === 1 ? "place" : "places"}</span>
              </div>
              {canWrite && (
                <div className="pm-itemactions">
                  <button type="button" className="pm-btn" aria-label={`Edit ${row.name}`} onClick={() => onEdit(row)}><Pencil size={18} aria-hidden="true" />Edit</button>
                  <button type="button" className="pm-btn pm-btn-stop" aria-label={`Retire ${row.name}`} onClick={() => onRetire(row)}><Archive size={18} aria-hidden="true" />Retire…</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="pm-pager">
          <button type="button" className="pm-iconbtn" aria-label="Previous page" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}><ChevronLeft size={20} /></button>
          <span>Page {safePage + 1} of {pages}</span>
          <button type="button" className="pm-iconbtn" aria-label="Next page" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}><ChevronRight size={20} /></button>
        </div>
      )}
    </section>
  );
}
