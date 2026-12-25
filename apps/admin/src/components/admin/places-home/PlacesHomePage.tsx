// Stitch: places_and_maps_home (web), home (phone)
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Lock, RefreshCw, WifiOff } from "lucide-react";
import { AREA_ICON, PlaceIcon, WORK_ICON, iconFor, loadPlaceLists, typeTint } from "@roam/platform-ops-ui";
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { fetchShapes } from "../world-maps/jamaica-map/jamaicaMapApi";
import { ParishMap } from "./ParishMap";
import { usePlacesOverview } from "./PlacesFrame";
import type { PlacesOverview } from "./placesHomeApi";
import { changeIcon, changeTitle, clock, dayMonth, needs, wholePercent, whenLabel } from "./placesHomeFormat";

type Go = (page: string, params?: Record<string, string>) => void;

export function PlacesHomePage({ onNavigate, accessToken, canWrite }: { onNavigate: Go; accessToken: string; canWrite: boolean }) {
  const query = usePlacesOverview();
  // The owner's own pictures for each type. Without them the built-in ones show.
  useQuery({ queryKey: ["places-taxonomy", API_ENDPOINTS.explorer], queryFn: () => loadPlaceLists(API_ENDPOINTS.explorer, async () => accessToken), enabled: Boolean(accessToken), staleTime: 600_000 });
  const data = query.data;
  const again = () => void query.refetch();
  return (
    <>
      <header className="pm-head">
        <div className="pm-titlerow">
          <h1>Places and Maps</h1>
          {canWrite ? null : <span className="pm-chip"><Lock size={14} aria-hidden="true" />View only</span>}
        </div>
        <div className="pm-headside">
          {data ? <span className="pm-quiet">Updated {clock(data.generated_at)}</span> : null}
          <button type="button" className="pm-iconbtn pm-round" aria-label="Refresh" disabled={query.isFetching} onClick={again}>
            <RefreshCw size={20} className={query.isFetching ? "pm-turn" : undefined} />
          </button>
        </div>
      </header>
      {data ? <Loaded data={data} accessToken={accessToken} go={onNavigate} /> : query.isError ? (
        <section className="pm-panel pm-empty" role="alert">
          <PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" />
          <h2>Couldn't load Places and Maps</h2>
          <p>Nothing was changed</p>
          <button type="button" className="pm-btn pm-btn-main" disabled={query.isFetching} onClick={again}>Try again</button>
        </section>
      ) : <Loading />}
      {data && query.isError ? (
        <div className="pm-float" role="status">
          <WifiOff size={18} aria-hidden="true" />
          <span>{navigator.onLine ? "Couldn't refresh" : "Offline"} · showing {clock(data.generated_at)}</span>
          <button type="button" className="pm-btn" disabled={query.isFetching} onClick={again}>Retry</button>
        </div>
      ) : null}
    </>
  );
}

function Loaded({ data, accessToken, go }: { data: PlacesOverview; accessToken: string; go: Go }) {
  const { places, map } = data;
  const work = needs(data);
  const checked = data.places_quality.rules.find((rule) => rule.key === "pin_checked")?.pass ?? 0;
  const areas = map.areas.country + map.areas.parish + map.areas.town + map.areas.community;
  const levels = [["country", "countries"], ["parish", "parishes"], ["town", "towns"], ["community", "communities"]] as const;
  const shapes = useQuery({ queryKey: ["parish-outline"], queryFn: () => fetchShapes(accessToken, { levels: "1", tolerance: "0.0005" }), enabled: Boolean(accessToken), staleTime: Infinity, retry: 1 });
  return (
    <>
      <div className="pm-numbers" role="group" aria-label="Totals" tabIndex={0}>
        <Card icon={WORK_ICON.places} value={places.total} label="Places">
          <span className="pm-bar"><span style={{ width: `${wholePercent(places.verified, places.total)}%` }} /></span>
          <small>{places.verified.toLocaleString("en-US")} verified</small>
        </Card>
        <Card icon={WORK_ICON.onPlug} value={places.on_plug} label="On Roam Plug" />
        <Card icon={WORK_ICON.pinChecked} colour="#f8cecc" value={wholePercent(checked, places.total)} unit="%" label="Pins checked">
          <small>{checked.toLocaleString("en-US")} of {places.total.toLocaleString("en-US")}</small>
        </Card>
        <Card icon={AREA_ICON[0]} value={areas} label="Areas on the map" />
      </div>

      <div className="pm-homegrid">
        <section className="pm-panel pm-block" aria-label="Needs you">
          <h2>Needs you {work.length ? <span className="pm-tabcount">{work.length}</span> : null}</h2>
          {work.length ? (
            <ul className="pm-needs">
              {work.map((row) => (
                <li key={row.key}>
                  <button type="button" className="pm-need" onClick={() => go(row.page, row.params)}>
                    <PlaceIcon name={row.icon} colour={row.tint} />
                    <span className="pm-needtext"><strong>{row.title}</strong>{row.detail ? <small>{row.detail}</small> : null}</span>
                    <b>{row.count.toLocaleString("en-US")}</b>
                    <span className="pm-btn" aria-hidden="true">{row.action}</span>
                    <ChevronRight className="pm-needchev" size={20} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="pm-empty">
              <PlaceIcon name={WORK_ICON.allDone} colour="#d5e8d4" size="hero" />
              <h3>All caught up</h3>
              <p>Nothing is waiting for you</p>
            </div>
          )}
        </section>

        <section className="pm-panel pm-block" aria-label="Jamaica map">
          <h2>Jamaica map</h2>
          <div className="pm-sea">{shapes.data ? <ParishMap shapes={shapes.data} /> : null}</div>
          <ul className="pm-levels">
            {levels.map(([one, many], level) => (
              <li key={one}>
                <PlaceIcon name={AREA_ICON[level]} size="small" />
                <span><b>{map.areas[one].toLocaleString("en-US")}</b> {map.areas[one] === 1 ? one : many}</span>
              </li>
            ))}
          </ul>
          <div className="pm-mapfoot">
            <span className="pm-quiet">{map.last_publish_at ? `Last published ${dayMonth(map.last_publish_at)}` : "Nothing published yet"}</span>
            <button type="button" className="pm-btn" onClick={() => go("world-jamaica")}>Open map</button>
          </div>
        </section>
      </div>

      {places.by_type.length ? (
        <section className="pm-panel pm-block" aria-label="Places by type">
          <h2>Places by type</h2>
          <ul className="pm-types">
            {places.by_type.map((row) => (
              <li key={row.type}>
                <button type="button" onClick={() => go("places-register", { type: row.type })}>
                  <PlaceIcon name={iconFor("place_type", row.type)} colour={typeTint(row.type)} size="type" />
                  <span>{row.label}</span>
                  <b>{row.count.toLocaleString("en-US")}</b>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.latest.length ? (
        <section className="pm-panel pm-block" aria-label="Latest changes">
          <h2>Latest changes</h2>
          <ul className="pm-latest">
            {data.latest.map((row) => {
              const picture = changeIcon(row);
              return (
                <li key={`${row.kind}${row.ref || row.name}${row.at}`}>
                  <PlaceIcon name={picture || iconFor("place_type", row.type || "")} colour={picture ? undefined : typeTint(row.type || "")} size="small" />
                  <span>{changeTitle(row)}</span>
                  <time dateTime={row.at}>{whenLabel(row.at, data.generated_at)}</time>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Card({ icon, colour, value, unit = "", label, children }: { icon: string; colour?: string; value: number; unit?: string; label: string; children?: ReactNode }) {
  return (
    <div className="pm-panel pm-number">
      <PlaceIcon name={icon} colour={colour} />
      <div><strong><CountUp to={value} />{unit}</strong><span>{label}</span></div>
      {children ? <div className="pm-numberfoot">{children}</div> : null}
    </div>
  );
}

/** Counts up once when the page first opens; later changes just show. */
function CountUp({ to }: { to: number }) {
  const [now, setNow] = useState(() => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? to : 0));
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setNow(to); return; }
    let frame = 0;
    const start = performance.now();
    const step = (time: number) => {
      const part = Math.min(1, Math.max(0, (time - start) / 500));
      setNow(Math.round(to * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(step); else setDone(true);
    };
    frame = requestAnimationFrame(step);
    // A page in a hidden tab gets no frames: make sure the real number still lands.
    const sure = window.setTimeout(() => { setNow(to); setDone(true); }, 700);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(sure); };
  }, [to]);
  return <>{now.toLocaleString("en-US")}</>;
}

function Loading() {
  return (
    <div className="pm-loading" role="status" aria-label="Loading">
      <div className="pm-numbers">{[1, 2, 3, 4].map((n) => <div key={n} className="pm-skel pm-number" />)}</div>
      <div className="pm-homegrid"><div className="pm-skel" style={{ height: 460 }} /><div className="pm-skel" style={{ height: 460 }} /></div>
    </div>
  );
}
