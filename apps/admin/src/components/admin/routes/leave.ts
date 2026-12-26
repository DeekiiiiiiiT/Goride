import { useEffect, useSyncExternalStore } from "react";

/** One question before work that isn't saved is lost: from a button, the menu, the browser's Back, or closing the page. */
let dirty = false;
let pending: (() => void) | null = null;
const heard = new Set<() => void>();
const say = () => heard.forEach((tell) => tell());

/** Runs it now, or after "Leave" when something isn't saved. */
export function leave(go: () => void) {
  if (!dirty) { go(); return; }
  pending = go;
  say();
}
export const usePending = () => useSyncExternalStore((tell) => { heard.add(tell); return () => { heard.delete(tell); }; }, () => pending);
export function answerLeave(yes: boolean) {
  const go = pending;
  pending = null;
  if (yes) dirty = false;
  say();
  if (yes) go?.();
}

/** Where the unsaved work is, to go back to when the browser's Back is not wanted after all. */
let here = { url: "", state: null as unknown };
// Added when the app starts, before any page listens, so a page never moves before the question is answered.
if (typeof window !== "undefined") window.addEventListener("popstate", (event) => {
  if (!dirty) return;
  event.stopImmediatePropagation();
  window.history.pushState(here.state, "", here.url);
  leave(() => window.history.back());
}, true);

export function useUnsaved(on: boolean) {
  useEffect(() => {
    dirty = on;
    if (!on) return;
    here = { url: window.location.href, state: window.history.state };
    const closing = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener("beforeunload", closing);
    return () => { dirty = false; window.removeEventListener("beforeunload", closing); };
  }, [on]);
}
