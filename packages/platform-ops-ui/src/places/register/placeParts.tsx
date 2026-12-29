import { useState, type ReactNode } from "react";
import { Check, LayoutGrid, Search } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { iconFor, typeTint } from "../look/placeIcons";
import { brandsFor, kindOf } from "./linkPicks";
import { statusLabel } from "./registerFormat";

const COMMON = ["gas_station", "toll_plaza", "fast_food", "supermarket", "pharmacy", "hospital", "beach"];

/** Picture cards. Shows the common types, always with the chosen one; "More types" opens the rest. */
export function TypePicker({ taxonomy, value, onChange }: { taxonomy: Taxonomy | null; value: string; onChange: (slug: string) => void }) {
  const [all, setAll] = useState(false);
  const types = taxonomy?.placeTypes || [];
  const common = types.filter((row) => COMMON.includes(row.slug) || row.slug === value).sort((a, b) => COMMON.indexOf(a.slug) - COMMON.indexOf(b.slug));
  const shown = all || types.length <= common.length + 1 ? types : common;
  return (
    <div className="pm-types pm-typepick" role="group" aria-label="Type">
      {shown.map((row) => (
        <button key={row.slug} type="button" className="pm-pick" aria-pressed={value === row.slug} onClick={() => onChange(row.slug)}>
          <PlaceIcon name={iconFor("place_type", row.slug)} colour={typeTint(row.slug)} />
          <span>{row.label}</span>
          {value === row.slug ? <Check className="pm-pickon" size={14} strokeWidth={3} aria-hidden="true" /> : null}
        </button>
      ))}
      {shown === types ? null : (
        <button type="button" className="pm-pick" onClick={() => setAll(true)}>
          <span className="pm-tile pm-tile-row pm-pickmore" aria-hidden="true"><LayoutGrid size={22} /></span>
          <span>More types</span>
        </button>
      )}
    </div>
  );
}

/** The kind says what it is called ("Bank" for an ATM) and whether it can be left out. */
export function BrandSelect({ taxonomy, type = "", value, onChange }: { taxonomy: Taxonomy | null; type?: string; value: string; onChange: (id: string) => void }) {
  const kind = kindOf(taxonomy, type), rows = brandsFor(taxonomy, type, value), word = kind?.brand_label || "Brand";
  if (!rows.length && !kind?.needs_brand) return null;
  return (
    <label className="pm-field"><span>{word}{kind?.needs_brand ? " *" : ""}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{kind?.needs_brand ? "Choose" : "None"}</option>
        {rows.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
      </select>
      {rows.length ? null : <small>Add one in Categories first</small>}
    </label>
  );
}

/** Search, then tap one. Used wherever one thing is picked from a long list. */
export function PickList({ label, rows, value, onChange }: { label: string; rows: { id: string; name: string; picture: ReactNode }[]; value: string; onChange: (id: string) => void }) {
  const [typed, setTyped] = useState("");
  const shown = rows.filter((row) => row.name.toLowerCase().includes(typed.trim().toLowerCase()));
  return (
    <div className="pm-picklist">
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label={label} placeholder={label} value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      <div className="pm-pickrows" role="group" aria-label={label}>
        {shown.map((row) => (
          <button key={row.id} type="button" className="pm-row" aria-pressed={value === row.id} onClick={() => onChange(row.id)}>
            {row.picture}<span className="pm-name">{row.name}</span>{value === row.id ? <Check size={20} aria-hidden="true" /> : null}
          </button>
        ))}
        {shown.length ? null : <p className="pm-quiet">Nothing by that name</p>}
      </div>
    </div>
  );
}

export const brandRows = (taxonomy: Taxonomy | null, type = "") => brandsFor(taxonomy, type).map((brand) => ({ id: brand.id, name: brand.name, picture: brand.logo_url ? <img alt="" src={brand.logo_url} className="pm-logo" /> : <span className="pm-logo pm-logo-none" aria-hidden="true">{brand.name.slice(0, 1).toUpperCase()}</span> }));
/** Not the ones that are places of their own: those are added, never ticked. */
export const facilityRows = (taxonomy: Taxonomy | null) => (taxonomy?.facilityTypes || []).filter((row) => !row.own_type).map((row) => ({ id: row.slug, name: row.label, picture: <PlaceIcon name={iconFor("facility_type", row.slug)} size="small" /> }));

/** Toggle chips with pictures. The type's usual facilities and the ones already on come first. */
export function FacilityChips({ taxonomy, type, value, onChange }: { taxonomy: Taxonomy | null; type: string; value: string[]; onChange: (next: string[]) => void }) {
  const [all, setAll] = useState(false);
  const [typed, setTyped] = useState("");
  // Fixed when the form opens, so a chip never jumps away under the finger.
  const [first] = useState(value);
  const usual = taxonomy?.placeTypes.find((row) => row.slug === type)?.default_facilities || [];
  const rank = (slug: string) => (first.includes(slug) ? 0 : usual.includes(slug) ? 1 : 2);
  const rows = (taxonomy?.facilityTypes || []).filter((row) => !row.own_type).sort((a, b) => rank(a.slug) - rank(b.slug));
  const found = rows.filter((row) => row.label.toLowerCase().includes(typed.trim().toLowerCase()));
  const shown = all || typed ? found : found.filter((row, index) => index < 8 || value.includes(row.slug));
  return (
    <div className="pm-facs">
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search facilities" placeholder="Search facilities" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      <div className="pm-chipset" role="group" aria-label="Facilities">
        {shown.map((row) => {
          const on = value.includes(row.slug);
          return (
            <button key={row.slug} type="button" className="pm-pickchip" aria-pressed={on} onClick={() => onChange(on ? value.filter((slug) => slug !== row.slug) : [...value, row.slug])}>
              <PlaceIcon name={iconFor("facility_type", row.slug)} size="peek" />{row.label}{on ? <Check size={16} aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
      {!all && !typed && rows.length > shown.length ? <button type="button" className="pm-btn" onClick={() => setAll(true)}>Show all {rows.length}</button> : null}
    </div>
  );
}

export function Reason({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="pm-field"><span>Reason for this change *</span><textarea rows={2} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

export function StatusChip({ status, unchecked, hidden }: { status: string | null | undefined; /** On Roam Plug, and nobody has checked its pin yet. */ unchecked?: boolean | null; /** Off Roam Plug until staff show it again. */ hidden?: boolean | null }) {
  if (hidden && status === "verified") return <span className="pm-chip pm-chip-wait">Hidden</span>;
  const tone = status === "verified" ? "pm-chip-used" : status === "pending" ? "pm-chip-wait" : status === "learnt" ? "pm-chip-plug" : "";
  return <span className={`pm-chip ${tone}`}>{status === "verified" && unchecked ? "Live" : statusLabel(status)}</span>;
}
