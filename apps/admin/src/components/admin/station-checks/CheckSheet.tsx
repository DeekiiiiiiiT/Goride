import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Clock, Copy, Crosshair, ExternalLink, Info, MapPin, MapPinOff, MoreHorizontal, Plus, PersonStanding, Search, ShieldCheck, Target, X, XCircle } from "lucide-react";
import { encodePlusCode } from "@roam/platform-ops-ui";
import { PinMap } from "../station-database/FixRunner";
import { insideJamaica, spotFromPlusCode } from "../station-database/plusCodeSpot";
import { nearbyStations } from "../station-database/stationRegisterApi";
import { CheckMap } from "./CheckMap";
import {
  fetchStationCheck,
  resolveStationCheck,
  searchStations,
  type ResolveAction,
  type ResolveResult,
  type StationCheckDetail,
} from "./stationChecksApi";
import { DOUBT_LINE, WHY_LABEL, checkTitle, distanceLabel, jamaicaDateTime, mapLinks, waitingLabel } from "./stationChecksFormat";

type ActionKind = ResolveAction["kind"];

function useEscape(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
}

function usePhone() {
  const q = "(max-width: 767px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia?.(q).matches === true);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

const VERIFY_ITEMS = ["Name", "Brand", "Pin inside the country", "Pin checked", "No duplicate nearby"] as const;

function detailTitle(d: StationCheckDetail): string {
  return checkTitle({ why: d.check.why, place_name: d.place?.name ?? null, nearest_name: d.nearby[0]?.name ?? null, lat: d.check.lat, lng: d.check.lng });
}

function detailPlace(d: StationCheckDetail): string | null {
  if (d.place) return [d.place.address, d.place.parish_name].filter(Boolean).join(", ") || null;
  return null;
}

type Choice = { id: string; name: string; status: string; distanceM: number | null; fenceM: number | null; where: string | null };

export function CheckSheet({
  id,
  onClose,
  onDone,
  onNavigate,
}: {
  id: string;
  onClose: () => void;
  onDone: (r: ResolveResult) => void;
  onNavigate?: (page: string) => void;
}) {
  const query = useQuery({ queryKey: ["station-check", id], queryFn: () => fetchStationCheck(id), staleTime: 30_000 });
  const [action, setAction] = useState<ActionKind | null>(null);
  const [more, setMore] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEscape(action ? () => setAction(null) : more ? () => setMore(false) : onClose);
  useEffect(() => closeRef.current?.focus(), []);

  const d = query.data;
  const nearest = d?.nearby[0] ?? null;
  const pending = d?.place && d.place.status !== "verified" ? d.place : null;
  const canAct = Boolean(d?.canCheck && d.check.status === "open");
  // No GPS on these fills: nothing nearby and nowhere to add a station; staff find it by name instead.
  const hasSpot = d?.check.lat != null && d?.check.lng != null;
  const where = d ? detailPlace(d) : null;

  return (
    <>
      <div className="fd-overlay" onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-full" role="dialog" aria-modal="true" aria-labelledby="fd-check-title">
        <header className="fd-sheet-head">
          <button ref={closeRef} type="button" className="fd-icon-btn md:hidden" onClick={onClose} aria-label="Back">
            <ArrowLeft size={20} />
          </button>
          <p className="flex-1 text-center md:text-left font-bold fd-heading">Station check</p>
          <button type="button" className="fd-icon-btn max-md:hidden" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
          <span className="w-11 md:hidden" aria-hidden />
        </header>

        <div className="fd-sheet-body space-y-4">
          {query.isLoading ? <SheetSkeleton /> : null}
          {query.isError ? (
            <div className="fd-card p-4 flex items-start gap-3" role="alert">
              <AlertTriangle className="shrink-0" style={{ color: "var(--fd-danger)" }} />
              <div className="flex-1">
                <p className="font-semibold">{(query.error as Error).message}</p>
                <button type="button" className="fd-btn fd-btn-secondary mt-3" onClick={() => query.refetch()}>
                  Try again
                </button>
              </div>
            </div>
          ) : null}
          {d ? (
            <>
              <div className="fd-card p-4 md:p-5">
                <div className="flex items-start gap-3">
                  <span className="fd-dot mt-2.5" data-why={d.check.why} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <h2 id="fd-check-title" className="text-2xl font-extrabold leading-tight">
                      {detailTitle(d)}
                    </h2>
                    {where ? <p className="mt-0.5 fd-muted">{where}</p> : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="fd-pill fd-pill-why" data-why={d.check.why}>
                    {WHY_LABEL[d.check.why]}
                    {nearest && d.check.why !== "no_station" ? ` · ${distanceLabel(nearest.distanceM)}` : ""}
                  </span>
                  <span className="fd-pill fd-pill-count">{waitingLabel(d.waiting.fills, d.waiting.reports, d.waiting.pins)} waiting</span>
                  {d.check.accuracyM != null ? <span className="fd-pill fd-pill-plain">GPS ± {Math.round(d.check.accuracyM)} m</span> : null}
                  {d.check.spreadM ? <span className="fd-pill fd-pill-plain">Spread {Math.round(d.check.spreadM)} m</span> : null}
                  <span className="fd-pill fd-pill-plain" title={`Last seen ${jamaicaDateTime(d.check.lastSeen)}`}>
                    First seen {jamaicaDateTime(d.check.firstSeen)}
                  </span>
                </div>
              </div>

              {d.check.gpsDoubt ? (
                <p className="fd-note" data-tone="warning">
                  <AlertTriangle size={18} className="shrink-0" aria-hidden />
                  <span>{DOUBT_LINE[d.check.gpsDoubt]} The real station may be somewhere else. Use the pump photo.</span>
                </p>
              ) : null}

              {d.check.lat == null && !d.place ? null : (
                <div className="fd-card p-2">
                  <CheckMap lat={d.check.lat ?? d.place?.lat ?? null} lng={d.check.lng ?? d.place?.lng ?? null} spreadM={d.check.spreadM} nearby={d.nearby} selectedId={nearest?.id ?? null} />
                  {d.check.lat != null && d.check.lng != null ? <SpotLinks lat={d.check.lat} lng={d.check.lng} /> : null}
                </div>
              )}

              {pending ? (
                <div className="fd-card p-4">
                  <p className="fd-label">Pending station</p>
                  <p className="mt-1 font-bold">{pending.name}</p>
                  <p className="text-sm fd-muted">{[pending.brand_name, pending.address, pending.parish_name].filter(Boolean).join(" · ") || "No address yet"}</p>
                  {d.verifyMissing && d.verifyMissing.length ? (
                    <p className="mt-2 text-sm" style={{ color: "var(--fd-warning)" }}>
                      Before it can be verified: {d.verifyMissing.join(", ")}. Fix it in Stations, then verify here.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <section className="fd-card p-4" aria-labelledby="fd-nearby">
                <h3 id="fd-nearby" className="font-bold mb-2">
                  Nearby stations <span className="fd-muted font-normal">(within 1 km)</span>
                </h3>
                {d.nearby.length === 0 ? (
                  <p className="text-sm fd-muted">{hasSpot ? "None. If there is a station here, add it." : "No GPS spot on these fills. Use the pump photo: find the station by name, or add it."}</p>
                ) : (
                  <ul className="divide-y" style={{ borderColor: "var(--fd-border)" }} aria-label="Nearby stations">
                    {d.nearby.map((s) => (
                      <li key={s.id} className="flex items-center gap-3 py-2.5">
                        <span className="fd-station-icon" data-status={s.status} aria-hidden>
                          <MapPin size={16} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block truncate font-semibold">{s.name}</span>
                          <span className="flex flex-wrap items-center gap-1.5 text-xs">
                            <StatusPill status={s.status} />
                            {s.pinState && s.pinState !== "confirmed" ? <span className="fd-pill fd-pill-pending">Pin not checked</span> : null}
                          </span>
                        </span>
                        <span className="text-sm fd-num tabular-nums">{distanceLabel(s.distanceM)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="fd-card p-4" aria-labelledby="fd-photos">
                <h3 id="fd-photos" className="font-bold mb-2 flex items-center gap-1">
                  Pump photo
                  <span title="From the waiting fills. Look for the brand, canopy and pumps. Links last 10 minutes." className="inline-flex">
                    <Info size={14} className="fd-muted" aria-label="About pump photos" />
                  </span>
                </h3>
                {d.photos.length === 0 ? (
                  <p className="text-sm fd-muted">No pump photo with these fills.</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {d.photos.map((p) => (
                      <a key={p.url} href={p.url} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-xl border" style={{ borderColor: "var(--fd-border)" }}>
                        <img src={p.url} alt={`Pump photo, ${jamaicaDateTime(p.at)}`} className="aspect-square w-full object-cover" loading="lazy" />
                      </a>
                    ))}
                  </div>
                )}
              </section>

              {d.check.status === "closed" ? (
                <p className="fd-card p-4 text-sm">
                  This check is closed ({d.check.resolution}). {d.check.reason}
                </p>
              ) : !d.canCheck ? (
                <p className="fd-card p-4 text-sm">Your role can look at station checks but not close them.</p>
              ) : null}
            </>
          ) : null}
        </div>

        {d && canAct ? (
          <footer className="fd-sheet-foot fd-sheet-foot-stack">
            {/* One main button for the most likely answer; on phone the rest sit behind ⋯ (desktop shows them all). */}
            {pending ? (
              <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => setAction("verify")}>
                <ShieldCheck size={18} /> Verify this station
              </button>
            ) : (
              <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => setAction("link")}>
                <Check size={18} /> It's this station
              </button>
            )}
            <div className="hidden md:contents">
              {pending ? (
                <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setAction("link")}>
                  It's another station
                </button>
              ) : null}
              <button
                type="button"
                className="fd-btn fd-btn-secondary"
                onClick={() => setAction("add")}
              >
                <Plus size={18} /> Add a new station here
              </button>
              <button type="button" className="fd-btn fd-btn-danger" onClick={() => setAction("not-a-station")}>
                <XCircle size={18} /> Not a fuel station
              </button>
            </div>
            <span className="contents md:hidden">
              <button type="button" className="fd-icon-btn fd-icon-btn-lg" aria-label="More actions" aria-expanded={more} onClick={() => setMore(true)}>
                <MoreHorizontal size={22} />
              </button>
            </span>
          </footer>
        ) : null}
      </section>

      {more && d ? (
        <MoreSheet
          pending={Boolean(pending)}
          onPick={(k) => {
            setMore(false);
            setAction(k);
          }}
          onClose={() => setMore(false)}
        />
      ) : null}
      {action && d ? (
        <ActionSheet
          kind={action}
          detail={d}
          defaultPlaceId={action === "link" ? (d.nearby.find((s) => s.status === "verified")?.id ?? nearest?.id ?? "") : ""}
          onClose={() => setAction(null)}
          onDone={onDone}
          onNavigate={onNavigate}
        />
      ) : null}
    </>
  );
}

/** Look at the fill's exact spot outside Dominion, or copy its map link to send to someone. */
function SpotLinks({ lat, lng }: { lat: number; lng: number }) {
  const links = mapLinks(lat, lng);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(null), 2500);
    return () => window.clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(links.map);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  return (
    <div className="p-2 pt-3" role="group" aria-label="Fill spot">
      <p className="text-sm fd-muted">
        Fill spot <span className="fd-num tabular-nums select-all">{lat.toFixed(6)}, {lng.toFixed(6)}</span>
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <a className="fd-btn fd-btn-secondary col-span-2" href={links.map} target="_blank" rel="noreferrer noopener">
          <ExternalLink size={18} aria-hidden /> Open in Google Maps
        </a>
        <a className="fd-btn fd-btn-ghost" href={links.street} target="_blank" rel="noreferrer noopener">
          <PersonStanding size={18} aria-hidden /> Street View
        </a>
        <button type="button" className="fd-btn fd-btn-ghost" onClick={() => void copy()}>
          {copied === "yes" ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
          <span aria-live="polite">{copied === "yes" ? "Copied" : copied === "no" ? "Couldn't copy" : "Copy link"}</span>
        </button>
      </div>
    </div>
  );
}

export function StatusPill({ status }: { status: string | null }) {
  if (!status) return null;
  const cls = status === "verified" ? "fd-pill-verified" : "fd-pill-pending";
  const label = status === "verified" ? "Verified" : status === "learnt" ? "Learnt" : status === "pending" ? "Pending" : status;
  return <span className={`fd-pill ${cls}`}>{label}</span>;
}

function SheetSkeleton() {
  return (
    <div className="space-y-3 animate-pulse" aria-label="Loading">
      <div className="h-28 rounded-2xl" style={{ background: "var(--fd-raised)" }} />
      <div className="h-[260px] rounded-2xl" style={{ background: "var(--fd-raised)" }} />
      <div className="h-24 rounded-2xl" style={{ background: "var(--fd-raised)" }} />
    </div>
  );
}

function MoreSheet({ pending, onPick, onClose }: { pending: boolean; onPick: (k: ActionKind) => void; onClose: () => void }) {
  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 202 }} onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" style={{ zIndex: 203 }} role="dialog" aria-modal="true" aria-label="More actions">
        <div className="fd-grabber" aria-hidden />
        <div className="fd-sheet-body space-y-2">
          {pending ? (
            <button type="button" className="fd-btn fd-btn-secondary w-full" onClick={() => onPick("link")}>
              It's another station
            </button>
          ) : null}
          <button type="button" className="fd-btn fd-btn-secondary w-full" onClick={() => onPick("add")}>
            <Plus size={18} /> Add a new station here
          </button>
          <button type="button" className="fd-btn fd-btn-danger w-full" onClick={() => onPick("not-a-station")}>
            <XCircle size={18} /> Not a fuel station
          </button>
          <button type="button" className="fd-btn fd-btn-ghost w-full" onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </>
  );
}

function ActionSheet({
  kind,
  detail,
  defaultPlaceId,
  onClose,
  onDone,
  onNavigate,
}: {
  kind: ActionKind;
  detail: StationCheckDetail;
  defaultPlaceId: string;
  onClose: () => void;
  onDone: (r: ResolveResult) => void;
  onNavigate?: (page: string) => void;
}) {
  const qc = useQueryClient();
  const phone = usePhone();
  const [placeId, setPlaceId] = useState(defaultPlaceId);
  // The picked search result stays on the list when the search words change, so what is saved is always on screen.
  const [pinned, setPinned] = useState<Choice | null>(null);
  const [addAlias, setAddAlias] = useState(!detail.check.gpsDoubt);
  const [widenFence, setWidenFence] = useState(false);
  const [movePin, setMovePin] = useState(false);
  const [name, setName] = useState("");
  const [brandId, setBrandId] = useState("");
  const [reason, setReason] = useState("");
  const [step, setStep] = useState(1);
  const first = useRef<HTMLTextAreaElement | null>(null);
  // Desktop: straight into Reason for the short answers. Phone and the checklists start at the top (no keyboard jump).
  useEffect(() => {
    if ((kind === "link" || kind === "not-a-station") && !window.matchMedia?.("(max-width: 767px)").matches) first.current?.focus({ preventScroll: true });
  }, [kind]);

  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const found = useQuery({
    queryKey: ["station-checks", "find", term],
    queryFn: () => searchStations(term),
    enabled: kind === "link" && term.length >= 2,
    staleTime: 60_000,
  });
  const hasSpot = detail.check.lat != null && detail.check.lng != null;
  const listed: Choice[] = [
    ...detail.nearby.map((s) => ({ id: s.id, name: s.name, status: s.status, distanceM: s.distanceM as number | null, fenceM: s.fenceM, where: null })),
    ...(found.data?.stations ?? [])
      .filter((f) => !detail.nearby.some((n) => n.id === f.id))
      .map((f) => ({ id: f.id, name: f.name, status: f.status, distanceM: null, fenceM: null, where: [f.address, f.parish].filter(Boolean).join(", ") || null })),
  ];
  const choices: Choice[] = pinned && !listed.some((s) => s.id === pinned.id) ? [...listed, pinned] : listed;
  const picked = choices.find((s) => s.id === placeId) ?? null;
  // Same rule as the server: the fence grows to the spot + 10 m, never smaller, at most 2 km.
  const widenTo = picked?.distanceM != null ? Math.min(2000, Math.max(picked.fenceM ?? 150, Math.ceil(picked.distanceM) + 10)) : null;
  const missingItems = detail.verifyMissing ?? [];
  const verifyBlocked = kind === "verify" && missingItems.length > 0;
  // Add: the pin starts on the fill's spot and can be moved; what is near it follows the pin.
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const spot = pin ?? (hasSpot ? { lat: Number(detail.check.lat), lng: Number(detail.check.lng) } : null);
  const spotOk = spot != null && insideJamaica(spot.lat, spot.lng);
  const nearPin = useQuery({
    queryKey: ["station-checks", "near-pin", pin?.lat, pin?.lng],
    queryFn: () => nearbyStations(pin!.lat, pin!.lng),
    enabled: kind === "add" && pin != null,
    staleTime: 60_000,
  });
  const near = pin
    ? (nearPin.data?.duplicates ?? []).map((n) => ({ name: n.name ?? n.id, distanceM: Math.round(n.distance_m ?? 0) }))
    : detail.nearby;
  const nearKnown = !pin || nearPin.isSuccess;
  const missing =
    !reason.trim() ? "Say why." : kind === "link" && !placeId ? "Pick a station." : kind === "add" && !name.trim() ? "Name the station." : kind === "add" && !brandId ? "Pick a brand." : kind === "add" && !spot ? "Put the pin on the station." : kind === "add" && !spotOk ? "Put the pin inside Jamaica." : null;
  const waiting = waitingLabel(detail.waiting.fills, detail.waiting.reports, detail.waiting.pins);
  const close50 = near.filter((s) => s.distanceM <= 50);
  const within150 = near.filter((s) => s.distanceM <= 150);
  const place = detailPlace(detail) ?? (hasSpot ? `${detail.check.lat?.toFixed(4)}, ${detail.check.lng?.toFixed(4)}` : "");

  const save = useMutation({
    // Run even when offline, so the person gets "You're offline. Nothing was changed." instead of a stuck Saving….
    networkMode: "always",
    mutationFn: () => {
      const r = reason.trim();
      const a: ResolveAction =
        kind === "link"
          ? { kind, placeId, addAlias, widenFence, movePin, reason: r }
          : kind === "add"
            ? { kind, name: name.trim(), brandId, ...(pin ?? {}), reason: r }
            : { kind, reason: r };
      return resolveStationCheck(detail.check.id, a);
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["station-checks"] });
      void qc.invalidateQueries({ queryKey: ["fuel-overview"] });
      qc.removeQueries({ queryKey: ["station-check", detail.check.id] });
      onDone(r);
    },
  });

  // Phone: Add station and Verify are full-screen steps; links and closes are bottom sheets.
  const full = kind === "add" || kind === "verify";
  const addStep = kind === "add" && phone ? step : 0; // 0 = every part on one ticket (desktop)
  const show = (n: number) => addStep === 0 || addStep === n;
  const verifyStep = missingItems.length ? 1 : reason.trim() ? 3 : 2;

  const title =
    kind === "link" ? "Link to a station" : kind === "verify" ? `Verify ${detail.place?.name ?? "this station"}` : kind === "add" ? "Add station" : "Not a fuel station?";
  const submitLabel = save.isPending
    ? "Saving…"
    : kind === "link"
      ? `Link and release ${waiting}`
      : kind === "verify"
        ? "Verify"
        : kind === "add"
          ? "Add and verify"
          : "Close check";

  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 204 }} onClick={save.isPending ? undefined : onClose} aria-hidden />
      <form
        className={`fd-sheet ${full ? "fd-sheet-full" : "fd-sheet-small fd-sheet-wide"}`}
        style={{ zIndex: 205 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fd-action-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing && !verifyBlocked && !save.isPending) save.mutate();
        }}
      >
        {full ? null : <div className="fd-grabber" aria-hidden />}
        <header className={full ? "fd-sheet-head" : "flex items-start gap-3 px-6 pt-5 max-md:px-4 max-md:pt-2"}>
          {full ? (
            <button type="button" className="fd-icon-btn md:hidden" onClick={addStep > 1 ? () => setStep(step - 1) : onClose} aria-label="Back" disabled={save.isPending}>
              <ArrowLeft size={20} />
            </button>
          ) : kind === "not-a-station" ? (
            <span className="fd-state-icon fd-state-icon-sm" data-tone="danger" aria-hidden>
              <MapPinOff size={22} />
            </span>
          ) : null}
          <div className={`min-w-0 flex-1 ${full ? "max-md:text-center" : ""}`}>
            <h2 id="fd-action-title" className={`font-extrabold leading-tight ${full ? "text-xl md:text-2xl" : "text-2xl"}`}>
              {kind === "verify" ? (
                <>
                  <span className="md:hidden">Verify station</span>
                  <span className="max-md:hidden">{title}</span>
                </>
              ) : (
                title
              )}
            </h2>
            {kind === "link" ? <p className="mt-0.5 text-sm fd-muted">{detailTitle(detail)} · {waiting} waiting</p> : null}
            {kind === "verify" && detail.place ? (
              <p className="mt-0.5 text-sm fd-muted max-md:hidden">
                {[detail.place.brand_name, [detail.place.address, detail.place.parish_name].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>
          <button type="button" className={`fd-icon-btn ${full ? "max-md:hidden" : ""}`} onClick={onClose} aria-label="Close" disabled={save.isPending}>
            <X size={20} />
          </button>
          {full ? <span className="w-11 md:hidden" aria-hidden /> : null}
        </header>

        <div className="fd-sheet-body space-y-4">
          {kind === "link" ? (
            <>
              <fieldset className="space-y-2">
                <legend className="fd-label mb-2">Which station?</legend>
                {choices.map((s) => (
                  <label key={s.id} className="fd-choice" data-on={s.id === placeId || undefined}>
                    <input type="radio" name="fd-station" className="fd-radio" checked={s.id === placeId} onChange={() => {
                        setPlaceId(s.id);
                        setPinned(s);
                      }} />
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold truncate">{s.name}</span>
                      <span className="block text-sm fd-muted truncate">
                        {[
                          s.status === "verified" ? "Verified" : s.status === "learnt" ? "Learnt" : "Pending",
                          s.distanceM != null ? distanceLabel(s.distanceM) : null,
                          s.fenceM ? `fence ${Math.round(s.fenceM)} m` : null,
                          s.where,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {s.status === "verified" ? <ShieldCheck size={20} className="shrink-0" style={{ color: "var(--fd-primary)" }} aria-hidden /> : null}
                  </label>
                ))}
                <div className="fd-choice fd-choice-search">
                  <Search size={18} className="shrink-0 fd-muted" aria-hidden />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search all stations"
                    aria-label="Find a station by name"
                  />
                </div>
                {found.isError ? <p className="text-sm" style={{ color: "var(--fd-danger)" }}>{(found.error as Error).message}</p> : null}
                {term.length >= 2 && found.isSuccess && !found.data.stations.length ? <p className="text-sm fd-muted">No station called “{term}”.</p> : null}
              </fieldset>
              {picked && picked.status !== "verified" ? (
                <p className="fd-note" data-tone="warning">
                  This station isn't verified yet. It will be verified in the same step, so it needs a name, brand and checked pin.
                </p>
              ) : null}
              {hasSpot && !detail.check.gpsDoubt ? (
                <fieldset className="space-y-2">
                  <legend className="fd-label mb-2">Also</legend>
                  <Toggle checked={addAlias} onChange={setAddAlias} icon={<Crosshair size={16} />} label="Add this spot as a GPS alias" hint="Next fills here match by themselves" />
                  <Toggle
                    checked={widenFence}
                    onChange={setWidenFence}
                    icon={<Target size={16} />}
                    label={widenTo != null ? `Widen its fence to ${widenTo} m` : "Widen its fence to cover this spot"}
                  />
                  <Toggle checked={movePin} onChange={setMovePin} icon={<MapPin size={16} />} label="Move its pin to this spot" />
                </fieldset>
              ) : null}
            </>
          ) : null}

          {kind === "verify" ? (
            <>
              <Steps labels={["Check", "Reason", "Done"]} at={verifyStep} />
              {detail.place ? (
                <div className="fd-card p-4 md:hidden">
                  <p className="text-xl font-extrabold fd-heading">{detail.place.name}</p>
                  <p className="text-sm fd-muted">{[detail.place.brand_name, [detail.place.address, detail.place.parish_name].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
                </div>
              ) : null}
              <ul className="fd-card fd-checklist" aria-label="Verify checklist">
                {VERIFY_ITEMS.map((item) => {
                  const bad = missingItems.includes(item);
                  return (
                    <li key={item}>
                      <span className="fd-tick" data-ok={!bad || undefined} aria-hidden>
                        {bad ? <X size={16} /> : <Check size={16} />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold">{item}</span>
                        <span className="block text-sm" style={bad ? { color: "var(--fd-danger)" } : undefined}>
                          {verifyValue(item, bad, detail)}
                        </span>
                      </span>
                      {bad && onNavigate ? (
                        <button type="button" className="fd-btn fd-btn-secondary !min-h-[40px] !px-4" onClick={() => onNavigate("fuel-stations")}>
                          Fix
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {missingItems.length ? (
                <p className="text-sm font-semibold" role="alert" style={{ color: "var(--fd-danger)" }}>
                  {missingItems.length === 1 ? "1 item left" : `${missingItems.length} items left`}. Missing: {missingItems.join(", ")}. Fix these in Stations first.
                </p>
              ) : null}
              <p className="fd-note" data-tone="info">
                <Info size={18} className="shrink-0" aria-hidden /> On verify: {waiting} {detail.waiting.fills + detail.waiting.reports + detail.waiting.pins === 1 ? "is" : "are"} released.
              </p>
            </>
          ) : null}

          {kind === "add" ? (
            <>
              <Steps labels={["Where", "What", "Check"]} at={addStep || (name.trim() && brandId ? 3 : 2)} pills />
              {show(1) ? (
                <>
                  <PinPicker spot={spot} moved={pin != null} hasFillSpot={hasSpot} onMove={setPin} />
                  {within150.length ? (
                    <p className="fd-note" data-tone="warning">
                      <AlertTriangle size={18} className="shrink-0" aria-hidden /> {within150.length === 1 ? "1 station" : `${within150.length} stations`} {pin ? "near the pin" : "within 150 m"}: {within150.map((s) => s.name).join(", ")}. Check it isn't one of these.
                    </p>
                  ) : !spot ? null : !spotOk ? (
                    <p className="fd-note" data-tone="warning">
                      <AlertTriangle size={18} className="shrink-0" aria-hidden /> The pin is outside Jamaica. Move it to the station.
                    </p>
                  ) : !nearKnown ? (
                    <p className="fd-note" data-tone="info">
                      <Info size={18} className="shrink-0" aria-hidden /> {nearPin.isError ? "Couldn't look for stations near the pin. It is checked again when you save." : "Looking for stations near the pin…"}
                    </p>
                  ) : (
                    <p className="fd-note" data-tone="success">
                      <Check size={18} className="shrink-0" aria-hidden /> {pin ? "No station near the pin" : "No station within 150 m"}
                    </p>
                  )}
                </>
              ) : null}
              {show(2) ? (
                <div className={addStep ? "fd-card p-4 space-y-4" : "space-y-4"}>
                  <label className="block fd-label">
                    Name
                    <input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Total Old Harbour" maxLength={120} />
                  </label>
                  <label className="block fd-label">
                    Brand
                    <select className="mt-1" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
                      <option value="">Pick a brand</option>
                      {detail.brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
              {show(3) ? (
                <div className={addStep ? "fd-card p-4" : "border-t border-dashed pt-4"} style={{ borderColor: "var(--fd-primary)" }}>
                  <p className="fd-label mb-2">Readiness checklist</p>
                  <ul className="grid gap-2 md:grid-cols-2 text-sm">
                    <Ready ok={Boolean(name.trim())} label="Name" />
                    <Ready ok={Boolean(brandId)} label="Brand" />
                    <Ready ok={spotOk} label="Pin inside the country" />
                    <Ready ok={spot != null} label={pin ? "Pin checked: moved by you" : "Pin checked: the fill spot"} />
                    <Ready ok={nearKnown && spot != null && close50.length === 0} label={close50.length ? `Duplicate? ${close50[0].name} is ${distanceLabel(close50[0].distanceM)} away` : "No duplicate nearby"} />
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}

          {kind === "not-a-station" ? (
            <>
              <p className="fd-muted">
                No station match for {waiting}
                {place ? ` at ${place}` : ""}.
              </p>
              <p className="fd-note" data-tone="danger">
                <Info size={18} className="shrink-0" aria-hidden />
                <span>
                  The fills go back to their companies with “Roam couldn't match this fill to a station.” They decide the rest.
                  {detail.place && detail.place.status !== "verified" ? ` ${detail.place.name} is marked as not a station.` : ""}
                </span>
              </p>
            </>
          ) : null}

          {addStep === 0 || addStep === 3 ? (
            <label className="block fd-label">
              Reason
              <textarea
                ref={first}
                className="mt-1"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                placeholder={kind === "verify" ? "Why is this station right?" : "What you checked"}
              />
            </label>
          ) : null}
          {save.isError ? (
            <p className="text-sm font-semibold" role="alert" style={{ color: "var(--fd-danger)" }}>
              {(save.error as Error).message}
            </p>
          ) : null}
        </div>

        <footer className="fd-sheet-foot">
          {addStep === 1 || addStep === 2 ? (
            <button
              type="button"
              className="fd-btn fd-btn-primary fd-btn-wide"
              disabled={(addStep === 1 && !spotOk) || (addStep === 2 && (!name.trim() || !brandId))}
              onClick={() => setStep(step + 1)}
            >
              Next <ArrowRight size={18} />
            </button>
          ) : (
            <>
              <button type="button" className="fd-btn fd-btn-ghost max-md:order-2 max-md:basis-full" onClick={onClose} disabled={save.isPending}>
                Cancel
              </button>
              <button
                type="submit"
                className={`fd-btn fd-btn-wide ${kind === "not-a-station" ? "fd-btn-danger-solid" : "fd-btn-primary"}`}
                disabled={Boolean(missing) || verifyBlocked || save.isPending}
                title={missing ?? undefined}
              >
                {submitLabel}
              </button>
            </>
          )}
        </footer>
      </form>
    </>
  );
}

const OLD_HARBOUR = { lat: 17.94, lng: -77.11 };

/** Where the new station goes: drag the pin or paste its plus code from Google Maps. */
function PinPicker({ spot, moved, hasFillSpot, onMove }: { spot: { lat: number; lng: number } | null; moved: boolean; hasFillSpot: boolean; onMove: (p: { lat: number; lng: number } | null) => void }) {
  const at = spot ?? OLD_HARBOUR;
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [finding, setFinding] = useState(false);
  const apply = async () => {
    if (!code.trim() || finding) return;
    setError("");
    setFinding(true);
    try {
      onMove(await spotFromPlusCode(code, at));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFinding(false);
    }
  };
  return (
    <div className="fd-card p-3 space-y-3">
      <PinMap lat={at.lat} lng={at.lng} fence={60} movable onMove={(lat, lng) => onMove({ lat, lng })} hint="Drag the pin to the pumps" />
      <label className="block fd-label">
        Plus code
        <span className="mt-1 flex gap-2">
          <input
            className="flex-1 min-w-0"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void apply();
            }}
            placeholder="WWWG+CQF, Old Harbour"
          />
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void apply()} disabled={finding || !code.trim()}>
            Move pin
          </button>
        </span>
      </label>
      {error ? (
        <p className="text-sm font-semibold" role="alert" style={{ color: "var(--fd-danger)" }}>
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <span className="fd-loc-thumb" aria-hidden>
          <MapPin size={20} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-xs fd-muted">{!spot ? "No location yet" : moved ? "Selected location: your pin" : "Selected location: the fill spot"}</span>
          <span className="block font-semibold truncate">{spot ? encodePlusCode(spot.lat, spot.lng, 11) : "Move the pin or paste a plus code"}</span>
        </span>
        {moved && hasFillSpot ? (
          <button type="button" className="fd-btn fd-btn-ghost" onClick={() => onMove(null)}>
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}

function verifyValue(item: (typeof VERIFY_ITEMS)[number], bad: boolean, d: StationCheckDetail): string {
  if (bad) return item === "Pin checked" ? "Not checked yet" : item === "No duplicate nearby" ? "Another station is within 50 m" : "Missing";
  const p = d.place;
  if (item === "Name") return p?.name ?? "";
  if (item === "Brand") return p?.brand_name ?? "";
  if (item === "Pin inside the country") return [p?.address, p?.parish_name].filter(Boolean).join(", ") || "Yes";
  if (item === "Pin checked") return "Checked";
  return "None within 50 m";
}

function Steps({ labels, at, pills }: { labels: string[]; at: number; pills?: boolean }) {
  return (
    <ol className={pills ? "fd-steps fd-steps-pills" : "fd-steps"} aria-label="Steps">
      {labels.map((l, i) => {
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

function Ready({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2" style={ok ? undefined : { color: "var(--fd-danger)" }}>
      {ok ? <Check size={18} style={{ color: "var(--fd-accent)" }} aria-hidden /> : <Clock size={18} aria-hidden />}
      <span>{label}</span>
    </li>
  );
}

function Toggle({ checked, onChange, label, hint, icon }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; icon: React.ReactNode }) {
  return (
    <label className="fd-choice" data-on={checked || undefined}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="fd-choice-icon" aria-hidden>
        {icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold">{label}</span>
        {hint ? <span className="block text-sm fd-muted">{hint}</span> : null}
      </span>
    </label>
  );
}
