/** The address is the state: which list, which car, which stop, and the pages behind ⋯. Old addresses still land in the right place. */
import { useCallback, useEffect, useState } from "react";
import type { Stop } from "./carJobsApi";

export const PAGE = "pending-motor-vehicles";
/** research = every row Roam ever looked up; other = questions on no job's car; settings; and for one car: questions, history, versions. */
const VIEWS = ["research", "other", "settings", "questions", "history", "versions"] as const;
export type View = "" | (typeof VIEWS)[number];
export type JobsPlace = { list: "needs" | "history"; q: string; job: string; stop: Stop | ""; view: View; waiting: string; app: "plug" | "fleet"; rows: "parts" | "cars" };
const STOPS = ["car", "book", "page", "parts"];

export function readPlace(search = window.location.search): JobsPlace {
  const p = new URLSearchParams(search);
  const tab = p.get("tab") ?? "";
  const view = p.get("view") ?? "";
  const stop = p.get("stop") ?? "";
  return {
    list: p.get("list") === "history" ? "history" : "needs",
    q: p.get("q") ?? "",
    job: p.get("job") ?? "",
    stop: (STOPS.includes(stop) ? stop : "") as Stop | "",
    // Before 31 Dec 2026 the page had four tabs. "Matches to check" moved to Data quality (see movedTo).
    view: (VIEWS.includes(view as (typeof VIEWS)[number]) ? view : tab === "settings" ? "settings" : tab === "parts" ? "research" : "") as View,
    waiting: p.get("car") ?? "",
    app: p.get("app") === "fleet" ? "fleet" : "plug",
    rows: p.get("rows") === "cars" ? "cars" : "parts",
  };
}
export function placeSearch(place: JobsPlace): string {
  const p = new URLSearchParams({ page: PAGE });
  if (place.waiting) { p.set("car", place.waiting); if (place.app === "fleet") p.set("app", "fleet"); return `?${p}`; }
  if (place.job) p.set("job", place.job);
  else {
    if (place.list === "history") p.set("list", "history");
    if (place.q) p.set("q", place.q);
  }
  if (place.view) { p.set("view", place.view); if (place.rows === "cars") p.set("rows", "cars"); }
  else if (place.job && place.stop) p.set("stop", place.stop);
  return `?${p}`;
}
/** The old "Matches to check" tab, now in Data quality. */
export function movedTo(search = window.location.search): string | null {
  const p = new URLSearchParams(search);
  if (p.get("page") !== PAGE || p.get("tab") !== "conflicts") return null;
  const to = new URLSearchParams({ page: "catalog-quality", view: "matches" });
  const vehicle = p.get("vehicle");
  if (vehicle) to.set("vehicle", vehicle);
  return `?${to}`;
}

export type Go = (patch: Partial<JobsPlace>, mode?: "push" | "replace") => void;
export function useJobsPlace() {
  const [place, setPlace] = useState(readPlace);
  useEffect(() => {
    const read = () => { if (new URLSearchParams(window.location.search).get("page") === PAGE) setPlace(readPlace()); };
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  const go = useCallback<Go>((patch, mode = "push") => {
    const next = { ...readPlace(), ...patch };
    const url = `${window.location.pathname}${placeSearch(next)}`;
    if (mode === "replace") window.history.replaceState(window.history.state, "", url);
    // "opened": this step was opened from inside the page, so Back can simply go back to it.
    else { window.history.pushState({ page: PAGE, opened: true }, "", url); window.scrollTo(0, 0); }
    setPlace(next);
  }, []);
  /** Back where the person was, or up one level when the link was opened directly. */
  const up = useCallback((patch: Partial<JobsPlace>) => {
    if ((window.history.state as { opened?: boolean } | null)?.opened) window.history.back();
    else go(patch, "replace");
  }, [go]);
  return { place, go, up };
}
