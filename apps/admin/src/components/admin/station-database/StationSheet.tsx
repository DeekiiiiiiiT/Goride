// One station (plan §5.2). Look: Stitch "Fuel control room" station_details/location/prices/fills/history (desktop + phone).
// Desktop: right drawer. Phone: full-screen sheet with a sticky bottom main button; the rest sits behind ⋯.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, X } from "lucide-react";
import { encodePlusCode } from "@roam/platform-ops-ui";
import { LoadError, MoreMenu } from "../fuel-kit/FuelKit";
import { nearbyStations, type StationListRow } from "./stationRegisterApi";
import { getStationFills } from "./stationSheetApi";
import { getPlacePrices } from "../jaa-list/jaaApi";
import { useStationDetail, useStationMutations } from "./useStationList";
import { SheetDetails, SheetFills, SheetHistory, SheetLocation, SheetPrices } from "./StationSheetTabs";
import { VerifySheet } from "./VerifySheet";
import { MergeSheet } from "./MergeSheet";
import "./stationSheet.css";

type Tab = "details" | "location" | "prices" | "fills" | "history";
const TABS: { id: Tab; label: string }[] = [
  { id: "details", label: "Details" },
  { id: "location", label: "Location" },
  { id: "prices", label: "Prices" },
  { id: "fills", label: "Fills" },
  { id: "history", label: "History" },
];
const DETAIL_KEYS = ["name", "brandId", "phone", "address", "parish", "website", "facilities"];
const LOCATION_KEYS = ["lat", "lng", "plusCode", "geofenceM", "pinState", "address"];
const STATUS_WORDS: Record<string, string> = {
  verified: "Verified",
  pending: "Pending",
  learnt: "Pending",
  closed: "Closed",
  not_a_station: "Not a station",
  duplicate: "Duplicate",
  rejected: "Rejected",
  anomaly: "Anomaly",
};

function readTab(): Tab {
  const v = new URLSearchParams(window.location.search).get("sheet");
  return TABS.some((t) => t.id === v) ? (v as Tab) : "details";
}
function writeTab(tab: Tab | null) {
  const url = new URL(window.location.href);
  if (tab) url.searchParams.set("sheet", tab);
  else url.searchParams.delete("sheet");
  window.history.replaceState(window.history.state, "", url);
}

type Ask = { label: string; title: string; changed: Record<string, unknown>; done: string; danger?: boolean };

export function StationSheet({
  id,
  row,
  brands,
  canEdit,
  canVerify,
  onClose,
  onDone,
  onOpenPage,
}: {
  id: string;
  row?: StationListRow;
  brands: { id: string; name: string }[];
  canEdit: boolean;
  canVerify: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  onOpenPage: (page: string, params?: Record<string, string>) => void;
}) {
  const detail = useStationDetail(id);
  const { patch } = useStationMutations();
  const place = detail.data?.place;
  const [tab, setTabState] = useState<Tab>(readTab);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [nearby, setNearby] = useState<{ id: string; name?: string; distance_m?: number }[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [merging, setMerging] = useState<{ keep?: string } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [askReason, setAskReason] = useState("");

  const fills = useQuery({
    queryKey: ["station-register", "fills", id],
    queryFn: () => getStationFills(id),
    enabled: tab === "fills",
    retry: false,
  });
  const jaa = useQuery({ queryKey: ["jaa", "place", id], queryFn: () => getPlacePrices(id), enabled: tab === "prices", retry: false });

  const setTab = useCallback((next: Tab) => {
    setTabState(next);
    writeTab(next);
  }, []);

  useEffect(() => {
    setDraft({});
    setReason("");
    setError("");
    writeTab(readTab());
    return () => writeTab(null);
  }, [id]);

  const busyOverlay = verifying || merging != null || ask != null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyOverlay) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busyOverlay]);

  const lat = Number(draft.lat ?? place?.lat ?? NaN);
  const lng = Number(draft.lng ?? place?.lng ?? NaN);
  const geofence = Number(draft.geofenceM ?? place?.geofence_m ?? row?.geofence_m ?? 150);
  const pinState = String(draft.pinState ?? place?.pin_state ?? row?.pin_state ?? "unchecked");
  const plusCode = String(draft.plusCode ?? place?.plus_code ?? "");
  const address = String(draft.address ?? (place?.address === "Street Address Required" ? "" : place?.address) ?? "");

  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    let stop = false;
    const t = setTimeout(() => {
      nearbyStations(lat, lng, id)
        .then((r) => !stop && setNearby(r.duplicates || []))
        .catch(() => !stop && setNearby([]));
    }, 300);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [lat, lng, id]);

  const change = (next: Record<string, unknown>) => {
    setError("");
    setDraft((cur) => ({ ...cur, ...next }));
  };
  const tabKeys = tab === "details" ? DETAIL_KEYS : tab === "location" ? LOCATION_KEYS : [];
  const changed = useMemo(() => Object.fromEntries(Object.entries(draft).filter(([k]) => tabKeys.includes(k))), [draft, tabKeys]);
  const dirty = Object.keys(changed).length > 0;

  const send = async (body: Record<string, unknown>, why: string, done: string) => {
    if (!why.trim()) {
      setError("Type a reason first.");
      return false;
    }
    setError("");
    try {
      const result = (await patch.mutateAsync({ id, changed: body, reason: why.trim() })) as { ok?: boolean; missing?: string[] };
      if (result && result.ok === false && result.missing?.length) {
        setError(`Saved, but not verified. Still missing: ${result.missing.join(", ")}.`);
        return false;
      }
      onDone(done);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Nothing was changed.");
      return false;
    }
  };

  const save = async () => {
    if (!dirty || patch.isPending) return;
    const ok = await send(changed, reason, tab === "location" ? "Location saved." : "Changes saved.");
    if (ok) {
      setDraft((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !tabKeys.includes(k))));
      setReason("");
    }
  };
  const cancel = () => {
    setDraft((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !tabKeys.includes(k))));
    setReason("");
    setError("");
  };

  const status = String(place?.status ?? row?.status ?? "pending");
  const name = String(draft.name ?? place?.name ?? row?.name ?? "Station");
  const brandName = place?.brand?.name ?? row?.brand_name ?? null;
  const parish = row?.parish_name ?? place?.parish ?? null;
  const isVerified = status === "verified";
  const canCheck = canVerify && (status === "pending" || status === "learnt" || status === "verified");
  const mainLabel = isVerified ? "Re-check" : "Verify";
  const editTab = canEdit && (tab === "details" || tab === "location");

  const menu = [
    { label: "Merge into…", onPick: () => setMerging({}), hidden: !canEdit },
    {
      label: "Mark closed",
      hidden: !canEdit || status === "closed",
      onPick: () => setAsk({ label: "Mark closed", title: `Mark ${name} closed?`, changed: { status: "closed" }, done: `${name} marked closed.` }),
    },
    {
      label: "Not a station",
      danger: true,
      hidden: !canEdit || status === "not_a_station",
      onPick: () => setAsk({ label: "Not a station", title: `${name} is not a station?`, changed: { status: "not_a_station" }, done: `${name} marked not a station.`, danger: true }),
    },
    {
      label: "Demote to pending",
      hidden: !canEdit || !isVerified,
      onPick: () => setAsk({ label: "Demote", title: `Demote ${name} to pending?`, changed: { status: "pending", verifiedAt: null }, done: `${name} is pending again.` }),
    },
  ];
  const hasMenu = menu.some((m) => !m.hidden);

  const reasonBox = editTab ? (
    <label className="st-field mt-4 block">
      <span className="st-label">Reason for change</span>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are you changing this?" rows={3} />
    </label>
  ) : null;

  return (
    <>
      <div className="fd-overlay" onClick={busyOverlay ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-full st-sheet" role="dialog" aria-modal="true" aria-labelledby="st-sheet-title">
        {/* Phone top bar */}
        <div className="fd-sheet-head md:hidden">
          <button type="button" className="fd-icon-btn fd-icon-btn-lg" aria-label="Back" onClick={onClose}>
            <ArrowLeft size={22} />
          </button>
          <p className="fd-heading flex-1 text-center text-xl font-bold">Station</p>
          {hasMenu ? <MoreMenu items={menu} /> : <span className="w-12" aria-hidden />}
        </div>

        <div className="st-head">
          <span className="st-dot" data-status={status} aria-hidden />
          <div className="flex-1 min-w-0">
            <h2 id="st-sheet-title" className="st-title">
              {name}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="st-tag" data-tone={isVerified ? "verified" : status === "pending" || status === "learnt" ? "pending" : undefined}>
                {STATUS_WORDS[status] ?? status}
              </span>
              {brandName ? <span className="st-tag">{brandName}</span> : null}
              {parish ? <span className="st-tag">{parish}</span> : null}
            </div>
          </div>
          <div className="flex items-center gap-2 max-md:hidden">
            {canCheck ? (
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => setVerifying(true)} disabled={!place}>
                {mainLabel}
              </button>
            ) : null}
            {hasMenu ? <MoreMenu items={menu} /> : null}
            <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="st-tabs" role="tablist" aria-label="Station sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`st-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="st-panel"
              className="st-tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="st-body" id="st-panel" role="tabpanel" aria-labelledby={`st-tab-${tab}`}>
          {detail.isError && !place ? (
            <LoadError what="this station" onRetry={() => void detail.refetch()} busy={detail.isFetching} />
          ) : !place && tab !== "fills" ? (
            <div className="space-y-3" aria-busy aria-label="Loading station">
              {[0, 1, 2].map((i) => (
                <div key={i} className="st-card h-[88px] animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {tab === "details" ? (
                <>
                  <SheetDetails row={row} detail={detail.data} draft={draft} brands={brands} canEdit={canEdit} onChange={change} />
                  {reasonBox}
                </>
              ) : null}
              {tab === "location" ? (
                <>
                  <SheetLocation
                    detail={detail.data}
                    canEdit={canEdit}
                    lat={lat}
                    lng={lng}
                    geofence={geofence}
                    pinState={pinState}
                    plusCode={plusCode}
                    address={address}
                    nearby={nearby}
                    onMove={(la, ln) => change({ lat: la, lng: ln, plusCode: encodePlusCode(la, ln, 11), pinState })}
                    onPlusCode={(code, la, ln, addr) => change({ plusCode: code, lat: la, lng: ln, pinState, ...(addr !== undefined ? { address: addr } : {}) })}
                    onAddress={(a) => change({ address: a })}
                    onGeofence={(m) => change({ geofenceM: m })}
                    onPin={(s) => change({ pinState: s })}
                    onAddAlias={() => {
                      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
                      void send({ addAlias: { raw: `${lat.toFixed(6)},${lng.toFixed(6)}`, lat, lng } }, reason, "GPS alias added.").then((ok) => ok && setReason(""));
                    }}
                    onRemoveAlias={(aliasId) => void send({ removeAliasId: aliasId }, reason, "GPS alias removed.").then((ok) => ok && setReason(""))}
                    onMerge={(keep) => setMerging({ keep })}
                  />
                  {canEdit ? <p className="mt-3 text-sm fd-muted">Adding or removing an alias uses the reason below. Add alias saves the pin shown on the map.</p> : null}
                  {reasonBox}
                </>
              ) : null}
              {tab === "prices" ? <SheetPrices detail={detail.data} jaa={jaa.data} jaaFailed={jaa.isError} /> : null}
              {tab === "fills" ? (
                <SheetFills
                  fills={fills.data}
                  error={fills.isError}
                  loading={fills.isFetching}
                  onRetry={() => void fills.refetch()}
                  stationName={name}
                  onOpenCheck={(checkId) => onOpenPage("fuel-station-checks", { check: checkId })}
                />
              ) : null}
              {tab === "history" ? <SheetHistory detail={detail.data} /> : null}
              {error ? (
                <p className="mt-4 rounded-2xl px-4 py-3 font-medium" role="alert" style={{ background: "#ffe4e6", color: "#9f1239" }}>
                  {error}
                </p>
              ) : null}
            </>
          )}
        </div>

        <footer className="st-foot">
          {/* Phone: with nothing changed, the main button is Verify (desktop has it in the header). */}
          {editTab && !dirty && canCheck ? (
            <button type="button" className="fd-btn fd-btn-primary md:hidden" onClick={() => setVerifying(true)} disabled={!place}>
              {mainLabel}
            </button>
          ) : null}
          {editTab ? (
            <>
              <button type="button" className={`fd-btn fd-btn-secondary st-cancel${!dirty && canCheck ? " max-md:hidden" : ""}`} onClick={cancel} disabled={!dirty || patch.isPending}>
                Cancel
              </button>
              <button type="button" className={`fd-btn fd-btn-primary${!dirty && canCheck ? " max-md:hidden" : ""}`} onClick={() => void save()} disabled={!dirty || !reason.trim() || patch.isPending}>
                {patch.isPending ? "Saving…" : tab === "location" ? "Save location" : "Save changes"}
              </button>
            </>
          ) : tab === "prices" ? (
            <>
              {jaa.data?.[0] ? (
                <button type="button" className="fd-btn fd-btn-secondary" onClick={() => onOpenPage("fuel-jaa", { status: "all", site: jaa.data![0].site_id })}>
                  See in JAA list
                </button>
              ) : null}
              <button type="button" className="fd-btn fd-btn-primary" onClick={() => onOpenPage("fuel-price-engine")}>
                Open in Prices
              </button>
            </>
          ) : canCheck ? (
            <button type="button" className="fd-btn fd-btn-primary md:hidden" onClick={() => setVerifying(true)} disabled={!place}>
              {mainLabel}
            </button>
          ) : (
            <button type="button" className="fd-btn fd-btn-secondary md:hidden" onClick={onClose}>
              Close
            </button>
          )}
        </footer>
      </section>

      {verifying ? (
        <VerifySheet
          id={id}
          onClose={() => setVerifying(false)}
          onVerified={(message) => {
            setVerifying(false);
            onDone(message);
          }}
          onFix={(field) => {
            if (field === "pin") setTab("location");
            else if (field === "duplicate") setTab("location");
            else setTab("details");
          }}
        />
      ) : null}

      {merging ? (
        <MergeSheet
          dropId={id}
          keepId={merging.keep}
          onClose={() => setMerging(null)}
          onMerged={(message) => {
            setMerging(null);
            onDone(message);
            onClose();
          }}
        />
      ) : null}

      {ask ? (
        <>
          <div className="fd-overlay" style={{ zIndex: 204 }} onClick={() => setAsk(null)} aria-hidden />
          <section className="fd-sheet fd-sheet-small" style={{ zIndex: 205 }} role="dialog" aria-modal="true" aria-labelledby="st-ask-title">
            <div className="fd-grabber" aria-hidden />
            <header className="fd-sheet-head">
              <h2 id="st-ask-title" className="fd-heading flex-1 text-xl font-bold">
                {ask.title}
              </h2>
              <button type="button" className="fd-icon-btn" aria-label="Close" onClick={() => setAsk(null)}>
                <X size={20} />
              </button>
            </header>
            <div className="fd-sheet-body space-y-3">
              <label className="block">
                <span className="fd-label">Reason</span>
                <textarea className="mt-1" rows={3} value={askReason} onChange={(e) => setAskReason(e.target.value)} placeholder="Why?" autoFocus />
              </label>
              {error ? (
                <div className="fd-note" data-tone="danger" role="alert">
                  <span>{error}</span>
                </div>
              ) : null}
            </div>
            <footer className="fd-sheet-foot">
              <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setAsk(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={ask.danger ? "fd-btn fd-btn-danger-solid" : "fd-btn fd-btn-primary"}
                disabled={!askReason.trim() || patch.isPending}
                onClick={() =>
                  void send(ask.changed, askReason, ask.done).then((ok) => {
                    if (ok) {
                      setAsk(null);
                      setAskReason("");
                    }
                  })
                }
              >
                {patch.isPending ? "Saving…" : ask.label}
              </button>
            </footer>
          </section>
        </>
      ) : null}
    </>
  );
}
