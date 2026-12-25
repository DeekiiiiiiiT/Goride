import type { ReactNode } from "react";
import { Archive, Crosshair, Link2, Lock, MapPin, Pencil, Radio, type LucideIcon } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { iconFor } from "../look/placeIcons";
import {
  changeBy,
  changeWhen,
  matchLabel,
  type AdminTaxonomy,
  type ChangeRow,
  type FacilityRow,
  type PlaceTypeRow,
  type SelectedRef,
} from "./categoriesFormat";

type Props = {
  tree: AdminTaxonomy;
  selected: SelectedRef | null;
  changes: ChangeRow[];
  canWrite: boolean;
  onEdit: () => void;
  onRetire: () => void;
  onSelect: (next: SelectedRef) => void;
};

export function TaxonomyDetail(props: Props) {
  const { tree, selected } = props;
  const at = (table: SelectedRef["table"]) => (selected?.table === table ? selected.id : null);
  const place = tree.placeTypes.find((row) => row.slug === at("place_type"));
  const facility = tree.facilityTypes.find((row) => row.slug === at("facility_type"));
  const category = tree.categories.find((row) => row.code === at("category"));
  const group = tree.groups.find((row) => row.code === at("category_group"));

  if (place) return <PlaceDetail {...props} place={place} />;

  if (facility) {
    const parent = tree.categories.find((row) => row.code === facility.category_code);
    return (
      <Frame {...props} icon={iconFor("facility_type", facility.slug)} colour={groupColour(tree, parent?.group_code)} title={facility.label} code={facility.slug} kind="Facility" path={[facility.group_label, facility.parent_label]}
        chips={<Used n={facility.facilities_used} one="place has it" many="places have it" />} />
    );
  }
  if (category) {
    const types = tree.placeTypes.filter((row) => row.active && row.category_code === category.code);
    const facilities = tree.facilityTypes.filter((row) => row.active && row.category_code === category.code);
    return (
      <Frame {...props} icon={iconFor("category", category.slug)} colour={groupColour(tree, category.group_code)} title={category.label} code={category.code} kind="Category" path={[category.parent_label]}
        chips={<Used n={category.type_count} one="place type" many="place types" />}>
        <Things title="Place types" empty="No place types yet" colour={groupColour(tree, category.group_code)} rows={types.map((row) => ({ id: row.slug, label: row.label, table: "place_type" as const }))} onSelect={props.onSelect} />
        <Things title="Facilities" empty="No facilities yet" colour={groupColour(tree, category.group_code)} rows={facilities.map((row) => ({ id: row.slug, label: row.label, table: "facility_type" as const }))} onSelect={props.onSelect} />
      </Frame>
    );
  }
  if (group) {
    const categories = tree.categories.filter((row) => row.active && row.group_code === group.code);
    return (
      <Frame {...props} icon={iconFor("category_group", group.slug)} colour={group.colour} title={group.label} code={group.code} kind="Group" path={[]}
        chips={<Used n={group.places} one="place" many="places" />}>
        <Things title="Categories" empty="No categories yet" colour={group.colour} rows={categories.map((row) => ({ id: row.code, slug: row.slug, label: row.label, table: "category" as const }))} onSelect={props.onSelect} />
      </Frame>
    );
  }
  return (
    <section className="pm-panel pm-detail pm-empty">
      <MapPin size={32} aria-hidden="true" />
      <h3>Choose a group, category or place type</h3>
    </section>
  );
}

const groupColour = (tree: AdminTaxonomy, code: string | undefined) => tree.groups.find((row) => row.code === code)?.colour;

function PlaceDetail(props: Props & { place: PlaceTypeRow }) {
  const { tree, place } = props;
  const colour = groupColour(tree, place.group_code);
  const facilities = place.default_facilities.map((slug) => ({
    id: slug,
    label: tree.facilityTypes.find((row) => row.slug === slug)?.label || slug,
    table: "facility_type" as const,
  }));
  const stored = Object.entries(place.attribute_schema?.properties || {});
  return (
    <Frame {...props} icon={iconFor("place_type", place.slug)} colour={colour} title={place.label} code={place.slug} kind="Place type" path={[place.group_label, place.parent_label]}
      chips={<>
        <Used n={place.places} one="place" many="places" />
        {place.in_plug && <span className="pm-chip pm-chip-plug"><Radio size={16} aria-hidden="true" />In Plug</span>}
      </>}>
      <div className="pm-facts">
        <Fact icon={Crosshair} label="Circle around the pin" value={`${place.default_geofence_m} m`} />
        <Fact icon={Link2} label="Matching" value={matchLabel(place.match_profile)} locked />
      </div>
      <Things title="Usually has" empty="Not used yet" colour={colour} rows={facilities} onSelect={props.onSelect} />
      {stored.length > 0 && (
        <Section title="We also save">
          <div className="pm-chips">{stored.map(([key, field]) => <span key={key} className="pm-chip">{field.title || key.replace(/_/g, " ")}</span>)}</div>
        </Section>
      )}
      <Section title="In Roam Plug">
        {place.in_plug ? (
          <div className="pm-inset pm-plug">
            <span className="pm-plugchip">{place.grid_icon ? <span className="material-symbols-outlined" aria-hidden="true">{place.grid_icon}</span> : null}{place.plug_label || place.label}</span>
            <dl>
              <div><dt>Name on the map</dt><dd>{place.plug_map_label || "—"}</dd></div>
              <div><dt>Order</dt><dd>{place.grid_sort == null ? "—" : place.grid_sort}</dd></div>
              <div className="pm-wide"><dt>When nothing is found</dt><dd>{place.empty_hint || "—"}</dd></div>
            </dl>
          </div>
        ) : <p className="pm-quiet">Not shown in Plug</p>}
      </Section>
    </Frame>
  );
}

function Frame({ icon, colour, title, code, kind, path, chips, children, changes, canWrite, onEdit, onRetire }: Props & {
  icon: string | null; colour?: string; title: string; code: string; kind: string; path: string[]; chips: ReactNode; children?: ReactNode;
}) {
  return (
    <section className="pm-panel pm-detail" aria-label={title} style={{ "--pm-group": colour } as React.CSSProperties}>
      <header className="pm-hero">
        <PlaceIcon name={icon} colour={colour} size="hero" />
        <div className="pm-herotext">
          <p className="pm-path">{path.filter(Boolean).join(" › ") || kind}</p>
          <h2>{title}</h2>
          <div className="pm-chips">{chips}<span className="pm-code">{code}</span></div>
        </div>
      </header>
      <div className="pm-body">
        {children}
        <Section title="Recent changes">
          {changes.length === 0 ? <p className="pm-quiet">No changes yet</p> : (
            <ul className="pm-changes">
              {changes.slice(0, 10).map((row) => (
                <li key={row.id}><span>{row.reason || row.action}</span><small>{changeWhen(row.at)} · {changeBy(row.actor_id)}</small></li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      {canWrite && (
        <footer className="pm-actions">
          <button type="button" className="pm-btn pm-btn-stop" onClick={onRetire}><Archive size={18} aria-hidden="true" />Retire…</button>
          <button type="button" className="pm-btn pm-btn-main" onClick={onEdit}><Pencil size={18} aria-hidden="true" />Edit</button>
        </footer>
      )}
    </section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div className="pm-section"><h3>{title}</h3>{children}</div>;
}

function Used({ n, one, many }: { n: number; one: string; many: string }) {
  if (!n) return <span className="pm-chip">Not used yet</span>;
  return <span className="pm-chip pm-chip-used">{n} {n === 1 ? one : many}</span>;
}

function Fact({ icon: Icon, label, value, locked }: { icon: LucideIcon; label: string; value: string; locked?: boolean }) {
  return (
    <div className="pm-fact">
      <Icon size={20} aria-hidden="true" />
      <div>
        <span>{label}{locked && <span role="img" aria-label="Locked: only a release can change it" title="Only a release can change it"><Lock size={14} /></span>}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

type Thing = { id: string; slug?: string; label: string; table: "category" | "place_type" | "facility_type" };

/** The items under this one, as icon buttons that open them. */
function Things({ title, empty, colour, rows, onSelect }: { title: string; empty: string; colour?: string; rows: Thing[]; onSelect: (next: SelectedRef) => void }) {
  return (
    <Section title={title}>
      {rows.length === 0 ? <p className="pm-quiet">{empty}</p> : (
        <div className="pm-things">
          {rows.map((row) => (
            <button key={row.id} type="button" className="pm-thing" onClick={() => onSelect({ table: row.table, id: row.id })}>
              <PlaceIcon name={iconFor(row.table, row.slug || row.id)} colour={colour} size="small" />
              <span>{row.label}</span>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
}

export type { FacilityRow, PlaceTypeRow };
