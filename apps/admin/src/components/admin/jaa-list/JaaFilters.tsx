// Filters (phone): Stitch "JAA list: filters (bottom sheet)".
import { useEffect } from "react";
import { X } from "lucide-react";
import type { JaaBadge } from "./jaaApi";
import { BADGE_WORD, tidyWords } from "./jaaFormat";

export const SORTS = [
  { v: "match", l: "Looks like yours first" },
  { v: "parish", l: "Parish" },
  { v: "name", l: "Name" },
];

/** "Gone" isn't offered: a station that left JAA's list only shows once it is answered. */
export const MATCHES: { v: JaaBadge; l: string }[] = (["yours", "maybe", "new", "shared"] as JaaBadge[]).map((v) => ({ v, l: BADGE_WORD[v] }));

export function JaaFilters({
  parish,
  company,
  sort,
  badge,
  parishes,
  companies,
  total,
  onChange,
  onReset,
  onClose,
}: {
  parish: string;
  /** Left out on Prices, which filters by parish only. */
  company?: string;
  sort?: string;
  /** Left out unless the list shows unanswered stations. */
  badge?: string;
  parishes: string[];
  companies?: string[];
  total: number;
  onChange: (next: { parish?: string; company?: string; sort?: string; badge?: string }) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <>
      <div className="fd-overlay" onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-labelledby="jl-filter-title">
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <h2 id="jl-filter-title" className="flex-1 text-2xl font-extrabold">
            Filters
          </h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body space-y-4">
          <label className="fd-selectrow">
            <span className="font-semibold">Parish</span>
            <select value={parish} onChange={(e) => onChange({ parish: e.target.value })}>
              <option value="">All</option>
              {parishes.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          {company !== undefined ? (
            <label className="fd-selectrow">
              <span className="font-semibold">Brand</span>
              <select value={company} onChange={(e) => onChange({ company: e.target.value })}>
                <option value="">All</option>
                {(companies ?? []).map((c) => (
                  <option key={c} value={c}>
                    {tidyWords(c)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {badge !== undefined ? (
            <fieldset>
              <legend className="fd-label mb-2">Match</legend>
              <div className="flex flex-wrap gap-2">
                {[{ v: "", l: "All" }, ...MATCHES].map((m) => (
                  <button key={m.v} type="button" className="fd-chip" aria-pressed={badge === m.v} onClick={() => onChange({ badge: m.v })}>
                    {m.l}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
          {sort !== undefined ? (
            <fieldset>
              <legend className="fd-label mb-2">Order</legend>
              <div className="flex flex-wrap gap-2">
                {SORTS.map((s) => (
                  <button key={s.v} type="button" className="fd-chip" aria-pressed={sort === s.v} onClick={() => onChange({ sort: s.v })}>
                    {s.l}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
        </div>
        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onReset}>
            Reset
          </button>
          <button type="button" className="fd-btn fd-btn-primary !flex-[2]" onClick={onClose}>
            Show {total === 1 ? "1 station" : `${total} stations`}
          </button>
        </footer>
      </section>
    </>
  );
}
