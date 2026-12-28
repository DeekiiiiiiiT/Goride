import { useState } from "react";
import { ChevronRight, LocateFixed, LoaderCircle } from "lucide-react";
import { PinMap, PlaceFinder, Popup } from "@roam/platform-ops-ui";
import { road, RoadError, words, type Country, type Town } from "./roadApi";
import { Btn, CENTRE } from "./roadParts";
import { centreBody, followCentre, keepCentre, type Centre, type Kit } from "./pins";
import { TownList, useSpot } from "./standParts";
import type { Page } from "./RoutesSection";

/** The whole place where taxis and buses park: where it is, its town and its name. */
export function CentreForm({ country, kit, centre, near, waiting, fixedTown, fresh, say, onSaved, onClose }: { country: Country; kit?: Kit; /** Changing this one. */ centre?: Centre; /** A new one in this town, and no other. */ near?: Town; /** Dominion doesn't have it yet. */ waiting?: boolean; fixedTown?: boolean; onSaved: (key: string) => void; onClose: () => void } & Pick<Page, "fresh" | "say">) {
  const [key] = useState(() => centre?.key ?? crypto.randomUUID()), [at, setAt] = useState<{ lat: number; lng: number } | null>(centre ? { lat: centre.lat, lng: centre.lng } : null), [town, setTown] = useState<Town | null>(centre?.town ?? near ?? null), [name, setName] = useState(centre?.name ?? "");
  const [goes, setGoes] = useState(0), [hand, setHand] = useState(0), [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const gps = useSpot(false, (spot) => { setError(""); setAt(spot); });
  const save = async () => {
    const wrong = !at ? "Put the pin on the map" : !town ? "Choose the town" : name.trim().length < 3 ? "Give it a name" : "";
    if (wrong) return setError(wrong);
    const next: Centre = { key, name: name.trim(), town: town!, lat: at!.lat, lng: at!.lng };
    gps.stop(); setBusy(true); setError("");
    try {
      let saved = key;
      if (centre && !waiting) await road(`/centres/${key}`, "PATCH", { country: country.code, ...centreBody(next) });
      else saved = (await road<{ key: string }>("/centres", "POST", { country: country.code, ...centreBody(next) })).key;
      followCentre(key, { ...next, key: saved });
      await fresh();
      say(saved === key ? "Saved" : "That one was already here");
      onSaved(saved);
    } catch (err) {
      // No signal: a new one waits on this phone, and its stands can be pinned meanwhile.
      if (err instanceof RoadError && err.status === 0 && (!centre || waiting)) { keepCentre({ ...next, country: country.code }); followCentre(key, next); say("Kept on this phone. It sends itself when there's signal"); onSaved(key); return; }
      setError(words(err)); setBusy(false);
    }
  };
  return (
    <>
      <Popup title={centre ? "Change transport centre" : "New transport centre"} full width={640} busy={busy} onClose={onClose} footer={<><Btn disabled={busy} onClick={onClose}>Cancel</Btn><Btn kind="main" busy={busy} onClick={() => void save()}>Save</Btn></>}>
        <PlaceFinder country={country} near={at ?? near ?? null} hand={hand} onPick={(spot, found) => { gps.stop(); setError(""); setAt(spot); setGoes((n) => n + 1); if (!name.trim() && !/\d.*\+|^[-\d.,\s]+$/.test(found)) setName(found.slice(0, 80)); }} />
        <PinMap google goes={goes} height={300} start={!at ? near : undefined} pins={at ? [{ ...at, icon: CENTRE.icon }] : []} onPick={(lat, lng) => { gps.stop(); setHand((n) => n + 1); setError(""); setAt({ lat, lng }); }} label={gps.on ? "Finding you…" : at ? undefined : "Tap the middle of the transport centre"} />
        <Btn icon={gps.on ? <LoaderCircle size={18} className="pm-turn" aria-hidden="true" /> : <LocateFixed size={18} aria-hidden="true" />} onClick={() => { setHand((n) => n + 1); gps.start(); }}>I'm there now</Btn>
        {gps.error ? <p className="pm-warn" role="alert"><span>{gps.error}</span></p> : null}
        <button type="button" className="pr-town pr-open1" disabled={fixedTown || Boolean(near)} onClick={() => setPicking(true)}><small>{fixedTown ? "Town (fixed while there are stands here)" : "Town"}</small><strong data-none={!town || undefined}>{town?.name ?? "Choose a town"}</strong>{fixedTown || near ? null : <ChevronRight size={20} aria-hidden="true" />}</button>
        <label className="pm-field"><span>Name</span><input value={name} maxLength={80} placeholder="Spanish Town Bus Terminus" onChange={(e) => { setError(""); setName(e.target.value); }} /></label>
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
      </Popup>
      {picking ? <TownList kit={kit} at={at} onPick={(t) => { setTown(t); setError(""); setPicking(false); }} onClose={() => setPicking(false)} /> : null}
    </>
  );
}
