/**
 * The model page's specs and service schedule (docs/stitch/manuals-library-model-specs-dominion, screens 2–8):
 * two tabs, one car version at a time (chips), big group tiles, and a glass overlay per group. Replaces the two
 * long lists that stacked every book's values and the whole schedule under the shelves. The shelves above are
 * unchanged (owner, 28 Nov 2026).
 *
 * Each value shows once for the chosen car, with every book and page it came from. Service items come from the
 * car's own schedule (catalog_schedule_sources): a maker's note, or Roam's default (still unverified).
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getScheduleSources, type ManualDetail, type ScheduleSource, type SpecRow } from "../manualsApi";
import { SPEC_GROUPS, specLabel, specValueText } from "../specsFormat";
import { useManualVerification } from "../../../vehicle-catalog/vehicles-stitch/manualVerification";
import { BTN_GLASS, BTN_MAIN, Chip, GLASS, GLASS_SOFT, HEAD, LIcon, SOFT } from "./libraryUi";

type Version = { id: string; label: string };
type Source = { title: string; page: number | null };
type Value = { kind: string; key: string; label: string; remark: string | null; value: string; sources: Source[]; notPrinted: boolean; others: string[]; byRule: string[] };

const SPEC_COLOURS: Record<string, [string, string]> = {
  fluid: ["#22d3ee", "#0ea5e9"],
  fuel: ["#ffb020", "#f97316"],
  tyre: ["#64748b", "#334155"],
  bulb: ["#facc15", "#f59e0b"],
  battery: ["#10b981", "#059669"],
};

/** Service groups by the part's name (the schedule has no group of its own). */
const SERVICE_GROUPS: Array<{ id: string; title: string; icon: string; colours: [string, string]; test: RegExp }> = [
  { id: "transmission", title: "Transmission", icon: "settings", colours: ["#8b5cf6", "#6d4aff"], test: /transmission|cvt|transfer|differential|gear/i },
  { id: "brakes", title: "Brakes", icon: "album", colours: ["#fb7185", "#e11d48"], test: /brake/i },
  { id: "cooling", title: "Cooling", icon: "thermostat", colours: ["#22d3ee", "#0284c7"], test: /coolant|radiator|llc/i },
  { id: "fuel", title: "Fuel system", icon: "local_gas_station", colours: ["#ffb020", "#f97316"], test: /fuel/i },
  { id: "ignition", title: "Ignition", icon: "bolt", colours: ["#facc15", "#f59e0b"], test: /spark|ignition|plug/i },
  { id: "engine", title: "Engine", icon: "precision_manufacturing", colours: ["#ff5f6d", "#f43f5e"], test: /oil|filter|cleaner|timing|belt|chain|air|valve|engine/i },
  { id: "other", title: "Other", icon: "build", colours: ["#94a3b8", "#64748b"], test: /./ },
];

function Blob({ icon, colours, size = 52 }: { icon: string; colours: [string, string]; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-2xl text-[#ffffff] shadow-[0_10px_20px_-8px_rgba(29,27,58,0.35)]"
      style={{ width: size, height: size, backgroundImage: `linear-gradient(135deg, ${colours[0]}, ${colours[1]})` }}
    >
      <LIcon name={icon} className="text-[26px]" fill />
    </span>
  );
}

/** "Roomy · 2016–2020 · 2WD · 1.0 petrol" → "2016–2020 · 2WD · 1.0 petrol". */
function chipText(label: string, model: string): string {
  const parts = label.split(" · ");
  return parts[0].trim().toLowerCase() === model.trim().toLowerCase() ? parts.slice(1).join(" · ") : label;
}

function every(km: number | null | undefined, months: number | null | undefined): string {
  const k = km ? `${Number(km).toLocaleString("en-US")} km` : "";
  const m = months ? (months % 12 === 0 && months >= 24 ? `${months / 12} years` : `${months} months`) : "";
  const both = [k, m].filter(Boolean).join(" or ");
  return both ? `every ${both}` : "";
}

function Overlay({ icon, colours, title, chip, onClose, children, footer }: {
  icon: string;
  colours: [string, string];
  title: string;
  chip: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // On the page itself: a blurred parent would trap a fixed overlay inside it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1837]/40 p-6 backdrop-blur-sm [color-scheme:light]" role="dialog" aria-modal="true" aria-label={title} data-testid="mm-group-overlay">
      <div className="relative max-h-[90vh] w-full max-w-[760px] overflow-y-auto rounded-[28px] border border-[#ffffff]/70 bg-[#ffffff]/95 p-8 text-[#1a1837] shadow-[0_30px_80px_-20px_rgba(109,74,255,0.45)] backdrop-blur-xl">
        <div className="flex items-start gap-4">
          <Blob icon={icon} colours={colours} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-3">
              <span className={`${HEAD} text-[28px] font-extrabold`}>{title}</span>
              <span className="inline-flex h-8 items-center rounded-full bg-[#ede9fe] px-3 text-[13px] font-semibold text-[#5427e6]">{chip}</span>
            </p>
          </div>
          <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f6f2ff] hover:bg-[#ede9fe]" aria-label="Close" onClick={onClose}>
            <LIcon name="close" className="text-[22px]" />
          </button>
        </div>
        <div className="mt-6 space-y-3">{children}</div>
        <div className="mt-6 flex justify-end gap-3">
          {footer}
          <button type="button" className={BTN_MAIN} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SourceLine({ sources }: { sources: Source[] }) {
  return (
    <span className={`text-[13px] ${SOFT}`}>
      {[...new Set(sources.map((x) => x.title))]
        .map((t) => {
          const pages = sources.filter((x) => x.title === t && x.page != null).map((x) => x.page);
          return pages.length ? `${t} · p. ${pages.join(", ")}` : t;
        })
        .join(" · ")}
    </span>
  );
}

export type ModelTab = "documents" | "specs" | "service";

/** The model page's three tabs (Stitch screen 1): Documents (the shelves), Specs, Service schedule. */
export function ModelTabBar({ tab, onTab, documents }: { tab: ModelTab; onTab: (t: ModelTab) => void; documents: number }) {
  return (
    <div className="flex flex-wrap gap-6 border-b border-[#e4e1ee]" role="tablist" data-testid="mm-model-tabs">
      {([
        { id: "documents", label: "Documents", icon: "menu_book", count: documents },
        { id: "specs", label: "Specs", icon: "water_drop", count: null },
        { id: "service", label: "Service schedule", icon: "build", count: null },
      ] as const).map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          className={`-mb-px inline-flex min-h-[44px] items-center gap-2 border-b-2 px-1 text-[15px] font-semibold ${
            tab === t.id ? "border-[#6d4aff] text-[#6d4aff]" : "border-transparent text-[#484556] hover:text-[#1b1b24]"
          }`}
          onClick={() => onTab(t.id)}
        >
          <LIcon name={t.icon} className="text-[20px]" />
          {t.label}
          {t.count != null ? (
            <span className={`rounded-full px-2 text-[12px] font-bold ${tab === t.id ? "bg-[#ede9ff] text-[#6d4aff]" : "bg-[#f1f0f7] text-[#484556]"}`}>{t.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function ModelSpecsPanel({ token, model, details, tab }: { token: string; model: string; details: Record<string, ManualDetail>; tab: "specs" | "service" }) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  useEffect(() => setOpenGroup(null), [tab]);

  // The model's versions any of its books covers (the book's own model, inside its dates).
  const versions: Version[] = useMemo(() => {
    const byId = new Map<string, Version>();
    for (const d of Object.values(details)) for (const v of d.versions ?? []) byId.set(v.id, { id: v.id, label: v.label });
    return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [details]);
  const [carId, setCarId] = useState<string>("");
  const car = versions.find((v) => v.id === carId) ?? versions[0];
  const verification = useManualVerification(token, versions.map((v) => v.id));

  // ---- specs for the chosen car, each value once with every book behind it --------------------------------
  const specRows = useMemo(
    () =>
      Object.values(details)
        .filter((d) => d.manual.doc_type === "owners_manual" && d.manual.status !== "rejected")
        .flatMap((d) => (d.specs ?? []).filter((s) => s.status === "active").map((s) => ({ s, title: String(d.manual.title ?? "") }))),
    [details],
  );
  const valuesByKind = useMemo(() => {
    const out = new Map<string, Value[]>();
    if (!car) return out;
    const mine = specRows.filter(({ s }) => s.version_ids.includes(car.id));
    const grouped = new Map<string, Value>();
    for (const { s, title } of mine) {
      const value = specValueText(s);
      const k = `${s.kind}|${s.key}|${s.applies_to ?? ""}|${value.toLowerCase()}`;
      const notPrinted = s.kind === "bulb" && /unknown|not printed/i.test(String((s.value as Record<string, unknown> | null)?.bulb_ref ?? value));
      const cur = grouped.get(k) ?? { kind: s.kind, key: s.key, label: specLabel(s), remark: s.applies_to, value, sources: [], notPrinted, others: [], byRule: [] };
      if (!cur.sources.some((x) => x.title === title && x.page === s.printed_page)) cur.sources.push({ title, page: s.printed_page });
      // Step 3: a value Roam approved by itself says which test passed ("Approved by Roam: second book ...").
      if (s.approved_by_rule && s.approval_reason && !cur.byRule.includes(String(s.approval_reason))) cur.byRule.push(String(s.approval_reason));
      grouped.set(k, cur);
    }
    // What the same books print for other kinds of car ("The book prints 38 L for 4WD cars").
    for (const v of grouped.values()) {
      const elsewhere = specRows
        .filter(({ s }) => s.kind === v.kind && s.key === v.key && !s.version_ids.includes(car.id) && s.applies_to && specValueText(s) !== v.value)
        .map(({ s }) => `The book prints ${specValueText(s)} for ${s.applies_to} cars.`);
      v.others = [...new Set(elsewhere)];
    }
    const merged: Value[] = [];
    for (const v of [...grouped.values()].sort((a, b) => b.value.length - a.value.length)) {
      const same = merged.find((m) => m.kind === v.kind && m.key === v.key && (m.remark ?? "") === (v.remark ?? "") && !v.notPrinted &&
        m.value.toLowerCase().startsWith(v.value.toLowerCase()));
      if (same) {
        for (const src of v.sources) if (!same.sources.some((x) => x.title === src.title && x.page === src.page)) same.sources.push(src);
        for (const reason of v.byRule) if (!same.byRule.includes(reason)) same.byRule.push(reason);
      } else merged.push(v);
    }
    // Back in the book's own order.
    const order = [...grouped.values()];
    merged.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    for (const v of merged) out.set(v.kind, [...(out.get(v.kind) ?? []), v]);
    return out;
  }, [specRows, car]);
  const bookTitles = useMemo(() => {
    const t = new Set<string>();
    for (const list of valuesByKind.values()) for (const v of list) for (const s of v.sources) t.add(s.title);
    return [...t];
  }, [valuesByKind]);
  const valueCount = [...valuesByKind.values()].reduce((n, l) => n + l.length, 0);

  // ---- service schedule for the chosen car ------------------------------------------------------------------
  const [service, setService] = useState<ScheduleSource[] | null>(null);
  useEffect(() => {
    if (tab !== "service" || !car || !token) return;
    let alive = true;
    setService(null);
    void getScheduleSources(token, car.id)
      .then((r) => alive && setService(r.items ?? []))
      .catch(() => alive && setService([]));
    return () => {
      alive = false;
    };
  }, [tab, car, token]);
  const serviceGroups = useMemo(() => {
    const out = new Map<string, ScheduleSource[]>();
    for (const item of service ?? []) {
      if (item.source !== "maker_note") {
        out.set("defaults", [...(out.get("defaults") ?? []), item]);
        continue;
      }
      const name = `${item.rule_name ?? ""} ${item.part_name ?? ""}`;
      const g = SERVICE_GROUPS.find((x) => x.test.test(name)) ?? SERVICE_GROUPS[SERVICE_GROUPS.length - 1];
      out.set(g.id, [...(out.get(g.id) ?? []), item]);
    }
    return out;
  }, [service]);
  const fromNote = (service ?? []).filter((i) => i.source === "maker_note").length;
  const noteTitle = (service ?? []).find((i) => i.source === "maker_note")?.manual_title ?? "";

  if (!versions.length) return null;
  const chip = chipText(car?.label ?? "", model);

  const tile = (props: { id: string; icon: string; colours: [string, string]; title: string; count: string; preview: string; faded?: boolean; amber?: boolean }) => (
    <div
      key={props.id}
      className={`${GLASS_SOFT} flex min-h-[200px] flex-col gap-4 p-6 ${props.faded ? "opacity-60" : "transition-shadow hover:shadow-[0_24px_48px_-16px_rgba(109,74,255,0.35)]"} ${props.amber ? "border border-[#fde68a] bg-[#fffbeb]/90" : ""}`}
      data-testid="mm-group-tile"
    >
      <div className="flex items-start justify-between gap-3">
        <Blob icon={props.icon} colours={props.colours} />
        <span className={`rounded-full px-3 py-1 text-[12px] font-semibold ${props.amber ? "bg-[#fff3d6] text-[#b45309]" : "bg-[#f1f0f7] text-[#484556]"}`}>{props.count}</span>
      </div>
      <div className="flex-1">
        <p className={`${HEAD} text-[22px] font-bold`}>{props.title}</p>
        <p className={`mt-1 text-[14px] ${SOFT}`}>{props.preview}</p>
      </div>
      {props.faded ? (
        <span className="inline-flex h-10 w-fit items-center rounded-full bg-[#f1f0f7] px-4 text-[13px] font-semibold text-[#6b6a7a]">Unavailable</span>
      ) : (
        <button type="button" className={`${BTN_GLASS} w-fit`} onClick={() => setOpenGroup(props.id)}>
          Open
          <LIcon name="chevron_right" className="text-[18px]" />
        </button>
      )}
    </div>
  );

  // ---- overlays -----------------------------------------------------------------------------------------------
  const specGroup = SPEC_GROUPS.find((g) => g.kind === openGroup);
  const serviceGroup = openGroup === "defaults"
    ? { id: "defaults", title: "Roam defaults", icon: "shield", colours: ["#ffb020", "#f59e0b"] as [string, string] }
    : SERVICE_GROUPS.find((g) => g.id === openGroup);

  return (
    <section className={`${GLASS} space-y-6 p-6 lg:p-8`} data-testid="mm-model-specs">
      {/* Car version */}
      <div className={`${GLASS_SOFT} space-y-3 p-5`}>
        <p className={`text-[12px] font-bold uppercase tracking-wider ${SOFT}`}>Car version</p>
        <div className="flex flex-wrap gap-2">
          {versions.map((v) => {
            const on = v.id === car?.id;
            const st = verification.get(v.id)?.status;
            return (
              <button
                key={v.id}
                type="button"
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[14px] font-semibold ${
                  on ? "border-transparent bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff]" : "border-[#e3dfff] bg-[#ffffff] text-[#1a1837] hover:border-[#c9bfff]"
                }`}
                onClick={() => {
                  setCarId(v.id);
                  setOpenGroup(null);
                }}
                data-testid="mm-version-chip"
              >
                {st === "verified" || st === "added_from_manual" ? <LIcon name="verified" className="text-[18px]" /> : st === "partly" ? <LIcon name="rule" className="text-[18px]" /> : null}
                {chipText(v.label, model)}
              </button>
            );
          })}
        </div>
      </div>

      {tab === "specs" ? (
        <>
          <p className={`flex items-center gap-2 text-[14px] ${SOFT}`}>
            <LIcon name="menu_book" className="text-[18px] text-[#6d4aff]" />
            {valueCount
              ? `From ${bookTitles.join(" and ")} · ${valueCount} value${valueCount === 1 ? "" : "s"}`
              : "No approved value from an owner's manual for this version yet."}
          </p>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {SPEC_GROUPS.map((g) => {
              const list = valuesByKind.get(g.kind) ?? [];
              const colours = SPEC_COLOURS[g.kind] ?? ["#6d4aff", "#8127cf"];
              if (!list.length) {
                return tile({ id: g.kind, icon: g.icon, colours, title: g.title, count: "Not in these books", preview: `No ${g.title.toLowerCase()} value from an owner's manual yet.`, faded: true });
              }
              const printed = list.filter((v) => !v.notPrinted);
              // Front and rear often take the same tyre: count and preview each size once.
              const sizes = [...new Set(printed.map((v) => v.value))];
              const count = g.kind === "tyre" ? `${sizes.length} size${sizes.length === 1 ? "" : "s"}` : g.kind === "bulb" ? `${list.length} lamp${list.length === 1 ? "" : "s"}` : `${list.length} value${list.length === 1 ? "" : "s"}`;
              const notPrinted = list.length - printed.length;
              const preview = [...[...new Set(printed.map((v) => v.value))].slice(0, g.kind === "tyre" ? 2 : 3), notPrinted ? `${notPrinted} not printed` : ""].filter(Boolean).join(" · ");
              return tile({ id: g.kind, icon: g.icon, colours, title: g.title, count, preview });
            })}
          </div>
        </>
      ) : (
        <>
          <p className={`flex items-center gap-2 text-[14px] ${SOFT}`}>
            <LIcon name="event_repeat" className="text-[18px] text-[#6d4aff]" />
            {service == null
              ? "Loading this version's schedule…"
              : fromNote
                ? `${fromNote} of ${service.length} service items from ${noteTitle} · the rest are Roam's defaults`
                : "No maker's maintenance note covers this version yet: every item is Roam's default."}
          </p>
          {service ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {["engine", "transmission", "brakes", "cooling", "fuel", "ignition", "other"].map((id) => SERVICE_GROUPS.find((x) => x.id === id)!).map((g) => {
                const list = serviceGroups.get(g.id) ?? [];
                if (!list.length) return null;
                const preview = list.slice(0, 2).map((i) => `${i.rule_name ?? i.part_name} ${every(i.interval_km, i.interval_months) || "no scheduled change"}`).join(" · ");
                return tile({ id: g.id, icon: g.icon, colours: g.colours, title: g.title, count: `${list.length} from the note`, preview });
              })}
              {(serviceGroups.get("defaults") ?? []).length
                ? tile({
                    id: "defaults",
                    icon: "shield",
                    colours: ["#ffb020", "#f59e0b"],
                    title: "Roam defaults",
                    count: `${(serviceGroups.get("defaults") ?? []).length} · unverified`,
                    preview: (serviceGroups.get("defaults") ?? []).slice(0, 3).map((i) => i.part_name ?? i.rule_name).join(" · "),
                    amber: true,
                  })
                : null}
            </div>
          ) : null}
        </>
      )}

      {/* Spec overlay */}
      {tab === "specs" && specGroup ? (
        <Overlay icon={specGroup.icon} colours={SPEC_COLOURS[specGroup.kind] ?? ["#6d4aff", "#8127cf"]} title={specGroup.title} chip={chip} onClose={() => setOpenGroup(null)}>
          {(valuesByKind.get(specGroup.kind) ?? []).filter((v) => !v.notPrinted).map((v) => (
            <div key={`${v.key}|${v.remark}|${v.value}`} className={`${GLASS_SOFT} flex flex-wrap items-start justify-between gap-3 p-5`}>
              <div className="min-w-0 flex-1">
                <p className={`text-[13px] ${SOFT}`}>
                  {v.label}
                  {v.remark ? ` · ${v.remark}` : ""}
                </p>
                <p className={`${HEAD} text-[26px] font-extrabold leading-tight`}>{v.value}</p>
                {v.others.map((o) => (
                  <p key={o} className={`mt-2 flex items-center gap-1.5 text-[13px] italic ${SOFT}`}>
                    <LIcon name="info" className="text-[16px]" />
                    {o}
                  </p>
                ))}
                {v.byRule.length ? (
                  <p
                    className="mt-2 flex items-start gap-1.5 text-[13px] font-semibold text-[#047857]"
                    data-testid="mm-model-spec-approved-by-roam"
                  >
                    <LIcon name="auto_awesome" className="text-[16px]" />
                    Approved by Roam: {v.byRule.join("; ")}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col items-end gap-1.5 text-right">
                <Chip tone="mint" icon="check">From the manual</Chip>
                <SourceLine sources={v.sources} />
              </div>
            </div>
          ))}
          {(() => {
            const folded = (valuesByKind.get(specGroup.kind) ?? []).filter((v) => v.notPrinted);
            return folded.length ? (
              <div className="rounded-3xl bg-[#f6f2ff] p-5">
                <p className={`${HEAD} flex items-center gap-2 text-[17px] font-bold`}>
                  <LIcon name="info" className="text-[20px] text-[#6d4aff]" />
                  {folded.length} lamp{folded.length === 1 ? "" : "s"} — the book prints no bulb number
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {folded.map((v) => (
                    <span key={v.label} className="rounded-full bg-[#ede9fe] px-3 py-1.5 text-[13px] font-semibold text-[#5427e6]">
                      {v.label}
                    </span>
                  ))}
                </div>
              </div>
            ) : null;
          })()}
        </Overlay>
      ) : null}

      {/* Service overlay */}
      {tab === "service" && serviceGroup ? (
        <Overlay icon={serviceGroup.icon} colours={serviceGroup.colours} title={serviceGroup.title} chip={chip} onClose={() => setOpenGroup(null)}>
          {(serviceGroups.get(serviceGroup.id) ?? []).map((i) => {
            const normal = every(i.interval_km, i.interval_months);
            const hard = every(i.severe_interval_km, i.severe_interval_months);
            const note = i.source === "maker_note";
            return (
              <div key={i.component_id} className="space-y-3 rounded-3xl bg-[#f6f2ff]/80 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className={`${HEAD} text-[18px] font-bold`}>{i.rule_name || i.part_name}</p>
                  {note ? <Chip tone="mint" icon="check">From the maintenance note</Chip> : <Chip tone="amber" icon="help">Roam default (unverified)</Chip>}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-[#ffffff] p-4">
                    <p className={`text-[12px] font-bold uppercase tracking-wider ${SOFT}`}>Normal driving</p>
                    <p className={`mt-1 text-[16px] font-semibold ${normal ? "" : SOFT}`}>{normal || "No scheduled change"}</p>
                  </div>
                  <div className="rounded-2xl bg-[#ffffff] p-4">
                    <p className="text-[12px] font-bold uppercase tracking-wider text-[#b91c1c]">Harder driving</p>
                    <p className={`mt-1 text-[16px] font-semibold ${hard ? "" : SOFT}`}>{hard || (note && normal ? "same as normal" : "—")}</p>
                  </div>
                </div>
                {note ? (
                  <p className={`flex items-center gap-1.5 text-[13px] ${SOFT}`}>
                    <LIcon name="description" className="text-[16px]" />
                    {i.manual_title}
                    {i.printed_page != null ? ` · p. ${i.printed_page}` : ""}
                  </p>
                ) : (
                  <p className={`text-[13px] ${SOFT}`}>No line for this part in a maker&apos;s note yet; Roam&apos;s own rule is used.</p>
                )}
              </div>
            );
          })}
        </Overlay>
      ) : null}
    </section>
  );
}
