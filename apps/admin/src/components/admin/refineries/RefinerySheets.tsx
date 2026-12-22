// Refineries sheets (plan §5.6). Look: Stitch "Fuel control room" refinery_form, enter_week_s_prices_step_1/2,
// sync_full_archive_confirm (desktop: side sheet or centred dialog; phone: full screen or bottom sheet).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check, CheckCircle2, FileUp, X } from "lucide-react";
import { SheetLayer } from "../fuel-kit/FuelKit";
import { refineriesApi, type BoardProduct, type RefineryCard } from "./refineriesApi";
import { changeWord, formatJmd, formatSynced, formatUnit, formatWeek, nextWeek, productColour } from "./refineryFormat";

/** One sheet frame: scrim, title, close, body and a sticky footer. Escape closes it unless it is busy. */
function Sheet({
  title,
  sub,
  size,
  busy,
  onClose,
  footer,
  children,
}: {
  title: string;
  sub?: string;
  size: "side" | "small" | "full";
  busy?: boolean;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("input, textarea, select, button:not([data-close])")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      before?.focus?.();
    };
  }, [busy, onClose]);
  const cls = size === "small" ? "fd-sheet fd-sheet-small rf-sheet" : size === "full" ? "fd-sheet fd-sheet-full rf-sheet" : "fd-sheet fd-sheet-full rf-sheet";
  return (
    <SheetLayer>
      <div className="fd-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
        <div ref={box} className={cls} role="dialog" aria-modal="true" aria-label={title}>
          <div className="fd-grabber md:hidden" aria-hidden />
          <div className="fd-sheet-head">
            <div className="flex-1 min-w-0">
              <h2 className="text-2xl md:text-[28px] font-extrabold fd-heading">{title}</h2>
              {sub ? <p className="fd-muted mt-1">{sub}</p> : null}
            </div>
            <button type="button" data-close className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
              <X size={20} />
            </button>
          </div>
          <div className="fd-sheet-body space-y-5">{children}</div>
          {footer ? <div className="fd-sheet-foot">{footer}</div> : null}
        </div>
      </div>
    </SheetLayer>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="fd-note" data-tone="danger">
      {text}
    </p>
  ) : null;
}

const SERVER_WORDS: Record<string, string> = {
  name_required: "Give the refinery a name.",
  reason_required: "Say why this refinery becomes the benchmark.",
  benchmark_required: "One refinery must stay the benchmark. Make another refinery the benchmark instead.",
  Forbidden: "Only the owner can change refineries.",
};
const plain = (e: unknown, fallback: string) => {
  const m = e instanceof Error ? e.message : "";
  return SERVER_WORDS[m] ?? (m && !/^Request failed/.test(m) ? m : fallback);
};

// ---------------------------------------------------------------------------------------------
// Add / edit refinery

export function RefineryFormSheet({ refinery, onClose, onSaved }: { refinery: RefineryCard | null; onClose: () => void; onSaved: (slug: string) => void }) {
  const editing = !!refinery;
  const [name, setName] = useState(refinery?.name ?? "");
  const [operator, setOperator] = useState(refinery?.operator ?? "");
  const [status, setStatus] = useState<RefineryCard["status"]>(refinery?.status ?? "active");
  const [website, setWebsite] = useState(refinery?.website ?? "");
  const [source, setSource] = useState<RefineryCard["source_kind"]>(refinery?.source_kind ?? "manual");
  const [bench, setBench] = useState(refinery?.is_benchmark ?? false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasBench = refinery?.is_benchmark ?? false;
  const benchChange = bench && !wasBench;
  const nameBad = !name.trim();
  const reasonBad = benchChange && !reason.trim();

  async function save() {
    setTried(true);
    if (nameBad || reasonBad) return;
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      name: name.trim(),
      operator: operator.trim(),
      status,
      website: website.trim(),
      source_kind: source,
      price_source_url: source === "petrojam_html" ? refinery?.price_source_url || "https://www.petrojam.com/price/" : refinery?.price_source_url ?? "",
    };
    if (benchChange) {
      body.is_benchmark = true;
      body.reason = reason.trim();
    }
    try {
      const saved = editing ? await refineriesApi.patch(refinery!.slug, body) : await refineriesApi.create(body);
      onSaved(saved.refinery.slug);
    } catch (e) {
      setError(plain(e, "Couldn't save the refinery. Nothing was changed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={editing ? "Edit refinery" : "Add refinery"}
      size="side"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : "Save refinery"}
          </button>
        </>
      }
    >
      <label className="rf-field">
        <span>Name</span>
        <input className="rf-input" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={tried && nameBad ? true : undefined} placeholder="e.g. Petrojam" />
        {tried && nameBad ? <p className="rf-err">Give the refinery a name.</p> : null}
      </label>
      <label className="rf-field">
        <span>Operator</span>
        <input className="rf-input" value={operator} onChange={(e) => setOperator(e.target.value)} placeholder="e.g. Petroleum Corporation of Jamaica" />
      </label>
      <div className="rf-field">
        <span id="rf-status">Status</span>
        <div className="rf-seg2" role="group" aria-labelledby="rf-status">
          {(["active", "planned", "closed"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s === "active" ? "Active" : s === "planned" ? "Planned" : "Closed"}
            </button>
          ))}
        </div>
      </div>
      <label className="rf-field">
        <span>Website</span>
        <input className="rf-input" type="url" inputMode="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
      </label>
      <fieldset className="rf-field">
        <legend className="block text-sm font-semibold mb-2">Price source</legend>
        <div className="grid gap-3 md:grid-cols-2">
          {(
            [
              ["petrojam_html", "Website", "Synced weekly from the Petrojam price page"],
              ["manual", "Entered by hand", "Prices typed in each week with a link or file"],
            ] as const
          ).map(([v, t, d]) => (
            <label key={v} className="fd-choice" data-on={source === v ? true : undefined}>
              <input type="radio" className="fd-radio" name="rf-source" checked={source === v} onChange={() => setSource(v)} />
              <span>
                <span className="block font-semibold">{t}</span>
                <span className="block text-sm fd-muted">{d}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="fd-card p-4 space-y-3">
        {wasBench ? (
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 size={20} className="text-[var(--fd-accent)]" aria-hidden /> This is the benchmark. Pump prices are measured against it.
          </p>
        ) : (
          <>
            <button type="button" role="switch" aria-checked={bench} className="pt-switch w-full justify-between" onClick={() => setBench((v) => !v)}>
              <span className="text-left">
                <span className="block">Benchmark</span>
                <span className="block text-sm font-normal fd-muted">Pump prices are measured against this refinery. Only one can be the benchmark.</span>
              </span>
              <span className="pt-switch-track" aria-hidden />
            </button>
            {bench ? (
              <label className="rf-field">
                <span>Reason</span>
                <textarea className="rf-input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={tried && reasonBad ? true : undefined} placeholder="Why does this refinery become the benchmark?" />
                {tried && reasonBad ? <p className="rf-err">Say why this refinery becomes the benchmark.</p> : null}
              </label>
            ) : null}
          </>
        )}
      </div>
      <Problem text={error} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// Enter week's prices (2 steps: prices, then where they came from)

export function EnterPricesSheet({
  refinery,
  products,
  latestWeek,
  weeks,
  onClose,
  onSaved,
}: {
  refinery: RefineryCard;
  products: BoardProduct[];
  latestWeek: string | null;
  weeks: string[];
  onClose: () => void;
  onSaved: (week: string) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [week, setWeek] = useState(nextWeek(latestWeek));
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<"link" | "file">("link");
  const [link, setLink] = useState(refinery.price_source_url ?? "");
  const [file, setFile] = useState<{ name: string; body: string } | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Prices compare with the latest week on file (the board's "price" for each product).
  const filled = useMemo(() => products.filter((p) => (prices[p.code] ?? "").trim() !== ""), [products, prices]);
  const bad = (code: string) => {
    const v = (prices[code] ?? "").trim();
    return v !== "" && !(Number(v) > 0);
  };
  const anyBad = products.some((p) => bad(p.code));
  const weekTaken = weeks.some((w) => w.slice(0, 10) === week);
  const sourceBad = kind === "link" ? !/^https?:\/\/\S+$/i.test(link.trim()) : !file;

  function next() {
    setTried(true);
    if (!week || filled.length === 0 || anyBad) return;
    setTried(false);
    setStep(2);
  }

  async function save() {
    setTried(true);
    if (sourceBad || !reason.trim()) return;
    setBusy(true);
    setError(null);
    const amounts: Record<string, number> = {};
    for (const p of filled) amounts[p.code] = Number(prices[p.code]);
    try {
      await refineriesApi.savePrices(refinery.slug, {
        effective_date: week,
        prices: amounts,
        source_url: kind === "link" ? link.trim() : "",
        reason: reason.trim(),
        document_name: kind === "file" ? file?.name : undefined,
        document_base64: kind === "file" ? file?.body : undefined,
      });
      onSaved(week);
    } catch (e) {
      setError(plain(e, "Couldn't save the prices. Nothing was changed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={`Enter week's prices · ${refinery.name}`}
      sub="Ex-refinery prices for one week, in Jamaican dollars."
      size="side"
      busy={busy}
      onClose={onClose}
      footer={
        step === 1 ? (
          <>
            <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={next}>
              Next
            </button>
          </>
        ) : (
          <>
            <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setStep(1)} disabled={busy}>
              Back
            </button>
            <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save prices"}
            </button>
          </>
        )
      }
    >
      <ol className="rf-steps" aria-label="Steps">
        <li className="rf-step" aria-current={step === 1 ? "step" : undefined} data-done={step === 2 ? true : undefined}>
          <span className="rf-step-n">{step === 2 ? <Check size={16} aria-hidden /> : 1}</span> Prices
        </li>
        <li className="rf-step" aria-current={step === 2 ? "step" : undefined}>
          <span className="rf-step-n">2</span> Source
        </li>
      </ol>
      {step === 1 ? (
        <>
          <label className="rf-field">
            <span>Week starting</span>
            <span className="relative block">
              <CalendarDays size={18} className="absolute left-4 top-1/2 -translate-y-1/2 fd-muted pointer-events-none" aria-hidden />
              <input className="rf-input !pl-11" type="date" value={week} onChange={(e) => setWeek(e.target.value)} aria-invalid={tried && !week ? true : undefined} />
            </span>
          </label>
          {weekTaken ? (
            <p className="fd-note" data-tone="warning">
              The week of {formatWeek(week)} already has prices. Saving adds a revision; the old prices are kept.
            </p>
          ) : null}
          <ul className="space-y-3" aria-label="Prices">
            {products.map((p) => {
              const typed = (prices[p.code] ?? "").trim();
              const change = typed && Number(typed) > 0 && p.price != null ? changeWord(Number(typed) - p.price) : null;
              const id = `rf-price-${p.code}`;
              return (
                <li key={p.code} className="rf-price-row" style={{ ["--rf-colour" as string]: productColour(p.code) }}>
                  <label htmlFor={id} className="rf-price-name">
                    {p.label}
                    <span className="block text-sm font-normal fd-muted">
                      {formatUnit(p.unit)}
                      {p.price != null ? ` · last ${formatJmd(p.price, 2)}` : ""}
                    </span>
                  </label>
                  <span className="rf-money" data-bad={bad(p.code) ? true : undefined}>
                    <span className="fd-muted">J$</span>
                    <input
                      id={id}
                      inputMode="decimal"
                      value={prices[p.code] ?? ""}
                      aria-invalid={bad(p.code) ? true : undefined}
                      onChange={(e) => setPrices((cur) => ({ ...cur, [p.code]: e.target.value.replace(/[^0-9.]/g, "") }))}
                      placeholder="0.00"
                    />
                  </span>
                  <span className="rf-delta" data-dir={change?.dir} aria-label={change ? `Change ${change.text}` : undefined}>
                    {change ? (change.dir === "flat" ? "J$0.00" : change.text) : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
          {tried && filled.length === 0 ? <p className="rf-err">Enter at least one price.</p> : null}
          {anyBad ? <p className="rf-err">Each price must be more than 0.</p> : null}
        </>
      ) : (
        <>
          <label className="fd-choice !items-start flex-col !gap-3" data-on={kind === "link" ? true : undefined}>
            <span className="flex items-center gap-3 w-full">
              <input type="radio" className="fd-radio" name="rf-src" checked={kind === "link"} onChange={() => setKind("link")} />
              <span className="font-semibold">Link</span>
            </span>
            {kind === "link" ? (
              <input
                className="rf-input"
                type="url"
                inputMode="url"
                aria-label="Link to the price sheet"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                aria-invalid={tried && sourceBad ? true : undefined}
                placeholder="https://"
              />
            ) : null}
          </label>
          <label className="fd-choice !items-start flex-col !gap-3" data-on={kind === "file" ? true : undefined}>
            <span className="flex items-center gap-3 w-full">
              <input type="radio" className="fd-radio" name="rf-src" checked={kind === "file"} onChange={() => setKind("file")} />
              <span className="font-semibold">Upload a file</span>
            </span>
            {kind === "file" ? (
              <span className="rf-drop w-full">
                <FileUp size={20} aria-hidden />
                <span>{file ? file.name : "Choose the price sheet (PDF or photo)"}</span>
                <input
                  type="file"
                  className="rf-sr"
                  aria-label="Price sheet file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setFile({ name: f.name, body: String(reader.result || "").split(",")[1] || "" });
                    reader.readAsDataURL(f);
                  }}
                />
              </span>
            ) : null}
          </label>
          {tried && sourceBad ? <p className="rf-err">{kind === "link" ? "Paste the link to the price sheet (https://…)." : "Choose the price sheet file."}</p> : null}
          <label className="rf-field">
            <span>Reason</span>
            <input className="rf-input" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={tried && !reason.trim() ? true : undefined} placeholder="e.g. Weekly Petrojam price index" />
            {tried && !reason.trim() ? <p className="rf-err">Say where these prices come from.</p> : null}
          </label>
          <p className="flex items-center gap-2 fd-muted">
            <CheckCircle2 size={18} className="text-[var(--fd-accent)]" aria-hidden />
            {filled.length} {filled.length === 1 ? "price" : "prices"} · week of {formatWeek(week)}
          </p>
          <Problem text={error} />
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// Sync a year / a month / the full archive

export function SyncSheet({ mode, refineryName, onClose, onRun }: { mode: "year" | "month" | "all"; refineryName: string; onClose: () => void; onRun: (extra?: { year?: number; month?: number }) => Promise<void> }) {
  const now = new Date();
  const [year, setYear] = useState(String(now.getFullYear()));
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const y = Number(year);
  const m = Number(month);
  const yearBad = !(Number.isInteger(y) && y >= 2000 && y <= now.getFullYear());
  const monthBad = mode === "month" && !(Number.isInteger(m) && m >= 1 && m <= 12);
  const title = mode === "all" ? "Sync full archive?" : mode === "year" ? "Sync a year" : "Sync a month";

  async function run() {
    if (mode !== "all" && (yearBad || monthBad)) return;
    setBusy(true);
    setError(null);
    try {
      await onRun(mode === "all" ? undefined : mode === "year" ? { year: y } : { year: y, month: m });
    } catch (e) {
      setError(plain(e, "Couldn't sync. Nothing was changed."));
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={title}
      size="small"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => void run()} disabled={busy || (mode !== "all" && (yearBad || monthBad))}>
            {busy ? "Syncing…" : mode === "all" ? "Sync full archive" : "Sync"}
          </button>
        </>
      }
    >
      {mode === "all" ? (
        <p>This reads every week {refineryName} has ever published. It can take a few minutes. Weeks already on file are kept; changed prices are saved as revisions.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className="rf-field">
            <span>Year</span>
            <input className="rf-input" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-invalid={yearBad ? true : undefined} />
          </label>
          {mode === "month" ? (
            <label className="rf-field">
              <span>Month</span>
              <select className="rf-input" value={month} onChange={(e) => setMonth(e.target.value)}>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {new Date(2000, i, 1).toLocaleDateString("en-GB", { month: "long" })}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {yearBad ? <p className="rf-err col-span-2">Enter a year from 2000 to {now.getFullYear()}.</p> : null}
        </div>
      )}
      <Problem text={error} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// Product name and unit

export function ProductSheet({ product, onClose, onSaved }: { product: BoardProduct; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(product.label);
  const [unit, setUnit] = useState(product.unit ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = label.trim() !== product.label || unit.trim() !== (product.unit ?? "");

  async function save() {
    if (!label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await refineriesApi.patchProduct(product.code, { label: label.trim(), unit: unit.trim() });
      onSaved();
    } catch (e) {
      setError(plain(e, "Couldn't save. Nothing was changed."));
      setBusy(false);
    }
  }

  return (
    <Sheet
      title="Edit product"
      size="small"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary" onClick={() => void save()} disabled={busy || !changed || !label.trim()}>
            {busy ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <label className="rf-field">
        <span>Name</span>
        <input className="rf-input" value={label} onChange={(e) => setLabel(e.target.value)} aria-invalid={!label.trim() ? true : undefined} />
        {!label.trim() ? <p className="rf-err">Give the product a name.</p> : null}
      </label>
      <label className="rf-field">
        <span>Unit</span>
        <input className="rf-input" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. per litre" />
      </label>
      <p className="text-sm fd-muted">Code {product.code}. The code never changes.</p>
      <Problem text={error} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// One week (phone history row) and one price's versions

export function WeekSheet({
  week,
  cells,
  products,
  onClose,
  onVersions,
}: {
  week: string;
  cells: Record<string, { price: number; revised: boolean }>;
  products: Array<{ code: string; label: string; unit: string | null }>;
  onClose: () => void;
  onVersions: (code: string) => void;
}) {
  return (
    <Sheet title={`Week of ${formatWeek(week)}`} size="small" onClose={onClose}>
      <ul className="rf-versions">
        {products
          .filter((p) => cells[p.code])
          .map((p) => (
            <li key={p.code}>
              <button type="button" className="flex w-full items-center justify-between gap-3 min-h-[48px]" onClick={() => onVersions(p.code)}>
                <span className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: productColour(p.code) }} aria-hidden />
                  {p.label}
                  {cells[p.code].revised ? <span className="rf-revised">Revised</span> : null}
                </span>
                <span className="font-semibold">{formatJmd(Number(cells[p.code].price), 2)}</span>
              </button>
            </li>
          ))}
      </ul>
    </Sheet>
  );
}

export function VersionsSheet({ slug, code, label, week, onClose }: { slug: string; code: string; label: string; week: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["refinery-versions", slug, code, week], queryFn: () => refineriesApi.versions(slug, code, week) });
  const rows = q.data?.versions ?? [];
  return (
    <Sheet title={label} sub={`Week of ${formatWeek(week)}`} size="small" onClose={onClose}>
      {q.isLoading ? (
        <p className="fd-muted">Loading…</p>
      ) : q.isError ? (
        <div className="space-y-3">
          <p className="fd-note" data-tone="danger">
            Couldn't load the versions.
          </p>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void q.refetch()}>
            Try again
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="fd-muted">No price on file for this week.</p>
      ) : (
        <ul className="rf-versions" aria-label="Versions">
          {rows.map((v) => (
            <li key={v.revision}>
              <span>
                <span className="font-semibold">{v.current ? "Current" : `Version ${v.revision}`}</span>
                <span className="block text-sm fd-muted">
                  {formatSynced(v.at)} · {v.source === "manual" ? "Entered by hand" : v.source === "backfill" ? "Archive sync" : "Website"}
                  {v.reason ? ` · ${v.reason}` : ""}
                </span>
              </span>
              <span className="font-semibold">{formatJmd(Number(v.price), 2)}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
