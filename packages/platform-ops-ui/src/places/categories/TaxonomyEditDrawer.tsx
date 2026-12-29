// Stitch: places_and_maps_edit_a_place_type (web), edit_a_place_type (phone)
import { useMemo, useState } from "react";
import { Check, Pencil, Plus, Upload, X } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup, ReasonField } from "../look/Popup";
import { KIND_ICON, iconFor, typeTint } from "../look/placeIcons";
import { PickList } from "../register/placeParts";
import { monogram, type AdminTaxonomy, type TaxonomyTable } from "./categoriesFormat";
import { EXTRA_TYPES, GROUP_COLOURS, PLUG_ICONS, formProblem, saveBody, startForm, turnOnPlug, type CategoryForm, type Extra } from "./categoryForm";
import { PicturePicker } from "./PicturePicker";
import "../look/placesLook.css";
import "../register/places.css";
import "../review/review.css";
import "./categories.css";

const TITLES: Record<TaxonomyTable, string> = { category_group: "group", category: "category", place_type: "place type", facility_type: "facility", brand: "brand" };

/** Who already has each picture. Groups, categories and types sit in one list on screen; facilities are their own list. */
function picturesInUse(tree: AdminTaxonomy, facility: boolean): Map<string, string> {
  const rows = facility ? tree.facilityTypes.map((row) => [iconFor("facility_type", row.slug), row.label] as const) : [
    ...tree.groups.map((row) => [iconFor("category_group", row.slug), row.label] as const),
    ...tree.categories.map((row) => [iconFor("category", row.slug), row.label] as const),
    ...tree.placeTypes.map((row) => [iconFor("place_type", row.slug), row.label] as const),
  ];
  return new Map(rows.filter((row): row is [string, string] => Boolean(row[0])));
}

export function TaxonomyEditDrawer({ table, id, tree, busy: saving, error, onLogo, onClose, onSave }: {
  table: TaxonomyTable; id: string | null; tree: AdminTaxonomy; busy: boolean; error: string; onLogo: (file: File) => Promise<string>; onClose: () => void; onSave: (body: Record<string, unknown>) => void;
}) {
  const [first] = useState(() => startForm(tree, table, id));
  const [form, setForm] = useState(first);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState<"picture" | "facility" | null>(null);
  const [extra, setExtra] = useState("");
  const [sending, setSending] = useState(false);
  const [logoError, setLogoError] = useState("");
  const busy = saving || sending;
  const setExtra1 = (at: number, next: Partial<Extra>) => setForm((now) => ({ ...now, extras: now.extras.map((row, index) => (index === at ? { ...row, ...next } : row)) }));
  const set = (next: Partial<CategoryForm>) => setForm((now) => ({ ...now, ...next }));

  const slug = table === "category_group" ? tree.groups.find((row) => row.code === id)?.slug : table === "category" ? tree.categories.find((row) => row.code === id)?.slug : id;
  const picture = form.icon || (table !== "brand" && slug ? iconFor(table, slug) : null);
  const category = table === "place_type" || table === "facility_type" ? tree.categories.find((row) => row.code === form.parent) : undefined;
  const group = tree.groups.find((row) => row.code === (table === "category" ? form.parent : category?.group_code));
  const colour = table === "category_group" ? form.colour : group?.colour;
  const used = useMemo(() => picturesInUse(tree, table === "facility_type"), [tree, table]);

  const body = saveBody(tree, table, id, first, form);
  const problem = formProblem(tree, table, id, form);
  const changed = Object.keys(body).length > 0;
  const title = `${id ? "Edit" : "Add"} ${TITLES[table]}`;
  const parentPicture = table === "category" ? (group ? iconFor("category_group", group.slug) : null) : category ? iconFor("category", category.slug) : null;
  const typeRows = tree.placeTypes.filter((row) => row.active || form.types.includes(row.slug));
  const hint = !problem ? "" : problem === "Type a name" && !form.name ? "" : problem;

  const band = (
    <header className="pm-hero pm-formband" style={{ "--pm-group": colour } as React.CSSProperties}>
      {table === "brand" ? (form.logo.startsWith("https://") ? <img alt="" src={form.logo} className="pm-logo pm-logo-big" /> : form.name.trim() ? <span className="pm-logo pm-logo-none pm-logo-big" aria-hidden="true">{monogram(form.name)}</span> : <PlaceIcon name={KIND_ICON.brand} size="hero" />) : (
        <button type="button" className="pm-pictureedit" aria-label="Choose a picture" disabled={busy} onClick={() => setOpen("picture")}>
          <PlaceIcon name={picture} colour={colour} size="hero" /><i aria-hidden="true"><Pencil size={16} /></i>
        </button>
      )}
      <div className="pm-herotext"><p className="pm-path">{title}</p><h2>{form.name.trim() || `New ${TITLES[table]}`}</h2>{group && table !== "category_group" ? <small>{group.label}</small> : null}</div>
    </header>
  );

  return (
    <>
      <Popup title={title} band={band} side full width={600} busy={busy} onClose={onClose} footer={<>
        <button type="button" className="pm-btn pm-notphone" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="pm-btn pm-btn-main" disabled={busy || !changed || Boolean(problem) || reason.trim().length < 10} onClick={() => onSave({ ...body, reason: reason.trim() })}>{busy ? "Saving…" : "Save"}</button>
      </>}>
        <Text label="Name *" value={form.name} onChange={(name) => set({ name })} />
        {table === "category" || table === "place_type" || table === "facility_type" ? (
          <label className="pm-field"><span>Sits in *</span>
            <span className="pm-typebox">
              <PlaceIcon name={parentPicture || KIND_ICON[table === "category" ? "category_group" : "category"]} colour={colour} size="peek" />
              <select value={form.parent} onChange={(event) => set({ parent: event.target.value })}>
                <option value="">Choose</option>
                {table === "category" ? tree.groups.filter((row) => row.active || row.code === first.parent).map((row) => <option key={row.code} value={row.code}>{row.label}</option>)
                  : tree.groups.filter((row) => row.active).map((row) => <optgroup key={row.code} label={row.label}>{tree.categories.filter((one) => one.group_code === row.code && (one.active || one.code === first.parent)).map((one) => <option key={one.code} value={one.code}>{one.label}</option>)}</optgroup>)}
              </select>
            </span>
          </label>
        ) : null}
        {table === "category_group" ? (
          <div className="pm-field"><span id="pm-colours">Colour</span>
            <div className="pm-swatches" role="group" aria-labelledby="pm-colours">
              {[...GROUP_COLOURS, ...(GROUP_COLOURS.some(([one]) => one === first.colour.toLowerCase()) ? [] : [[first.colour, "Its own colour"]])].map(([one, name]) => (
                <button key={one} type="button" aria-label={name} title={name} aria-pressed={form.colour.toLowerCase() === one.toLowerCase()} style={{ background: one }} onClick={() => set({ colour: one })}>{form.colour.toLowerCase() === one.toLowerCase() ? <Check size={20} strokeWidth={3} aria-hidden="true" /> : null}</button>
              ))}
            </div>
          </div>
        ) : null}
        {table === "place_type" ? <>
          <div className="pm-field"><span>Circle around the pin</span>
            <div className="pm-slide">
              <input type="range" aria-label="Circle around the pin" min={10} max={500} step={10} value={Math.min(500, Math.max(10, Number(form.circle) || 10))} onChange={(event) => set({ circle: event.target.value })} />
              <input inputMode="numeric" aria-label="Circle in metres" value={form.circle} onChange={(event) => set({ circle: event.target.value.replace(/\D/g, "").slice(0, 4) })} /><b>m</b>
            </div>
          </div>
          <div className="pm-field"><span id="pm-usual">Usual facilities</span>
            <div className="pm-chipset" role="group" aria-labelledby="pm-usual">
              {form.facilities.map((one) => {
                const label = tree.facilityTypes.find((row) => row.slug === one)?.label || one;
                return <span key={one} className="pm-pickchip pm-dropchip"><PlaceIcon name={iconFor("facility_type", one)} size="peek" />{label}<button type="button" aria-label={`Remove ${label}`} onClick={() => set({ facilities: form.facilities.filter((slugOne) => slugOne !== one) })}><X size={18} aria-hidden="true" /></button></span>;
              })}
              <button type="button" className="pm-pickchip" onClick={() => { setExtra(""); setOpen("facility"); }}><Plus size={18} aria-hidden="true" />Add</button>
            </div>
          </div>
          <div className="pm-plugbox" role="group" aria-label="How it works">
            <h3>How it works</h3>
            <Switch label="Other places can be inside it" on={form.canHost} onChange={(canHost) => set({ canHost })} />
            <Switch label="It can be inside another place" on={form.canBeAt} onChange={(canBeAt) => set({ canBeAt })} />
            <Switch label="Must say whose it is" on={form.needsBrand} onChange={(needsBrand) => set({ needsBrand })} />
            {form.needsBrand ? <Text label="What to call that" value={form.brandWord} placeholder="Brand" onChange={(brandWord) => set({ brandWord })} /> : null}
          </div>
          <div className="pm-field"><span id="pm-extras">Extra details to ask for</span>
            <div className="pm-extras" role="group" aria-labelledby="pm-extras">
              {form.extras.map((row, index) => <div key={row.key || index} className="pm-extra">
                <input aria-label="Detail" placeholder="Detail" value={row.title} onChange={(event) => setExtra1(index, { title: event.target.value })} />
                <select aria-label="Kind of answer" value={row.type} onChange={(event) => setExtra1(index, { type: event.target.value as Extra["type"] })}>{EXTRA_TYPES.map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select>
                <button type="button" className="pm-iconbtn" aria-label={`Remove ${row.title || "this detail"}`} onClick={() => set({ extras: form.extras.filter((_, at) => at !== index) })}><X size={20} /></button>
              </div>)}
              <button type="button" className="pm-btn" onClick={() => set({ extras: [...form.extras, { key: "", title: "", type: "string" }] })}><Plus size={18} aria-hidden="true" />Add a detail</button>
            </div>
          </div>
          <div className="pm-plugbox" role="group" aria-label="On Roam Plug">
            <h3>On Roam Plug</h3>
            <Switch label="People can add one" on={form.plugAdd} onChange={(plugAdd) => set({ plugAdd })} />
            <button type="button" className="pm-toggle" role="switch" aria-checked={form.onPlug} onClick={() => setForm((now) => (now.onPlug ? { ...now, onPlug: false } : turnOnPlug(tree, now)))}><span className="pm-grow">Show as a filter</span><i aria-hidden="true" /></button>
            {form.onPlug ? <>
              <div className="pm-two"><Text label="Filter name *" value={form.plugName} onChange={(plugName) => set({ plugName })} /><Text label="Name on the map *" value={form.mapName} onChange={(mapName) => set({ mapName })} /></div>
              <div className="pm-field"><span id="pm-plugicon">Filter icon *</span>
                <div className="pm-lineicons" role="group" aria-labelledby="pm-plugicon">
                  {[...PLUG_ICONS, ...(first.plugIcon && !PLUG_ICONS.some(([one]) => one === first.plugIcon) ? [[first.plugIcon, "Its own icon"]] : [])].map(([one, name]) => <button key={one} type="button" aria-label={name} title={name} aria-pressed={form.plugIcon === one} onClick={() => set({ plugIcon: one })}><span className="material-symbols-outlined" aria-hidden="true">{one}</span></button>)}
                </div>
              </div>
              <Text label="Order *" value={form.order} numeric onChange={(order) => set({ order })} />
              <label className="pm-field"><span>When nothing is found</span><textarea rows={2} value={form.nothing} onChange={(event) => set({ nothing: event.target.value })} /></label>
            </> : null}
          </div>
        </> : null}
        {table === "facility_type" ? (
          <label className="pm-field"><span>Is it a place of its own?</span>
            <select value={form.ownType} onChange={(event) => set({ ownType: event.target.value })}><option value="">No, it is part of the place</option>{tree.placeTypes.filter((row) => (row.active && row.can_be_at !== false) || row.slug === form.ownType).map((row) => <option key={row.slug} value={row.slug}>Yes: {row.label}</option>)}</select></label>
        ) : null}
        {table === "brand" ? <>
          <Text label="Also called" value={form.aliases} placeholder="Names with commas between" onChange={(aliases) => set({ aliases })} />
          <div className="pm-field"><span>Logo</span><div className="pm-chipset">
            <label className="pm-btn pm-filebtn"><Upload size={18} aria-hidden="true" />{sending ? "Sending…" : form.logo ? "Change logo" : "Choose logo"}<input type="file" accept="image/*" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; setSending(true); setLogoError(""); onLogo(file).then((logo) => set({ logo })).catch((err) => setLogoError((err as Error).message)).finally(() => setSending(false)); }} /></label>
            {form.logo ? <button type="button" className="pm-btn" disabled={busy} onClick={() => set({ logo: "" })}>Remove</button> : null}
          </div>{logoError ? <p className="pm-error" role="alert">{logoError}</p> : null}</div>
          <div className="pm-field"><span id="pm-usedfor">Used for</span>
            <div className="pm-chipset" role="group" aria-labelledby="pm-usedfor">{typeRows.map((row) => { const on = form.types.includes(row.slug); return <button key={row.slug} type="button" className="pm-pickchip" aria-pressed={on} onClick={() => set({ types: on ? form.types.filter((one) => one !== row.slug) : [...form.types, row.slug] })}><PlaceIcon name={iconFor("place_type", row.slug)} colour={typeTint(row.slug)} size="peek" />{row.label}</button>; })}</div>
          </div>
        </> : null}
        <ReasonField value={reason} onChange={setReason} />
        {hint ? <p className="pm-warn" role="status">{hint}</p> : null}
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
      </Popup>
      {open === "picture" ? <PicturePicker value={picture} name={form.name.trim() || `New ${TITLES[table]}`} colour={colour} used={used} onClose={() => setOpen(null)} onPick={(icon) => { set({ icon }); setOpen(null); }} /> : null}
      {open === "facility" ? (
        <Popup title="Add a facility" kind="facility_type" width={480} onClose={() => setOpen(null)} footer={<>
          <button type="button" className="pm-btn pm-notphone" onClick={() => setOpen(null)}>Cancel</button>
          <button type="button" className="pm-btn pm-btn-main" disabled={!extra} onClick={() => { set({ facilities: [...form.facilities, extra] }); setOpen(null); }}>Add</button>
        </>}>
          <PickList label="Find a facility" value={extra} onChange={setExtra} rows={tree.facilityTypes.filter((row) => row.active && !row.own_type && !form.facilities.includes(row.slug)).map((row) => ({ id: row.slug, name: row.label, picture: <PlaceIcon name={iconFor("facility_type", row.slug)} size="small" /> }))} />
        </Popup>
      ) : null}
    </>
  );
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" className="pm-toggle" role="switch" aria-checked={on} onClick={() => onChange(!on)}><span className="pm-grow">{label}</span><i aria-hidden="true" /></button>;
}

function Text({ label, value, placeholder, numeric, onChange }: { label: string; value: string; placeholder?: string; numeric?: boolean; onChange: (value: string) => void }) {
  return <label className="pm-field"><span>{label}</span><input value={value} placeholder={placeholder} inputMode={numeric ? "numeric" : undefined} onChange={(event) => onChange(event.target.value)} /></label>;
}
