// Stitch: Dominion countries (docs/plans/roam-plug-revamp.md §10, §23)
import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Globe, Plus, Search, X } from "lucide-react";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { PlaceIcon, Popup, useAddress, WORK_ICON } from "@roam/platform-ops-ui";
import "@roam/platform-ops-ui/places/register/places.css";
import "../routes/routes.css";
import { leave } from "../routes/leave";
import { road, useCountries, useRoadQuery, words, type Country } from "../routes/roadApi";
import { Btn, Empty, Foot, Head, Note, Shown } from "../routes/roadParts";
import { readyCount } from "../routes/roadFormat";
import { allCountries } from "./codes";
import { CountryPage } from "./CountryPage";

export const CountryChip = ({ status }: { status: Country["status"] }) => <span className={`pm-chip ${status === "live" ? "pm-chip-used" : status === "building" ? "pm-chip-wait" : ""}`}>{status === "live" ? "Live" : status === "building" ? "Building" : "Off"}</span>;
const many = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

export function CountriesPage({ role }: { role: string | null | undefined }) {
  const all = useCountries(), { filters, open, close } = useAddress({ country: "" }, "country"), client = useQueryClient(), [adding, setAdding] = useState(false), [note, setNote] = useState("");
  const canEdit = dominionCan(role, "stations.edit"), owner = dominionCan(role, "fuel.settings"), chosen = all.countries?.find((c) => c.code === filters.country);
  const fresh = useCallback(async () => { await client.invalidateQueries({ queryKey: ["road"] }); }, [client]), quiet = useCallback(() => setNote(""), []);
  useEffect(() => { window.scrollTo(0, 0); }, [filters.country]);
  const add = canEdit ? <Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={() => setAdding(true)}>Add a country</Btn> : null;
  return (
    <>
      {filters.country ? (
        chosen ? <CountryPage key={chosen.code} country={chosen} canEdit={canEdit && (chosen.status === "building" || owner)} owner={owner} back={close} fresh={fresh} say={setNote} />
          : <><Head title="Country" back={close} /><Shown query={all}><Empty title="That country isn't here" icon={WORK_ICON.noMatch} /></Shown></>
      ) : <>
        <Head title="Countries" side={<span className="pm-notphone">{add}</span>} />
        <Shown query={all}>{all.countries ? <>
          <ul className="pr-cards" aria-label="Countries">{all.countries.map((c) => { const ready = readyCount(c.ready); return (
            <li key={c.code}><button type="button" className="pm-panel pr-card pr-country" onClick={() => leave(() => open(c.code))}>
              <span className="pr-countrytop"><PlaceIcon name="globe-showing-americas" /><CountryChip status={c.status} /></span>
              <h2>{c.name}</h2>
              <span className="pm-quiet">{many(c.places, "place")} · {many(c.routes, "route")}{c.money_sign ? ` · ${c.money_sign}` : ""} · {c.distance_unit === "mi" ? "miles" : "km"}</span>
              {c.waiting ? <span className="pm-chip pm-chip-plug">{c.waiting.toLocaleString("en-US")} {c.waiting === 1 ? "person wants" : "people want"} it</span> : null}
              {c.status === "live" ? null : <><b>{ready} of 9 ready</b><span className="pm-bar"><span style={{ width: `${(ready / 9) * 100}%` }} /></span></>}
            </button></li>); })}</ul>
          <ScanLimit owner={owner} say={setNote} />
        </> : null}</Shown>
        {add ? <Foot>{add}</Foot> : null}
      </>}
      {adding ? <AddCountry have={all.countries?.map((c) => c.code) || []} onClose={() => setAdding(false)} onAdded={async (code, name) => { await fresh(); setAdding(false); setNote(`${name} added`); open(code); }} /> : null}
      {note ? <Note text={note} onClose={quiet} /> : null}
    </>
  );
}

function AddCountry({ have, onClose, onAdded }: { have: string[]; onClose: () => void; onAdded: (code: string, name: string) => Promise<void> }) {
  const [list] = useState(allCountries), [typed, setTyped] = useState(""), [pick, setPick] = useState<{ code: string; name: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), rows = list.filter((c) => !have.includes(c.code) && plain(c.name).includes(plain(typed.trim())));
  const add = async () => { if (!pick) return; setBusy(true); setError(""); try { await road("/countries", "POST", pick); await onAdded(pick.code, pick.name); } catch (err) { setError(words(err)); setBusy(false); } };
  return (
    <Popup title="Add a country" full busy={busy} onClose={onClose} footer={<><Btn className="pm-notphone" disabled={busy} onClick={onClose}>Cancel</Btn><Btn kind="main" busy={busy} disabled={!pick} onClick={() => void add()}>{pick ? `Add ${pick.name}` : "Add"}</Btn></>}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input autoFocus aria-label="Search a country" placeholder="Search a country" value={typed} onChange={(e) => setTyped(e.target.value)} />{typed ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => setTyped("")}><X size={18} /></button> : null}</div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      {rows.length ? <ul className="pm-pickrows" aria-label="Countries to add">{rows.map((c) => <li key={c.code}><button type="button" className="pm-row" aria-pressed={pick?.code === c.code} onClick={() => setPick(c)}><Globe size={20} aria-hidden="true" /><span className="pm-name">{c.name}</span>{pick?.code === c.code ? <Check size={20} aria-hidden="true" /> : null}</button></li>)}</ul> : <p className="pm-quiet">{list.some((c) => have.includes(c.code) && plain(c.name).includes(plain(typed.trim()))) ? "That country is already here" : "No country by that name"}</p>}
    </Popup>
  );
}

function ScanLimit({ owner, say }: { owner: boolean; say: (text: string) => void }) {
  const now = useRoadQuery<{ limit: number }>("/scan-limit"), [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!now.data) return null;
  const save = async () => { setBusy(true); setError(""); try { await road("/scan-limit", "PUT", { limit: Number(typed) }); await now.refetch(); setOpen(false); say("Saved"); } catch (err) { setError(words(err)); } setBusy(false); };
  return (
    <section className="pm-panel pr-limit" aria-label="Vehicle papers read in a day"><PlaceIcon name="receipt" colour="#dbe6ff" /><span className="pm-itemtext"><strong>Vehicle papers read in a day</strong><small>For everyone together. At the limit, people type it instead</small></span><strong>{now.data.limit.toLocaleString("en-US")}</strong>
      {owner ? <Btn onClick={() => { setTyped(String(now.data!.limit)); setError(""); setOpen(true); }}>Change</Btn> : null}
      {open ? <Popup title="Vehicle papers read in a day" busy={busy} onClose={() => setOpen(false)} footer={<><Btn disabled={busy} onClick={() => setOpen(false)}>Cancel</Btn><Btn kind="main" busy={busy} disabled={typed === "" || Number(typed) > 100_000} onClick={() => void save()}>Save</Btn></>}>
        <label className="pm-field"><span>How many</span><input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 7))} /><small>0 stops all scanning. Most is 100,000</small></label>{error ? <p className="pm-error" role="alert">{error}</p> : null}</Popup> : null}
    </section>
  );
}
