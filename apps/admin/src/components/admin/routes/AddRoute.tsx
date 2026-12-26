import { useState } from "react";
import { ArrowUpDown } from "lucide-react";
import { Popup } from "@roam/platform-ops-ui";
import { road, words, type Country, type Town } from "./roadApi";
import { Btn, fareOf, KindTiles, Line, MoneyBox, TownPicker } from "./roadParts";
import { isBus } from "./roadFormat";
import { leave, useUnsaved } from "./leave";

export type Start = { from?: Town | null; to?: Town | null; fromWords?: string; toWords?: string; type?: string; fare?: number };

export function AddRoute({ country, start = {}, onClose, onAdded }: { country: Country; start?: Start; onClose: () => void; onAdded: (id: string, already: boolean) => void | Promise<void> }) {
  const [from, setFrom] = useState<Town | null>(start.from ?? null), [to, setTo] = useState<Town | null>(start.to ?? null), [via, setVia] = useState(""), [type, setType] = useState(start.type || ""), [fare, setFare] = useState(start.fare ? String(start.fare) : "");
  const [picking, setPicking] = useState<"from" | "to" | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useUnsaved(Boolean(from || to || via || fare));
  const amount = fareOf(fare), same = Boolean(from && to && from.id === to.id);
  const add = async () => {
    if (!from || !to) return;
    setBusy(true); setError("");
    try {
      const got = await road<{ id: string; already: boolean }>("/routes", "POST", { country: country.code, type, from: from.id, to: to.id, via, fare: amount === "" ? null : amount });
      await onAdded(got.id, got.already);
    } catch (err) { setError(words(err)); setBusy(false); }
  };
  const box = (which: "from" | "to", town: Town | null, asked?: string) => (
    <button type="button" className="pr-town" onClick={() => setPicking(which)}><small>{which === "from" ? "From" : "To"}</small><strong data-none={!town || undefined}>{town?.name ?? "Choose a town"}</strong>{!town && asked ? <small>They typed “{asked}”</small> : null}</button>
  );
  return (
    <>
      <Popup title="Add a route" full busy={busy} onClose={() => leave(onClose)} footer={<><Btn className="pm-notphone" disabled={busy} onClick={() => leave(onClose)}>Cancel</Btn><Btn kind="main" busy={busy} disabled={!from || !to || same || !type || amount === null} onClick={() => void add()}>Add</Btn></>}>
        <div className="pr-ends"><Line tall bus={isBus(type, country.transport)} /><div>{box("from", from, start.fromWords)}{box("to", to, start.toWords)}</div>
          <button type="button" className="pm-iconbtn pm-round pr-swap" aria-label="Swap the towns" onClick={() => { setFrom(to); setTo(from); }}><ArrowUpDown size={20} /></button></div>
        {same ? <p className="pm-error" role="alert">Choose two different towns</p> : null}
        <label className="pm-field"><span>Via (if any)</span><input value={via} maxLength={80} onChange={(e) => setVia(e.target.value)} /></label>
        {country.transport.length ? <KindTiles taxis={country.transport} value={type} onPick={setType} /> : <p className="pm-warn"><span>Add {country.name}'s kinds of taxi in Countries first</span></p>}
        <MoneyBox label="Usual fare" sign={country.money_sign || "$"} value={fare} onChange={setFare} />
        {amount === null ? <p className="pm-error" role="alert">Type the fare as a number</p> : null}
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
      </Popup>
      {picking ? <TownPicker country={country.code} title={picking === "from" ? "From" : "To"} start={picking === "from" ? (from ? "" : start.fromWords) : (to ? "" : start.toWords)} onClose={() => setPicking(null)} onPick={(town) => { (picking === "from" ? setFrom : setTo)(town); setPicking(null); }} /> : null}
    </>
  );
}
