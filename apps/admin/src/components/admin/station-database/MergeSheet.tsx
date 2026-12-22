// Merge two stations (plan §5.4). Look: Stitch "Merge stations" (desktop modal) / "merge_stations_full_screen" (phone).
// POST /admin/register/:keep/merge { keep, drop, reason } → places.merge_place moves everything to the kept station.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowRight, CircleCheck, Search, X } from "lucide-react";
import { LoadError } from "../fuel-kit/FuelKit";
import { getStation, listStations, nearbyStations, type StationDetail } from "./stationRegisterApi";
import { getStationFills, mergeStations } from "./stationSheetApi";
import { useStationDetail } from "./useStationList";
import "./stationSheet.css";

const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
const placeLine = (d?: StationDetail) =>
  [d?.place.brand?.name, d?.place.address && d.place.address !== "Street Address Required" ? d.place.address : null, d?.place.parish].filter(Boolean).join(" · ");

function StationCard({ detail, keep, onChange }: { detail?: StationDetail; keep?: boolean; onChange?: () => void }) {
  return (
    <div className="mg-card" data-keep={keep || undefined}>
      <span className="fd-pill" style={keep ? { background: "#dc2626", color: "#fff" } : { background: "#e2e8f0", color: "#334155" }}>
        {keep ? "Keep this one" : "Becomes a duplicate"}
      </span>
      <p className="fd-heading mt-3 text-xl font-bold">{detail?.place.name ?? "…"}</p>
      <p className="fd-muted">{placeLine(detail) || "—"}</p>
      {onChange ? (
        <button type="button" className="fd-btn fd-btn-ghost mt-3" onClick={onChange}>
          Choose another
        </button>
      ) : null}
    </div>
  );
}

export function MergeSheet({
  dropId,
  keepId,
  onClose,
  onMerged,
}: {
  dropId: string;
  keepId?: string;
  onClose: () => void;
  onMerged: (message: string) => void;
}) {
  const client = useQueryClient();
  const drop = useStationDetail(dropId);
  const [keep, setKeep] = useState<string | undefined>(keepId);
  const [picking, setPicking] = useState(!keepId);
  const [q, setQ] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keepDetail = useQuery({ queryKey: ["station-register", "detail", keep], queryFn: () => getStation(keep as string), enabled: Boolean(keep) });
  const fills = useQuery({ queryKey: ["station-register", "fills", dropId], queryFn: () => getStationFills(dropId), retry: false });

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

  const lat = drop.data?.place.lat;
  const lng = drop.data?.place.lng;
  const nearby = useQuery({
    queryKey: ["station-register", "nearby", dropId, lat, lng],
    queryFn: () => nearbyStations(Number(lat), Number(lng), dropId),
    enabled: lat != null && lng != null,
  });
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const search = useQuery({
    queryKey: ["station-register", "merge-search", debounced],
    queryFn: () => listStations({ q: debounced, status: "", pcode: "", brand: "", pin: "", source: "", issue: "", sort: "name", dir: "asc", page: 1 }),
    enabled: debounced.length >= 2,
  });

  const choices = useMemo(() => {
    if (debounced.length >= 2) {
      return (search.data?.rows || [])
        .filter((r) => r.id !== dropId && r.status !== "duplicate")
        .slice(0, 8)
        .map((r) => ({ id: r.id, name: r.name, line: [r.brand_name, r.parish_name].filter(Boolean).join(" · ") }));
    }
    return (nearby.data?.duplicates || []).map((n) => ({ id: n.id, name: n.name || "Unnamed station", line: n.distance_m != null ? `${km(Number(n.distance_m))} away` : "" }));
  }, [debounced, search.data, nearby.data, dropId]);

  const d = drop.data;
  const aliases = (d?.place.place_alias || []).filter((a) => a.kind === "gps").length;
  const amenities = (d?.place.place_facility || []).filter((f) => f.facility_type !== "fuel_pump").length;
  const reports = (d?.prices || []).reduce((s, p) => s + Number(p.report_count || 0), 0);
  const fillCount = fills.data?.total;
  const checks = fills.data ? (fills.data.open_check ? 1 : 0) : undefined;
  const plural = (n: number | undefined, one: string, many: string) => (n == null ? many : n === 1 ? `1 ${one}` : `${n} ${many}`);
  const moves = [
    plural(aliases, "GPS alias", "GPS aliases"),
    plural(amenities, "amenity", "amenities"),
    plural(fillCount, "fill", "fills"),
    plural(reports, "price report", "price reports"),
    plural(checks, "open check", "open checks"),
  ];

  const merge = async () => {
    if (!keep || !reason.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await mergeStations(keep, dropId, reason.trim());
      await client.invalidateQueries({ queryKey: ["station-register"] });
      onMerged(`${d?.place.name || "Station"} merged into ${keepDetail.data?.place.name || "the kept station"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't merge. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 204 }} onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small fd-sheet-wide fd-sheet-full" style={{ zIndex: 205 }} role="dialog" aria-modal="true" aria-labelledby="st-merge-title">
        <header className="fd-sheet-head">
          <button type="button" className="fd-icon-btn fd-icon-btn-lg md:hidden" aria-label="Back" onClick={onClose}>
            <ArrowLeft size={22} />
          </button>
          <h2 id="st-merge-title" className="fd-heading flex-1 text-2xl font-extrabold max-md:text-center max-md:font-bold">
            Merge stations
          </h2>
          <button type="button" className="fd-icon-btn max-md:hidden" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
          <span className="w-12 md:hidden" aria-hidden />
        </header>
        <div className="fd-sheet-body space-y-4">
          {drop.isError && !d ? (
            <LoadError what="this station" onRetry={() => void drop.refetch()} busy={drop.isFetching} />
          ) : (
            <>
              <div className="flex items-stretch gap-3 max-md:flex-col max-md:items-center">
                <div className="flex-1 w-full">
                  <StationCard detail={d} />
                </div>
                <span className="mg-arrow self-center" aria-hidden>
                  <ArrowRight size={22} className="max-md:hidden" />
                  <ArrowDown size={22} className="md:hidden" />
                </span>
                <div className="flex-1 w-full">
                  {keep && !picking ? (
                    <StationCard detail={keepDetail.data} keep onChange={() => setPicking(true)} />
                  ) : (
                    <div className="mg-card space-y-3" data-keep>
                      <span className="fd-pill" style={{ background: "#dc2626", color: "#fff" }}>
                        Keep this one
                      </span>
                      <label className="fd-choice fd-choice-search">
                        <Search size={18} aria-hidden />
                        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stations" aria-label="Search for the station to keep" autoFocus />
                      </label>
                      <p className="text-sm fd-muted">{debounced.length >= 2 ? "Matches" : "Nearby"}</p>
                      <div className="space-y-2" role="list">
                        {choices.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            role="listitem"
                            className="mg-pick"
                            aria-pressed={keep === c.id}
                            onClick={() => {
                              setKeep(c.id);
                              setPicking(false);
                            }}
                          >
                            <span className="flex-1 min-w-0">
                              <span className="block font-semibold">{c.name}</span>
                              {c.line ? <span className="block text-sm fd-muted">{c.line}</span> : null}
                            </span>
                          </button>
                        ))}
                        {!choices.length ? (
                          <p className="fd-muted">
                            {search.isFetching || nearby.isFetching ? "Looking…" : debounced.length >= 2 ? "No station matches." : "No station nearby. Search by name."}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <section>
                <h3 className="fd-heading mb-2 text-lg font-bold">What moves across</h3>
                <ul className="mg-moves">
                  {moves.map((m) => (
                    <li key={m} className="flex items-center gap-2 text-[16px]">
                      <CircleCheck size={20} style={{ color: "#0f766e" }} aria-hidden /> {m}
                    </li>
                  ))}
                </ul>
              </section>

              <label className="st-field block">
                <span className="st-label">Reason</span>
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are these the same station?" />
              </label>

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
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" disabled={!keep || picking || !reason.trim() || busy || !d} onClick={() => void merge()}>
            {busy ? "Merging…" : "Merge"}
          </button>
        </footer>
      </section>
    </>
  );
}
