import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Search, SearchX, X } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { iconFor } from "../look/placeIcons";
import type { AdminTaxonomy, SelectedRef } from "./categoriesFormat";

const PEEK = 4;

export function TaxonomyTree({
  tree,
  selected,
  onSelect,
}: {
  tree: AdminTaxonomy;
  selected: SelectedRef | null;
  onSelect: (next: SelectedRef) => void;
}) {
  const [filter, setFilter] = useState("");
  const [showFacilities, setShowFacilities] = useState(true);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Whatever gets picked, here or from the details, its category opens. Others stay as they were.
  useEffect(() => {
    const rows = selected?.table === "place_type" ? tree.placeTypes : selected?.table === "facility_type" ? tree.facilityTypes : [];
    const home = rows.find((row) => row.slug === selected?.id)?.category_code;
    if (home) setOpen((current) => (current[home] ? current : { ...current, [home]: true }));
  }, [selected]);
  const needle = filter.trim().toLowerCase();
  const groups = useMemo(() => tree.groups.filter((row) => row.active), [tree.groups]);
  const matches = (...texts: string[]) => !needle || texts.some((text) => text.toLowerCase().includes(needle));
  const isOn = (table: SelectedRef["table"], id: string) => selected?.table === table && selected.id === id;

  const shown = groups.map((group) => {
    const groupHit = matches(group.label);
    const categories = tree.categories
      .filter((row) => row.active && row.group_code === group.code)
      .map((category) => {
        const catHit = groupHit || matches(category.label);
        const allTypes = tree.placeTypes.filter((row) => row.active && row.category_code === category.code);
        const allFacilities = tree.facilityTypes.filter((row) => row.active && row.category_code === category.code);
        const types = allTypes.filter((row) => catHit || matches(row.label, row.slug));
        const facilities = showFacilities ? allFacilities.filter((row) => catHit || matches(row.label, row.slug)) : [];
        return { category, allTypes, types, facilities, visible: catHit || types.length > 0 || facilities.length > 0 };
      })
      .filter((row) => row.visible);
    return { group, categories, visible: groupHit || categories.length > 0 };
  }).filter((row) => row.visible);

  return (
    <section className="pm-panel pm-tree" aria-label="All categories">
      <div className="pm-tools">
        <label className="pm-search">
          <Search size={20} aria-hidden="true" />
          <input
            placeholder="Find a category or type"
            aria-label="Find a category or type"
            type="text"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {filter && (
            <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setFilter("")}><X size={18} /></button>
          )}
        </label>
        <label className="pm-check">
          <input type="checkbox" checked={showFacilities} onChange={(event) => setShowFacilities(event.target.checked)} />
          <span>Facilities</span>
        </label>
      </div>

      {shown.length === 0 && (
        <div className="pm-empty">
          <SearchX size={32} aria-hidden="true" />
          <h3>Nothing matches “{filter.trim()}”</h3>
          <button type="button" className="pm-btn" onClick={() => setFilter("")}>Clear search</button>
        </div>
      )}

      {shown.map(({ group, categories }) => {
        const groupOpen = Boolean(needle) || open[group.code] !== false;
        return (
          <div key={group.code} className="pm-group" style={{ "--pm-group": group.colour } as React.CSSProperties}>
            <button
              type="button"
              className="pm-row pm-row-group"
              aria-expanded={groupOpen}
              aria-pressed={isOn("category_group", group.code)}
              onClick={() => {
                setOpen((current) => ({ ...current, [group.code]: !groupOpen }));
                onSelect({ table: "category_group", id: group.code });
              }}
            >
              <PlaceIcon name={iconFor("category_group", group.slug)} colour={group.colour} />
              <span className="pm-name">{group.label}</span>
              <span className="pm-count">{group.type_count} {group.type_count === 1 ? "type" : "types"}</span>
              <ChevronDown className="pm-chev" size={20} aria-hidden="true" />
            </button>
            {groupOpen && categories.map(({ category, allTypes, types, facilities }) => {
              const catOpen = Boolean(needle) || open[category.code] === true;
              return (
                <div key={category.code} className="pm-cat">
                  <button
                    type="button"
                    className="pm-row pm-row-cat"
                    aria-expanded={catOpen}
                    aria-pressed={isOn("category", category.code)}
                    onClick={() => {
                      setOpen((current) => ({ ...current, [category.code]: !catOpen }));
                      onSelect({ table: "category", id: category.code });
                    }}
                  >
                    <PlaceIcon name={iconFor("category", category.slug)} colour={group.colour} size="small" />
                    <span className="pm-name">{category.label}</span>
                    {!catOpen && allTypes.length > 0 && (
                      <span className="pm-peek" aria-hidden="true">
                        {allTypes.slice(0, PEEK).map((row) => <PlaceIcon key={row.slug} name={iconFor("place_type", row.slug)} colour={group.colour} size="peek" />)}
                      </span>
                    )}
                    <span className="pm-count">
                      {category.type_count === 0 ? "No types" : `${category.type_count} ${category.type_count === 1 ? "type" : "types"}`}
                    </span>
                    <ChevronDown className="pm-chev" size={20} aria-hidden="true" />
                  </button>
                  {catOpen && (
                    <div className="pm-kids">
                      {types.map((row) => (
                        <button
                          key={row.slug}
                          type="button"
                          className="pm-row pm-row-type"
                          aria-pressed={isOn("place_type", row.slug)}
                          onClick={() => onSelect({ table: "place_type", id: row.slug })}
                        >
                          <PlaceIcon name={iconFor("place_type", row.slug)} colour={group.colour} />
                          <span className="pm-name">{row.label}</span>
                          {row.in_plug && <span className="pm-chip pm-chip-plug">In Plug</span>}
                          {row.places > 0
                            ? <span className="pm-chip pm-chip-used">{row.places} {row.places === 1 ? "place" : "places"}</span>
                            : <span className="pm-quiet">Not used yet</span>}
                        </button>
                      ))}
                      {facilities.length > 0 && <p className="pm-kicker">Facilities</p>}
                      {facilities.map((row) => (
                        <button
                          key={row.slug}
                          type="button"
                          className="pm-row pm-row-fac"
                          aria-pressed={isOn("facility_type", row.slug)}
                          onClick={() => onSelect({ table: "facility_type", id: row.slug })}
                        >
                          <PlaceIcon name={iconFor("facility_type", row.slug)} colour={group.colour} size="small" />
                          <span className="pm-name">{row.label}</span>
                          {row.facilities_used > 0
                            ? <span className="pm-chip pm-chip-used">{row.facilities_used}</span>
                            : <span className="pm-quiet">Not used yet</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
