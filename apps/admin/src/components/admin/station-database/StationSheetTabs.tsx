// The five tabs of the Station sheet (plan §5.2). Look: Stitch "Fuel control room" screens 8–12 (desktop) / 9–13 (phone).
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Camera, ImagePlus, Hand, Info } from "lucide-react";
import { decodePlusCode, encodePlusCode, isFullPlusCode, isValidPlusCode, recoverShortCode, stationFuelService } from "@roam/platform-ops-ui";
import "leaflet/dist/leaflet.css";
import { day } from "../jaa-list/jaaFormat";
import type { JaaPlacePrice } from "../jaa-list/jaaApi";
import { GRADES, LoadError, gradeColour, gradeLabel } from "../fuel-kit/FuelKit";
import type { StationDetail, StationListRow } from "./stationRegisterApi";
import type { StationFills } from "./stationSheetApi";

const DAY = new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" });
const SHORT = new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", day: "numeric", month: "short" });
export const dayLabel = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? "—" : DAY.format(d).replace(",", "");
};
const jmd = (n: number | null | undefined) =>
  n == null || Number.isNaN(Number(n)) ? "—" : `J$${Number(n).toLocaleString("en-JM", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Real facility types (places.facility_type) shown with plain words. `fuel_pump` is kept on save but never shown. */
export const AMENITIES: { slug: string; label: string }[] = [
  { slug: "convenience_store", label: "Shop" },
  { slug: "air_water", label: "Air pump" },
  { slug: "restroom", label: "Restrooms" },
  { slug: "atm", label: "ATM" },
  { slug: "food", label: "Food" },
  { slug: "wifi", label: "Wi-Fi" },
  { slug: "parking", label: "Parking" },
];

export function SheetDetails({
  row,
  detail,
  draft,
  brands,
  canEdit,
  onChange,
}: {
  row?: StationListRow;
  detail?: StationDetail;
  draft: Record<string, unknown>;
  brands: { id: string; name: string }[];
  canEdit: boolean;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const place = detail?.place;
  const facilities = (place?.place_facility || []).map((f) => f.facility_type);
  const picked = new Set(((draft.facilities as string[] | undefined) ?? facilities).filter((s) => s !== "fuel_pump"));
  const locked = !canEdit;
  const mapParish = row?.parish_name ?? null;
  const parishText = String(draft.parish ?? place?.parish ?? row?.parish_text ?? "");
  const matches = !mapParish || !parishText || parishText.toLowerCase().replace(/\s+parish$/, "").replace(/^st\.?\s/, "saint ") === mapParish.toLowerCase().replace(/^st\.?\s/, "saint ");
  const field = (label: string, key: string, value: string, extra?: { placeholder?: string; inputMode?: "tel" | "url"; autoComplete?: string }) => (
    <label className="st-field">
      <span className="st-label">{label}</span>
      <input
        value={value}
        disabled={locked}
        placeholder={extra?.placeholder}
        inputMode={extra?.inputMode}
        autoComplete={extra?.autoComplete ?? "off"}
        onChange={(e) => onChange({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="space-y-3">
      {field("Name", "name", String(draft.name ?? place?.name ?? row?.name ?? ""))}
      <div className="grid gap-3 md:grid-cols-2">
        <label className="st-field">
          <span className="st-label">Brand</span>
          <select value={String(draft.brandId ?? place?.brand_id ?? "")} disabled={locked} onChange={(e) => onChange({ brandId: e.target.value || null })}>
            <option value="">No brand set</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        {field("Phone", "phone", String(draft.phone ?? place?.phone ?? ""), { inputMode: "tel", placeholder: "Add a phone number" })}
      </div>
      {field("Address", "address", String(draft.address ?? (place?.address === "Street Address Required" ? "" : place?.address) ?? ""), { placeholder: "Street address" })}
      <div className="st-field">
        <span className="st-label">
          <span>Parish</span>
          {mapParish ? (
            matches ? (
              <span className="st-match">Matches the map</span>
            ) : canEdit ? (
              <button type="button" className="st-match" data-tone="off" onClick={() => onChange({ parish: mapParish })}>
                Use map parish: {mapParish}
              </button>
            ) : (
              <span className="st-match" data-tone="off">Map says {mapParish}</span>
            )
          ) : null}
        </span>
        <input aria-label="Parish" value={parishText} disabled={locked} placeholder="Parish" onChange={(e) => onChange({ parish: e.target.value })} />
      </div>
      {field("Website", "website", String(draft.website ?? place?.website ?? ""), { inputMode: "url", placeholder: "Add a website" })}
      <div className="pt-2">
        <p className="mb-2 text-[15px] font-semibold">Amenities</p>
        <div className="flex flex-wrap gap-2.5">
          {AMENITIES.map((a) => {
            const on = picked.has(a.slug);
            return (
              <button
                key={a.slug}
                type="button"
                className="st-amenity"
                aria-pressed={on}
                disabled={locked}
                onClick={() => {
                  const next = new Set(picked);
                  if (on) next.delete(a.slug);
                  else next.add(a.slug);
                  onChange({ facilities: [...next] });
                }}
              >
                {a.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function SheetLocation({
  detail,
  canEdit,
  lat,
  lng,
  geofence,
  pinState,
  plusCode,
  address,
  nearby,
  onMove,
  onPlusCode,
  onAddress,
  onGeofence,
  onPin,
  onAddAlias,
  onRemoveAlias,
  onMerge,
}: {
  detail?: StationDetail;
  canEdit: boolean;
  lat: number;
  lng: number;
  geofence: number;
  pinState: string;
  plusCode: string;
  address: string;
  nearby: { id: string; name?: string; status?: string; distance_m?: number }[];
  onMove: (lat: number, lng: number) => void;
  onPlusCode: (code: string, lat: number, lng: number, address?: string) => void;
  onAddress: (address: string) => void;
  onGeofence: (meters: number) => void;
  onPin: (state: "unchecked" | "confirmed" | "offset") => void;
  onAddAlias: () => void;
  onRemoveAlias: (id: string) => void;
  onMerge: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;

  useEffect(() => {
    if (!host.current || mapRef.current || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const map = L.map(host.current, { zoomControl: true }).setView([lat, lng], 16);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap" }).addTo(map);
    const icon = L.divIcon({
      className: "",
      html: '<span style="display:block;width:26px;height:26px;border-radius:9999px;background:#0f766e;border:5px solid #fff;box-shadow:0 0 0 2px #0f766e,0 6px 14px rgba(11,31,42,.4)"></span>',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
    const marker = L.marker([lat, lng], { icon, draggable: canEdit, keyboard: false });
    marker.on("dragend", () => {
      const p = marker.getLatLng();
      moveRef.current(Number(p.lat.toFixed(7)), Number(p.lng.toFixed(7)));
    });
    marker.addTo(map);
    const circle = L.circle([lat, lng], { radius: geofence || 150, color: "#0f766e", weight: 2, dashArray: "6 6", fillOpacity: 0.08 }).addTo(map);
    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // The map is built once per sheet; later moves update the marker below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit]);

  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    markerRef.current?.setLatLng([lat, lng]);
    circleRef.current?.setLatLng([lat, lng]);
    circleRef.current?.setRadius(geofence || 150);
    if (mapRef.current && !mapRef.current.getBounds().contains([lat, lng])) mapRef.current.panTo([lat, lng]);
  }, [lat, lng, geofence]);

  const [codeText, setCodeText] = useState(plusCode);
  const [codeError, setCodeError] = useState("");
  const [addressError, setAddressError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setCodeText(plusCode), [plusCode]);

  // Accepts "7794WR3W+X66", "WR3W+X66", "VQ85+WMP, Hayes" or "VQ85+WMP Hayes, Clarendon".
  const applyPlusCode = async (text: string, setErr: (m: string) => void, fromAddressBox: boolean) => {
    const typed = text.trim();
    if (!typed) return;
    const match = typed.match(/^([^\s,]+)[\s,]*(.*)$/);
    const codePart = (match?.[1] || "").toUpperCase();
    const town = (match?.[2] || "").replace(/^[\s,]+|[\s,]+$/g, "");
    if (!isValidPlusCode(codePart)) {
      setErr("That is not a plus code. Examples: 7794WR3W+X66 or VQ85+WMP, Hayes");
      return;
    }
    setErr("");
    setBusy(true);
    try {
      let full = codePart;
      if (!isFullPlusCode(codePart)) {
        let refLat = lat;
        let refLng = lng;
        if (town) {
          try {
            const ref = await stationFuelService.geocodeAddress(`${town}, Jamaica`);
            refLat = ref.lat;
            refLng = ref.lng;
          } catch {
            setErr(`Couldn't find "${town}". Try the full code, e.g. 7794WR3W+X66.`);
            return;
          }
        }
        const recovered = recoverShortCode(codePart, refLat, refLng);
        if (!recovered) {
          setErr("Couldn't work out the full plus code. Try the full code, e.g. 7794WR3W+X66.");
          return;
        }
        full = recovered;
      }
      const point = decodePlusCode(full);
      if (!point) {
        setErr("Couldn't read that plus code.");
        return;
      }
      const pinLat = Number(point.lat.toFixed(7));
      const pinLng = Number(point.lng.toFixed(7));
      let street: string | undefined;
      try {
        const found = await stationFuelService.reverseGeocode(pinLat, pinLng);
        const s = found.streetAddress || found.formattedAddress || "";
        if (s && !isValidPlusCode(s.split(",")[0].trim())) street = s;
      } catch {
        // The pin still moves; the address stays as typed.
      }
      // A plus code typed in the address box never stays as the street address.
      onPlusCode(full, pinLat, pinLng, street ?? (fromAddressBox ? "" : undefined));
      if (fromAddressBox && !street) setErr("Pin moved. No street address found — type it here.");
    } finally {
      setBusy(false);
    }
  };

  // The address box takes a plus code ("VQ85+WMP, Hayes") or a street address; both move the pin.
  const findAddress = async () => {
    const typed = address.trim();
    if (!typed) return;
    setAddressError("");
    const first = (typed.match(/^[^\s,]+/)?.[0] || "").toUpperCase();
    if (isValidPlusCode(first)) {
      await applyPlusCode(typed, setAddressError, true);
      return;
    }
    setBusy(true);
    try {
      const found = await stationFuelService.geocodeAddress(/jamaica/i.test(typed) ? typed : `${typed}, Jamaica`);
      const pinLat = Number(Number(found.lat).toFixed(7));
      const pinLng = Number(Number(found.lng).toFixed(7));
      if (!Number.isFinite(pinLat) || !Number.isFinite(pinLng)) throw new Error("not found");
      onPlusCode(encodePlusCode(pinLat, pinLng, 11), pinLat, pinLng);
    } catch {
      setAddressError(`Couldn't find "${typed}" on the map. Try a plus code, e.g. VQ85+WMP, Hayes.`);
    } finally {
      setBusy(false);
    }
  };

  const nudge = (dLat: number, dLng: number) => {
    if (canEdit) onMove(Number((lat + dLat).toFixed(6)), Number((lng + dLng).toFixed(6)));
  };
  const aliases = (detail?.place.place_alias || []).filter((a) => a.kind === "gps");

  return (
    <div className="space-y-4">
      <div className="st-map">
        <div
          ref={host}
          className="absolute inset-0"
          role="application"
          aria-label="Station pin. Drag it, or use the arrow keys to move it."
          tabIndex={0}
          onKeyDown={(e) => {
            const step = 0.0001;
            if (e.key === "ArrowUp") nudge(step, 0);
            if (e.key === "ArrowDown") nudge(-step, 0);
            if (e.key === "ArrowLeft") nudge(0, -step);
            if (e.key === "ArrowRight") nudge(0, step);
          }}
        />
        {canEdit ? (
          <span className="st-map-hint">
            <Hand size={16} aria-hidden /> Drag the pin to move it
          </span>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="st-card space-y-2">
          <p className="text-[15px] font-semibold">Plus code</p>
          {canEdit ? (
            <>
              <div className="st-inline">
                <input
                  aria-label="Plus code"
                  placeholder="e.g. VQ85+WMP, Hayes"
                  value={codeText}
                  disabled={busy}
                  onChange={(e) => {
                    setCodeText(e.target.value);
                    setCodeError("");
                  }}
                  onKeyDown={(e) => e.key === "Enter" && void applyPlusCode(codeText, setCodeError, false)}
                />
                <button
                  type="button"
                  className="fd-btn fd-btn-ghost !px-4"
                  disabled={busy || !codeText.trim() || codeText.trim().toUpperCase() === plusCode.toUpperCase()}
                  onClick={() => void applyPlusCode(codeText, setCodeError, false)}
                >
                  {busy ? "Finding…" : "Move pin"}
                </button>
              </div>
              {codeError ? <p className="text-sm" style={{ color: "var(--fd-danger)" }}>{codeError}</p> : null}
            </>
          ) : (
            <p className="text-[17px]">{plusCode || "—"}</p>
          )}
        </div>
        <div className="st-card space-y-2">
          <p className="text-[15px] font-semibold">Address</p>
          {canEdit ? (
            <>
              <div className="st-inline">
                <input
                  aria-label="Street address"
                  placeholder="Street address or plus code"
                  value={address}
                  disabled={busy}
                  onChange={(e) => {
                    onAddress(e.target.value);
                    setAddressError("");
                  }}
                  onKeyDown={(e) => e.key === "Enter" && void findAddress()}
                />
                <button type="button" className="fd-btn fd-btn-ghost !px-4" disabled={busy || !address.trim()} onClick={() => void findAddress()}>
                  {busy ? "Finding…" : "Find"}
                </button>
              </div>
              {addressError ? <p className="text-sm" style={{ color: "var(--fd-danger)" }}>{addressError}</p> : null}
            </>
          ) : (
            <p className="text-[17px]">{address || "—"}</p>
          )}
        </div>
      </div>

      <div className="st-card flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] font-semibold">Pin</p>
        <div className="st-seg" role="group" aria-label="Pin">
          {(
            [
              ["unchecked", "Not checked"],
              ["confirmed", "Checked"],
              ["offset", "Moved"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" data-v={v} aria-pressed={pinState === v} disabled={!canEdit} onClick={() => onPin(v)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="st-card space-y-2">
        <div className="flex items-center justify-between">
          <label htmlFor="st-fence" className="text-[15px] font-semibold">
            Fence
          </label>
          <span className="fd-num text-lg font-semibold" style={{ color: "var(--fd-primary)" }}>
            {(geofence || 150).toLocaleString("en-JM")} m
          </span>
        </div>
        <input id="st-fence" className="st-range w-full" type="range" min={10} max={2000} step={10} value={geofence || 150} disabled={!canEdit} onChange={(e) => onGeofence(Number(e.target.value))} />
        <div className="flex justify-between text-sm fd-muted">
          <span>10 m</span>
          <span>2,000 m</span>
        </div>
      </div>

      <div className="st-card">
        <h3 className="mb-1">GPS aliases</h3>
        {aliases.length ? (
          aliases.map((a) => (
            <div key={a.id} className="st-line">
              <div className="flex-1 min-w-0">
                <p className="text-[17px] tabular-nums">{a.lat != null && a.lng != null ? `${Number(a.lat).toFixed(4)}, ${Number(a.lng).toFixed(4)}` : a.raw_value}</p>
                {a.raw_value && a.lat != null ? <p className="text-sm fd-muted">{a.raw_value}</p> : null}
              </div>
              {canEdit ? (
                <button type="button" className="fd-btn fd-btn-ghost !px-4" onClick={() => onRemoveAlias(a.id)}>
                  Remove
                </button>
              ) : null}
            </div>
          ))
        ) : (
          <p className="py-2 fd-muted">No GPS aliases.</p>
        )}
        {canEdit ? (
          <button type="button" className="fd-btn fd-btn-ghost mt-3" onClick={onAddAlias}>
            + Add alias
          </button>
        ) : null}
      </div>

      <div className="st-card">
        <h3 className="mb-1">Nearby stations</h3>
        {nearby.length ? (
          nearby.map((n) => (
            <div key={n.id} className="st-line">
              <div className="flex-1 min-w-0">
                <p className="text-[17px]">{n.name || "Unnamed station"}</p>
                <p className="text-sm fd-muted">
                  {n.status ? `${n.status[0].toUpperCase()}${n.status.slice(1)} · ` : ""}
                  {n.distance_m != null ? (n.distance_m >= 1000 ? `${(n.distance_m / 1000).toFixed(1)} km` : `${Math.round(n.distance_m)} m`) : ""}
                </p>
              </div>
              {canEdit ? (
                <button type="button" className="fd-btn fd-btn-ghost !px-4" onClick={() => onMerge(n.id)}>
                  Merge into this
                </button>
              ) : null}
            </div>
          ))
        ) : (
          <p className="py-2 fd-muted">No other station inside this fence.</p>
        )}
      </div>
    </div>
  );
}

const CONF: Record<string, string> = { high: "High confidence", medium: "Medium", low: "Low" };

/** The JAA price beside ours, small: ours stays the big number unless JAA is filling a gap (docs/plans/dominion-jaa.md §5.6). */
function JaaLine({ text, chip, tone }: { text: string; chip?: string; tone?: string }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-sm fd-muted" style={{ borderColor: "var(--fd-border)", flexBasis: "100%" }}>
      <span>{text}</span>
      {chip ? (
        <span className="st-chip" data-tone={tone}>
          {chip}
        </span>
      ) : null}
    </div>
  );
}

export function SheetPrices({ detail, jaa = [], jaaFailed }: { detail?: StationDetail; jaa?: JaaPlacePrice[]; jaaFailed?: boolean }) {
  const byGrade = new Map((detail?.prices || []).map((p) => [p.grade, p]));
  const wholesale = detail?.wholesaleE10;
  const validUntil = (detail?.prices || [])
    .map((p) => (p as { valid_until?: string | null }).valid_until)
    .filter(Boolean)
    .sort()
    .pop();
  return (
    <div className="space-y-3">
      {Object.keys(GRADES).map((g) => {
        const p = byGrade.get(g);
        const j = jaa.find((x) => x.grade === g);
        if (j?.state === "filling") {
          return (
            <div key={g} className="st-price !flex-wrap" data-jaa="filling" style={{ borderLeftColor: gradeColour(g) }}>
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="text-lg font-semibold">{gradeLabel(g)}</p>
                <div className="flex flex-wrap gap-1.5">
                  <span className="st-chip">JAA · {day(j.price_date)}</span>
                  <span className="st-chip" data-tone="live">
                    Filling the gap
                  </span>
                </div>
              </div>
              <p className="fd-num text-[26px] font-bold tabular-nums">{jmd(j.price)}</p>
              {p ? <JaaLine text={`Our last price ${jmd(p.price_per_litre)}`} chip="Outdated" tone="warn" /> : <JaaLine text="No price of our own yet" />}
            </div>
          );
        }
        const line = j ? <JaaLine text={`JAA ${jmd(j.price)} · ${day(j.price_date)}`} chip={j.state === "old" ? "Old" : j.state === "check" ? "Check" : undefined} tone={j.state === "check" ? "warn" : undefined} /> : null;
        if (!p) {
          return (
            <div key={g} className="st-price !flex-wrap" style={{ borderLeftColor: "#64748b" }}>
              <p className="flex-1 text-lg font-semibold">{gradeLabel(g)}</p>
              <p className="fd-muted">No price yet</p>
              {line}
            </div>
          );
        }
        const gap = g === "e10_87" && wholesale != null ? Number(p.price_per_litre) - Number(wholesale) : null;
        const conf = String(p.confidence || "").toLowerCase();
        const reports = p.report_count ?? 0;
        return (
          <div key={g} className="st-price !flex-wrap" style={{ borderLeftColor: p.outdated ? "#c2410c" : gradeColour(g) }}>
            <div className="flex-1 min-w-0 space-y-1.5">
              <p className="text-lg font-semibold">{gradeLabel(g)}</p>
              <div className="flex flex-wrap gap-1.5">
                <span className="st-chip" data-tone={p.outdated ? "out" : "live"}>
                  {p.outdated ? "Outdated" : "Live"}
                </span>
                {conf ? (
                  <span className="st-chip" data-tone={conf === "high" ? "high" : undefined}>
                    {CONF[conf] ?? conf}
                  </span>
                ) : null}
                <span className="st-chip">{reports === 1 ? "1 report" : `${reports} reports`}</span>
              </div>
            </div>
            <div className="text-right">
              <p className="fd-num text-[26px] font-bold tabular-nums">{jmd(p.price_per_litre)}</p>
              {gap != null ? (
                <p className="text-sm fd-muted">
                  {gap >= 0 ? "+" : "−"}
                  {jmd(Math.abs(gap))} {gap >= 0 ? "over" : "under"} benchmark
                </p>
              ) : null}
            </div>
            {line}
          </div>
        );
      })}
      {jaaFailed ? <p className="text-sm fd-muted">Couldn't load JAA's prices.</p> : null}
      {validUntil ? <p className="pt-1 fd-muted">Valid until {dayLabel(validUntil)}</p> : null}
    </div>
  );
}

const WHY_WORDS: Record<string, string> = {
  pending_station: "At a pending station",
  outside_fence: "Outside the fence",
  no_station: "No station near",
  gps_unclear: "GPS unclear",
  plug_pin: "Plug user pin",
};

export function SheetFills({
  fills,
  error,
  loading,
  onRetry,
  stationName,
  onOpenCheck,
}: {
  fills?: StationFills;
  error: boolean;
  loading: boolean;
  onRetry: () => void;
  stationName: string;
  onOpenCheck: (id: string) => void;
}) {
  if (loading && !fills) {
    return (
      <div className="space-y-3" aria-busy aria-label="Loading fills">
        <div className="grid grid-cols-2 gap-3">
          <div className="st-stat h-[120px] animate-pulse" />
          <div className="st-stat h-[120px] animate-pulse" />
        </div>
        <div className="st-stat h-[280px] animate-pulse" />
      </div>
    );
  }
  if (error && !fills) return <LoadError what="fills" onRetry={onRetry} busy={loading} />;
  if (!fills) return null;
  const weeks = fills.weeks.slice(-8);
  const top = Math.max(1, ...weeks.map((w) => w.fills));
  const check = fills.open_check;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="st-stat">
          <p className="fd-num text-[40px] font-extrabold leading-none tabular-nums">{fills.total}</p>
          <p className="mt-3 text-[15px] font-medium">Fills matched</p>
        </div>
        <div className="st-stat">
          <p className="fd-num text-[26px] font-bold leading-tight">{fills.last_fill_at ? dayLabel(fills.last_fill_at) : "None yet"}</p>
          <p className="mt-3 text-[15px] font-medium">Last fill</p>
        </div>
      </div>
      <div className="st-stat">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-semibold">Fills per week</h3>
          <span className="text-sm fd-muted">Last {weeks.length || 8} weeks</span>
        </div>
        {weeks.length ? (
          <div className="st-bars" role="img" aria-label={weeks.map((w) => `${SHORT.format(new Date(`${w.week}T12:00:00Z`))}: ${w.fills}`).join(", ")}>
            {weeks.map((w) => (
              <div key={w.week} className="st-bar">
                <span className="st-bar-n">{w.fills}</span>
                <span className="st-bar-fill" style={{ height: `${Math.max(2, (w.fills / top) * 70)}%`, opacity: w.fills ? 1 : 0.25 }} />
                <span className="st-bar-wk">{SHORT.format(new Date(`${w.week}T12:00:00Z`))}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 fd-muted">No fills in the last 8 weeks.</p>
        )}
      </div>
      {check ? (
        <div className="st-stat">
          <h3 className="mb-3 text-xl font-semibold">Open station check</h3>
          <div className="flex items-center gap-3 rounded-2xl p-4" style={{ background: "var(--fd-raised)", border: "1px solid var(--fd-border)" }}>
            <span className="h-3 w-3 flex-none rounded-full" style={{ background: "#c2410c" }} aria-hidden />
            <div className="flex-1 min-w-0">
              <p className="text-[17px] font-medium">Near {stationName}</p>
              <p className="text-sm fd-muted">
                {check.waiting === 1 ? "1 waiting" : `${check.waiting} waiting`} · {WHY_WORDS[check.why] ?? check.why}
              </p>
            </div>
            <button type="button" className="fd-btn fd-btn-ghost" onClick={() => onOpenCheck(check.id)}>
              Open check
            </button>
          </div>
        </div>
      ) : null}
      <p className="flex items-center gap-2 pt-2 text-sm fd-muted">
        <Info size={16} aria-hidden /> Counts only.
      </p>
    </div>
  );
}

/** Words for one change log row (fleet.master_change_log). */
function changeWords(action: string, reason: string | null): { title: string; tone?: "verified" | "added" } {
  const a = action.toLowerCase();
  if (a === "insert") return { title: "Added", tone: "added" };
  if (a === "delete") return { title: "Removed" };
  const r = (reason || "").toLowerCase();
  if (r.startsWith("verif") || r.includes("verified")) return { title: "Verified", tone: "verified" };
  if (r.includes("merge")) return { title: "Merged" };
  return { title: "Changed" };
}

export function SheetHistory({ detail }: { detail?: StationDetail }) {
  const history = detail?.history || [];
  const evidence = detail?.evidence || [];
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-3 text-xl font-semibold">Changes</h3>
        <div className="st-card">
          {history.length ? (
            <ol className="st-timeline">
              {history.map((h, i) => {
                const w = changeWords(h.action, h.reason);
                return (
                  <li key={`${h.created_at}-${i}`}>
                    <span className="st-tl-dot" data-tone={w.tone} aria-hidden />
                    <p className="text-[17px] font-semibold">{w.title}</p>
                    <p className="fd-muted">
                      {h.actor ? `${h.actor} · ` : ""}
                      {dayLabel(h.created_at)}
                    </p>
                    {h.reason ? <p className="mt-1 fd-muted">{h.reason}</p> : null}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="fd-muted">No changes recorded yet.</p>
          )}
        </div>
      </section>
      <section>
        <h3 className="mb-3 text-xl font-semibold">Evidence</h3>
        <div className="st-card">
          {evidence.length ? (
            evidence.map((e) => (
              <div key={e.id} className="st-line">
                <span className="st-ev-icon" aria-hidden>
                  {e.origin_app === "roam_plug" || e.origin_app === "plug" ? <ImagePlus size={20} /> : <Camera size={20} />}
                </span>
                <p className="flex-1 min-w-0 text-[17px]">{e.note || (e.origin_app === "roam_plug" || e.origin_app === "plug" ? "Station photo from Roam Plug" : "Evidence")}</p>
                <span className="text-sm fd-muted whitespace-nowrap">{dayLabel(e.created_at)}</span>
              </div>
            ))
          ) : (
            <p className="fd-muted">No evidence yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
