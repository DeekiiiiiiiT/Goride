// Add station (plan §5.2): 1 Where, 2 What, 3 Check. One panel on desktop, full-screen steps on phone.
// Look: the owner's Stitch "Add station (one ticket)" (desktop screen 14) and "Add station: step 1–3" (phone screens 15–17).
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Fuel, MapPin, X } from "lucide-react";
import { encodePlusCode, stationFuelService } from "@roam/platform-ops-ui";
import { insideJamaica, spotFromPlusCode } from "./plusCodeSpot";
import { createStation, patchStation, stationSpot, type Inside } from "./stationRegisterApi";
import { addSite } from "../jaa-list/jaaApi";
import { PinMap } from "./FixRunner";
import "./dataFixes.css";

type Near = { id: string; name?: string; distance_m?: number };

/** Opened from the JAA list: filled in from JAA, saved as one verified station and its link, never as pending. */
export type AddFromJaa = {
  siteId: string;
  /** JAA's own name and address, shown but not used as the station's name. */
  title: string;
  line: string;
  name: string;
  brandId: string;
  address: string;
  parish: string;
  hasNumber: boolean;
  reason: string;
  /** One of ours is right here: link that one instead. Throws the line to show. */
  onHave: (placeId: string) => Promise<void>;
};

const KINGSTON = { lat: 18.0122, lng: -76.7973 };
const short = (n: number) => n.toFixed(4);

function Steps({ at }: { at: number }) {
  return (
    <ol className="fd-steps fd-steps-pills" aria-label="Steps">
      {["Where", "What", "Check"].map((l, i) => {
        const n = i + 1;
        const state = n < at ? "done" : n === at ? "now" : "next";
        return (
          <li key={l} data-state={state} aria-current={state === "now" ? "step" : undefined}>
            <span className="fd-step-n">{state === "done" ? <Check size={14} /> : n}</span>
            <span>{l}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Tick({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li>
      <span className="fx-dot" data-bad={ok ? undefined : ""} aria-hidden>
        {ok ? <Check size={14} /> : <span className="h-2 w-2 rounded-full bg-current" />}
      </span>
      <span style={ok ? undefined : { color: "var(--fd-primary)" }}>{children}</span>
    </li>
  );
}

export function AddStation({
  brands,
  prefill,
  jaa,
  canVerify,
  onClose,
  onDone,
}: {
  brands: { id: string; name: string }[];
  prefill?: { lat: number; lng: number };
  jaa?: AddFromJaa;
  canVerify: boolean;
  onClose: () => void;
  onDone: (message: string, id?: string) => void;
}) {
  const [step, setStep] = useState(1);
  const [spot, setSpot] = useState(prefill ?? KINGSTON);
  const [code, setCode] = useState(() => encodePlusCode((prefill ?? KINGSTON).lat, (prefill ?? KINGSTON).lng, 11));
  const [address, setAddress] = useState(jaa?.address ?? "");
  const [where, setWhere] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [finding, setFinding] = useState(false);
  const [near, setNear] = useState<Near[] | null>(null);
  const [inside1, setInside1] = useState<Inside[]>([]);
  /** Answers that differ from the one filled in. */
  const [flipped, setFlipped] = useState<string[]>([]);
  // One id for the whole form: a save sent again after a lost signal adds nothing twice.
  const [newId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(jaa?.name ?? "");
  const [brandId, setBrandId] = useState(jaa?.brandId ?? "");
  const [parish, setParish] = useState(jaa?.parish ?? "");
  const [parishFromMap, setParishFromMap] = useState(false);
  const [pinChecked, setPinChecked] = useState(false);
  const [reason, setReason] = useState(jaa?.reason ?? "");
  const [exact, setExact] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Escape closes (unless saving).
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [busy, onClose]);

  // Each time the pin settles: the stations already here, and the parish and street from the map.
  useEffect(() => {
    let off = false;
    const t = window.setTimeout(() => {
      void stationFuelService
        .reverseGeocode(spot.lat, spot.lng)
        .then((r) => {
          if (off) return;
          setWhere(r.streetAddress || r.formattedAddress || "");
          if (r.parish) {
            setParish(r.parish);
            setParishFromMap(true);
          }
          // From JAA the pin starts at a guess: its street must not stick. Saving uses the street at the final pin.
          if (!jaa) setAddress((a) => a || r.streetAddress || "");
        })
        .catch(() => !off && setWhere(""));
    }, 400);
    return () => {
      off = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot.lat, spot.lng]);

  // The same station, and an ATM or anything else already here. Another brand is another station.
  useEffect(() => {
    let off = false;
    setNear(null);
    setInside1([]);
    const t = window.setTimeout(() => {
      void stationSpot(spot.lat, spot.lng, brandId)
        .then((r) => {
          if (off) return;
          setNear(r.duplicates || []);
          setInside1(r.guests || []);
        })
        .catch(() => !off && setNear([]));
    }, 400);
    return () => {
      off = true;
      window.clearTimeout(t);
    };
  }, [spot.lat, spot.lng, brandId]);

  // From JAA: start the map at JAA's address, else at its parish. Never counted as checked.
  useEffect(() => {
    if (!jaa) return;
    let off = false;
    void (async () => {
      const inParish = jaa.parish ? `${jaa.parish}, Jamaica` : "Jamaica";
      setFinding(true);
      let found = false;
      for (const text of [jaa.address && `${jaa.address}, ${inParish}`, jaa.parish && inParish]) {
        if (!text) continue;
        try {
          const r = await stationFuelService.geocodeAddress(text);
          if (off) return;
          if (!insideJamaica(r.lat, r.lng)) continue;
          found = text.startsWith(jaa.address) && Boolean(jaa.address);
          moveTo(r.lat, r.lng);
          break;
        } catch {
          // Try the parish next; staff can always move the pin.
        }
      }
      if (off) return;
      setExact(found && jaa.hasNumber);
      setFinding(false);
    })();
    return () => {
      off = true;
    };
    // Once per JAA station.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jaa?.siteId]);

  const have = async (n: Near) => {
    if (!jaa) {
      onDone("That station is already in the list.", n.id);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await jaa.onHave(n.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setBusy(false);
    }
  };

  const moveTo = (lat: number, lng: number) => {
    setSpot({ lat: Number(lat.toFixed(7)), lng: Number(lng.toFixed(7)) });
    setCode(encodePlusCode(lat, lng, 11));
    setPinChecked(false);
  };

  const applyCode = async () => {
    setLookupError("");
    setFinding(true);
    try {
      const p = await spotFromPlusCode(code, spot);
      moveTo(p.lat, p.lng);
    } catch (e) {
      setLookupError((e as Error).message);
    } finally {
      setFinding(false);
    }
  };

  const findAddress = async () => {
    if (!address.trim()) return;
    setLookupError("");
    setFinding(true);
    try {
      const r = await stationFuelService.geocodeAddress(`${address.trim()}, Jamaica`);
      moveTo(r.lat, r.lng);
    } catch {
      setLookupError(`Couldn't find “${address.trim()}”. Drag the pin instead.`);
    } finally {
      setFinding(false);
    }
  };

  const inside = insideJamaica(spot.lat, spot.lng);
  const hits = near ?? [];
  const noDuplicate = near != null && hits.length === 0;
  const ready = {
    name: name.trim().length > 1,
    brand: Boolean(brandId),
    inside,
    pin: pinChecked,
    dup: noDuplicate,
  };
  const allReady = ready.name && ready.brand && ready.inside && ready.pin && ready.dup;
  const brandName = useMemo(() => brands.find((b) => b.id === brandId)?.name, [brands, brandId]);

  const isHere = (row: Inside) => row.close !== flipped.includes(row.id);
  const links = { here: inside1.filter(isHere).map((row) => row.id), not_here: inside1.filter((row) => !isHere(row) && flipped.includes(row.id)).map((row) => row.id) };
  const linked = links.here.length + links.not_here.length > 0;

  const save = async (verify: boolean) => {
    if (busy) return;
    if (!ready.name || !inside) {
      setError(!inside ? "The pin is outside Jamaica. Move it first." : "Type the station name.");
      return;
    }
    if (verify && !reason.trim()) {
      setError("Add a reason to verify.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (jaa) {
        const r = await addSite(jaa.siteId, {
          name: name.trim(),
          brandId,
          address: address.trim() || where || null,
          parish: parish.trim() || null,
          lat: spot.lat,
          lng: spot.lng,
          pinChecked,
          reason: reason.trim(),
        });
        const said = !linked || (await patchStation(r.place_id, { links }, reason.trim() || "Already here").then(() => true, () => false));
        onDone(`${name.trim()} added and verified.${said ? "" : " What is already there wasn't saved. Set it on its page in Places."}`, r.place_id);
        return;
      }
      const why = reason.trim() || "Added in Dominion";
      const saved = (await createStation({
        id: newId,
        placeType: "gas_station",
        ...(linked ? { links } : {}),
        name: name.trim(),
        address: address.trim() || where || null,
        lat: spot.lat,
        lng: spot.lng,
        brandId: brandId || null,
        pinState: pinChecked ? "confirmed" : "unchecked",
        reason: why,
        ...(verify ? { verify: true } : {}),
      })) as { id: string; ok: boolean; missing?: string[] };
      // A new place is created without parish text; save it straight after.
      if (parish.trim()) await patchStation(saved.id, { parish: parish.trim() }, why).catch(() => undefined);
      if (verify && !saved.ok) {
        onDone(`Saved as pending. Not ready to verify: ${(saved.missing || []).join(", ")}.`, saved.id);
        return;
      }
      onDone(verify ? `${name.trim()} added and verified.` : `${name.trim()} saved as pending.`, saved.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const back = () => (step > 1 ? setStep(step - 1) : onClose());
  const canNext = step === 1 ? inside : ready.name;

  return (
    <>
      <div className="fd-overlay" onClick={busy ? undefined : onClose} aria-hidden />
      <form
        className="fd-sheet fd-sheet-full"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fx-add-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < 3) {
            if (canNext) setStep(step + 1);
          } else void save(canVerify && allReady);
        }}
      >
        <header className="fd-sheet-head">
          <button type="button" className="fd-icon-btn fd-icon-btn-lg md:hidden" onClick={back} aria-label="Back" disabled={busy}>
            <ArrowLeft size={22} />
          </button>
          <h2 id="fx-add-title" className="flex-1 text-[28px] md:text-[34px] font-extrabold tracking-tight max-md:text-center">
            Add station
          </h2>
          <button type="button" className="fd-icon-btn fd-icon-btn-lg max-md:hidden" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={22} />
          </button>
          <span className="w-12 md:hidden" aria-hidden />
        </header>

        <div className="fd-sheet-body space-y-5">
          <Steps at={step} />

          {step === 1 ? (
            <>
              {jaa ? (
                <div className="fx-loc">
                  <span className="fd-station-icon" aria-hidden>
                    <Fuel size={18} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm fd-muted">From JAA</p>
                    <p className="font-semibold">{jaa.title}</p>
                    <p className="text-sm fd-muted">{jaa.line}</p>
                  </div>
                </div>
              ) : null}
              {jaa && !exact ? (
                <p className="fx-ok" data-tone="warn">
                  <MapPin size={20} aria-hidden /> JAA gives no exact address. Put the pin on the pumps.
                </p>
              ) : null}
              <PinMap lat={spot.lat} lng={spot.lng} fence={60} movable onMove={moveTo} hint={where || "Drag the pin to the pumps"} />
              <div className="fd-card rounded-3xl p-5 space-y-4">
                <label className="block space-y-2">
                  <span className="fd-label">Plus code</span>
                  <span className="flex gap-2">
                    <input className="flex-1 min-w-0" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VXJ2+4C Kingston" />
                    <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void applyCode()} disabled={finding}>
                      Move pin
                    </button>
                  </span>
                </label>
                <label className="block space-y-2">
                  <span className="fd-label">Address</span>
                  <span className="flex gap-2">
                    <input className="flex-1 min-w-0" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Spanish Town Road" />
                    <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void findAddress()} disabled={finding || !address.trim()}>
                      Find
                    </button>
                  </span>
                </label>
                {lookupError ? (
                  <p className="fx-err" role="alert">
                    {lookupError}
                  </p>
                ) : null}
              </div>
              {jaa ? (
                <label className="flex min-h-[48px] cursor-pointer items-center gap-3 font-semibold">
                  <input type="checkbox" checked={pinChecked} onChange={(e) => setPinChecked(e.target.checked)} />
                  The pin is on the pumps
                </label>
              ) : null}
              <NearBox near={near} inside={inside} action={jaa ? "I already have it" : undefined} onPick={(n) => void have(n)} />
            </>
          ) : null}

          {step >= 2 ? (
            <div className="fx-loc">
              <span className="fd-loc-thumb" aria-hidden>
                <MapPin size={22} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm fd-muted">Selected location</p>
                <p className="font-semibold">
                  {where ? `${where} · ` : ""}
                  {short(spot.lat)}, {short(spot.lng)}
                </p>
              </div>
              <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setStep(1)}>
                Change
              </button>
            </div>
          ) : null}

          {step === 2 ? (
            <>
              <NearBox near={near} inside={inside} action={jaa ? "I already have it" : undefined} onPick={(n) => void have(n)} />
              <label className="block space-y-2">
                <span className="fd-label">Name</span>
                <input className="w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder={brandName ? `${brandName} ${where || "Spanish Town Road"}` : "Petcom Spanish Town Road"} autoFocus />
                {jaa ? <span className="block text-sm fd-muted">JAA calls it {jaa.title}</span> : null}
              </label>
              <label className="block space-y-2">
                <span className="fd-label">Brand</span>
                <select className="w-full" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
                  <option value="">Pick a brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-2">
                <span className="flex items-center justify-between gap-2">
                  <span className="fd-label">Parish</span>
                  {parishFromMap ? <span className="fx-from-map">From the map</span> : null}
                </span>
                <input
                  className="w-full"
                  value={parish}
                  onChange={(e) => {
                    setParish(e.target.value);
                    setParishFromMap(false);
                  }}
                  placeholder="Kingston"
                />
              </label>
              <div className="fx-ready max-md:hidden">
                <p className="mb-2 text-sm font-semibold" style={{ color: "var(--fd-primary-hover)" }}>
                  Ticket readiness
                </p>
                <ul>
                  <Tick ok={ready.name}>Name</Tick>
                  <Tick ok={ready.brand}>Brand</Tick>
                  <Tick ok={ready.inside}>Pin inside the country</Tick>
                  <Tick ok={ready.pin}>{ready.pin ? "Pin checked" : "Pin checked: not yet"}</Tick>
                  <Tick ok={ready.dup}>No duplicate nearby</Tick>
                </ul>
              </div>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <ul className="fd-card fd-checklist rounded-3xl" aria-label="Checklist">
                <CheckRow ok={ready.name} label="Name" fix={() => setStep(2)} />
                <CheckRow ok={ready.brand} label="Brand" fix={() => setStep(2)} />
                <CheckRow ok={ready.inside} label="Pin inside the country" fix={() => setStep(1)} />
                <CheckRow ok={ready.dup} label="No duplicate nearby" fix={() => setStep(1)} />
                <li>
                  <span className="fd-tick" data-ok={ready.pin || undefined} aria-hidden>
                    {ready.pin ? <CheckCircle2 size={20} /> : <Clock size={20} />}
                  </span>
                  <span className="flex-1">{ready.pin ? "Pin checked" : "Pin checked: not yet"}</span>
                  <button type="button" className="fd-btn fd-btn-secondary !min-h-[40px]" onClick={() => setPinChecked(!ready.pin)} aria-pressed={ready.pin}>
                    {ready.pin ? "Undo" : "Mark pin checked"}
                  </button>
                </li>
              </ul>
              {inside1.length ? (
                <div className="fd-card rounded-3xl p-5" role="group" aria-label="Already here">
                  <p className="fd-label">Already here</p>
                  <ul>
                    {inside1.map((row) => (
                      <li key={row.id}>
                        <label className="flex min-h-[48px] items-center gap-3">
                          <input type="checkbox" className="h-5 w-5" checked={isHere(row)} onChange={() => setFlipped((now) => (now.includes(row.id) ? now.filter((id) => id !== row.id) : [...now, row.id]))} />
                          <span className="font-semibold">{row.name}</span>
                          {row.at_name ? <span className="text-sm fd-muted">Now at {row.at_name}</span> : null}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="fd-card rounded-3xl p-5">
                <label className="block space-y-2">
                  <span className="fd-label">Reason</span>
                  <textarea className="w-full min-h-[96px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`New ${brandName ?? "station"}${where ? ` on ${where}` : ""}`} />
                </label>
              </div>
              {!canVerify ? <p className="text-sm fd-muted">Your role can add stations. Someone who can verify will check it.</p> : null}
            </>
          ) : null}

          {error ? (
            <p className="fx-err" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer className="fd-sheet-foot max-md:!flex-col">
          <button type="button" className="fd-btn fd-btn-ghost max-md:hidden mr-auto" onClick={back} disabled={busy}>
            Back
          </button>
          {step < 3 ? (
            <>
              {jaa ? null : (
                <button type="button" className="fd-btn fd-btn-secondary max-md:hidden" onClick={() => void save(false)} disabled={busy || !ready.name || !inside}>
                  Save as pending
                </button>
              )}
              <button type="submit" className="fd-btn fd-btn-primary fd-btn-wide max-md:w-full max-md:order-first" disabled={!canNext}>
                Next <ArrowRight size={18} aria-hidden />
              </button>
            </>
          ) : (
            <>
              {jaa ? null : (
                <button type="button" className="fd-btn fd-btn-secondary max-md:w-full max-md:order-last" onClick={() => void save(false)} disabled={busy || !ready.name || !inside}>
                  {busy ? "Saving…" : "Save as pending"}
                </button>
              )}
              {canVerify ? (
                <button type="submit" className="fd-btn fd-btn-primary fd-btn-wide max-md:w-full" disabled={busy || !allReady || !reason.trim()}>
                  {busy ? "Saving…" : "Save and verify"}
                </button>
              ) : null}
            </>
          )}
        </footer>
      </form>
    </>
  );
}

function CheckRow({ ok, label, fix }: { ok: boolean; label: string; fix: () => void }) {
  return (
    <li>
      <span className="fd-tick" data-ok={ok || undefined} aria-hidden>
        {ok ? <CheckCircle2 size={20} /> : <X size={18} />}
      </span>
      <span className="flex-1">{label}</span>
      {ok ? null : (
        <button type="button" className="fd-btn fd-btn-secondary !min-h-[40px]" onClick={fix}>
          Fix
        </button>
      )}
    </li>
  );
}

function NearBox({ near, inside, action, onPick }: { near: Near[] | null; inside: boolean; action?: string; onPick: (n: Near) => void }) {
  if (!inside) return <p className="fx-ok" data-tone="warn">The pin is outside Jamaica. Move it onto the island.</p>;
  if (near == null) return <p className="fx-ok" data-tone="warn">Looking for stations here…</p>;
  if (!near.length)
    return (
      <p className="fx-ok">
        <CheckCircle2 size={20} aria-hidden /> No station here yet
      </p>
    );
  return (
    <div className="space-y-2">
      <p className="fx-ok" data-tone="warn">A station is already here. Is it one of these?</p>
      {near.map((n) => (
        <button key={n.id} type="button" className="fx-near" onClick={() => onPick(n)}>
          <span className="fd-station-icon" aria-hidden>
            <Fuel size={18} />
          </span>
          <span className="flex-1 min-w-0 font-semibold truncate">{n.name || "Unnamed station"}</span>
          {n.distance_m != null ? <span className="text-sm fd-muted tabular-nums">{Math.round(n.distance_m)} m</span> : null}
          {action ? <span className="fd-pill fd-pill-verified">{action}</span> : null}
        </button>
      ))}
    </div>
  );
}
