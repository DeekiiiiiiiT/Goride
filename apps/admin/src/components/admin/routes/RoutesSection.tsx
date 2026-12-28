// Stitch: Dominion routes and fares (docs/plans/roam-plug-revamp.md §23)
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { useAddress } from "@roam/platform-ops-ui";
import "@roam/platform-ops-ui/places/register/places.css";
import "./routes.css";
import { leave } from "./leave";
import { useCountries, type Country } from "./roadApi";
import { Note, Shown } from "./roadParts";
import { RoutesHome } from "./RoutesHome";
import { RoutesList } from "./RoutesList";
import { RoutePage } from "./RoutePage";
import { StandPage } from "./StandPage";
import { PinStand } from "./PinStand";
import { CentrePage } from "./CentrePage";
import { loadPins, saidIt, sendPins, usePins } from "./pins";
import { UploadRoutes } from "./UploadRoutes";
import { Authority } from "./Authority";
import { Buses } from "./Buses";
import { BusChanges } from "./BusChanges";
import { BusList } from "./BusList";
import { BusPage } from "./BusPage";
import { BusStops } from "./BusStops";
import { FaresToCheck, PlaceReports, RouteIdeas } from "./SentIn";

export type Page = {
  country: Country; f: Record<string, string>; /** Opens another page of this section; Back comes back here. */ open: (next: Record<string, string>) => void; /** Changes a filter without a new page. */ change: (next: Record<string, string>) => void;
  back: () => void; say: (text: string) => void; /** After a save: everything on screen is read again. */ fresh: () => Promise<void>; canEdit: boolean; owner: boolean;
};
const EMPTY = { view: "", id: "", way: "", stand: "", q: "", town: "", type: "", state: "", p: "1" };
const KEY = "dominion_routes_country";

export function RoutesSection({ role }: { role: string | null | undefined }) {
  const { filters, go } = useAddress(EMPTY, "id"), client = useQueryClient(), all = useCountries();
  const [code, setCode] = useState(() => { try { return localStorage.getItem(KEY) || "JM"; } catch { return "JM"; } }), [note, setNote] = useState("");
  const inside = useRef(0);
  useEffect(() => { const popped = () => { inside.current = Math.max(0, inside.current - 1); }; window.addEventListener("popstate", popped); return () => window.removeEventListener("popstate", popped); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [filters.view, filters.id, filters.stand, filters.view === "pin" ? filters.p : ""]);
  const open = useCallback((next: Record<string, string>) => leave(() => { inside.current += 1; go({ ...EMPTY, ...next }, true); }), [go]);
  const change = useCallback((next: Record<string, string>) => go({ p: "1", ...next }), [go]);
  const back = useCallback(() => { if (inside.current > 0) window.history.back(); else go({ ...EMPTY, view: filters.view === "route" ? "list" : filters.view === "busstops" || filters.view === "buslist" || filters.view === "buschanges" ? "buses" : filters.view === "bus" ? "buslist" : (filters.view === "pin" && filters.id) || filters.view === "centre" ? "pin" : "" }); }, [filters.view, go]);
  const fresh = useCallback(async () => { await client.invalidateQueries({ queryKey: ["road"] }); }, [client]);
  const quiet = useCallback(() => setNote(""), []);
  const { pins, centres, last } = usePins(), waiting = Boolean(pins) && (pins!.some((p) => p.state === "waiting") || centres.some((c) => !c.why));
  useEffect(() => { void loadPins(); }, []);
  useEffect(() => { if (last) { setNote(last); saidIt(); } }, [last]);
  // Stands kept on this phone go by themselves: when the signal is back, and every half minute while one waits.
  useEffect(() => {
    if (!waiting) return;
    const send = () => { void sendPins(fresh); }, every = window.setInterval(send, 30_000);
    send(); window.addEventListener("online", send);
    return () => { window.clearInterval(every); window.removeEventListener("online", send); };
  }, [waiting, fresh]);
  const country = all.countries?.find((c) => c.code === code) || all.countries?.[0];
  return (
    <>
      <Shown query={all}>
        {country ? (() => {
          const page: Page = { country, f: filters, open, change, back, say: setNote, fresh, canEdit: dominionCan(role, "stations.edit"), owner: dominionCan(role, "fuel.settings") };
          switch (filters.view) {
            case "list": return <RoutesList {...page} />;
            case "route": return <RoutePage key={filters.id} {...page} countries={all.countries!} />;
            case "stand": return <StandPage key={filters.stand} {...page} />;
            case "pin": return <PinStand {...page} />;
            case "centre": return <CentrePage key={filters.id} {...page} />;
            case "upload": return <UploadRoutes {...page} />;
            case "authority": return <Authority {...page} />;
            case "buses": return <Buses {...page} />;
            case "buslist": return <BusList {...page} />;
            case "bus": return <BusPage key={filters.id} {...page} />;
            case "busstops": return <BusStops {...page} />;
            case "buschanges": return <BusChanges key={filters.state === "away" ? "away" : ""} {...page} />;
            case "fares": return <FaresToCheck {...page} />;
            case "reports": return <PlaceReports {...page} />;
            case "ideas": return <RouteIdeas {...page} />;
            default: return <RoutesHome {...page} countries={all.countries!} onCountry={(next) => { try { localStorage.setItem(KEY, next); } catch { /* private window */ } setCode(next); }} />;
          }
        })() : null}
      </Shown>
      {note ? <Note text={note} onClose={quiet} /> : null}
    </>
  );
}
