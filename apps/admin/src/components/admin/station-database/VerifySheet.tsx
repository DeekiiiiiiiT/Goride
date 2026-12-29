// Verify a station (plan §5.3). Look: Stitch "Verify a station" (desktop) / "verify_a_station_full_screen_ticket" (phone).
// The server is the gate (places.verify_station); this sheet shows the same checklist so the owner sees what is left first.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Clock, Info, X } from "lucide-react";
import { LoadError } from "../fuel-kit/FuelKit";
import { nearbyStations, patchStation } from "./stationRegisterApi";
import { useStationDetail } from "./useStationList";
import { useQueryClient } from "@tanstack/react-query";
import "./stationSheet.css";

type FixField = "name" | "brand" | "pin" | "duplicate";
type Item = { key: string; label: string; value: string; ok: boolean; fix?: FixField };

/** Same box as the server's pinInsideJamaica. */
const insideJamaica = (lat: number, lng: number) => lat >= 17.6 && lat <= 18.6 && lng >= -78.5 && lng <= -76.1;
const DUPLICATE_M = 60;
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

export function VerifySheet({
  id,
  onClose,
  onVerified,
  onFix,
}: {
  id: string;
  onClose: () => void;
  onVerified: (message: string) => void;
  onFix?: (field: "name" | "brand" | "pin" | "duplicate") => void;
}) {
  const detail = useStationDetail(id);
  const client = useQueryClient();
  const place = detail.data?.place;
  const [nearby, setNearby] = useState<{ id: string; name?: string; distance_m?: number }[] | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [serverMissing, setServerMissing] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => {
    if (place?.lat == null || place?.lng == null) return;
    let stop = false;
    nearbyStations(Number(place.lat), Number(place.lng), id)
      .then((r) => !stop && setNearby(r.duplicates || []))
      .catch(() => !stop && setNearby([]));
    return () => {
      stop = true;
    };
  }, [place?.lat, place?.lng, id]);

  const items: Item[] = useMemo(() => {
    if (!place) return [];
    const lat = Number(place.lat);
    const lng = Number(place.lng);
    const hasPin = place.lat != null && place.lng != null && Number.isFinite(lat) && Number.isFinite(lng);
    const nearest = (nearby || []).slice().sort((a, b) => Number(a.distance_m ?? 1e9) - Number(b.distance_m ?? 1e9))[0];
    const dup = (nearby || []).filter((n) => Number(n.distance_m ?? 1e9) <= DUPLICATE_M);
    const brandName = place.brand?.name ?? null;
    return [
      { key: "name", label: "Name", value: place.name?.trim() || "No name", ok: Boolean(place.name?.trim()), fix: "name" },
      { key: "brand", label: "Brand", value: brandName || "No brand set", ok: Boolean(place.brand_id), fix: "brand" },
      { key: "inside", label: "Pin inside the country", value: hasPin ? (insideJamaica(lat, lng) ? "" : "Outside Jamaica") : "No pin", ok: hasPin && insideJamaica(lat, lng), fix: "pin" },
      // S2 rule: only a confirmed pin counts as checked; "Moved" still needs a look.
      { key: "pin", label: "Pin checked", value: place.pin_state === "confirmed" ? "Checked" : place.pin_state === "offset" ? "Moved, not checked yet" : "Not checked yet", ok: place.pin_state === "confirmed", fix: "pin" },
      {
        key: "dup",
        label: "No duplicate nearby",
        value: nearby == null ? "Checking…" : dup.length ? `${dup[0].name || "A station"} ${km(Number(dup[0].distance_m))} away` : nearest?.distance_m != null ? `Nearest ${km(Number(nearest.distance_m))}` : "None nearby",
        ok: nearby != null && !dup.length,
        fix: "duplicate",
      },
    ];
  }, [place, nearby]);

  const left = items.filter((i) => !i.ok).length;
  const allOk = items.length > 0 && left === 0;
  const step = allOk ? 2 : 1;
  const sub = [place?.brand?.name, [place?.address && place.address !== "Street Address Required" ? place.address : null, place?.parish].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(" · ");

  const verify = async () => {
    if (!allOk || !reason.trim() || busy) return;
    setBusy(true);
    setError("");
    setServerMissing([]);
    try {
      const result = (await patchStation(id, { verify: true }, reason.trim())) as { ok?: boolean; missing?: string[] };
      if (result && result.ok === false) {
        setServerMissing(result.missing?.length ? result.missing : ["Could not verify"]);
        return;
      }
      await client.invalidateQueries({ queryKey: ["station-register"] });
      onVerified(`${place?.name || "Station"} verified.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't verify. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 204 }} onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small fd-sheet-wide fd-sheet-full" style={{ zIndex: 205 }} role="dialog" aria-modal="true" aria-labelledby="st-verify-title">
        <header className="fd-sheet-head">
          <button type="button" className="fd-icon-btn fd-icon-btn-lg md:hidden" aria-label="Back" onClick={onClose}>
            <ArrowLeft size={22} />
          </button>
          <div className="flex-1 min-w-0 max-md:text-center">
            <h2 id="st-verify-title" className="fd-heading text-2xl font-extrabold max-md:hidden">
              Verify {place?.name || "station"}
            </h2>
            <h2 className="fd-heading text-2xl font-bold md:hidden" aria-hidden>
              Verify station
            </h2>
            {sub ? <p className="fd-muted max-md:hidden">{sub}</p> : null}
          </div>
          <button type="button" className="fd-icon-btn max-md:hidden" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
          <span className="w-12 md:hidden" aria-hidden />
        </header>
        <div className="fd-sheet-body space-y-4">
          <ol className="fd-steps" aria-label="Steps">
            {["Check", "Reason", "Done"].map((label, i) => (
              <li key={label} data-state={i + 1 === step ? "now" : i + 1 < step ? "done" : undefined} aria-current={i + 1 === step ? "step" : undefined}>
                <span className="fd-step-n">{i + 1 < step ? <Check size={14} /> : i + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          {detail.isError && !place ? (
            <LoadError what="this station" onRetry={() => void detail.refetch()} busy={detail.isFetching} />
          ) : !place ? (
            <div className="fd-card h-[320px] animate-pulse rounded-[22px]" aria-busy aria-label="Loading station" style={{ background: "var(--fd-raised)" }} />
          ) : (
            <>
              <div className="st-card md:hidden">
                <p className="fd-heading text-2xl font-extrabold">{place.name}</p>
                {sub ? <p className="fd-muted">{sub}</p> : null}
              </div>
              <ul className="st-card fd-checklist" aria-label="Verify checklist">
                {items.map((item) => (
                  <li key={item.key}>
                    <span className="fd-tick" data-ok={item.ok || undefined} aria-hidden style={item.ok ? undefined : { background: "#be123c", color: "#fff" }}>
                      {item.ok ? <Check size={20} /> : <X size={20} />}
                    </span>
                    <div className="flex-1 min-w-0">
                      {item.value ? (
                        <>
                          <p className="fd-muted text-[15px]">{item.label}</p>
                          <p className="text-[17px] font-semibold">{item.value}</p>
                        </>
                      ) : (
                        <p className="text-[17px] font-semibold">{item.label}</p>
                      )}
                      <span className="sr-only">{item.ok ? "Done" : "Not done"}</span>
                    </div>
                    {!item.ok && onFix && item.fix && nearby != null ? (
                      <button
                        type="button"
                        className="fd-btn fd-btn-ghost !px-5"
                        onClick={() => {
                          onFix(item.fix as FixField);
                          onClose();
                        }}
                      >
                        Fix
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
              {left ? (
                <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--fd-warning)" }}>
                  <Clock size={18} aria-hidden /> {left === 1 ? "1 item left" : `${left} items left`}
                </p>
              ) : null}

              {allOk ? (
                <label className="st-field block">
                  <span className="st-label">Reason</span>
                  <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this station right?" rows={3} />
                </label>
              ) : null}

              <div className="fd-note" data-tone="info">
                <Info size={20} aria-hidden className="flex-none" />
                <span>On verify, this station's held fills and price reports are released.</span>
              </div>

              {serverMissing.length ? (
                <div className="fd-note" data-tone="danger" role="alert">
                  <span>
                    Not verified. Still missing: {serverMissing.join(", ")}.
                  </span>
                </div>
              ) : null}
              {error ? (
                <div className="fd-note" data-tone="danger" role="alert">
                  <span>{error}</span>
                </div>
              ) : null}
            </>
          )}
        </div>
        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary max-md:hidden" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" disabled={!allOk || !reason.trim() || busy} onClick={() => void verify()}>
            {busy ? "Verifying…" : "Verify"}
          </button>
        </footer>
      </section>
    </>
  );
}
