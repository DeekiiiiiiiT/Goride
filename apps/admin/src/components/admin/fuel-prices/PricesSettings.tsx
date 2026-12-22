// Prices › Settings (plan §5.5), owner only. Look: Stitch "Fuel control room" prices_settings (desktop two columns, phone one).
// Only the eight real engine settings. The worked example uses what is typed now, before saving.
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Info, X } from "lucide-react";
import { ListSkeleton, LoadError, SheetLayer } from "../fuel-kit/FuelKit";
import { dayTime, jmd, priceKeys, saveSettings, useSettings, type PriceSettings } from "./pricesApi";
import "./pricesTabs.css";

type Key = "bounds_low" | "bounds_high" | "change_pct" | "mad_k" | "mad_min_reports" | "window_days" | "fleet_weight" | "plug_weight";
type Draft = Record<Key, string>;

const FIELDS: { key: Key; label: string; suffix?: string; tip: string }[] = [
  { key: "bounds_low", label: "Lowest allowed", suffix: "× benchmark", tip: "A report below this many times the refinery benchmark goes to review." },
  { key: "bounds_high", label: "Highest allowed", suffix: "× benchmark", tip: "A report above this many times the refinery benchmark goes to review." },
  { key: "change_pct", label: "Big change", suffix: "%", tip: "A report this far from the station's last published price goes to review." },
  { key: "mad_k", label: "Outlier strength", tip: "How far from the station's other recent reports counts as unusual. Higher lets more through." },
  { key: "mad_min_reports", label: "Outlier needs at least", suffix: "reports", tip: "The unusual-for-this-station check only runs once a station has this many reports." },
  { key: "window_days", label: "Window", suffix: "days", tip: "How many days of reports make one published price." },
  { key: "fleet_weight", label: "Fleet weight", tip: "How much one Roam Fleet report counts. New reporters start at this trust." },
  { key: "plug_weight", label: "Plug weight", tip: "How much one Roam Plug report counts. New reporters start at this trust." },
];
const KEYS = FIELDS.map((f) => f.key);

const clean = (n: number) => String(Number(n.toFixed(4)));
function toDraft(s: PriceSettings): Draft {
  const d = {} as Draft;
  for (const k of KEYS) d[k] = k === "change_pct" ? clean(Number(s[k]) * 100) : clean(Number(s[k]));
  return d;
}
function toSettings(d: Draft): PriceSettings {
  const s = {} as PriceSettings;
  for (const k of KEYS) s[k] = k === "change_pct" ? Number((Number(d[k]) / 100).toFixed(6)) : Number(d[k]);
  return s;
}
function pickSettings(s: PriceSettings): PriceSettings {
  const out = {} as PriceSettings;
  for (const k of KEYS) out[k] = Number(s[k]);
  return out;
}

function check(d: Draft): Partial<Record<Key, string>> {
  const e: Partial<Record<Key, string>> = {};
  const n = (k: Key) => (d[k].trim() === "" ? NaN : Number(d[k]));
  const whole = (v: number) => Number.isInteger(v);
  const low = n("bounds_low");
  const high = n("bounds_high");
  if (!(low > 0)) e.bounds_low = "Must be more than 0.";
  if (!Number.isFinite(high)) e.bounds_high = "Enter a number.";
  else if (Number.isFinite(low) && !(high > low)) e.bounds_high = "Must be more than Lowest allowed.";
  const change = n("change_pct");
  if (!(change >= 1 && change <= 100)) e.change_pct = "Between 1 and 100.";
  if (!(n("mad_k") > 0)) e.mad_k = "Must be more than 0.";
  const min = n("mad_min_reports");
  if (!(min >= 2 && whole(min))) e.mad_min_reports = "A whole number, 2 or more.";
  const win = n("window_days");
  if (!(win >= 1 && win <= 60 && whole(win))) e.window_days = "A whole number from 1 to 60.";
  for (const k of ["fleet_weight", "plug_weight"] as Key[]) {
    const w = n(k);
    if (!(w >= 0.1 && w <= 3)) e[k] = "Between 0.1 and 3.0.";
  }
  return e;
}

export function PricesSettings({ canOwner, benchmark87, onToast }: { canOwner: boolean; benchmark87: number | null; onToast: (m: string) => void }) {
  const settings = useSettings();
  const client = useQueryClient();
  const saved = settings.data?.settings;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tip, setTip] = useState<Key | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  // Fill the form from the server the first time, and again after each save.
  useEffect(() => {
    if (saved) setDraft(toDraft(saved));
  }, [saved]);

  const errors = useMemo(() => (draft ? check(draft) : {}), [draft]);
  const hasErrors = Object.keys(errors).length > 0;
  const changed = !!(draft && saved && KEYS.some((k) => draft[k] !== toDraft(saved)[k]));

  async function send(next: PriceSettings) {
    setBusy(true);
    setError(null);
    try {
      await saveSettings(next);
      await Promise.all([client.invalidateQueries({ queryKey: priceKeys.settings }), client.invalidateQueries({ queryKey: priceKeys.all })]);
      onToast("Settings saved.");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (settings.isError && !settings.data) return <LoadError what="price settings" onRetry={() => void settings.refetch()} busy={settings.isFetching} />;
  if (!settings.data || !draft) return <ListSkeleton label="Loading price settings" rows={4} />;

  const low = Number(draft.bounds_low);
  const high = Number(draft.bounds_high);
  const example =
    benchmark87 == null
      ? "No refinery price yet, so there's no example."
      : errors.bounds_low || errors.bounds_high
        ? "Fix Lowest and Highest allowed to see the example."
        : `With today's benchmark ${jmd(benchmark87)}, Gasolene 87 prices between ${jmd(benchmark87 * low)} and ${jmd(benchmark87 * high)} are accepted.`;
  const readOnly = !canOwner;

  return (
    <section className="fd-card fd-panel space-y-6" aria-label="Price settings">
      <div className="pt-set-grid">
        {FIELDS.map((f) => {
          const id = `pt-set-${f.key}`;
          const err = errors[f.key];
          return (
            <div key={f.key}>
              <div className="pt-field-label">
                <label htmlFor={id}>{f.label}</label>
                <button type="button" className="pt-tipbtn" aria-label={`About ${f.label}`} aria-expanded={tip === f.key} aria-controls={`${id}-tip`} onClick={() => setTip((t) => (t === f.key ? null : f.key))}>
                  <Info size={16} />
                </button>
              </div>
              <div className="pt-input">
                <input
                  id={id}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={draft[f.key]}
                  disabled={readOnly || busy}
                  aria-invalid={err ? true : undefined}
                  aria-describedby={[err ? `${id}-err` : "", tip === f.key ? `${id}-tip` : ""].filter(Boolean).join(" ") || undefined}
                  onChange={(e) => {
                    setError(null);
                    setDraft((d) => (d ? { ...d, [f.key]: e.target.value } : d));
                  }}
                />
                {f.suffix ? (
                  <span className="pt-suffix" aria-hidden>
                    {f.suffix}
                  </span>
                ) : null}
              </div>
              {tip === f.key ? (
                <p id={`${id}-tip`} className="pt-tip">
                  {f.tip}
                </p>
              ) : null}
              {err ? (
                <p id={`${id}-err`} className="pt-err">
                  {err}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <p className="pt-example" role="status">
        <Info size={20} className="mt-0.5 shrink-0" aria-hidden />
        <span>{example}</span>
      </p>

      {error ? (
        <p role="alert" className="text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm fd-muted flex-1">{saved?.updated_at ? `Last saved ${dayTime(saved.updated_at)}` : null}</span>
        {readOnly ? null : (
          <div className="pt-set-actions max-md:w-full">
            <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setConfirm(true)} disabled={busy}>
              Reset to defaults
            </button>
            <button type="button" className="fd-btn fd-btn-primary" onClick={() => void send(toSettings(draft))} disabled={busy || hasErrors || !changed}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </div>

      {confirm ? (
        <SheetLayer>
          <ConfirmReset
            busy={busy}
            error={error}
            onClose={() => setConfirm(false)}
            onConfirm={() => {
              void send(pickSettings(settings.data!.defaults)).then((ok) => ok && setConfirm(false));
            }}
          />
        </SheetLayer>
      ) : null}
    </section>
  );
}

function ConfirmReset({ busy, error, onClose, onConfirm }: { busy: boolean; error: string | null; onClose: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, busy]);
  return (
    <div className="fd-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-label="Reset to defaults?">
        <div className="fd-grabber md:hidden" aria-hidden />
        <div className="fd-sheet-head">
          <h2 className="flex-1 text-2xl font-extrabold fd-heading">Reset to defaults?</h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </div>
        <div className="fd-sheet-body space-y-3">
          <p className="fd-muted">Every setting goes back to the starting values and is saved now.</p>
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
          <button type="button" className="fd-btn fd-btn-primary" onClick={onConfirm} disabled={busy}>
            {busy ? "Saving…" : "Reset and save"}
          </button>
        </div>
      </div>
    </div>
  );
}
