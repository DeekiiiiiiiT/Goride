import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Info, MapPin, MoreHorizontal, Plus, ShieldCheck, X, XCircle } from "lucide-react";
import { CheckMap } from "./CheckMap";
import {
  fetchStationCheck,
  resolveStationCheck,
  searchStations,
  type ResolveAction,
  type ResolveResult,
  type StationCheckDetail,
} from "./stationChecksApi";
import { WHY_LABEL, distanceLabel, sinceLabel, jamaicaDateTime, waitingLabel } from "./stationChecksFormat";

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

export function CheckSheet({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (r: ResolveResult) => void }) {
  const query = useQuery({ queryKey: ["station-check", id], queryFn: () => fetchStationCheck(id), staleTime: 30_000 });
  const [action, setAction] = useState<ActionKind | null>(null);
  const [more, setMore] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEscape(action ? () => setAction(null) : onClose);
  useEffect(() => closeRef.current?.focus(), []);

  const d = query.data;
  const nearest = d?.nearby[0] ?? null;
  const pending = d?.place && d.place.status !== "verified" ? d.place : null;
  const canAct = Boolean(d?.canCheck && d.check.status === "open");
  // No GPS on these fills: nothing nearby and nowhere to add a station; staff find it by name instead.
  const hasSpot = d?.check.lat != null && d?.check.lng != null;

  return (
    <>
      <div className="fd-overlay" onClick={onClose} aria-hidden />
      <section className="fd-sheet" role="dialog" aria-modal="true" aria-labelledby="fd-check-title">
        <header className="flex items-start gap-3 px-6 pt-5 pb-3 max-md:px-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wider fd-muted">Station check</p>
            <h2 id="fd-check-title" className="text-xl font-extrabold leading-tight">
              {d ? WHY_LABEL[d.check.why] : "Loading…"}
            </h2>
            {d ? (
              <p className="mt-1 text-sm fd-muted">
                {waitingLabel(d.waiting.fills, d.waiting.reports, d.waiting.pins)} · first seen {sinceLabel(d.check.firstSeen)}
              </p>
            ) : null}
          </div>
          <button ref={closeRef} type="button" className="fd-btn fd-btn-secondary !px-3" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </header>

        <div className="fd-sheet-body space-y-5">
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
              {d.check.lat == null && !d.place ? (
                <p className="fd-card p-4 text-sm">No location: link it to a station by hand.</p>
              ) : (
                <CheckMap lat={d.check.lat ?? d.place?.lat ?? null} lng={d.check.lng ?? d.place?.lng ?? null} spreadM={d.check.spreadM} nearby={d.nearby} />
              )}
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Fact label="GPS accuracy" value={d.check.accuracyM != null ? `± ${Math.round(d.check.accuracyM)} m` : "—"} />
                <Fact label="Spread" value={d.check.spreadM ? `${Math.round(d.check.spreadM)} m` : "One spot"} />
                <Fact label="First seen" value={jamaicaDateTime(d.check.firstSeen)} />
                <Fact label="Last seen" value={jamaicaDateTime(d.check.lastSeen)} />
              </dl>

              {pending ? (
                <div className="fd-card p-4">
                  <p className="text-xs font-bold uppercase tracking-wider fd-muted">Pending station</p>
                  <p className="mt-1 font-bold">{pending.name}</p>
                  <p className="text-sm fd-muted">{[pending.address, pending.parish_name].filter(Boolean).join(" · ") || "No address yet"}</p>
                  {d.verifyMissing && d.verifyMissing.length ? (
                    <p className="mt-2 text-sm" style={{ color: "var(--fd-warning)" }}>
                      Before it can be verified: {d.verifyMissing.join(", ")}. Fix it in Stations, then verify here.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <section aria-labelledby="fd-nearby">
                <h3 id="fd-nearby" className="text-sm font-bold mb-2">Stations within 1 km</h3>
                {d.nearby.length === 0 ? (
                  <p className="text-sm fd-muted">{hasSpot ? "None. If there is a station here, add it." : "No GPS spot on these fills. Use It's this station and find it by name."}</p>
                ) : (
                  <ul className="space-y-2">
                    {d.nearby.map((s) => (
                      <li key={s.id} className="flex items-center gap-3 rounded-xl border px-3 py-2" style={{ borderColor: "var(--fd-border)" }}>
                        <MapPin size={18} style={{ color: s.status === "verified" ? "var(--fd-success)" : "var(--fd-warning)" }} />
                        <span className="flex-1 min-w-0 truncate font-semibold">{s.name}</span>
                        <StatusPill status={s.status} />
                        <span className="text-sm fd-num tabular-nums w-16 text-right">{distanceLabel(s.distanceM)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-labelledby="fd-photos">
                <h3 id="fd-photos" className="text-sm font-bold mb-2 flex items-center gap-1">
                  Pump photos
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
                <p className="fd-card p-4 text-sm">This check is closed ({d.check.resolution}). {d.check.reason}</p>
              ) : !d.canCheck ? (
                <p className="fd-card p-4 text-sm">Your role can look at station checks but not close them.</p>
              ) : null}
            </>
          ) : null}
        </div>

        {d && canAct ? (
          <footer className="fd-sheet-foot">
            {/* One main button for the most likely answer; the rest are one tap away (desktop shows them all). */}
            {pending ? (
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => setAction("verify")}>
                <ShieldCheck size={18} /> Verify this station
              </button>
            ) : (
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => setAction("link")}>
                <Check size={18} /> It's this station
              </button>
            )}
            <div className="hidden md:contents">
              {pending ? (
                <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setAction("link")}>
                  It's another station
                </button>
              ) : null}
              <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setAction("add")} disabled={!hasSpot} title={hasSpot ? undefined : "No GPS spot on these fills. Add the station in Stations, then link it here."}>
                <Plus size={18} /> Add a new station here
              </button>
              <button type="button" className="fd-btn fd-btn-danger" onClick={() => setAction("not-a-station")}>
                <XCircle size={18} /> Not a fuel station
              </button>
            </div>
            <span className="contents md:hidden">
              <button type="button" className="fd-btn fd-btn-secondary !flex-none !px-4" aria-label="More actions" aria-expanded={more} onClick={() => setMore(true)}>
                <MoreHorizontal size={20} />
              </button>
            </span>
          </footer>
        ) : null}
      </section>

      {more && d ? (
        <MoreSheet
          pending={Boolean(pending)}
          canAdd={hasSpot}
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
        />
      ) : null}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl px-3 py-2" style={{ background: "var(--fd-raised)" }}>
      <dt className="text-xs fd-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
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
      <div className="h-[260px] rounded-2xl" style={{ background: "var(--fd-raised)" }} />
      <div className="h-14 rounded-xl" style={{ background: "var(--fd-raised)" }} />
      <div className="h-14 rounded-xl" style={{ background: "var(--fd-raised)" }} />
    </div>
  );
}

function MoreSheet({ pending, canAdd, onPick, onClose }: { pending: boolean; canAdd: boolean; onPick: (k: ActionKind) => void; onClose: () => void }) {
  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 62 }} onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" style={{ zIndex: 63 }} role="dialog" aria-modal="true" aria-label="More actions">
        <div className="fd-sheet-body space-y-2">
          {pending ? (
            <button type="button" className="fd-btn fd-btn-secondary w-full" onClick={() => onPick("link")}>
              It's another station
            </button>
          ) : null}
          <button type="button" className="fd-btn fd-btn-secondary w-full" onClick={() => onPick("add")} disabled={!canAdd}>
            <Plus size={18} /> Add a new station here
          </button>
          <button type="button" className="fd-btn fd-btn-danger w-full" onClick={() => onPick("not-a-station")}>
            <XCircle size={18} /> Not a fuel station
          </button>
          <button type="button" className="fd-btn fd-btn-secondary w-full" onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </>
  );
}

const TITLES: Record<ActionKind, string> = {
  link: "It's this station",
  verify: "Verify this station",
  add: "Add a new station here",
  "not-a-station": "Not a fuel station",
};

function ActionSheet({
  kind,
  detail,
  defaultPlaceId,
  onClose,
  onDone,
}: {
  kind: ActionKind;
  detail: StationCheckDetail;
  defaultPlaceId: string;
  onClose: () => void;
  onDone: (r: ResolveResult) => void;
}) {
  const qc = useQueryClient();
  const [placeId, setPlaceId] = useState(defaultPlaceId);
  const [addAlias, setAddAlias] = useState(true);
  const [widenFence, setWidenFence] = useState(false);
  const [movePin, setMovePin] = useState(false);
  const [name, setName] = useState("");
  const [brandId, setBrandId] = useState("");
  const [reason, setReason] = useState("");
  const first = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => first.current?.focus(), []);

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
  const choices: { id: string; name: string; status: string; distanceM: number | null; where: string | null }[] = [
    ...detail.nearby.map((s) => ({ id: s.id, name: s.name, status: s.status, distanceM: s.distanceM as number | null, where: null })),
    ...(found.data?.stations ?? [])
      .filter((f) => !detail.nearby.some((n) => n.id === f.id))
      .map((f) => ({ id: f.id, name: f.name, status: f.status, distanceM: null, where: [f.address, f.parish].filter(Boolean).join(", ") || null })),
  ];
  const picked = choices.find((s) => s.id === placeId) ?? null;
  const verifyBlocked = kind === "verify" && Boolean(detail.verifyMissing?.length);
  const missing =
    !reason.trim() ? "Say why." : kind === "link" && !placeId ? "Pick a station." : kind === "add" && !name.trim() ? "Name the station." : kind === "add" && !brandId ? "Pick a brand." : null;

  const save = useMutation({
    // Run even when offline, so the person gets "You're offline. Nothing was changed." instead of a stuck Saving….
    networkMode: "always",
    mutationFn: () => {
      const r = reason.trim();
      const a: ResolveAction =
        kind === "link"
          ? { kind, placeId, addAlias, widenFence, movePin, reason: r }
          : kind === "add"
            ? { kind, name: name.trim(), brandId, reason: r }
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

  return (
    <>
      <div className="fd-overlay" style={{ zIndex: 64 }} onClick={save.isPending ? undefined : onClose} aria-hidden />
      <form
        className="fd-sheet fd-sheet-small"
        style={{ zIndex: 65 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fd-action-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing && !verifyBlocked && !save.isPending) save.mutate();
        }}
      >
        <header className="flex items-center gap-3 px-6 pt-5 max-md:px-4">
          <h2 id="fd-action-title" className="flex-1 text-lg font-extrabold">
            {TITLES[kind]}
          </h2>
          <button type="button" className="fd-btn fd-btn-secondary !px-3" onClick={onClose} aria-label="Close" disabled={save.isPending}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body space-y-4">
          {kind === "link" ? (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-bold mb-1">Which station?</legend>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={detail.nearby.length ? "Not listed? Find a station by name" : "Find a station by name"}
                  aria-label="Find a station by name"
                />
                {found.isError ? <p className="text-sm" style={{ color: "var(--fd-danger)" }}>{(found.error as Error).message}</p> : null}
                {term.length >= 2 && found.isSuccess && !found.data.stations.length ? <p className="text-sm fd-muted">No station called “{term}”.</p> : null}
                {choices.map((s) => (
                  <label key={s.id} className="flex items-center gap-3 rounded-xl border px-3 py-2 cursor-pointer" style={{ borderColor: s.id === placeId ? "var(--fd-primary)" : "var(--fd-border)", minHeight: "var(--fd-touch)" }}>
                    <input type="radio" name="fd-station" className="!w-5 !min-h-0" checked={s.id === placeId} onChange={() => setPlaceId(s.id)} />
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{s.name}</span>
                      {s.where ? <span className="block text-xs fd-muted truncate">{s.where}</span> : null}
                    </span>
                    <StatusPill status={s.status} />
                    {s.distanceM != null ? <span className="text-sm tabular-nums">{distanceLabel(s.distanceM)}</span> : null}
                  </label>
                ))}
              </fieldset>
              {picked && picked.status !== "verified" ? (
                <p className="text-sm" style={{ color: "var(--fd-warning)" }}>
                  This station isn't verified yet. It will be verified in the same step, so it needs a name, brand and checked pin.
                </p>
              ) : null}
              {hasSpot ? <fieldset className="space-y-2">
                <legend className="text-sm font-bold mb-1">So the next fill here matches by itself</legend>
                <Toggle checked={addAlias} onChange={setAddAlias} label="Add this spot as a GPS alias" />
                <Toggle checked={widenFence} onChange={setWidenFence} label={`Widen its fence to cover the spot${picked?.distanceM != null ? ` (${distanceLabel(picked.distanceM)})` : ""}`} />
                <Toggle checked={movePin} onChange={setMovePin} label="Move its pin to this spot" />
              </fieldset> : null}
            </>
          ) : null}
          {kind === "verify" ? (
            detail.verifyMissing?.length ? (
              <p className="fd-card p-4 text-sm" role="alert">
                Not ready to verify. Missing: {detail.verifyMissing.join(", ")}. Fix these in Stations first.
              </p>
            ) : (
              <p className="text-sm fd-muted">The station passes the checklist: name, brand, pin inside Jamaica and checked, no duplicate within 50 m.</p>
            )
          ) : null}
          {kind === "add" ? (
            <>
              <label className="block text-sm font-bold">
                Station name
                <input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Total Old Harbour" maxLength={120} />
              </label>
              <label className="block text-sm font-bold">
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
              <p className="text-sm fd-muted">The pin goes on the fill spot and counts as checked. The station is verified straight away.</p>
            </>
          ) : null}
          {kind === "not-a-station" ? (
            <p className="text-sm fd-muted">
              The fills go back to their companies with “Roam couldn't match this fill to a station.” They decide the rest.
              {detail.place && detail.place.status !== "verified" ? ` ${detail.place.name} is marked as not a station.` : ""}
            </p>
          ) : null}
          <label className="block text-sm font-bold">
            Why
            <textarea ref={first} className="mt-1" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="What you checked" />
          </label>
          {save.isError ? (
            <p className="text-sm font-semibold" role="alert" style={{ color: "var(--fd-danger)" }}>
              {(save.error as Error).message}
            </p>
          ) : null}
        </div>
        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </button>
          <button
            type="submit"
            className={`fd-btn ${kind === "not-a-station" ? "fd-btn-danger" : "fd-btn-primary"}`}
            disabled={Boolean(missing) || verifyBlocked || save.isPending}
            title={missing ?? undefined}
          >
            {save.isPending ? "Saving…" : TITLES[kind]}
          </button>
        </footer>
      </form>
    </>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-3 cursor-pointer" style={{ minHeight: "var(--fd-touch)" }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-sm">{label}</span>
    </label>
  );
}
