/** The address is the state: which list, which group, which tab and which form is open. */
import { useCallback, useEffect, useState } from "react";

export type PlatformsForm = "" | "family" | "add" | "share" | "change";
export type PlatformsPlace = { list: "sisters" | "alone"; q: string; makers: string[]; platform: string; tab: "cars" | "shared"; form: PlatformsForm; link: string };
const FORMS: string[] = ["family", "add", "share", "change"];

export function readPlace(search = window.location.search): PlatformsPlace {
  const p = new URLSearchParams(search);
  const form = p.get("do") ?? "";
  return {
    list: p.get("list") === "alone" ? "alone" : "sisters",
    q: p.get("q") ?? "",
    makers: p.getAll("make").filter(Boolean),
    platform: p.get("platform") ?? "",
    tab: p.get("tab") === "shared" ? "shared" : "cars",
    form: (FORMS.includes(form) ? form : "") as PlatformsForm,
    link: p.get("link") ?? "",
  };
}
export function placeSearch(place: PlatformsPlace): string {
  const p = new URLSearchParams({ page: "platforms" });
  if (place.list === "alone") p.set("list", "alone");
  if (place.q) p.set("q", place.q);
  for (const make of place.makers) p.append("make", make);
  if (place.platform) p.set("platform", place.platform);
  if (place.platform && place.tab === "shared") p.set("tab", "shared");
  if (place.form) p.set("do", place.form);
  if (place.form === "change" && place.link) p.set("link", place.link);
  return `?${p}`;
}

export function usePlatformsPlace() {
  const [place, setPlace] = useState(readPlace);
  useEffect(() => {
    const read = () => { if (new URLSearchParams(window.location.search).get("page") === "platforms") setPlace(readPlace()); };
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  const go = useCallback((patch: Partial<PlatformsPlace>, mode: "push" | "replace" = "push") => {
    const next = { ...readPlace(), ...patch };
    const url = `${window.location.pathname}${placeSearch(next)}`;
    if (mode === "replace") window.history.replaceState(window.history.state, "", url);
    // "opened": this step was opened from inside the page, so Back can simply go back to it.
    else window.history.pushState({ page: "platforms", opened: true }, "", url);
    setPlace(next);
  }, []);
  /** Close a form or a group: back where the person was, or up one level when the link was opened directly. */
  const up = useCallback((patch: Partial<PlatformsPlace>) => {
    if ((window.history.state as { opened?: boolean } | null)?.opened) window.history.back();
    else go(patch, "replace");
  }, [go]);
  return { place, go, up };
}
