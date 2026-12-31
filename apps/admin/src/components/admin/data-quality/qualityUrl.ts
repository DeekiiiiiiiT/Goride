/** The address is the state: which list is open, inside it which maker, and which window. */
import { useCallback, useEffect, useState } from "react";

export const PAGE = "catalog-quality";
export const VIEWS = ["parts", "gone", "twice", "in-use", "makers", "matches", "gap"] as const;
export type View = "" | (typeof VIEWS)[number];
export const GAP_IDS = ["manual", "years", "frame", "parts", "numbers"] as const;
export type GapId = (typeof GAP_IDS)[number];
export type QualityPlace = { tab: "fix" | "missing"; view: View; gap: GapId; make: string; joined: boolean; q: string; open: string; vehicle: string };

const oneOf = <T extends string>(list: readonly T[], value: string | null): T | undefined => list.find((x) => x === value);

export function readPlace(search = window.location.search): QualityPlace {
  const p = new URLSearchParams(search);
  const view = oneOf(VIEWS, p.get("view")) ?? "";
  return {
    tab: p.get("tab") === "missing" || view === "gap" ? "missing" : "fix",
    view,
    gap: oneOf(GAP_IDS, p.get("gap")) ?? "manual",
    make: view === "gap" ? p.get("make") ?? "" : "",
    joined: p.get("joined") === "1",
    q: p.get("q") ?? "",
    open: p.get("open") ?? "",
    vehicle: view === "matches" ? p.get("vehicle") ?? "" : "",
  };
}
export function placeSearch(place: QualityPlace): string {
  const p = new URLSearchParams({ page: PAGE });
  if (place.view) p.set("view", place.view);
  else if (place.tab === "missing") p.set("tab", "missing");
  if (place.view === "gap") {
    p.set("gap", place.gap);
    if (place.make) p.set("make", place.make);
  }
  if (place.view === "twice" && place.joined) p.set("joined", "1");
  if (place.view && place.q) p.set("q", place.q);
  if (place.view === "matches" && place.vehicle) p.set("vehicle", place.vehicle);
  if (place.open) p.set("open", place.open);
  return `?${p}`;
}

export type Go = (patch: Partial<QualityPlace>, mode?: "push" | "replace") => void;
export function useQualityPlace() {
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
    else window.history.pushState({ page: PAGE, opened: true }, "", url);
    setPlace(next);
  }, []);
  /** Back where the person was, or up one level when the link was opened directly. */
  const up = useCallback<(patch: Partial<QualityPlace>) => void>((patch) => {
    if ((window.history.state as { opened?: boolean } | null)?.opened) window.history.back();
    else go(patch, "replace");
  }, [go]);
  return { place, go, up };
}
