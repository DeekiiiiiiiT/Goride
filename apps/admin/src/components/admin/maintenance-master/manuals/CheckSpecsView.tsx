import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MARKETS, OUTSIDE_RANGE_NOTE, addMissingVehicle, addToFamily, approveAllSpecs, approveSpec, getDecideDryRun, marketLabel, patchSpec, rejectSpec, setCarsMarket, setManualEngine, setManualMarket, type Market, type ManualDetail, type MissingVehicleProposal, type SpecRow } from "./manualsApi";
import { dateText } from "./manualsUi";
import { BULB_POSITION_GROUPS, conditionCode, conditionIsOption, conditionMisfitName, conditionOf, placingRemark, specConditionName } from "@roam/vehicle-catalog-core";
import { SPEC_GROUPS, bulbPositionLabel, nowText, placeBookOf, placeSpec, specLabel, specValueText, type ScreenTick } from "./specsFormat";
import { isSetAsideDraft as setAsideDraftRow, setAsideReason } from "./setAsideText";
import { readLines, readsDisagree } from "./readLines";
import { BottomBar, CheckHeader, GlassDialog, INPUT, PagePanel, PagePicker, TEXTAREA, type Crumbs } from "./library/checkUi";
import { BTN_GLASS, BTN_MAIN, BTN_STOP, Chip, CountryChip, GLASS_SOFT, HEAD, IconBlob, LIcon, SOFT } from "./library/libraryUi";

/**
 * An owner's manual's specs (docs/stitch/manuals-library-check-dominion, screens 1, 3–6): the page on the left, one
 * card per spec on the right. The manual is the law (owner, 28 Nov 2026): the card shows the manual's value and what
 * the catalogue said, approving corrects the catalogue for the ticked versions (History keeps the old value), and the
 * manual's own remark ("1KR-VET", "4WD") decides the versions. A figure for a kind of car this family does not have
 * is kept for that family, never put on the wrong cars. Read only once every spec is approved.
 */
type Props = {
  token: string;
  detail: ManualDetail;
  modelName: string;
  canApprove: boolean;
  canEdit: boolean;
  onBack: () => void;
  onChanged: () => Promise<void> | void;
  crumbs?: Omit<Crumbs, "onModel">;
};

const GROUP_COLOURS: Record<string, [string, string]> = {
  fluid: ["#22d3ee", "#3b82f6"],
  fuel: ["#ffb020", "#f59e0b"],
  tyre: ["#8b5cf6", "#c084fc"],
  battery: ["#10b981", "#34d399"],
  bulb: ["#38bdf8", "#6366f1"],
};

/** G9-6: the order bulbs are listed in — the lamp list's groups, then the position, then the words the page printed. */
function compareBulbs(a: SpecRow, b: SpecRow): number {
  const ka = bulbPositionLabel(a.key, a.value);
  const kb = bulbPositionLabel(b.key, b.value);
  const groupOrder = (label: { group: ReturnType<typeof bulbPositionLabel>["group"] }) => {
    const at = BULB_POSITION_GROUPS.findIndex((g) => g.group === label.group);
    return at < 0 ? BULB_POSITION_GROUPS.length : at;
  };
  return groupOrder(ka) - groupOrder(kb) || ka.sort - kb.sort || (ka.printed || ka.name).localeCompare(kb.printed || kb.name);
}

/** G9-6: a bulb is named by the lamp list, with the words the page printed under it; every other kind is unchanged. */
function SpecRowName({ row }: { row: SpecRow }) {
  if (row.kind !== "bulb") return <p className={`${HEAD} text-[17px] font-bold`}>{specLabel(row)}</p>;
  const label = bulbPositionLabel(row.key, row.value);
  return (
    <>
      <p className={`${HEAD} text-[17px] font-bold`}>{label.name || "Lamp"}</p>
      {label.printed && label.printed !== label.name ? <p className={`text-[13px] ${SOFT}`}>{label.printed}</p> : null}
    </>
  );
}

/**
 * C4c-7: the condition word a value's own remark maps to, as a small chip beside "As printed". "<code>" is the option
 * (its name alone); "!<code>" is the base figure ("Except rear heater"); "?<code>" is a word Roam knows but this
 * figure's key cannot carry ("… — not for this figure"). No condition word: no chip.
 */
/**
 * Plan T (7 Dec): the line the book prints for this value, and its English, so a value from a Japanese book can be
 * checked without reading Japanese. An English book shows only "Book says". A waiting value whose words are still
 * being fetched says so; one the page gave no line for points at "Translate this page".
 */
function BookWords({ row }: { row: SpecRow }) {
  const printed = String(row.printed_text ?? "").trim();
  const english = String(row.printed_text_en ?? "").trim();
  if (!printed) {
    if (row.status !== "draft") return null;
    return (
      <p className={`mt-2 flex items-center gap-2 px-1 text-[13px] ${SOFT}`} data-testid="mm-book-words-waiting">
        <LIcon name="translate" className="text-[16px]" />
        {(row.printed_tries ?? 0) >= 2
          ? "Roam could not find this line on the page. Open the English tab above the page to read it."
          : "Getting the book's words for this value…"}
      </p>
    );
  }
  return (
    <div className="mt-2 grid gap-1 rounded-2xl bg-[#ffffff] px-4 py-3 text-[14px] shadow-sm" data-testid="mm-book-words">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className={`w-[88px] shrink-0 text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>Book says</span>
        <span className="font-semibold text-[#1a1837]" lang="und">{printed}</span>
      </p>
      {english ? (
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className={`w-[88px] shrink-0 text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>In English</span>
          <span className="text-[#1a1837]">{english}</span>
        </p>
      ) : null}
    </div>
  );
}

function ConditionChip({ row }: { row: SpecRow }) {
  const note = conditionOf(row.kind, row.key, placingRemark(row.kind, row.key, row.applies_to ?? null, row.value));
  const code = conditionCode(note);
  if (!code) return null;
  const misfit = conditionMisfitName(note);
  if (misfit) {
    return <Chip tone="amber" className="!min-h-0 px-2 py-0.5">{misfit} — not for this figure</Chip>;
  }
  if (!conditionIsOption(note)) {
    // "Except rear heater": the base figure, read as a sentence after "Except".
    const name = specConditionName(code);
    const lower = /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
    return <Chip tone="slate" className="!min-h-0 px-2 py-0.5">Except {lower}</Chip>;
  }
  return <Chip tone="aqua" className="!min-h-0 px-2 py-0.5">{specConditionName(code)}</Chip>;
}

/** The new vehicle in plain words, in the order a person reads a car. */
function vehicleFacts(gap: MissingVehicleProposal): Array<[string, string]> {
  const v = gap.preview;
  const text = (x: unknown) => (x == null || x === "" ? "" : String(x));
  const litres = Number(v.engine_displacement_l);
  const size = text(v.engine_displacement_l) && Number.isFinite(litres) ? `${litres.toFixed(1)} L` : text(v.engine_displacement_cc) ? `${text(v.engine_displacement_cc)} cc` : "";
  const rows: Array<[string, string]> = [
    ["Vehicle", [text(v.make), text(v.model)].filter(Boolean).join(" ")],
    ["Built", gap.built],
    ["Engine", [text(v.engine_code), text(v.engine_type), size].filter(Boolean).join(" · ")],
    ["Drive", text(v.drivetrain)],
    ["Gearbox", text(v.transmission)],
    ["Body", [text(v.body_type), text(v.doors) ? `${text(v.doors)} doors` : ""].filter(Boolean).join(" · ")],
    ["Model code", text(v.chassis_code) || text(v.generation_code)],
    ["Fuel", text(v.fuel_type)],
    ["From the book", `${gap.spec_ids.length} value${gap.spec_ids.length === 1 ? "" : "s"} for this ${gap.kind === "engine" || gap.kind === "turbo" ? "engine" : gap.kind === "gearbox" ? "gearbox" : "drive"}, plus the book's values for every car`],
  ];
  return rows.filter(([, val]) => val);
}

/** 7 Dec (owner): the check page's status tabs, in this order. A tab with no values is not shown. */
type SpecTab = "check" | "ready" | "approved" | "missing" | "newer" | "market" | "aside";
const SPEC_TABS: Array<{ key: SpecTab; label: string; icon: string }> = [
  { key: "check", label: "Needs checking", icon: "warning" },
  { key: "ready", label: "Ready to approve", icon: "task_alt" },
  { key: "approved", label: "Approved", icon: "check_circle" },
  { key: "missing", label: "For missing cars", icon: "directions_car" },
  { key: "newer", label: "Newer edition used", icon: "history_edu" },
  { key: "market", label: "Other market", icon: "public" },
  { key: "aside", label: "Set aside", icon: "inventory_2" },
];

export function CheckSpecsView({ token, detail, modelName, canApprove, canEdit, onBack, onChanged, crumbs }: Props) {
  const m = detail.manual;
  const offset = Number(m.page_offset ?? 0);
  const specs = useMemo(() => (detail.specs ?? []).filter((s) => s.status !== "rejected"), [detail.specs]);
  // Step 5c item 1: a draft the rule set aside (an older edition, or the same lamp printed twice) is DECIDED. It is
  // shown with the set-aside values, never counted as waiting, and never offered for approval.
  const setAsideDrafts = useMemo(() => specs.filter(setAsideDraftRow), [specs]);
  const waitingSpecs = useMemo(() => specs.filter((s) => !setAsideDraftRow(s)), [specs]);
  // Values Roam read but that were set aside (a person or a rule rejected them, with a reason): shown apart, so a
  // book whose values all went aside never looks like Roam found nothing.
  const setAside = useMemo(() => (detail.specs ?? []).filter((s) => s.status === "rejected"), [detail.specs]);
  const setAsideAll = useMemo(() => [...setAsideDrafts, ...setAside], [setAsideDrafts, setAside]);
  // A book can cover several families (2WD + 4WD): list the cars grouped by drivetrain, then by name.
  const versions = useMemo(
    () =>
      [...(detail.versions ?? [])].sort(
        (a, b) => String(a.drivetrain ?? "").localeCompare(String(b.drivetrain ?? "")) || a.label.localeCompare(b.label),
      ),
    [detail.versions],
  );
  const pdfPages = useMemo(() => {
    const listed = (m.pages ?? []).length ? (m.pages as number[]) : specs.map((s) => s.evidence_page ?? 0).filter(Boolean);
    return [...new Set(listed)].sort((a, b) => a - b);
  }, [m.pages, specs]);
  const firstWithSpecs =
    specs.find((s) => s.evidence_page)?.evidence_page ?? setAside.find((s) => s.evidence_page)?.evidence_page ?? pdfPages[0] ?? 1;
  const [page, setPage] = useState<number>(firstWithSpecs);
  const [ticks, setTicks] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<SpecRow | null>(null);
  const [editValue, setEditValue] = useState("");
  const [rejecting, setRejecting] = useState<SpecRow | null>(null);
  const [reason, setReason] = useState("");
  // Bulk approval: "match" = sure values the book prints the same as the cars have now; "sure" = every sure value.
  const [allMode, setAllMode] = useState<null | "match" | "sure">(null);
  /** The status tab the owner picked; null = the first tab that has values ("Needs checking" when there are any). */
  const [tab, setTab] = useState<SpecTab | null>(null);
  // 7 Dec: the values Roam's own rule would approve on this book. "Sure" was only "placed on a car", so values the rule
  // holds (readings disagree, two figures for one car) were offered for bulk approval. Until the rule answers, nothing
  // counts as sure.
  const [ruleSure, setRuleSure] = useState<Set<string>>(new Set());
  const draftKey = useMemo(() => specs.filter((s) => s.status === "draft").map((s) => s.id).sort().join(","), [specs]);
  useEffect(() => {
    let live = true;
    setRuleSure(new Set());
    if (!draftKey) return;
    getDecideDryRun(token, m.id)
      .then((r) => live && setRuleSure(new Set(r.sureIds ?? [])))
      .catch(() => live && setRuleSure(new Set()));
    return () => {
      live = false;
    };
  }, [token, m.id, draftKey]);

  // The ONE placement rule (the server uses the same file): every waiting value is placed here from the page's own
  // remark and the book's engine, so ticks stored by an older rule are never trusted. Fail-closed: what Roam cannot
  // prove has no car. The person can still change the ticks.
  const book = useMemo(() => placeBookOf(m as { engine_codes?: string[] | null; market?: string | null; powertrain?: string | null; model_codes?: string[] | null; platform_id?: string | null; extra_platform_ids?: string[] | null }), [m]);
  const auto = useMemo(() => {
    const out: Record<string, ScreenTick> = {};
    for (const row of specs) {
      if (row.status === "active") continue;
      const t = placeSpec(row, versions, book, specs);
      // Newest edition wins: cars a newer edition already gives this figure for are not offered here. Step 5c item 3
      // adds the cars the decide step proved a newer edition decides for, even when that newer figure is not approved yet.
      const newer = detail.superseded?.[row.id];
      const covered = [...new Set([...(newer?.cars ?? []), ...(row.newer_edition_car_ids ?? [])])];
      if (covered.length && t.ids.some((id) => covered.includes(id))) {
        const ids = t.ids.filter((id) => !covered.includes(id));
        out[row.id] = { ...t, ids, resolved: t.resolved && ids.length > 0 };
      } else {
        out[row.id] = t;
      }
    }
    return out;
  }, [specs, versions, book, detail.superseded]);
  /** The newer edition that already gives this figure for every car this value could go on. */
  const newerOf = (s: SpecRow): string | null => {
    const newer = detail.superseded?.[s.id];
    if (!newer || s.status === "active" || ticks[s.id] !== undefined) return null;
    return auto[s.id] && auto[s.id].ids.length === 0 ? newer.title : null;
  };
  /** The owner chose this value's cars by hand (saved): the rule never changes them again. */
  const ownerTicked = (s: SpecRow) => s.status !== "active" && s.confidence === "confirmed";
  const ticked = (s: SpecRow) =>
    ticks[s.id] ?? (s.status === "active" || ownerTicked(s) ? s.version_ids : auto[s.id]?.ids ?? []);
  const toggle = (s: SpecRow, id: string) => {
    const cur = ticked(s);
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    setTicks((prev) => ({ ...prev, [s.id]: next }));
    // Saved straight away, so the owner's choice survives a reload and is never re-placed by the rule.
    if (next.length) {
      void patchSpec(token, s.id, { version_ids: next }).catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : "Your ticks could not be saved."));
    }
  };
  /** The kind of car the manual names that the book's cars do not include ("4WD"), if any. */
  const missingOf = (s: SpecRow): string | null => auto[s.id]?.missing ?? null;
  /** A line printed for another edition's market ("EU area" in a Japanese book): kept in the book, written to no car. */
  const otherMarketOf = (s: SpecRow): string | null => (auto[s.id] && !auto[s.id].ask ? auto[s.id].otherMarket ?? null : null);
  const pickedFromPage = (s: SpecRow) => Boolean(auto[s.id]?.resolved && auto[s.id].ids.length && ticks[s.id] === undefined);
  /** Sure = placed by the page and the book alone (review 8.1), read plainly, on at least one car. */
  const isSure = (s: SpecRow) =>
    ruleSure.has(s.id) && ((ownerTicked(s) && s.version_ids.length > 0) || (!newerOf(s) && Boolean(auto[s.id]?.resolved && auto[s.id].ids.length) && !/hard to read/.test(s.draft_note ?? "") && !missingOf(s) && !otherMarketOf(s)));
  /** Values that wait for the owner to say which engine the book is for. */
  const waitingForEngine = waitingSpecs.filter((s) => s.status !== "active" && auto[s.id]?.ask === "engine").length;
  const engines = useMemo(() => {
    const byCode = new Map<string, { code: string; type: string; cars: number }>();
    for (const v of versions) {
      const code = String(v.engine_code ?? "").trim();
      if (!code) continue;
      const cur = byCode.get(code.toUpperCase()) ?? { code, type: String(v.engine_type ?? "").trim(), cars: 0 };
      cur.cars += 1;
      byCode.set(code.toUpperCase(), cur);
    }
    return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [versions]);
  const bookEngines = Array.isArray(m.engine_codes) ? (m.engine_codes as string[]) : null;
  /** 7 Dec (owner): the cars this book can be for: its engine (when known) and its market (when both are known).
   *  Other cars of the model are never offered; a car already ticked stays shown so it can be unticked.
   *  A wrong book engine is fixed once on the book, never car by car. */
  const forBook = (v: (typeof versions)[number]) => {
    const engines = (bookEngines ?? []).map((e) => e.trim().toUpperCase()).filter(Boolean);
    if (engines.length && !engines.includes(String(v.engine_code ?? "").trim().toUpperCase())) return false;
    const bm = String(m.market ?? "").toUpperCase();
    const vm = String(v.market ?? "").toUpperCase();
    const known = (x: string) => MARKETS.some((k) => k.value === x);
    return !(known(bm) && known(vm) && bm !== vm);
  };
  // Market (market release): cars whose market is not proven are never filled; the owner answers once.
  const unknownMarketCars = versions.filter((v) => !MARKETS.some((x) => x.value === String(v.market ?? "").toUpperCase()));
  const bookMarketKnown = MARKETS.some((x) => x.value === String(m.market ?? "").toUpperCase());
  const [changingMarket, setChangingMarket] = useState(false);
  const answerCarsMarket = (market: Market, carId: string) =>
    run(async () => {
      // One car at a time: cars of one model can come from different books (the C-HR MT came from the European book).
      const res = await setCarsMarket(token, m.id, market, [carId]);
      setTicks({});
      if (res.message) toast.message(res.message);
    }, `Recorded as ${marketLabel(market).label}.`);
  const saveBookMarket = (market: Market) =>
    run(async () => {
      const res = await setManualMarket(token, m.id, market);
      setChangingMarket(false);
      setTicks({});
      if (res.message) toast.message(res.message);
    }, `This book is written for ${marketLabel(market).label}.`);
  const [pickEngines, setPickEngines] = useState<string[]>([]);
  const saveEngine = (codes: string[]) =>
    run(async () => {
      const res = await setManualEngine(token, m.id, codes);
      setPickEngines([]);
      setTicks({});
      if (res.message) toast.message(res.message);
    }, codes.length ? `This book is for the ${codes.join(", ")}.` : "This book is for the whole line.");

  const approved = specs.filter((s) => s.status === "active").length;
  // Step 5c item 1: set-aside values are decided, so they are not "left" to check; the ring counts them as done.
  const left = waitingSpecs.filter((s) => s.status !== "active");
  const sureLeft = left.filter(isSure);
  const missingLeft = left.filter((s) => missingOf(s));
  const otherMarketLeft = left.filter((s) => !missingOf(s) && (otherMarketOf(s) || newerOf(s)));
  const needChecking = left.length - sureLeft.length - missingLeft.length - otherMarketLeft.length;
  /** The book prints what the ticked cars already have: approving changes nothing on any car. */
  const isSame = (s: SpecRow) => {
    const now = nowText({ now: s.now, version_ids: ticked(s) });
    return s.matches || (now !== "—" && now.toLowerCase() === specValueText(s).toLowerCase());
  };
  const matchLeft = sureLeft.filter(isSame);
  const bulk = allMode === "match" ? matchLeft : sureLeft;
  const readOnly = left.length === 0 && specs.length > 0;
  // A front page before printed page 1 has no printed number: it is named the way the upload form names it.
  const printed = (pdf: number) => (pdf - offset >= 1 ? String(pdf - offset) : `Front page ${pdf}`);
  // 7 Dec (owner): one tab per status, so "Needs checking" values are never hunted for by scrolling. A tab lists its
  // values from the whole book, in page order; the page beside it follows the tab.
  const statusOf = (s: SpecRow): SpecTab => {
    if (s.status === "active") return "approved";
    if (missingOf(s)) return "missing";
    if (newerOf(s)) return "newer";
    if (otherMarketOf(s)) return "market";
    return isSure(s) ? "ready" : "check";
  };
  const tabCounts: Record<SpecTab, number> = { check: 0, ready: 0, approved: 0, missing: 0, newer: 0, market: 0, aside: setAsideAll.length };
  for (const s of waitingSpecs) tabCounts[statusOf(s)] += 1;
  const firstTab = SPEC_TABS.find((t) => tabCounts[t.key] > 0)?.key ?? "check";
  const activeTab: SpecTab = tab && tabCounts[tab] > 0 ? tab : firstTab;
  const byPage = (a: SpecRow, b: SpecRow) => (a.evidence_page ?? 0) - (b.evidence_page ?? 0);
  const shown = activeTab === "aside" ? [] : waitingSpecs.filter((s) => statusOf(s) === activeTab).sort(byPage);
  const asideShown = activeTab === "aside" ? [...setAsideAll].sort(byPage) : [];
  const pickTab = (t: SpecTab) => {
    setTab(t);
    const first = (t === "aside" ? setAsideAll : waitingSpecs.filter((s) => statusOf(s) === t)).map((s) => s.evidence_page ?? 0).filter(Boolean).sort((a, b) => a - b)[0];
    if (first) setPage(first);
  };

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const sureByGroup = SPEC_GROUPS.map((g) => ({ g, n: bulk.filter((s) => s.kind === g.kind).length })).filter((x) => x.n);

  const approveBulk = () =>
    run(async () => {
      // Ticks changed on screen, or worked out from the page's remark, are sent one by one with those ticks; the
      // server's own "approve all" takes the rest.
      const changedTicks = bulk.filter((s) => ticks[s.id] !== undefined || (auto[s.id] && !auto[s.id].missing));
      const oneByOne = allMode === "match" ? bulk : changedTicks;
      for (const s of oneByOne) {
        if (ticked(s).length) await approveSpec(token, s.id, ticked(s));
      }
      if (allMode === "sure") {
        const res = await approveAllSpecs(token, m.id);
        // Some values could not be written: say so with the reason, never a plain "approved".
        if (res.failures?.length) {
          setAllMode(null);
          await onChanged();
          throw new Error(res.message || `${res.failures.length} could not be written: ${res.failures[0]}`);
        }
        // CR-06: every car the database refused is named in the message (the book does not cover it, or a newer
        // edition does). The other cars of that value were written.
        if (res.refused?.length) toast.message(res.message ?? `${res.refused.length} car(s) were refused.`);
      }
      setAllMode(null);
    }, allMode === "match" ? "Approved. The catalogue already had these." : "Approved. The catalogue now follows the manual.");

  // Vehicles the book describes that the catalogue lacks (the manual is the law: the catalogue is incomplete).
  const missingVehicles = detail.missing_vehicles ?? [];
  const gapOf = (row: SpecRow) => missingVehicles.find((g) => g.spec_ids.includes(row.id));
  const [adding, setAdding] = useState<MissingVehicleProposal | null>(null);
  const addVehicle = (gap: MissingVehicleProposal) =>
    run(async () => {
      const res = await addMissingVehicle(token, m.id, gap.key);
      setAdding(null);
      if (res.failures?.length) throw new Error(`${res.message ?? "Added."} ${res.failures.length} value(s) could not be written: ${res.failures.join("; ")}`);
      if (res.message) toast.message(res.message);
    }, "Vehicle added to the catalogue.");

  const sendToFamily = (platformId: string) =>
    run(async () => {
      const res = await addToFamily(token, m.id, platformId);
      if (res.message) toast.message(res.message);
    }, "That family now uses this document.");

  return (
    <div className="relative mt-4 overflow-hidden rounded-[32px] bg-gradient-to-br from-[#f4f1ff] via-[#fcf8ff] to-[#fff4ec] p-6 text-[#1a1837] lg:p-8" data-testid="mm-check-specs">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full bg-[#7c5cff]/[0.14] blur-3xl" />
      <div className="pointer-events-none absolute -right-24 top-60 h-[380px] w-[380px] rounded-full bg-[#ff7a59]/[0.10] blur-3xl" />
      <div className="relative space-y-6">
        <CheckHeader
          modelName={modelName}
          kind="owners_manual"
          title={readOnly ? "The specs" : "Check the specs"}
          line={
            <>
              <span>{m.title}</span>
              <CountryChip market={m.market} />
              <span>
                {readOnly && m.checked_at ? `checked ${dateText(String(m.checked_at))}` : `${pdfPages.length} pages`}
              </span>
            </>
          }
          done={approved + setAsideDrafts.length}
          total={specs.length}
          needChecking={needChecking}
          crumbs={{ ...crumbs, onModel: onBack }}
        />

        {/* 7 Dec (owner): the buttons and the pages are one card, no gap between them. */}
        <section className={`${GLASS_SOFT} sticky top-2 z-30 space-y-3 px-4 py-3`} data-testid="mm-specs-toolbar">
          {!readOnly && canApprove && left.length ? (
            <div className="flex flex-wrap items-center justify-end gap-3 border-b border-[#6d4aff]/10 pb-3" data-testid="mm-specs-bulk">
              {!changingMarket ? (
                <button type="button" className={`${BTN_GLASS} mr-auto`} disabled={busy} onClick={() => setChangingMarket(true)} data-testid="mm-book-market-change">
                  <LIcon name="public" className="text-[18px]" />
                  {bookMarketKnown ? marketLabel(m.market).label : "Market not set"} · Change the book&apos;s market
                </button>
              ) : (
                <div className="mr-auto flex flex-wrap gap-2" data-testid="mm-book-market">
                  {MARKETS.map((x) => (
                    <button key={x.value} type="button" className={`${String(m.market).toUpperCase() === x.value ? BTN_MAIN : BTN_GLASS} min-h-[44px]`} disabled={busy} onClick={() => saveBookMarket(x.value)}>
                      {x.flag} {x.label}
                    </button>
                  ))}
                  <button type="button" className={`${BTN_GLASS} min-h-[44px]`} disabled={busy} onClick={() => setChangingMarket(false)}>
                    Cancel
                  </button>
                </div>
              )}
              <button type="button" className={BTN_GLASS} onClick={onBack}>
                Save and finish later
              </button>
              <button type="button" className={BTN_GLASS} disabled={busy || !matchLeft.length} onClick={() => setAllMode("match")} data-testid="mm-approve-matching">
                <LIcon name="done_all" className="text-[18px]" />
                Approve the {matchLeft.length} the catalogue already has
              </button>
              <button type="button" className={BTN_MAIN} disabled={busy || !sureLeft.length} onClick={() => setAllMode("sure")} data-testid="mm-approve-sure">
                Approve all {sureLeft.length} Roam is sure of
                <LIcon name="arrow_forward" className="text-[18px]" />
              </button>
            </div>
          ) : null}
          <PagePicker
            bare
            pages={pdfPages}
            page={page}
            hasValues={(p) => waitingSpecs.some((s) => s.evidence_page === p) || setAsideAll.some((s) => s.evidence_page === p)}
            label={printed}
            onPick={setPage}
            extra={specs.length || setAsideAll.length ? (
            <nav className="flex flex-wrap gap-2" role="tablist" aria-label="Values by status" data-testid="mm-spec-tabs">
              {SPEC_TABS.filter((t) => tabCounts[t.key] > 0).map((t) => {
                const on = t.key === activeTab;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    className={`${on ? BTN_MAIN : BTN_GLASS} min-h-[44px]`}
                    onClick={() => pickTab(t.key)}
                    data-testid={`mm-spec-tab-${t.key}`}
                  >
                    <LIcon name={t.icon} className="text-[18px]" />
                    {t.label}
                    <span className={`rounded-full px-2 text-[12px] font-bold ${on ? "bg-white/25" : t.key === "check" ? "bg-[#fff3d6] text-[#b45309]" : "bg-[#ede9fe] text-[#6d4aff]"}`}>
                      {tabCounts[t.key]}
                    </span>
                  </button>
                );
              })}
            </nav>
            ) : null}
          />
        </section>

        {/* The market is about the cars, not the values: asked even when every value of the book is approved. */}
        {unknownMarketCars.length ? (
          <section className={`${GLASS_SOFT} space-y-3 p-5`} data-testid="mm-cars-market-section">
            {unknownMarketCars.length ? (
              <div className="space-y-3 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#92400e]" data-testid="mm-cars-market">
                <p>
                  <b>
                    {unknownMarketCars.length} car{unknownMarketCars.length === 1 ? " has" : "s have"} no proven market.
                  </b>{" "}
                  Roam will not guess: a printed value never goes on a car whose market is unknown. Answer for each car where it
                  was sold. This is about the car, not this book.
                </p>
                <ul className="space-y-3">
                  {unknownMarketCars.map((v) => {
                    const from = v.added_from;
                    const hint = from?.market ? MARKETS.find((x) => x.value === String(from.market).toUpperCase())?.value : undefined;
                    return (
                      <li key={v.id} className="space-y-2 rounded-2xl bg-[#ffffff]/70 px-3 py-3" data-testid="mm-car-market">
                        <p>
                          <b>{v.label}</b>
                          {from ? (
                            <>
                              {" "}· added to the catalogue from <b>{from.title}</b>
                              {hint ? <> ({marketLabel(hint).label}), so {marketLabel(hint).label} is the likely answer</> : null}.
                            </>
                          ) : (
                            <> · no book says where it was sold. Check its model code or papers.</>
                          )}
                        </p>
                        {canEdit ? (
                          <div className="flex flex-wrap gap-2">
                            {MARKETS.map((x) => (
                              <button
                                key={x.value}
                                type="button"
                                className={`${x.value === hint ? BTN_MAIN : BTN_GLASS} min-h-[44px]`}
                                disabled={busy}
                                onClick={() => answerCarsMarket(x.value, v.id)}
                                data-testid="mm-cars-market-option"
                              >
                                {x.flag} {x.label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                <p className="text-[12px]">Each answer is recorded on the car (who and when) and is asked only once.</p>
              </div>
            ) : null}
          </section>
        ) : null}

        {!readOnly && engines.length > 1 && (bookEngines == null || waitingForEngine > 0) ? (
          <section className={`${GLASS_SOFT} space-y-3 border-l-4 border-[#f59e0b] p-5`} data-testid="mm-book-engine">
            <p className={`${HEAD} flex items-center gap-3 text-[18px] font-bold`}>
              <IconBlob icon="settings" from="#ffb020" to="#f59e0b" />
              Which engine is this book for?
            </p>
            <p className={`text-[14px] ${SOFT}`}>
              {modelName} has {engines.length} engines in your catalogue. Roam will not guess:{" "}
              {waitingForEngine
                ? `${waitingForEngine} value${waitingForEngine === 1 ? " has" : "s have"} no car until you say which engine the book is written for.`
                : "say which engine the book is written for, so its values only go on those cars."}{" "}
              Look at the book's engine page. You answer once for the whole book.
            </p>
            {canEdit ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {engines.map((e) => {
                    const on = pickEngines.includes(e.code);
                    return (
                      <button
                        key={e.code}
                        type="button"
                        aria-pressed={on}
                        className={`${on ? BTN_MAIN : BTN_GLASS} min-h-[44px]`}
                        disabled={busy}
                        onClick={() => setPickEngines((cur) => (on ? cur.filter((x) => x !== e.code) : [...cur, e.code]))}
                        data-testid="mm-book-engine-option"
                      >
                        <LIcon name={on ? "check_box" : "check_box_outline_blank"} className="text-[18px]" />
                        {e.code}
                        {e.type ? ` · ${e.type}` : ""} · {e.cars} car{e.cars === 1 ? "" : "s"}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={`${BTN_MAIN} min-h-[44px]`}
                    disabled={busy || !pickEngines.length}
                    onClick={() => saveEngine(pickEngines)}
                    data-testid="mm-book-engine-save"
                  >
                    This book is for {pickEngines.length ? pickEngines.join(" + ") : "the ticked engine"}
                  </button>
                  <button type="button" className={`${BTN_GLASS} min-h-[44px]`} disabled={busy} onClick={() => saveEngine([])} data-testid="mm-book-engine-whole">
                    It covers every engine
                  </button>
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        {missingVehicles.length ? (
          <section className={`${GLASS_SOFT} space-y-3 border-l-4 border-[#a855f7] p-5`} data-testid="mm-missing-vehicles">
            <p className={`${HEAD} flex items-center gap-3 text-[18px] font-bold`}>
              <IconBlob icon="directions_car" from="#a855f7" to="#6d4aff" />
              This book describes {missingVehicles.length} vehicle{missingVehicles.length === 1 ? "" : "s"} your catalogue is missing
            </p>
            <p className={`text-[14px] ${SOFT}`}>
              The manual is the law: it gives figures for a version your catalogue does not have yet. Add it, and the book&apos;s
              values go on it.
            </p>
            <ul className="space-y-2">
              {missingVehicles.map((g) => (
                <li key={g.key} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]">
                  <span>
                    <b>{g.title}</b>, built {g.built} ·{" "}
                    {g.spec_ids.length
                      ? <>{g.spec_ids.length} value{g.spec_ids.length === 1 ? "" : "s"} on page{g.pages.length === 1 ? "" : "s"} {g.pages.map(printed).join(", ")}</>
                      : <>named on the book&apos;s cover; its values arrive as the book is read</>}
                  </span>
                  {canEdit ? (
                    <button type="button" className={BTN_MAIN} disabled={busy} onClick={() => setAdding(g)} data-testid="mm-add-missing-vehicle">
                      <LIcon name="add_circle" className="text-[18px]" />
                      Add this vehicle to the catalogue
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}


        <div className="grid gap-6 lg:grid-cols-[45fr_55fr]">
          <PagePanel token={token} manualId={m.id} page={page} pages={pdfPages} label={printed} onPick={setPage} />

          <section className="space-y-6">
            {!specs.length && !setAsideAll.length ? <div className={`${GLASS_SOFT} p-6 text-[14px] ${SOFT}`}>Roam found no specs in this manual yet.</div> : null}
            {!waitingSpecs.length && setAsideAll.length ? (
              <div className={`${GLASS_SOFT} space-y-2 border-l-4 border-[#a855f7] p-6 text-[14px]`} data-testid="mm-specs-all-set-aside">
                <p className={`${HEAD} flex items-center gap-3 text-[18px] font-bold`}>
                  <IconBlob icon="inventory_2" from="#a855f7" to="#6d4aff" />
                  Roam found {setAsideAll.length} spec{setAsideAll.length === 1 ? "" : "s"} in this book, all set aside
                </p>
                <p className={SOFT}>
                  Nothing here is waiting for you. Each one below says why it was set aside: an older edition of the same
                  market prints the figure (the newest edition wins), the same lamp is printed twice, or no car fitted yet.
                  They stay in the book as evidence, and those set aside only for a missing car come back on their own.
                </p>
              </div>
            ) : null}
            {SPEC_GROUPS.map((g) => {
              const rows = shown.filter((s) => s.kind === g.kind);
              if (!rows.length) return null;
              // G9-6: bulbs follow the fixed lamp list (outside front → side → rear → inside), not the page's order.
              if (g.kind === "bulb") rows.sort(compareBulbs);
              const [c1, c2] = GROUP_COLOURS[g.kind] ?? ["#6d4aff", "#a855f7"];
              const unsure = rows.filter((s) => s.status !== "active" && !missingOf(s) && !isSure(s)).length;
              return (
                <div key={g.kind} className="space-y-3">
                  <p className="flex items-center justify-between">
                    <span className={`${HEAD} flex items-center gap-3 text-[20px] font-bold`}>
                      <IconBlob icon={g.icon} from={c1} to={c2} />
                      {g.title}
                      <Chip tone="violet">{rows.length}</Chip>
                    </span>
                    {unsure ? <span className="text-[12px] font-semibold text-[#b45309]">{unsure} need checking</span> : null}
                  </p>
                  <ul className="space-y-3">
                    {rows.map((s) => {
                      const isApproved = s.status === "active";
                      const now = nowText({ now: s.now, version_ids: ticked(s) });
                      const manual = specValueText(s);
                      // Step E (E-2): every read of this page, from the row's own figure to the last saved read.
                      const reads = readLines(s);
                      const same = s.matches || (now !== "—" && now.toLowerCase() === manual.toLowerCase());
                      const missing = !isApproved ? missingOf(s) : null;
                      const otherMarket = !isApproved && !missing ? otherMarketOf(s) : null;
                      const unsureRow = !isApproved && !missing && !otherMarket && !newerOf(s) && !isSure(s);
                      const fromPage = !isApproved && pickedFromPage(s);
                      const sibling = missing
                        ? (detail.sibling_families ?? []).find((f) => String(f.drivetrain ?? "").toUpperCase() === missing.toUpperCase())
                        : undefined;
                      const gap = gapOf(s);
                      return (
                        <li
                          key={s.id}
                          className={`${GLASS_SOFT} p-5 ${unsureRow ? "border-l-4 border-[#ffb020] shadow-[0_18px_36px_-12px_rgba(255,176,32,0.45)]" : missing ? "border-l-4 border-[#c4b5fd]" : ""}`}
                          data-testid="mm-spec-row"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <SpecRowName row={s} />
                              {s.applies_to ? (
                                <p className={`flex flex-wrap items-center gap-2 text-[13px] ${SOFT}`}>
                                  <span>As printed: {s.applies_to}</span>
                                  <ConditionChip row={s} />
                                </p>
                              ) : null}
                            </div>
                            {isApproved ? (
                              <Chip tone="mint" icon="check">{s.approved_by_rule ? "Approved by Roam" : "Approved"}</Chip>
                            ) : missing ? (
                              <Chip tone="lilac" icon="directions_car">For {missing} cars</Chip>
                            ) : newerOf(s) ? (
                              <Chip tone="lilac" icon="history_edu">Newer edition used</Chip>
                            ) : otherMarket ? (
                              <Chip tone="lilac" icon="public">Other market</Chip>
                            ) : unsureRow ? (
                              <Chip tone="amber" icon="warning">Needs checking</Chip>
                            ) : fromPage ? (
                              <Chip tone="violet" icon="auto_awesome">Ticked from the page</Chip>
                            ) : same ? (
                              <Chip tone="mint" icon="check">Catalogue already right</Chip>
                            ) : null}
                          </div>
                          {isApproved && s.approved_by_rule && s.approval_reason ? (
                            <p
                              className="mt-3 flex items-start gap-2 rounded-2xl bg-[#dcfce7] px-4 py-3 text-[14px] font-semibold text-[#047857]"
                              data-testid="mm-spec-approved-by-roam"
                            >
                              <LIcon name="auto_awesome" className="text-[18px]" />
                              Approved by Roam: {s.approval_reason}
                            </p>
                          ) : null}
                          {/* Step 4e: the range is information only. The maker printed this figure; Roam's range did
                              not expect it. Never a wait, never a doubt about the book. */}
                          {isApproved && s.outside_range ? (
                            <p
                              className="mt-3 flex items-start gap-2 rounded-2xl bg-[#fff7e6] px-4 py-3 text-[14px] text-[#92400e]"
                              data-testid="mm-spec-outside-range"
                            >
                              <LIcon name="straighten" className="text-[18px]" />
                              {OUTSIDE_RANGE_NOTE}
                            </p>
                          ) : null}
                          {fromPage ? (
                            <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[#ede9fe] px-4 py-3 text-[14px] text-[#5427e6]">
                              <LIcon name="auto_awesome" className="text-[18px]" />
                              {s.applies_to ? <>The page says &ldquo;{s.applies_to}&rdquo;, so</> : <>The book is for these cars, so</>} {ticked(s).length === 1 ? "this car is" : `these ${ticked(s).length} cars are`} ticked.
                            </p>
                          ) : gap ? (
                            <div className="mt-3 space-y-3 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]" data-testid="mm-spec-missing-vehicle">
                              <p className="flex items-start gap-2">
                                <LIcon name="directions_car" className="text-[18px]" />
                                <span>
                                  Your catalogue has no {gap.title} built {gap.built}. The manual says it exists, so this figure is
                                  {isApproved ? " kept until the vehicle is added." : " waiting for it."}
                                </span>
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {canEdit ? (
                                  <button type="button" className={BTN_MAIN} disabled={busy} onClick={() => setAdding(gap)}>
                                    <LIcon name="add_circle" className="text-[18px]" />
                                    Add this vehicle to the catalogue
                                  </button>
                                ) : null}
                                {canApprove && !isApproved ? (
                                  <button
                                    type="button"
                                    className={BTN_GLASS}
                                    disabled={busy}
                                    onClick={() =>
                                      void run(
                                        () => rejectSpec(token, s.id, `Left out: the catalogue has no ${gap.title} built ${gap.built}.`, "no_car"),
                                        "Left out.",
                                      )
                                    }
                                  >
                                    Leave it out
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ) : missing ? (
                            <div className="mt-3 space-y-3 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]" data-testid="mm-spec-missing">
                              <p className="flex items-start gap-2">
                                <LIcon name="info" className="text-[18px]" />
                                <span>
                                  The manual gives this figure for {missing} cars, and none of the cars this book covers is {missing}, so no car
                                  is ticked. The figure is not wrong; it is for other cars.
                                </span>
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {sibling && !sibling.has_document && canEdit ? (
                                  <button type="button" className={BTN_MAIN} disabled={busy} onClick={() => void sendToFamily(sibling.platform_id)}>
                                    <LIcon name="library_add" className="text-[18px]" />
                                    Add the {missing} family to this document
                                  </button>
                                ) : null}
                                {sibling?.has_document ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ffffff]/80 px-3 py-1.5 text-[13px] font-semibold">
                                    <LIcon name="check" className="text-[16px] text-[#047857]" />
                                    The {missing} family has its own copy of this document; this figure is checked there.
                                  </span>
                                ) : null}
                                {!sibling && /^[24]WD$/.test(missing) ? (
                                  <span className="text-[13px]">Your catalogue has no {missing} family for this car yet. Add it to the catalogue, then add this document to it.</span>
                                ) : null}
                                {canApprove ? (
                                  <button
                                    type="button"
                                    className={BTN_GLASS}
                                    disabled={busy}
                                    onClick={() =>
                                      void run(
                                        () => rejectSpec(token, s.id, `The manual gives this for ${missing} cars; it is used on the ${missing} family, not this one.`, "no_car"),
                                        "Left for the " + missing + " family.",
                                      )
                                    }
                                  >
                                    Not for this family
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ) : newerOf(s) && !isApproved ? (
                            <div className="mt-3 space-y-3 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]" data-testid="mm-spec-newer-edition">
                              <p className="flex items-start gap-2">
                                <LIcon name="history_edu" className="text-[18px]" />
                                <span>
                                  Already given by the newer edition, <b>{newerOf(s)}</b>, for these cars. The newest edition wins, so
                                  this older figure stays in the book as evidence and is not written.
                                </span>
                              </p>
                              {canApprove ? (
                                <button
                                  type="button"
                                  className={BTN_GLASS}
                                  disabled={busy}
                                  onClick={() => void run(() => rejectSpec(token, s.id, `Already given by the newer edition: ${newerOf(s)}.`, "newer_edition"), "Left out.")}
                                  data-testid="mm-spec-newer-leave-out"
                                >
                                  Leave it out
                                </button>
                              ) : null}
                            </div>
                          ) : (s.newer_edition_car_ids ?? []).length && !isApproved ? (
                            // Step 5c item 3: a newer edition decides for SOME of this value's cars. The value is
                            // decided for the other cars on its own proof, and the covered cars are never written.
                            <div className="mt-3 space-y-2 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]" data-testid="mm-spec-newer-edition-cars">
                              <p className="flex items-start gap-2">
                                <LIcon name="history_edu" className="text-[18px]" />
                                <span>
                                  A newer edition of the same market decides for{" "}
                                  <b>{(s.newer_edition_car_ids ?? []).map((id) => versions.find((v) => v.id === id)?.label ?? "a car").join(", ")}</b>.
                                  Those cars are not offered here; the value is decided for the other cars on its own proof,
                                  and this book stays as evidence for the cars the newer edition decides.
                                </span>
                              </p>
                            </div>
                          ) : otherMarket ? (
                            <div className="mt-3 space-y-3 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]" data-testid="mm-spec-other-market">
                              <p className="flex items-start gap-2">
                                <LIcon name="public" className="text-[18px]" />
                                <span>
                                  The page prints this for {otherMarket}, which is not the market this book is written for, so it is kept in the
                                  book and written to no car.
                                </span>
                              </p>
                              {canApprove ? (
                                <button
                                  type="button"
                                  className={BTN_GLASS}
                                  disabled={busy}
                                  onClick={() =>
                                    void run(
                                      () => rejectSpec(token, s.id, `Printed for ${otherMarket}, not this book’s market.`),
                                      "Left out.",
                                    )
                                  }
                                >
                                  Leave it out
                                </button>
                              ) : null}
                            </div>
                          ) : (auto[s.id]?.why || s.draft_note) && !isApproved ? (
                            <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#b45309]">
                              <LIcon name="info" className="text-[18px]" />
                              {auto[s.id]?.why ?? s.draft_note}
                            </p>
                          ) : null}
                          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-[#f6f2ff] px-4 py-3">
                            <span className={`text-[12px] font-bold uppercase tracking-wider ${SOFT}`}>Manual</span>
                            <b className={`${HEAD} text-[18px] text-[#5427e6]`}>{manual}</b>
                            {missing ? null : <span className={`ml-auto text-[13px] ${SOFT}`}>
                              {same ? "The catalogue already has this" : now === "—" ? "The catalogue had nothing" : <>Catalogue said <span className="line-through">{now}</span></>}
                            </span>}
                          </div>
                          <BookWords row={s} />
                          {/* Step E (E-2 / W-14): the page was read more than once. Every read's answer sits beside the
                              page picture, and the row keeps its own buttons (Approve this figure / fix the value): Roam
                              never picks one of two printed figures. */}
                          {!isApproved && reads.length > 1 ? (
                            <div className="mt-3 rounded-2xl bg-[#f6f2ff] px-4 py-3" data-testid="mm-spec-reads">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>
                                  Every read of this value
                                </span>
                                {readsDisagree(s) ? (
                                  <Chip tone="amber" icon="warning">Hard to read — the reads do not agree</Chip>
                                ) : null}
                              </div>
                              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                                {reads.map((line) => (
                                  <div
                                    key={line.key}
                                    className={`rounded-xl bg-[#ffffff] px-3 py-2 shadow-sm ${line.printedNothing ? "opacity-80" : ""}`}
                                    data-testid={`mm-spec-read-${line.key}`}
                                  >
                                    <p className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>{line.label}</p>
                                    <p className={`${HEAD} mt-0.5 text-[16px] font-bold ${line.printedNothing ? SOFT : "text-[#1a1837]"}`}>
                                      {line.text}
                                    </p>
                                    <p className={`mt-0.5 flex flex-wrap items-center gap-1 text-[11px] ${SOFT}`}>
                                      {line.reader ? <span>{line.reader}</span> : null}
                                      {line.key !== "first" && line.agrees === true ? (
                                        <span className="font-semibold text-[#047857]">agrees with this figure</span>
                                      ) : null}
                                    </p>
                                  </div>
                                ))}
                              </div>
                              <p className={`mt-2 text-[12px] ${SOFT}`}>
                                The book is the only truth: compare these with the page on the left, then approve this figure
                                or fix the value.
                              </p>
                            </div>
                          ) : null}
                          {isApproved ? (
                            // An approved value shows only the cars it is on; the book's other cars are not offered.
                            <div className="mt-3">
                              <p className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>On these cars</p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {versions.filter((v) => ticked(s).includes(v.id)).map((v) => (
                                  <span
                                    key={v.id}
                                    className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[#c9bfff] bg-[#ede9fe] px-3 text-[13px] font-semibold text-[#5427e6]"
                                  >
                                    <LIcon name="check" className="text-[16px]" />
                                    {v.label}
                                    <span className="text-[11px] font-bold opacity-70">{v.market ? marketLabel(v.market).label : "market unknown"}</span>
                                  </span>
                                ))}
                                {!versions.some((v) => ticked(s).includes(v.id)) ? (
                                  <span className={`text-[13px] ${SOFT}`}>No car yet.</span>
                                ) : null}
                              </div>
                            </div>
                          ) : versions.length ? (
                            <div className="mt-3">
                              <p className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>Apply to versions</p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {versions.filter((v) => forBook(v) || ticked(s).includes(v.id)).map((v) => {
                                  const on = ticked(s).includes(v.id);
                                  return (
                                    <label
                                      key={v.id}
                                      className={`flex min-h-[36px] cursor-pointer items-center gap-2 rounded-full border px-3 text-[13px] font-semibold ${
                                        on ? "border-[#c9bfff] bg-[#ede9fe] text-[#5427e6]" : "border-[#e3dfff] bg-[#ffffff] text-[#484556]"
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        className="h-4 w-4 accent-[#6d4aff] [color-scheme:light]"
                                        checked={on}
                                        disabled={isApproved || !canEdit}
                                        onChange={() => toggle(s, v.id)}
                                      />
                                      {v.label}
                                      <span className="text-[11px] font-bold opacity-70">{v.market ? marketLabel(v.market).label : "market unknown"}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null}
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                            <p className={`text-[13px] ${SOFT}`}>Found on page {s.printed_page ?? "—"}</p>
                            {!isApproved ? (
                              <div className="flex gap-2">
                                {canEdit ? (
                                  <button
                                    type="button"
                                    className={`${BTN_GLASS} min-h-[40px] px-4 py-1.5`}
                                    onClick={() => {
                                      setEditing(s);
                                      setEditValue(specValueText(s));
                                    }}
                                  >
                                    Edit
                                  </button>
                                ) : null}
                                {canApprove ? (
                                  <>
                                    {missing ? null : <button
                                      type="button"
                                      className={`${BTN_STOP} min-h-[40px] px-4 py-1.5`}
                                      onClick={() => {
                                        setRejecting(s);
                                        setReason("");
                                      }}
                                    >
                                      Reject
                                    </button>}
                                    {newerOf(s) ? null : (
                                    <button
                                      type="button"
                                      className={`${BTN_MAIN} min-h-[40px] px-4 py-1.5`}
                                      disabled={busy || !ticked(s).length}
                                      onClick={() => void run(() => approveSpec(token, s.id, ticked(s)), `${specLabel(s)} approved.`)}
                                    >
                                      <LIcon name="check" className="text-[18px]" />
                                      Approve
                                    </button>
                                    )}
                                  </>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}

            {asideShown.length ? (
              <div className="space-y-3" data-testid="mm-specs-set-aside">
                <p className={`${HEAD} flex items-center gap-3 text-[20px] font-bold`}>
                  <IconBlob icon="inventory_2" from="#a855f7" to="#6d4aff" />
                  Set aside
                  <Chip tone="lilac">{setAsideAll.length}</Chip>
                </p>
                <p className={`text-[13px] ${SOFT}`}>
                  Set aside is decided, not waiting: nothing here needs you. Each one says which book keeps the figure.
                </p>
                <ul className="space-y-3">
                  {asideShown.map((s) => {
                    const setAsideLine = setAsideDraftRow(s)
                      ? setAsideReason({
                          kind: s.set_aside_kind,
                          newerTitle: detail.superseded?.[s.id]?.title ?? null,
                          carLabels: (s.newer_edition_car_ids ?? [])
                            .map((id) => versions.find((v) => v.id === id)?.label ?? "")
                            .filter(Boolean),
                        })
                      : s.reject_reason || "Set aside, with no reason recorded.";
                    return (
                      <li key={s.id} className={`${GLASS_SOFT} border-l-4 border-[#c4b5fd] p-5`} data-testid="mm-spec-set-aside-row">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <SpecRowName row={s} />
                            {s.applies_to ? (
                              <p className={`flex flex-wrap items-center gap-2 text-[13px] ${SOFT}`}>
                                <span>As printed: {s.applies_to}</span>
                                <ConditionChip row={s} />
                              </p>
                            ) : null}
                          </div>
                          <Chip tone="lilac" icon="inventory_2">Set aside</Chip>
                        </div>
                        <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]">
                          <LIcon name="info" className="text-[18px]" />
                          {setAsideLine}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-[#f6f2ff] px-4 py-3">
                          <span className={`text-[12px] font-bold uppercase tracking-wider ${SOFT}`}>Manual</span>
                          <b className={`${HEAD} text-[18px] text-[#5427e6]`}>{specValueText(s)}</b>
                          <span className={`ml-auto text-[13px] ${SOFT}`}>Written to no car</span>
                        </div>
                        <BookWords row={s} />
                        <p className={`mt-4 text-[13px] ${SOFT}`}>
                          Found on page {s.printed_page ?? "—"} ·{" "}
                          {setAsideDraftRow(s)
                            ? s.set_aside_kind === "duplicate"
                              ? "Stays set aside: the earlier row keeps the value."
                              : "Comes back on its own if the newer edition stops printing the figure."
                            : s.set_aside_kind === "no_car" || s.set_aside_kind === "newer_edition"
                              ? "Comes back on its own when a car it fits is added to the catalogue."
                              : "Stays set aside."}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </section>
        </div>

        {readOnly ? (
          <BottomBar text={approved
            ? `Every ${modelName.replace(/\s\d{4}.*$/, "")} version these specs are ticked for uses them.`
            : "Nothing here is waiting for you: every value is set aside and kept in the book as evidence."}>
            <button type="button" className={BTN_GLASS} onClick={onBack}>
              <LIcon name="arrow_back" className="text-[18px]" />
              Back to the model
            </button>
          </BottomBar>
        ) : null}
      </div>

      {adding ? (
        <GlassDialog
          badge="approve"
          title="Add this vehicle to the catalogue?"
          line={<>Roam built it from the book. Check it, then add it; the book&apos;s values that fit it go on it.</>}
          width={620}
          onClose={() => setAdding(null)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button type="button" className={BTN_MAIN} disabled={busy || !adding.platform_id} onClick={() => void addVehicle(adding)} data-testid="mm-add-vehicle-confirm">
                <LIcon name="add_circle" className="text-[18px]" />
                Add to the catalogue
              </button>
            </>
          }
        >
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-left text-[14px]" data-testid="mm-add-vehicle-preview">
            {vehicleFacts(adding).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className={SOFT}>{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          <p className={`mt-4 rounded-2xl bg-[#f6f2ff] px-4 py-3 text-left text-[13px] ${SOFT}`}>
            The book only proves this vehicle was built in {adding.built}. Trim, sizes and capacities are not copied from
            other versions: the book&apos;s own figures fill what it prints. You can change anything later in the catalogue.
          </p>
          {!adding.platform_id ? (
            <p className="mt-3 text-left text-[13px] font-semibold text-[#b91c1c]">Roam could not tell which model family it belongs to.</p>
          ) : null}
        </GlassDialog>
      ) : null}

      {allMode ? (
        <GlassDialog
          badge="approve"
          title={allMode === "match" ? `Approve the ${bulk.length} that match?` : `Approve ${bulk.length} specs?`}
          line={
            allMode === "match"
              ? `The book prints what these cars already have, so nothing changes on any car. They are marked as checked from the book.`
              : `Each one is written to the versions it is ticked for. ${modelName} versions switch to them now.`
          }
          onClose={() => setAllMode(null)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setAllMode(null)} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className={BTN_MAIN}
                disabled={busy}
                onClick={() => void approveBulk()}
              >
                <LIcon name="check_circle" className="text-[20px]" />
                Approve {bulk.length}
              </button>
            </>
          }
        >
          {left.length > bulk.length ? (
            <p className="flex items-center gap-3 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] font-semibold text-[#b45309]">
              <LIcon name="auto_awesome" className="text-[20px]" />
              {left.length - bulk.length} {allMode === "match" ? "others" : "that need checking"} are left for you.
            </p>
          ) : null}
          {sureByGroup.length ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {sureByGroup.map(({ g, n }) => (
                <span key={g.kind} className="inline-flex min-h-[40px] items-center gap-2 rounded-2xl bg-[#f6f2ff] px-3 text-[14px] font-semibold">
                  <LIcon name={g.icon} className="text-[18px] text-[#6d4aff]" />
                  {g.title} {n}
                </span>
              ))}
            </div>
          ) : null}
        </GlassDialog>
      ) : null}

      {editing ? (
        <GlassDialog
          badge="edit"
          title={specLabel(editing)}
          line={`Page ${editing.printed_page ?? "—"}. Type the value as the manual prints it.`}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setEditing(null)} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className={BTN_MAIN}
                disabled={busy || !editValue.trim()}
                onClick={() =>
                  void run(async () => {
                    const v = { ...((editing.value ?? {}) as Record<string, unknown>) };
                    if (editing.kind === "tyre") v.size = editValue.trim();
                    else if (editing.kind === "bulb") {
                      const [first, w] = editValue.split("·").map((x) => x.trim());
                      // BU-ENG-57: "21 W" is the wattage alone (the page printed no bulb number); keep it as watts.
                      if (!w && /^\d+(?:\.\d+)?\s*W$/i.test(first)) {
                        delete v.bulb_ref;
                        delete v.wattage_w;
                        v.watts = first.replace(/\s*W$/i, "");
                        v.is_led = false;
                      } else {
                        const ref = first;
                        const watts = w ? w.replace(/\s*W$/i, "") : "";
                        if (ref && !v.is_led) v.bulb_ref = ref;
                        if (watts) v.watts = watts;
                        v.is_led = /^led$/i.test(ref);
                      }
                    } else v.value = editValue.trim();
                    // Cars are only sent when the owner changed them; otherwise the rule keeps placing the value.
                    await patchSpec(token, editing.id, { value: v, ...(ticks[editing.id] !== undefined || ownerTicked(editing) ? { version_ids: ticked(editing) } : {}) });
                    setEditing(null);
                  }, "Saved.")
                }
              >
                Save
              </button>
            </>
          }
        >
          <label className="block text-[14px] font-semibold">
            Value
            <input className={INPUT} value={editValue} onChange={(e) => setEditValue(e.target.value)} />
          </label>
          <p className="mt-3 flex items-center gap-2 rounded-2xl bg-[#f6f2ff] px-4 py-3 text-[13px]">
            <span className={SOFT}>Now {nowText({ now: editing.now, version_ids: ticked(editing) })}</span>
            <LIcon name="arrow_forward" className="text-[16px] text-[#a8a3bd]" />
            <b className="text-[#5427e6]">{editValue || "—"}</b>
          </p>
        </GlassDialog>
      ) : null}

      {rejecting ? (
        <GlassDialog
          badge="reject"
          title={`Reject ${specLabel(rejecting)}?`}
          line="This value will not be used. What Roam has now stays."
          onClose={() => setRejecting(null)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setRejecting(null)} disabled={busy}>
                Keep it
              </button>
              <button
                type="button"
                className={BTN_STOP}
                disabled={busy || reason.trim().length < 10}
                onClick={() =>
                  void run(async () => {
                    await rejectSpec(token, rejecting.id, reason.trim());
                    setRejecting(null);
                  }, "Value rejected.")
                }
              >
                Reject
              </button>
            </>
          }
        >
          <label className="block text-[14px] font-semibold">
            Why?
            <textarea className={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: this is the turbo figure" />
          </label>
          <p className={`mt-1 text-[13px] ${SOFT}`}>At least 10 characters.</p>
        </GlassDialog>
      ) : null}
    </div>
  );
}
