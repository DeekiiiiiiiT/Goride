// Prices › Reporters (plan §5.5). Look: Stitch "Fuel control room" prices_reporters (desktop table, phone cards).
// Reporters are only ever shown by their short code: never a name, id, company or car.
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Search, Users, X } from "lucide-react";
import { ListSkeleton, LoadError, MoreMenu, NoMatch, SheetLayer, StateCard } from "../fuel-kit/FuelKit";
import { SOURCE_CHOICES, SOURCE_WORD, priceKeys, resetTrust, useReporters, type Reporter } from "./pricesApi";
import "./pricesTabs.css";

const TRUST_CHOICES = [
  { v: "", l: "All" },
  { v: "low", l: "Low (under 1.0)" },
  { v: "normal", l: "Normal (1.0 and up)" },
];

const shortCode = (code: string) => code.replace(/^R-/i, "");
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

export function PricesReporters({ canOwner, onToast }: { canOwner: boolean; onToast: (m: string) => void }) {
  const reporters = useReporters();
  const [source, setSource] = useState("");
  const [trust, setTrust] = useState("");
  const [search, setSearch] = useState("");
  const [resetting, setResetting] = useState<Reporter | null>(null);

  const all = reporters.data?.items ?? [];
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^r-/, "");
    return all.filter(
      (r) =>
        (!source || r.source === source) &&
        (!trust || (trust === "low" ? r.trust_weight < 1 : r.trust_weight >= 1)) &&
        (!q || shortCode(r.reporter_code).toLowerCase().includes(q)),
    );
  }, [all, source, trust, search]);

  const reset = () => {
    setSource("");
    setTrust("");
    setSearch("");
  };
  const menu = (r: Reporter) => (canOwner ? <MoreMenu label={`More for reporter ${shortCode(r.reporter_code)}`} items={[{ label: "Reset trust", onPick: () => setResetting(r) }]} /> : null);

  return (
    <div className="space-y-4">
      <section className="fd-card fd-panel !p-4 md:!p-5 relative z-20" aria-label="Search and filters">
        <div className="flex flex-wrap items-center gap-3">
          <div className="pt-chips flex-1 min-w-0" role="group" aria-label="Source">
            {SOURCE_CHOICES.map((c) => (
              <button key={c.v || "all"} type="button" className="fd-chip" aria-pressed={source === c.v} onClick={() => setSource(c.v)}>
                {c.l}
              </button>
            ))}
          </div>
          <label className="fd-pillselect" data-on={trust ? true : undefined}>
            <select value={trust} onChange={(e) => setTrust(e.target.value)} aria-label="Trust">
              {TRUST_CHOICES.map((c) => (
                <option key={c.v || "all"} value={c.v}>
                  Trust: {c.l}
                </option>
              ))}
            </select>
            <span aria-hidden>Trust: {TRUST_CHOICES.find((c) => c.v === trust)?.l ?? "All"}</span>
          </label>
          <label className="fd-search w-full md:w-[320px]">
            <Search size={20} aria-hidden />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reporter code" aria-label="Search reporter code" />
            {search ? (
              <button type="button" className="fd-icon-btn !h-9 !w-9" aria-label="Clear search" onClick={() => setSearch("")}>
                <X size={16} />
              </button>
            ) : null}
          </label>
        </div>
      </section>

      {reporters.isError && !reporters.data ? (
        <LoadError what="reporters" onRetry={() => void reporters.refetch()} busy={reporters.isFetching} />
      ) : !reporters.data ? (
        <ListSkeleton label="Loading reporters" rows={4} />
      ) : !all.length ? (
        <StateCard tone="muted" icon={<Users size={28} />} title="No reporters yet" text="Reporters show here after their first price report." />
      ) : !rows.length ? (
        <NoMatch onReset={reset} what="reporters" />
      ) : (
        <section className="fd-card fd-panel !p-3 md:!p-5 max-lg:!bg-transparent max-lg:!border-0 max-lg:!shadow-none max-lg:!p-0" aria-label="Reporters">
          {reporters.isError ? (
            <p role="alert" className="mb-3 text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
              Couldn't refresh. Showing the last list.
            </p>
          ) : null}
          <div className="pt-rep-head" aria-hidden>
            <span>Reporter</span>
            <span>Source</span>
            <span>Reports</span>
            <span>Accepted</span>
            <span>Rejected (all time)</span>
            <span>Trust</span>
            <span />
          </div>
          <ul className="pt-rep-list">
            {rows.map((r) => {
              const code = shortCode(r.reporter_code);
              return (
                <li key={r.reporter_code}>
                  {/* Desktop row */}
                  <div className="pt-rep-row">
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="pt-avatar" aria-hidden>
                        {code.slice(0, 2)}
                      </span>
                      <span className="font-semibold truncate">{code}</span>
                    </span>
                    <span>{SOURCE_WORD[r.source] ?? r.source}</span>
                    <span>{r.reports}</span>
                    <span>{pct(r.accepted, r.reports)}</span>
                    <span>{pct(r.owner_rejected, r.reports)}</span>
                    <TrustBar value={r.trust_weight} />
                    <span className="flex justify-end">{menu(r)}</span>
                  </div>
                  {/* Phone and tablet card */}
                  <div className="pt-rep-card">
                    <span className="pt-avatar" aria-hidden>
                      {code.slice(0, 2)}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-lg font-bold fd-heading">
                        {code} · {SOURCE_WORD[r.source] ?? r.source}
                      </p>
                      <p className="fd-muted text-[15px]">{cardLine(r)}</p>
                      <div className="mt-2">
                        <TrustBar value={r.trust_weight} />
                      </div>
                    </div>
                    {menu(r)}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {resetting ? (
        <SheetLayer>
          <ResetTrustSheet
            reporter={resetting}
            onClose={() => setResetting(null)}
            onDone={() => {
              setResetting(null);
              onToast("Trust reset.");
            }}
          />
        </SheetLayer>
      ) : null}
    </div>
  );
}

function cardLine(r: Reporter) {
  const parts = [`${r.reports} ${r.reports === 1 ? "report" : "reports"}`];
  if (r.reports > 0) {
    parts.push(`${pct(r.accepted, r.reports)} accepted`);
    parts.push(`${pct(r.owner_rejected, r.reports)} rejected (all time)`);
  }
  return parts.join(" · ");
}

function TrustBar({ value }: { value: number }) {
  const low = value < 1;
  const fill = Math.max(0, Math.min(1, value / 3));
  return (
    <span className="pt-trust" aria-label={`Trust ${value.toFixed(2)}${low ? ", low" : ""}`} role="img">
      <span className="pt-trust-track" aria-hidden>
        <span style={{ width: `${Math.round(fill * 100)}%` }} data-low={low || undefined} />
      </span>
      <span className="fd-num font-semibold tabular-nums" aria-hidden>
        {value.toFixed(2)}
      </span>
    </span>
  );
}

function ResetTrustSheet({ reporter, onClose, onDone }: { reporter: Reporter; onClose: () => void; onDone: () => void }) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, busy]);

  async function save() {
    if (!reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await resetTrust(reporter.reporter_code, reason.trim());
      await client.invalidateQueries({ queryKey: priceKeys.reporters });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reset trust. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const who = SOURCE_WORD[reporter.source] ?? reporter.source;
  return (
    <div className="fd-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-label="Reset trust">
        <div className="fd-grabber md:hidden" aria-hidden />
        <div className="fd-sheet-head">
          <h2 className="flex-1 text-2xl font-extrabold fd-heading">Reset trust</h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </div>
        <div className="fd-sheet-body space-y-4">
          <p className="font-semibold">
            {shortCode(reporter.reporter_code)} · {who}
          </p>
          <p className="fd-muted">Trust goes back to the starting value for {who} reporters. Say why.</p>
          <label className="block">
            <span className="fd-label">Reason (required)</span>
            <textarea className="pt-textarea mt-1" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Why reset this reporter's trust?" />
          </label>
          {error ? (
            <p role="alert" className="fd-note" data-tone="danger">
              {error}
            </p>
          ) : null}
        </div>
        <div className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => void save()} disabled={!reason.trim() || busy}>
            {busy ? "Resetting…" : "Reset trust"}
          </button>
        </div>
      </div>
    </div>
  );
}
