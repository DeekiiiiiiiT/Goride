import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PinMap, WORK_ICON } from "@roam/platform-ops-ui";
import { road } from "./roadApi";
import { Btn, CENTRE, Confirm, Empty, Foot, Head, Loading, Shown, STAND } from "./roadParts";
import { CentreForm } from "./CentreForm";
import { dropCentre, newPin, savePin, usePins } from "./pins";
import { PhoneStands, SavedStands, useKit, Waiting } from "./standParts";
import type { Page } from "./RoutesSection";

/** One transport centre, and the taxi stands inside it. */
export function CentrePage(page: Page) {
  const { f, open, change, country, fresh, say } = page, { pins, centres, sending } = usePins(), kit = useKit(country.code), back = () => open({ view: "pin" });
  const [changing, setChanging] = useState(false), [deleting, setDeleting] = useState(false), [deleted, setDeleted] = useState(false);
  const saved = kit.data?.centres?.find((c) => c.key === f.id), local = saved ? undefined : centres.find((c) => c.key === f.id), centre = saved || local;
  const gone = !centre && Boolean(kit.data) && !kit.isFetching && Boolean(pins);
  useEffect(() => { if (deleted) open({ view: "pin" }); }, [deleted, open]);
  if (!page.canEdit) return <><Head title="Transport centre" back={back} /><Empty title="Your role can't pin stands" icon={WORK_ICON.noMatch} /></>;
  if (!centre || !pins) return <><Head title="Transport centre" back={back} />{gone && !deleted ? <Empty title="That transport centre isn't here" icon={WORK_ICON.noMatch}><Btn kind="main" onClick={() => change({ view: "pin", id: "" })}>All transport centres</Btn></Empty> : kit.isError && !kit.data ? <Shown query={kit}>{null}</Shown> : <Loading rows={3} />}</>;
  const mine = pins.filter((p) => p.centre?.key === centre.key), stands = (saved?.stands || []).filter((s) => !mine.some((p) => p.stand === s.id)), empty = !mine.some((p) => p.state !== "sent") && !saved?.stands.length;
  const add = <Btn kind="main" icon={<Plus size={18} aria-hidden="true" />} onClick={() => { const next = newPin(country.code, { key: centre.key, name: centre.name, town: centre.town, lat: centre.lat, lng: centre.lng }); savePin(next); open({ view: "pin", id: next.key }); }}>Add a taxi stand</Btn>;
  const on = [...(saved?.stands || []), ...mine.filter((p) => p.at && p.state !== "sent").map((p) => p.at!)];
  return (
    <>
      <Head title={centre.name} back={back} chips={<span className="pm-chip">{centre.town.name}</span>} side={<>
        {empty ? <button type="button" className="pm-iconbtn pm-round" aria-label="Delete this transport centre" disabled={sending === centre.key} onClick={() => setDeleting(true)}><Trash2 size={20} /></button> : null}
        <button type="button" className="pm-iconbtn pm-round" aria-label="Change this transport centre" disabled={sending === centre.key} onClick={() => setChanging(true)}><Pencil size={20} /></button><span className="pm-notphone">{add}</span></>} />
      <Waiting fresh={fresh} />
      {local?.why ? <p className="pm-error" role="alert">{local.why}</p> : null}
      <div className="pr-two pr-centre">
        <PinMap google height={380} link={false} pins={[{ lat: centre.lat, lng: centre.lng, icon: CENTRE.icon }, ...on.map((s) => ({ lat: s.lat, lng: s.lng, icon: STAND.icon, main: false }))]} />
        <section className="pr-part" aria-labelledby="pr-inside"><h2 id="pr-inside">Taxi stands here</h2>
          <PhoneStands {...page} pins={mine} />
          {stands.length ? <SavedStands stands={stands} open={open} /> : null}
          {!mine.length && !stands.length ? <Empty title="No taxi stands yet" text="Add each spot where taxis wait" icon={STAND.icon} /> : null}
        </section>
      </div>
      <Foot>{add}</Foot>
      {changing ? <CentreForm country={country} kit={kit.data} centre={centre} waiting={Boolean(local)} fixedTown={Boolean(saved?.stands.length)} fresh={fresh} say={say} onClose={() => setChanging(false)} onSaved={(key) => { setChanging(false); if (local && key !== centre.key) dropCentre(centre.key); if (key !== centre.key) change({ view: "centre", id: key }); }} /> : null}
      {deleting ? <Confirm title={`Delete ${centre.name}?`} text="It comes off the map." yes="Delete" stop onClose={() => setDeleting(false)} run={async () => {
        if (saved) await road(`/centres/${centre.key}?country=${country.code}`, "DELETE"); else dropCentre(centre.key);
        setDeleted(true); say("Deleted"); await fresh();
      }} /> : null}
    </>
  );
}
