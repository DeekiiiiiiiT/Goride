import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { AREA_ICON, WORK_ICON } from "../look/placeIcons";
import type { Desk } from "./PinPicker";
import { loadRegister } from "./registerApi";

export const PARISHES = ["Clarendon", "Hanover", "Kingston", "Manchester", "Portland", "Saint Andrew", "Saint Ann", "Saint Catherine", "Saint Elizabeth", "Saint James", "Saint Mary", "Saint Thomas", "Trelawny", "Westmoreland"];
export const STATUS: [string, string, string?][] = [["verified", "Verified", WORK_ICON.verified], ["pending", "Waiting", WORK_ICON.waiting], ["learnt", "Found by apps", WORK_ICON.foundByApps], ["closed", "Closed"], ["rejected", "Rejected"], ["duplicate", "Duplicate"], ["anomaly", "Problem"]];
export const TO_FIX: [string, string, string][] = [
  ["pin_unchecked", "Pin not checked", WORK_ICON.pinChecked], ["verified_pin_unchecked", "Verified, pin never checked", WORK_ICON.attention], ["no_brand", "No brand", WORK_ICON.brand], ["no_phone", "No phone", WORK_ICON.phone],
  ["area_parish_only", "Only a parish set", AREA_ICON[1]], ["parish_mismatch", "Parish doesn't match address", WORK_ICON.sign], ["outside_jamaica", "Outside Jamaica", AREA_ICON[0]],
];
export const SOURCES: [string, string][] = [["", "Any"], ["manual", "Roam staff"], ["fleet", "Roam Fleet"], ["plug", "Roam Plug"], ["import", "A file"]];
export const PINS: [string, string][] = [["", "Any"], ["checked", "Checked"], ["offset", "Moved"], ["unchecked", "Not checked"]];
const KEYS = ["status", "issue", "parish", "brand", "source", "pin"];

export function FiltersPanel({ desk, taxonomy, filters, onClose, onApply }: { desk: Desk; taxonomy: Taxonomy | null; filters: Record<string, string>; onClose: () => void; onApply: (next: Record<string, string>) => void }) {
  const [draft, setDraft] = useState(filters);
  const count = useQuery({ queryKey: ["places-register", "count", draft], queryFn: () => loadRegister(desk.apiBase, desk.getToken, { ...draft, p: "1", place: "" }), placeholderData: keepPreviousData });
  const set = (key: string, value: string) => setDraft((now) => ({ ...now, [key]: now[key] === value ? "" : value }));
  const total = count.data?.total;
  const chips = (key: string, rows: [string, string, string?][]) => (
    <div className="pm-chipset">{rows.map(([value, label, icon]) => <button key={value || "any"} type="button" className="pm-pickchip" aria-pressed={(draft[key] || "") === value} onClick={() => set(key, value)}>{icon ? <PlaceIcon name={icon} size="peek" /> : null}{label}</button>)}</div>
  );
  return (
    <Popup title="Filters" side width={440} onClose={onClose} footer={<>
      <button type="button" className="pm-btn" onClick={() => setDraft((now) => ({ ...now, ...Object.fromEntries(KEYS.map((key) => [key, ""])) }))}>Clear</button>
      <button type="button" className="pm-btn pm-btn-main pm-grow" onClick={() => onApply(Object.fromEntries(KEYS.map((key) => [key, draft[key] || ""])))}>{total == null ? "Show places" : `Show ${total} ${total === 1 ? "place" : "places"}`}</button>
    </>}>
      <h3>Status</h3>{chips("status", STATUS)}
      <h3>To fix</h3>
      <div className="pm-pickrows">{TO_FIX.map(([value, label, icon]) => (
        <button key={value} type="button" role="checkbox" aria-checked={draft.issue === value} className="pm-row" onClick={() => set("issue", value)}><PlaceIcon name={icon} size="small" /><span className="pm-name">{label}</span><span className="pm-tick" aria-hidden="true" /></button>
      ))}</div>
      <label className="pm-field"><span>Parish</span><select value={draft.parish || ""} onChange={(event) => setDraft({ ...draft, parish: event.target.value })}><option value="">Any</option>{PARISHES.map((name) => <option key={name}>{name}</option>)}</select></label>
      <label className="pm-field"><span>Brand</span><select value={draft.brand || ""} onChange={(event) => setDraft({ ...draft, brand: event.target.value })}><option value="">Any</option><option value="none">No brand</option>{(taxonomy?.brands || []).map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
      <h3>Added from</h3>{chips("source", SOURCES)}
      <h3>Pin</h3>{chips("pin", PINS)}
    </Popup>
  );
}
