// Asks the "Roam JAA prices" browser extension (apps/jaa-prices-extension) for the file. It hands back the file's
// text; checking and saving go the same way as a file staff choose themselves.
export type PullStep = "opened" | "sign_in" | "reading";
const CHANNEL = "roam-jaa";
const WHY: Record<string, string> = {
  closed: "The JAA tab was closed. Nothing was saved.",
  site_down: "JAA's website didn't answer. Try again in a few minutes.",
  changed: "Roam couldn't read JAA's page. Download the file from JAA and choose it here.",
  reload: "The JAA extension was updated or turned off. Reload this page and try again.",
};

export const canPull = () => typeof document !== "undefined" && Boolean(document.documentElement.dataset.roamJaa);

/** Opens JAA in a new tab. Staff sign in there if JAA asks. The returned function stops it. */
export function pullFromJaa(on: { step: (s: PullStep) => void; file: (csv: string) => void; fail: (message: string) => void }): () => void {
  const id = crypto.randomUUID();
  const post = (type: "START" | "STOP") => window.postMessage({ channel: CHANNEL, to: "extension", type, id }, window.location.origin);
  const end = () => {
    clearTimeout(silent);
    window.removeEventListener("message", hear);
  };
  const silent = setTimeout(() => {
    end();
    on.fail(WHY.reload);
  }, 5000);
  function hear(e: MessageEvent) {
    const m = e.data;
    if (e.source !== window || e.origin !== window.location.origin || m?.channel !== CHANNEL || m.to !== "page" || m.id !== id) return;
    clearTimeout(silent);
    if (m.type === "STEP") return on.step(m.step);
    if (m.type !== "DONE") return;
    end();
    if (typeof m.csv === "string") on.file(m.csv);
    else on.fail(WHY[m.reason] ?? WHY.changed);
  }
  window.addEventListener("message", hear);
  post("START");
  return () => {
    end();
    post("STOP");
  };
}
