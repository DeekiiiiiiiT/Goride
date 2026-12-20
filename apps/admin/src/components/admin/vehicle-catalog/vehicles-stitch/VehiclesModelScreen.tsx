/**
 * Model page: every version of one model (Stitch: model_toyota_roomy_versions desktop + phone,
 * filter_versions_sheet + quick_look_sheet on phone, quick_look_side_sheet on desktop).
 */
import { useMemo, useState } from "react";
import { versionDifferenceLabel } from "@roam/vehicle-catalog-core";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import type { CarVerification } from "../../maintenance-master/manuals/manualsApi";
import type { SisterVehicleRow } from "../vehiclesCatalogApi";
import { VehicleSpecificationSheet } from "../VehicleSpecificationSheet";
import { modelYearSpan, rowFingerprint } from "./vehiclesStitchShared";
import { Btn, Card, Chip, Empty, IconBtn, NoMatch, Pill, SearchBox, Sheet, makerGradient } from "../../parts-database/kit/pdbKit";
import { Code, MakerDot, MakerTile, MenuRow, PhoneBottom, ReadyRing, VehiclesFrame } from "./vehKit";
import { useManualVerification } from "./manualVerification";

type Drive = "all" | "2wd" | "4wd";
type Phase = "all" | "before" | "after";
type Manual = "all" | "verified" | "unverified";
type Filters = { drive: Drive; phase: Phase; manual: Manual };
const NO_FILTERS: Filters = { drive: "all", phase: "all", manual: "all" };

type Props = {
  make: string;
  model: string;
  versions: VehicleCatalogRecord[];
  sisters: SisterVehicleRow[];
  logoPath?: string | null;
  logoByMake: Map<string, string | null | undefined>;
  specCountById: Map<string, number>;
  keyPartsById: Map<string, { ready: number; total: number }>;
  dupes: Map<string, number>;
  /** "Vehicles" crumb. */
  onHome: () => void;
  /** Back to the maker page. */
  onBack: () => void;
  onOpenCar: (r: VehicleCatalogRecord) => void;
  onAddCar: () => void;
  /** For the verified-by-manual badges (Dominion only). */
  token?: string;
};

/** Before / after the mid-life update, from the car's own series field. null = the record doesn't say. */
export function seriesPhase(v: Pick<VehicleCatalogRecord, "trim_series">): "before" | "after" | null {
  const s = String(v.trim_series ?? "").toLowerCase();
  if (!s) return null;
  if (s.includes("before the update")) return "before";
  if (s.includes("after the update")) return "after";
  if (!s.includes("facelift")) return null;
  return s.includes("pre") ? "before" : "after";
}

/** The filter's phase: the series field when it says, else today's 2020 rule (kept so older rows still sort). */
export function updatePhase(v: Pick<VehicleCatalogRecord, "trim_series" | "production_start_year" | "production_end_year">): "before" | "after" | null {
  const own = seriesPhase(v);
  if (own) return own;
  if ((v.production_end_year ?? 9999) <= 2020 && v.production_start_year < 2020) return "before";
  if (v.production_start_year >= 2020) return "after";
  return null;
}

function driveOf(v: VehicleCatalogRecord): "2wd" | "4wd" | null {
  const d = (v.drivetrain ?? "").toLowerCase();
  if (d.includes("4wd")) return "4wd";
  if (d.includes("2wd")) return "2wd";
  return null;
}

function yearsLabel(v: VehicleCatalogRecord): string {
  const end = v.production_end_year;
  return `${v.production_start_year}–${end && end < 9999 ? end : "now"}`;
}

function VerificationChip({ v }: { v: CarVerification | undefined }) {
  if (!v) return null;
  if (v.status === "added_from_manual") return <Chip tone="ok" icon="menu_book">Added from a manual</Chip>;
  if (v.status === "verified") return <Chip tone="ok" icon="menu_book">From a maker&apos;s manual</Chip>;
  if (v.status === "partly") {
    return (
      <Chip tone="warn" icon="rule">
        Partly from a manual{v.coverage ? ` (${v.coverage.have}/${v.coverage.need})` : ""}
      </Chip>
    );
  }
  return <Chip tone="slate">Not verified</Chip>;
}

export function VehiclesModelScreen({
  make,
  model,
  versions,
  sisters,
  logoPath,
  specCountById,
  keyPartsById,
  dupes,
  onHome,
  onBack,
  onOpenCar,
  onAddCar,
  token = "",
}: Props) {
  const verification = useManualVerification(token, versions.map((v) => v.id));
  const isVerified = (id: string) => {
    const st = verification.get(id)?.status;
    return st === "verified" || st === "added_from_manual";
  };
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [filterQ, setFilterQ] = useState("");
  const [viewRecord, setViewRecord] = useState<VehicleCatalogRecord | null>(null);
  const [filterSheet, setFilterSheet] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const matches = (v: VehicleCatalogRecord, f: Filters) => {
    if (f.drive !== "all" && driveOf(v) !== f.drive) return false;
    if (f.phase !== "all" && updatePhase(v) !== f.phase) return false;
    if (f.manual === "verified" && !isVerified(v.id)) return false;
    if (f.manual === "unverified" && isVerified(v.id)) return false;
    return true;
  };

  const counts = useMemo(
    () => ({
      all: versions.length,
      "2wd": versions.filter((v) => driveOf(v) === "2wd").length,
      "4wd": versions.filter((v) => driveOf(v) === "4wd").length,
      before: versions.filter((v) => updatePhase(v) === "before").length,
      after: versions.filter((v) => updatePhase(v) === "after").length,
      verified: versions.filter((v) => isVerified(v.id)).length,
      unverified: versions.filter((v) => !isVerified(v.id)).length,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [versions, verification],
  );

  const filtered = useMemo(() => {
    let list = versions.filter((v) => matches(v, filters));
    const q = filterQ.trim().toLowerCase();
    if (q) {
      list = list.filter((v) => {
        const hay = [v.chassis_code, v.engine_code, versionDifferenceLabel(v), v.trim_series, yearsLabel(v)].join(" ").toLowerCase();
        return hay.includes(q);
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versions, filters, filterQ, verification]);

  const activeCount = (filters.drive !== "all" ? 1 : 0) + (filters.phase !== "all" ? 1 : 0) + (filters.manual !== "all" ? 1 : 0);
  const anyFilter = activeCount > 0 || filterQ.trim() !== "";
  const clearAll = () => {
    setFilters(NO_FILTERS);
    setFilterQ("");
  };
  const showManual = verification.size > 0;

  /** Quick pills (desktop row + phone sideways row): one per group, pressing again turns it off. */
  const pills: Array<{ id: string; label: string; count: number; on: boolean; press: () => void }> = [
    { id: "all", label: "All", count: counts.all, on: activeCount === 0, press: () => setFilters(NO_FILTERS) },
    { id: "2wd", label: "2WD", count: counts["2wd"], on: filters.drive === "2wd", press: () => setFilters((f) => ({ ...f, drive: f.drive === "2wd" ? "all" : "2wd" })) },
    { id: "4wd", label: "4WD", count: counts["4wd"], on: filters.drive === "4wd", press: () => setFilters((f) => ({ ...f, drive: f.drive === "4wd" ? "all" : "4wd" })) },
    { id: "before", label: "Before the update", count: counts.before, on: filters.phase === "before", press: () => setFilters((f) => ({ ...f, phase: f.phase === "before" ? "all" : "before" })) },
    { id: "after", label: "After the update", count: counts.after, on: filters.phase === "after", press: () => setFilters((f) => ({ ...f, phase: f.phase === "after" ? "all" : "after" })) },
    // The catalogue is placeholder data until a maker's manual stands behind a version.
    ...(showManual
      ? [
          { id: "verified", label: "Verified by a manual", count: counts.verified, on: filters.manual === "verified", press: () => setFilters((f) => ({ ...f, manual: f.manual === "verified" ? "all" : "verified" })) },
          { id: "unverified", label: "Not verified", count: counts.unverified, on: filters.manual === "unverified", press: () => setFilters((f) => ({ ...f, manual: f.manual === "unverified" ? "all" : "unverified" })) },
        ]
      : []),
  ];

  const platformSisters = sisters.filter((s) => s.model !== model);
  const span = versions.length ? modelYearSpan(versions) : null;
  const headerLine = `${versions.length} version${versions.length === 1 ? "" : "s"}${span ? ` · ${span.min}–${span.max >= 9999 ? "now" : span.max}` : ""}`;
  const draftCount = versions.filter((v) => matches(v, draft)).length;

  return (
    <VehiclesFrame
      crumbs={[{ label: "Vehicles", onClick: onHome }, { label: make, onClick: onBack }, { label: model }]}
      title={`${make} ${model}`}
      titleOnPhoneOnly
      phoneMenu={() => setMenuOpen(true)}
      glowMake={make}
      testId="model-screen"
    >
      <Card testId="model-hero" className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-72 rounded-full opacity-25 blur-3xl" style={{ background: makerGradient(make) }} />
        <div className="relative flex flex-wrap items-center gap-4 md:gap-6">
          <span className="md:hidden">
            <MakerTile make={make} logoPath={logoPath} size={64} />
          </span>
          <span className="hidden md:inline-flex">
            <MakerTile make={make} logoPath={logoPath} size={80} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="pdb-head truncate text-[22px] font-extrabold leading-tight tracking-tight md:text-[40px]">
              {make} {model}
            </h2>
            <p className="text-[15px] text-[var(--pdb-muted)]" data-testid="model-counts">{headerLine}</p>
          </div>
          <Btn kind="primary" icon="add" className="hidden md:inline-flex" onClick={onAddCar} data-testid="model-add">
            Add a version
          </Btn>
        </div>
        {platformSisters.length > 0 ? (
          <div className="relative -mx-4 mt-4 flex items-center gap-2 overflow-x-auto border-t border-[var(--pdb-border)] px-4 pt-4 md:mx-0 md:flex-wrap md:border-0 md:px-0 md:pl-[104px] md:pt-2" data-testid="model-sisters">
            <span className="shrink-0 text-[13px] font-semibold text-[var(--pdb-muted)]">Same car:</span>
            {platformSisters.map((s) => (
              <span key={s.id} className="inline-flex min-h-[32px] shrink-0 items-center gap-2 rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-raised)] px-3 text-[13px] font-semibold">
                <MakerDot make={s.make} />
                {s.make} {s.model}
              </span>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Filters: desktop pills + box; phone box + round filter button (sheet) + sideways pills. */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 md:mx-0 md:flex-1 md:flex-wrap md:overflow-visible md:px-0 order-2 md:order-1" data-testid="model-pills">
          {pills.map((p) => (
            <Pill key={p.id} on={p.on} onClick={p.press} testId={`model-pill-${p.id}`}>
              {p.label} <span className="pdb-num">{p.count}</span>
            </Pill>
          ))}
        </div>
        <div className="order-1 flex items-center gap-3 md:order-2 md:w-[280px] md:shrink-0">
          <div className="min-w-0 flex-1">
            <SearchBox value={filterQ} onChange={setFilterQ} placeholder="Filter versions" label="Filter versions" testId="model-filter" />
          </div>
          <span className="relative md:hidden">
            <IconBtn
              icon="tune"
              label={activeCount ? `Filter, ${activeCount} on` : "Filter"}
              onClick={() => {
                setDraft(filters);
                setFilterSheet(true);
              }}
            />
            {activeCount ? (
              <span className="pdb-num pointer-events-none absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--pdb-primary)] px-1 text-[11px] text-[var(--pdb-on-primary)]" data-testid="model-filter-badge">
                {activeCount}
              </span>
            ) : null}
          </span>
        </div>
      </div>

      {versions.length === 0 ? (
        <Empty title={`No ${make} ${model} versions yet.`} action={<Btn kind="primary" icon="add" onClick={onAddCar}>Add a version</Btn>} />
      ) : filtered.length === 0 ? (
        <NoMatch text="No version matches" clearLabel={anyFilter ? "Clear filters" : "Clear search"} onClear={clearAll} />
      ) : (
        <div className="flex flex-col gap-4" data-testid="model-versions">
          {filtered.map((v) => {
            const dupe = (dupes.get(rowFingerprint(v)) ?? 0) > 1;
            const specs = specCountById.get(v.id);
            const kp = keyPartsById.get(v.id);
            const drive = driveOf(v);
            const phase = seriesPhase(v);
            const diffRest = versionDifferenceLabel(v)
              .split(" · ")
              .filter((b) => b && b !== "2WD" && b !== "4WD");
            const soft = [phase === "before" ? "Before the update" : phase === "after" ? "After the update" : null, ...diffRest, v.transmission]
              .filter(Boolean)
              .join(" · ");
            const ver = verification.get(v.id);
            return (
              <article
                key={v.id}
                data-testid="model-version-card"
                className={`flex flex-col gap-3 rounded-[24px] p-4 shadow-[var(--pdb-shadow)] md:min-h-[88px] md:flex-row md:items-center md:gap-4 md:rounded-[16px] md:px-6 md:py-4 ${
                  dupe ? "border border-[#f59e0b]/40 bg-[var(--pdb-warn-bg)]" : "pdb-glass"
                }`}
              >
                <button type="button" className="flex min-w-0 items-start gap-3 text-left md:w-[300px] md:shrink-0 md:items-center" onClick={() => onOpenCar(v)}>
                  <span className="mt-2 hidden md:mt-0 md:inline-flex"><MakerDot make={make} /></span>
                  <span className="flex min-w-0 flex-col">
                    <span className="pdb-head text-[17px] font-bold md:text-[19px]">
                      {yearsLabel(v)}
                      {drive ? ` · ${drive.toUpperCase()}` : ""}
                    </span>
                    {soft ? <span className="text-[13px] text-[var(--pdb-muted)] md:text-[15px]">{soft}</span> : null}
                  </span>
                </button>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  {dupe ? <Chip tone="warn" icon="content_copy">Looks like a duplicate</Chip> : null}
                  <VerificationChip v={ver} />
                  {ver?.note_rules ? (
                    <Chip tone="ok">Service: maker&apos;s note</Chip>
                  ) : verification.size ? (
                    <Chip tone="slate">Service: Roam default</Chip>
                  ) : null}
                  {v.chassis_code ? <Code>{v.chassis_code}</Code> : null}
                  {v.engine_code ? <Code>{v.engine_code}</Code> : null}
                </div>
                <div className="flex items-center gap-3 border-t border-[var(--pdb-border)] pt-3 md:shrink-0 md:border-0 md:pt-0">
                  <ReadyRing ready={kp?.ready ?? null} total={kp?.total ?? null} size={48} testId="model-version-ring" />
                  <span className="flex min-w-[72px] flex-col text-[13px] leading-5">
                    <span className="pdb-num font-semibold">{kp ? `${kp.ready} of ${kp.total}` : "—"}</span>
                    {specs != null ? (
                      <span className="text-[var(--pdb-muted)]" data-testid="model-version-specs">
                        {specs} spec{specs === 1 ? "" : "s"}
                      </span>
                    ) : null}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    <IconBtn icon="visibility" label="Quick look" onClick={() => setViewRecord(v)} />
                    <Btn onClick={() => onOpenCar(v)} data-testid="model-version-open">Open</Btn>
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PhoneBottom>
        <Btn kind="primary" icon="add" className="w-full" onClick={onAddCar} data-testid="model-add-phone">
          Add a version
        </Btn>
      </PhoneBottom>

      {filterSheet ? (
        <Sheet
          label="Filter"
          onClose={() => setFilterSheet(false)}
          testId="model-filter-sheet"
          footer={
            <>
              <Btn className="w-full md:w-auto" onClick={() => setDraft(NO_FILTERS)} data-testid="model-filter-clear">Clear</Btn>
              <Btn
                kind="primary"
                className="w-full md:w-auto"
                data-testid="model-filter-show"
                onClick={() => {
                  setFilters(draft);
                  setFilterSheet(false);
                }}
              >
                Show {draftCount}
              </Btn>
            </>
          }
        >
          <div className="flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <h2 className="pdb-head text-[22px] font-bold">Filter</h2>
              <IconBtn icon="close" label="Close" onClick={() => setFilterSheet(false)} />
            </div>
            <FilterGroup
              title="Drive"
              value={draft.drive}
              onPick={(drive) => setDraft((d) => ({ ...d, drive }))}
              options={[
                { id: "all", label: "All" },
                { id: "2wd", label: "2WD", count: counts["2wd"] },
                { id: "4wd", label: "4WD", count: counts["4wd"] },
              ]}
            />
            <FilterGroup
              title="Update"
              value={draft.phase}
              onPick={(phase) => setDraft((d) => ({ ...d, phase }))}
              options={[
                { id: "all", label: "All" },
                { id: "before", label: "Before the update", count: counts.before },
                { id: "after", label: "After the update", count: counts.after },
              ]}
            />
            {showManual ? (
              <FilterGroup
                title="Manual"
                value={draft.manual}
                onPick={(manual) => setDraft((d) => ({ ...d, manual }))}
                options={[
                  { id: "all", label: "All" },
                  { id: "verified", label: "Verified by a manual", count: counts.verified },
                  { id: "unverified", label: "Not verified", count: counts.unverified },
                ]}
              />
            ) : null}
          </div>
        </Sheet>
      ) : null}

      {menuOpen ? (
        <Sheet label={`${make} ${model} menu`} onClose={() => setMenuOpen(false)} testId="model-menu">
          <div className="flex flex-col gap-2">
            <MenuRow icon="directions_car" title={`All ${make} models`} testId="model-menu-maker" onClick={() => { setMenuOpen(false); onBack(); }} />
            <MenuRow icon="home" title="Vehicles home" testId="model-menu-home" onClick={() => { setMenuOpen(false); onHome(); }} />
          </div>
        </Sheet>
      ) : null}

      {viewRecord ? (
        <VehicleSpecificationSheet
          record={viewRecord}
          onClose={() => setViewRecord(null)}
          onOpenCar={() => {
            const r = viewRecord;
            setViewRecord(null);
            onOpenCar(r);
          }}
        />
      ) : null}
    </VehiclesFrame>
  );
}

function FilterGroup<T extends string>({
  title,
  value,
  options,
  onPick,
}: {
  title: string;
  value: T;
  options: Array<{ id: T; label: string; count?: number }>;
  onPick: (id: T) => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-[12px] font-semibold text-[var(--pdb-muted)]">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Pill key={o.id} on={value === o.id} onClick={() => onPick(o.id)} testId={`model-sheet-${title.toLowerCase()}-${o.id}`}>
            {o.label}
            {o.count != null ? <span className="pdb-num">{o.count}</span> : null}
          </Pill>
        ))}
      </div>
    </section>
  );
}

