// The fix runner (plan §5.4): one station at a time, map on the left, the fix on the right.
// Look: the owner's Stitch "Fix runner: Pins to check" (desktop screen 17, phone screen 20).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BadgeCheck, ChevronRight, Copy, Square } from "lucide-react";
import { encodePlusCode } from "@roam/platform-ops-ui";
import { StateCard } from "../fuel-kit/FuelKit";
import { patchStation } from "./stationRegisterApi";
import { fetchFixes, keepOf, mergeInto, notDuplicate, type FixQueue, type FixRow } from "./dataFixesApi";
import "./dataFixes.css";

export const QUEUE_TITLE: Record<FixQueue, string> = {
  pins: "Pins to check",
  names: "Registry names",
  brand: "No brand",
  duplicates: "Possible duplicates",
  parish: "Parish mismatch",
};

const PUMP_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>';

/**
 * A small map with the station pin and its fence. When `movable`, the pin can be dragged and `onMove` gets the new spot.
 * `others` are drawn as red dots (the other station of a possible duplicate).
 */
export function PinMap({
  lat,
  lng,
  fence = 150,
  movable,
  onMove,
  others = [],
  hint,
  className = "",
}: {
  lat: number;
  lng: number;
  fence?: number;
  movable?: boolean;
  onMove?: (lat: number, lng: number) => void;
  others?: { lat: number; lng: number; label?: string }[];
  hint?: string;
  className?: string;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const pin = useRef<L.Marker | null>(null);
  const ring = useRef<L.Circle | null>(null);
  const extra = useRef<L.LayerGroup | null>(null);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;

  useEffect(() => {
    if (!host.current || map.current) return;
    const m = L.map(host.current, { zoomControl: true, attributionControl: true }).setView([lat, lng], 17);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 19 }).addTo(m);
    ring.current = L.circle([lat, lng], { radius: fence, color: "#0f766e", weight: 2, dashArray: "6 6", fillColor: "#2dd4bf", fillOpacity: 0.12 }).addTo(m);
    const marker = L.marker([lat, lng], {
      draggable: false,
      keyboard: true,
      title: "Station pin",
      icon: L.divIcon({ className: "", html: `<div class="fx-pin">${PUMP_SVG}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] }),
    }).addTo(m);
    marker.on("dragend", () => {
      const p = marker.getLatLng();
      ring.current?.setLatLng(p);
      moveRef.current?.(Number(p.lat.toFixed(7)), Number(p.lng.toFixed(7)));
    });
    extra.current = L.layerGroup().addTo(m);
    map.current = m;
    pin.current = marker;
    // The map is often drawn inside a panel that is still sizing itself.
    const t = window.setTimeout(() => m.invalidateSize(), 120);
    return () => {
      window.clearTimeout(t);
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    pin.current?.setLatLng([lat, lng]);
    ring.current?.setLatLng([lat, lng]);
    if (map.current && !map.current.getBounds().contains([lat, lng])) map.current.panTo([lat, lng]);
  }, [lat, lng]);

  useEffect(() => {
    ring.current?.setRadius(fence || 150);
  }, [fence]);

  useEffect(() => {
    const marker = pin.current;
    if (!marker) return;
    if (movable) marker.dragging?.enable();
    else marker.dragging?.disable();
    const el = marker.getElement()?.querySelector(".fx-pin");
    if (el) {
      if (movable) el.setAttribute("data-moving", "");
      else el.removeAttribute("data-moving");
    }
  }, [movable]);

  const othersKey = JSON.stringify(others);
  useEffect(() => {
    const group = extra.current;
    if (!group || !map.current) return;
    group.clearLayers();
    for (const o of others) {
      L.marker([o.lat, o.lng], {
        title: o.label,
        icon: L.divIcon({ className: "", html: '<div class="fx-pin-other"></div>', iconSize: [30, 30], iconAnchor: [15, 15] }),
      }).addTo(group);
    }
    if (others.length) map.current.fitBounds(L.latLngBounds([[lat, lng], ...others.map((o) => [o.lat, o.lng] as [number, number])]).pad(0.6), { maxZoom: 18 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [othersKey]);

  return (
    <div className={`fx-map ${className}`}>
      <div ref={host} className="absolute inset-0" />
      {hint ? <span className="fx-map-hint">{hint}</span> : null}
    </div>
  );
}

function plusCodeOf(lat: number, lng: number) {
  try {
    return encodePlusCode(lat, lng, 11);
  } catch {
    return "";
  }
}

/** Pins queue: a = pin is right, b = move it by hand, c = the spot the fills agree on. */
type Choice = "a" | "b" | "c";

/** Under this the pin and the fills already agree. */
const SAME_SPOT_M = 10;

export function FixRunner({
  queue,
  total,
  canEdit,
  brands,
  onOpenStation,
  onStop,
}: {
  queue: FixQueue;
  total: number;
  canEdit: boolean;
  brands: { id: string; name: string }[];
  onOpenStation: (id: string) => void;
  onStop: (fixed: number) => void;
}) {
  const client = useQueryClient();
  const [items, setItems] = useState<FixRow[]>([]);
  const [at, setAt] = useState(0);
  const [seen] = useState(() => new Set<string>());
  const [done, setDone] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [choice, setChoice] = useState<Choice>("a");
  const [moved, setMoved] = useState<{ lat: number; lng: number } | null>(null);
  const [name, setName] = useState("");
  const [brandId, setBrandId] = useState("");
  const [copied, setCopied] = useState(false);

  // Loads the next stations still in the queue that this run hasn't shown yet (saved ones leave the queue on the server).
  const loadMore = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const fresh: FixRow[] = [];
      for (let page = 1; page <= 10 && fresh.length === 0; page++) {
        const list = await fetchFixes(queue, page);
        fresh.push(...list.rows.filter((r) => !seen.has(r.id)));
        if (list.rows.length < list.pageSize) break;
      }
      setItems((cur) => [...cur, ...fresh]);
      return fresh.length;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load the next station.");
      return 0;
    } finally {
      setLoading(false);
    }
  }, [queue, seen]);

  useEffect(() => {
    void loadMore();
  }, [loadMore]);

  const row = items[at];
  useEffect(() => {
    setChoice(queue === "pins" && row?.suggest && (row.suggest.move_m ?? 0) > SAME_SPOT_M ? "c" : "a");
    setMoved(null);
    setError("");
    setName(row?.suggested_name || row?.name || "");
    setBrandId(row?.brand_id || "");
  }, [row?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = async () => {
    if (row) seen.add(row.id);
    if (at + 1 < items.length) {
      setAt(at + 1);
      return;
    }
    const added = await loadMore();
    if (added > 0) setAt(at + 1);
    else setAt(items.length); // past the end: the "all done" card
  };

  const pair = queue === "duplicates" && row?.candidate ? keepOf(row, { ...row.candidate }) : null;

  const save = async () => {
    if (!row || !canEdit) return;
    const s = queue === "pins" ? row.suggest : null;
    // The fills are the reason when their spot is used; a person can still type their own.
    const why = reason.trim() || (s && choice === "c" ? `${s.fills} fills on ${s.days} days put the pumps here` : "");
    if (!why) {
      setError("Add a reason first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (queue === "pins") {
        const changed: Record<string, unknown> = { pinState: "confirmed" };
        if (choice === "b" && moved) Object.assign(changed, { lat: moved.lat, lng: moved.lng, plusCode: plusCodeOf(moved.lat, moved.lng) });
        if (choice === "b" && !moved) {
          setError("Drag the pin to the right spot first.");
          setBusy(false);
          return;
        }
        if (choice === "c" && s) Object.assign(changed, { lat: s.lat, lng: s.lng, plusCode: plusCodeOf(s.lat, s.lng) });
        await patchStation(row.id, changed, why);
      } else if (queue === "names") {
        if (!name.trim()) throw new Error("Type the station name.");
        await patchStation(row.id, { name: name.trim() }, why);
      } else if (queue === "brand") {
        if (!brandId) throw new Error("Pick a brand.");
        await patchStation(row.id, { brandId }, why);
      } else if (queue === "parish") {
        if (!row.map_parish) throw new Error("The map has no parish for this pin.");
        await patchStation(row.id, { parish: row.map_parish }, why);
      } else if (queue === "duplicates") {
        if (!row.candidate || !pair) throw new Error("The other station is missing.");
        if (choice === "a") await mergeInto(pair.keep, pair.drop, why);
        else await notDuplicate(row.id, row.candidate.id, why);
        seen.add(row.candidate.id);
      }
      setDone((n) => n + 1);
      void client.invalidateQueries({ queryKey: ["station-register"] });
      void client.invalidateQueries({ queryKey: ["fuel-fixes"] });
      await next();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const position = Math.min(at + 1, Math.max(total, at + 1));
  const progress = total ? Math.min(1, done / total) : 0;
  const title = QUEUE_TITLE[queue];
  const suggest = queue === "pins" ? row?.suggest ?? null : null;
  const useFills = Boolean(suggest && choice === "c");
  const lat = (useFills ? suggest?.lat : moved?.lat) ?? row?.lat ?? 18.0;
  const lng = (useFills ? suggest?.lng : moved?.lng) ?? row?.lng ?? -76.8;
  const code = useMemo(() => plusCodeOf(lat, lng), [lat, lng]);
  const others = useFills && row ? [{ lat: Number(row.lat), lng: Number(row.lng), label: "Pin now" }] : queue === "duplicates" && row?.candidate?.lat != null && row.candidate.lng != null ? [{ lat: Number(row.candidate.lat), lng: Number(row.candidate.lng), label: row.candidate.name }] : [];

  const mainLabel =
    queue === "duplicates" ? (choice === "a" ? "Merge and next" : "Save and next") : "Save and next";

  return (
    <div className="space-y-5">
      <section className="fd-board" aria-label="Fix runner">
        <div className="fd-board-grid" aria-hidden />
        <div className="fx-strip relative z-10">
          <button type="button" className="fd-board-btn md:hidden" aria-label="Stop" onClick={() => onStop(done)}>
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <nav className="fd-crumbs max-md:hidden" aria-label="Breadcrumb">
              <span>Fuel</span>
              <ChevronRight size={14} aria-hidden />
              <span>Data fixes</span>
              <ChevronRight size={14} aria-hidden />
              <span aria-current="page">{title}</span>
            </nav>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
              {title}
              <span className="md:hidden fd-board-muted font-semibold text-lg"> · {position} of {Math.max(total, position)}</span>
            </h1>
          </div>
          <div className="flex-1 min-w-[160px] max-md:basis-full max-md:order-last">
            <div className="mb-2 flex justify-between text-sm max-md:hidden">
              <span className="fd-board-muted">Queue progress</span>
              <span className="font-semibold tabular-nums">
                {done} of {total} done
              </span>
            </div>
            <div className="fx-progress" role="progressbar" aria-label="Queue progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
              <div style={{ width: `${Math.max(progress * 100, done ? 2 : 1)}%` }} />
            </div>
          </div>
          <button type="button" className="fd-board-btn max-md:hidden" onClick={() => onStop(done)}>
            <Square size={16} /> Stop
          </button>
        </div>
      </section>

      {loadError && !row ? (
        <StateCard tone="danger" icon={<ArrowRight size={28} />} title="Couldn't load the next station" text="Nothing was changed. Check your connection and try again.">
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => void loadMore()}>
            Try again
          </button>
        </StateCard>
      ) : !row && loading ? (
        <div className="fx-runner" aria-busy aria-label="Loading">
          <div className="fd-card fx-map-card"><div className="fx-map animate-pulse" /></div>
          <div className="fd-card fx-panel h-[420px] animate-pulse" />
        </div>
      ) : !row ? (
        <StateCard tone="success" icon={<BadgeCheck size={28} />} title="Queue done" text={done ? `You fixed ${done} ${done === 1 ? "station" : "stations"} in this run.` : "Nothing left in this queue."}>
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => onStop(done)}>
            Back to data fixes
          </button>
        </StateCard>
      ) : (
        <div className="fx-runner">
          <div className="fd-card fx-map-card">
            <PinMap
              lat={lat}
              lng={lng}
              movable={queue === "pins" && choice === "b" && canEdit}
              onMove={(la, ln) => setMoved({ lat: la, lng: ln })}
              others={others}
              hint={useFills ? "Red dot: the pin now" : queue === "pins" && choice === "b" ? "Drag pin to adjust location" : undefined}
            />
          </div>

          <form
            className="fd-card fx-panel"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <button type="button" className="text-left" onClick={() => onOpenStation(row.id)}>
              <h2 className="text-2xl md:text-[28px] font-bold leading-tight hover:underline">{row.name}</h2>
            </button>
            <p className="mt-1" style={{ color: "var(--fd-control)" }}>
              {[row.brand_name || "No brand", row.address, row.parish_name].filter(Boolean).join(" · ")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className={`fd-pill ${row.status === "verified" ? "fd-pill-verified" : "fd-pill-pending"}`}>
                {row.status === "verified" ? <BadgeCheck size={16} aria-hidden /> : null}
                {row.status === "verified" ? "Verified" : row.status === "pending" ? "Pending" : row.status}
              </span>
              <span className="fd-pill fd-pill-plain">
                {row.fill_count} {row.fill_count === 1 ? "fill" : "fills"}
              </span>
            </div>
            <hr className="my-5" style={{ borderColor: "var(--fd-border)" }} />

            {queue === "pins" ? (
              <div className="space-y-4">
                <p className="fd-label">Pin assessment</p>
                {suggest ? (
                  <p className="fd-note" data-tone={(suggest.move_m ?? 0) > SAME_SPOT_M ? "warning" : "success"}>
                    {suggest.fills} fills agree on a spot {(suggest.move_m ?? 0) > SAME_SPOT_M ? `${suggest.move_m} m from the pin.` : "at the pin."}
                  </p>
                ) : null}
                <div className="fx-seg" data-three={suggest && (suggest.move_m ?? 0) > SAME_SPOT_M ? "" : undefined} role="group" aria-label="Pin assessment">
                  {suggest && (suggest.move_m ?? 0) > SAME_SPOT_M ? (
                    <button type="button" aria-pressed={choice === "c"} onClick={() => { setChoice("c"); setMoved(null); }}>
                      Use fills' spot
                    </button>
                  ) : null}
                  <button type="button" aria-pressed={choice === "a"} onClick={() => { setChoice("a"); setMoved(null); }}>
                    Pin is right
                  </button>
                  <button type="button" aria-pressed={choice === "b"} onClick={() => setChoice("b")} disabled={!canEdit}>
                    Move pin
                  </button>
                </div>
                <div className="fx-field">
                  <span className="flex-1 fd-muted">Plus code {code || "—"}</span>
                  <button
                    type="button"
                    className="fd-icon-btn !min-h-[36px] !min-w-[36px]"
                    aria-label="Copy plus code"
                    onClick={() => {
                      void navigator.clipboard?.writeText(code).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                  >
                    <Copy size={16} />
                  </button>
                </div>
                {copied ? <p className="text-sm fd-muted" role="status">Copied</p> : null}
                {choice === "b" ? <p className="text-sm fd-muted">{moved ? "New spot set. Save to move the pin." : "Drag the pin on the map to the pumps."}</p> : null}
              </div>
            ) : null}

            {queue === "names" ? (
              <label className="block space-y-2">
                <span className="fd-label">Station name</span>
                <input className="w-full" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
                <span className="block text-sm fd-muted">Now: {row.name}. Use the brand and the place, like “Total Old Harbour”.</span>
              </label>
            ) : null}

            {queue === "brand" ? (
              <label className="block space-y-2">
                <span className="fd-label">Brand</span>
                <select className="w-full" value={brandId} onChange={(e) => setBrandId(e.target.value)} disabled={!canEdit}>
                  <option value="">Pick a brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <span className="block text-sm fd-muted">Choose Independent when the station truly has no brand.</span>
              </label>
            ) : null}

            {queue === "parish" ? (
              <div className="space-y-2">
                <p className="fd-label">Parish</p>
                <p>
                  Typed: <strong>{row.parish_text || "—"}</strong>
                </p>
                <p>
                  The map says: <strong>{row.map_parish || row.parish_name || "—"}</strong>
                </p>
                <p className="text-sm fd-muted">Save uses the map parish.</p>
              </div>
            ) : null}

            {queue === "duplicates" && row.candidate && pair ? (
              <div className="space-y-4">
                <div className="fx-seg" role="group" aria-label="Duplicate decision">
                  <button type="button" aria-pressed={choice === "a"} onClick={() => setChoice("a")}>
                    Merge
                  </button>
                  <button type="button" aria-pressed={choice === "b"} onClick={() => setChoice("b")}>
                    Not a duplicate
                  </button>
                </div>
                <div className="fx-pair">
                  {[{ ...row, distance_m: null as number | null }, row.candidate].map((s) => (
                    <div key={s.id} data-keep={choice === "a" && pair.keep === s.id ? "" : undefined}>
                      <p className="font-semibold">{s.name}</p>
                      <p className="text-sm fd-muted">{s.address || "No address"}</p>
                      <p className="mt-1 text-sm">
                        {s.status === "verified" ? "Verified" : "Pending"} · {s.fill_count} {s.fill_count === 1 ? "fill" : "fills"}
                        {s.distance_m != null ? ` · ${Math.round(s.distance_m)} m away` : ""}
                      </p>
                      {choice === "a" ? <p className="mt-1 text-sm font-semibold" style={{ color: pair.keep === s.id ? "#0f766e" : "var(--fd-danger)" }}>{pair.keep === s.id ? "Keep" : "Merges into the other"}</p> : null}
                    </div>
                  ))}
                </div>
                <p className="text-sm fd-muted">
                  {choice === "a" ? "Prices, checks, fills and names move to the kept station." : "They stay two stations and stop showing as a duplicate."}
                </p>
              </div>
            ) : null}

            <label className="mt-5 block space-y-2">
              <span className="fd-label">Reason</span>
              <textarea className="w-full min-h-[96px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={useFills && suggest ? `${suggest.fills} fills on ${suggest.days} days put the pumps here` : "Why, in a few words"} disabled={!canEdit} />
            </label>
            {!canEdit ? <p className="mt-2 text-sm fd-muted">Your role can look but not change stations.</p> : null}
            {error ? (
              <p className="mt-3 fx-err" role="alert">
                {error}
              </p>
            ) : null}

            <div className="fx-foot">
              <button type="button" className="fd-btn fd-btn-ghost fx-side" onClick={() => setAt(Math.max(0, at - 1))} disabled={at === 0 || busy}>
                Back
              </button>
              <button type="button" className="fd-btn fd-btn-ghost fx-side" onClick={() => void next()} disabled={busy}>
                Skip
              </button>
              <span className="flex-1 max-md:hidden" />
              <button type="submit" className="fd-btn fd-btn-primary fx-main" disabled={!canEdit || busy || (!reason.trim() && !useFills)}>
                {busy ? "Saving…" : mainLabel} <ArrowRight size={18} aria-hidden />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
