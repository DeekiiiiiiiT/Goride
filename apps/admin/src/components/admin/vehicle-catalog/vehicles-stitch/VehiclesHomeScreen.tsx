/**
 * Vehicles home (Stitch: vehicles_home + vehicles_home_searching, desktop + phone; shared no_match state).
 * Database-only dashboard: every number counts rows in Dominion, nothing comes from the apps.
 */
import { useEffect, useState, type ReactNode } from "react";
import { versionDifferenceLabel } from "@roam/vehicle-catalog-core";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import type { CatalogMakerSummary, VehiclesDashboard, VehiclesDashboardChange } from "../vehiclesCatalogApi";
import type { PartsOverview } from "../../parts-database/partsDatabaseApi";
import { rowFingerprint, VEHICLE_SEARCH_EXAMPLES } from "./vehiclesStitchShared";
import { Btn, Card, Chip, GroupTitle, IconBtn, InfoTip, NoMatch, PIcon, RowBtn, SearchBox, Sheet } from "../../parts-database/kit/pdbKit";
import { ManualBadge } from "../ManualBadge";
import { Bar, Code, ErrorLine, MakerDot, MakerTile, MenuRow, PhoneBottom, ReadyRing, VehiclesFrame, readyColour } from "./vehKit";
import { KEY_PARTS_TOTAL } from "./keyPartsRows";
import { PowertrainHomeCards } from "./PowertrainHomeCards";
import { seriesPhase } from "./VehiclesModelScreen";

type Props = {
  makers: CatalogMakerSummary[];
  items: VehicleCatalogRecord[];
  recentCars: VehicleCatalogRecord[];
  logoByMake: Map<string, string | null | undefined>;
  search: string;
  onSearch: (q: string) => void;
  filteredSearch: VehicleCatalogRecord[];
  dashboard: VehiclesDashboard | undefined;
  dashboardLoading: boolean;
  dashboardError: boolean;
  onRetryDashboard: () => void;
  overview: PartsOverview | undefined;
  /** The same total as the Pending catalog tabs and the menu badge. */
  waiting?: number;
  overviewError: boolean;
  onRetryOverview: () => void;
  onOpenMaker: (make: string) => void;
  onOpenCar: (r: VehicleCatalogRecord, tab?: string) => void;
  onAddCar: () => void;
  onOpenLegacy: () => void;
  onReviewDuplicates: () => void;
  onReviewNoSpecs: () => void;
  onAddLogos: () => void;
  /** Go to another Dominion page (parts database, pending catalog, car pictures). */
  onOpenPage: (page: string, params?: Record<string, string>) => void;
  onOpenPowertrainCheck: () => void;
};

const RESULTS_FIRST = 12;
const nf = new Intl.NumberFormat("en-US");
const fmt = (n: number | undefined | null) => (n == null ? "—" : nf.format(n));

function shortDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function yearsLabel(r: VehicleCatalogRecord): string {
  const end = r.production_end_year;
  return `${r.production_start_year}–${end && end < 9999 ? end : "now"}`;
}

function driveLabel(r: VehicleCatalogRecord): string | null {
  const d = (r.drivetrain ?? "").toLowerCase();
  if (d.includes("4wd") || d.includes("awd")) return "4WD";
  if (d.includes("2wd") || d.includes("fwd")) return "2WD";
  return null;
}

/** "2016–2020 · 2WD" */
function yearsDrive(r: VehicleCatalogRecord): string {
  return [yearsLabel(r), driveLabel(r)].filter(Boolean).join(" · ");
}

/** "2WD · before the update · 1.0 petrol" (the update only when the car's own record says). */
function differenceLine(r: VehicleCatalogRecord): string {
  const phase = seriesPhase(r);
  const bits = versionDifferenceLabel(r).split(" · ").filter(Boolean);
  if (phase) bits.splice(bits[0] === "2WD" || bits[0] === "4WD" ? 1 : 0, 0, phase === "before" ? "before the update" : "after the update");
  return bits.join(" · ");
}

const FIELD_WORDS: Record<string, string> = {
  engine_code: "engine code",
  chassis_code: "frame code",
  production_start_year: "years",
  production_end_year: "years",
  production_start_month: "years",
  production_end_month: "years",
  drivetrain: "drive",
  body_type: "body",
  fuel_type: "fuel",
  transmission: "gearbox",
  catalog_trim: "grade",
  trim_series: "grade",
  engine_displacement_cc: "engine size",
  status: "status",
  make: "maker",
  model: "model",
};

/** "Specs edited", "Engine code, years edited", "Brake fluid added". */
function changeText(ch: VehiclesDashboardChange): string {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (ch.kind === "spec") return cap(`${ch.specLabel || "a spec"} ${ch.action}`);
  if (ch.action === "added") return "Car added";
  if (ch.action === "removed") return "Car removed";
  const words = [...new Set((ch.fields ?? []).map((f) => FIELD_WORDS[f] ?? f.replace(/_/g, " ")))];
  if (!words.length || words.length > 3) return "Details edited";
  const shown = words.slice(0, 2).join(", ");
  return cap(words.length > 2 ? `${shown} and ${words[2]} edited` : `${shown} edited`);
}

function Skel({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="pdb-skel h-14 rounded-[16px]" />
      ))}
    </div>
  );
}

function CountBubble({ n, tone = "violet" }: { n: number; tone?: "violet" | "coral" }) {
  return (
    <span
      className={`pdb-num inline-flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-[13px] ${
        tone === "coral" ? "bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"
      }`}
    >
      {fmt(n)}
    </span>
  );
}

function CountCard({
  label,
  icon,
  from,
  to,
  value,
  line,
  bar,
  amber,
  failed,
  onRetry,
  onClick,
  testId,
}: {
  label: string;
  icon: string;
  from: string;
  to: string;
  value: string;
  line: string;
  bar?: { value: number; total: number };
  amber?: boolean;
  failed?: boolean;
  onRetry: () => void;
  onClick: () => void;
  testId: string;
}) {
  return (
    <div data-testid={testId} className="pdb-glass relative flex min-w-[168px] shrink-0 flex-col gap-3 rounded-[24px] p-4 md:min-w-0 md:p-6">
      <div className="flex items-start justify-between">
        <span className="flex h-11 w-11 items-center justify-center rounded-full text-[#ffffff]" style={{ background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` }}>
          <PIcon name={icon} fill className="text-[22px]" />
        </span>
        {!failed ? (
          <span className="hidden md:inline-flex">
            <IconBtn icon="arrow_forward" label={`Open ${label.toLowerCase()}`} onClick={onClick} />
          </span>
        ) : null}
      </div>
      <button type="button" onClick={onClick} disabled={failed} className="flex flex-col gap-1 text-left disabled:cursor-default">
        <span className="text-[13px] text-[var(--pdb-muted)]">{label}</span>
        {failed ? null : (
          <>
            <span className={`pdb-num text-[32px] font-extrabold leading-tight md:text-[40px] ${amber ? "text-[var(--pdb-warn)]" : ""}`}>{value}</span>
            <span className="text-[13px] text-[var(--pdb-muted)]">{line}</span>
          </>
        )}
      </button>
      {failed ? (
        <div className="flex flex-col items-start gap-2">
          <span className="text-[13px] text-[var(--pdb-muted)]">Not loaded</span>
          <RowBtn onClick={onRetry}>Try again</RowBtn>
        </div>
      ) : bar ? (
        <Bar value={bar.value} total={bar.total} colour="#10b981" />
      ) : null}
    </div>
  );
}

export function VehiclesHomeScreen(props: Props) {
  const {
    makers,
    items,
    recentCars,
    logoByMake,
    search,
    onSearch,
    filteredSearch,
    dashboard,
    dashboardLoading,
    dashboardError,
    onRetryDashboard,
    overview,
    waiting,
    overviewError,
    onRetryOverview,
    onOpenMaker,
    onOpenCar,
    onAddCar,
    onOpenLegacy,
    onOpenPage,
    onOpenPowertrainCheck,
  } = props;
  const [allMakers, setAllMakers] = useState(false);
  const [allComplete, setAllComplete] = useState(false);
  const [allResults, setAllResults] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setAllResults(false), [search]);

  const q = search.trim();
  const searching = q.length > 0;
  const byId = new Map(items.map((r) => [r.id, r]));
  const makerTotal = makers.length || new Set(items.map((r) => r.make.toLowerCase())).size;
  const sortedMakers = [...makers].sort((a, b) => (b.version_count ?? 0) - (a.version_count ?? 0));
  const shownMakers = allMakers ? sortedMakers : sortedMakers.slice(0, 6);

  const versions = overview?.vehicles ?? dashboard?.versions ?? items.length;
  const withParts = overview?.vehiclesWithParts;

  const readinessById = new Map((dashboard?.cars ?? []).map((c) => [c.id, c.keyParts]));
  for (const c of dashboard?.mostComplete ?? []) readinessById.set(c.id, c.keyParts);

  const mostComplete = (dashboard?.mostComplete ?? [])
    .map((c) => ({ ...c, car: byId.get(c.id) }))
    .filter((c): c is typeof c & { car: VehicleCatalogRecord } => Boolean(c.car));
  const shownComplete = allComplete ? mostComplete : mostComplete.slice(0, 3);

  const recentChanges = (dashboard?.recentChanges ?? [])
    .map((ch) => ({ ch, car: byId.get(ch.carId) }))
    .filter((x): x is { ch: VehiclesDashboardChange; car: VehicleCatalogRecord } => Boolean(x.car));

  const shownResults = allResults ? filteredSearch : filteredSearch.slice(0, RESULTS_FIRST);
  const pendingApproval = dashboard?.pendingApproval ?? 0;

  const makersToggle = makers.length > 6 ? (
    <Btn onClick={() => setAllMakers((v) => !v)} data-testid="home-makers-all">
      {allMakers ? "Show top 6" : `All ${fmt(makers.length)} makers`}
    </Btn>
  ) : null;

  const countCards = (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:px-0 lg:grid-cols-4" data-testid="home-counts">
      <CountCard
        testId="home-tile-versions"
        label="Car versions"
        icon="directions_car"
        from="#6d4aff"
        to="#a855f7"
        value={fmt(versions)}
        line={`across ${fmt(makerTotal)} makers`}
        failed={overviewError && !dashboard}
        onRetry={onRetryOverview}
        onClick={() => setAllMakers(true)}
      />
      <CountCard
        testId="home-tile-with-parts"
        label="Cars with parts"
        icon="check_circle"
        from="#10b981"
        to="#14b8a6"
        value={fmt(withParts)}
        line={`of ${fmt(versions)} versions`}
        bar={withParts != null && versions ? { value: withParts, total: versions } : undefined}
        failed={overviewError}
        onRetry={onRetryOverview}
        onClick={() => onOpenPage("parts-catalog", { tab: "database" })}
      />
      <CountCard
        testId="home-tile-parts"
        label="Parts on file"
        icon="inventory_2"
        from="#3b82f6"
        to="#6366f1"
        value={fmt(overview?.partsOnFile)}
        line="in the parts database"
        failed={overviewError}
        onRetry={onRetryOverview}
        onClick={() => onOpenPage("parts-catalog", { tab: "database" })}
      />
      <CountCard
        testId="home-tile-waiting"
        label="Waiting to check"
        icon="priority_high"
        from="#f59e0b"
        to="#f43f5e"
        value={fmt(waiting)}
        line="cars and parts"
        amber={(waiting ?? 0) > 0}
        failed={overviewError}
        onRetry={onRetryOverview}
        onClick={() => onOpenPage("pending-motor-vehicles")}
      />
    </div>
  );

  const completeCard = (
    <Card testId="home-complete">
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <h2 className="pdb-head text-[17px] font-bold md:text-[22px]">
            <span className="md:hidden">How complete</span>
            <span className="hidden md:inline">How complete is the catalogue</span>
          </h2>
          <InfoTip text={`Key parts readiness across all ${fmt(dashboard?.versions ?? versions)} car versions (out of ${KEY_PARTS_TOTAL} key parts each).`} />
        </div>
        {dashboardLoading && !dashboard ? (
          <Skel rows={4} />
        ) : (
          <>
            <CompletenessBar dashboard={dashboard} />
            <div className="flex flex-wrap gap-2">
              <Chip>{fmt(dashboard?.withSpecs)} versions have specs</Chip>
              <Chip>{fmt(dashboard?.withoutSpecs)} have none</Chip>
            </div>
            <div className="flex flex-col gap-3 border-t border-[var(--pdb-border)] pt-4">
              <GroupTitle
                right={
                  mostComplete.length > 3 ? (
                    <span className="hidden md:inline-flex">
                      <Btn onClick={() => setAllComplete((v) => !v)}>{allComplete ? "Show fewer" : "See all"}</Btn>
                    </span>
                  ) : null
                }
              >
                Most complete
              </GroupTitle>
              {shownComplete.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-6 text-center">
                  <p className="text-[15px] text-[var(--pdb-muted)]">No car has key parts on file yet.</p>
                  <Btn icon="add" onClick={() => onOpenPage("parts-catalog", { tab: "add-parts" })}>Add a part</Btn>
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--pdb-border)]">
                  {shownComplete.map(({ car, keyParts, specCount }) => (
                    <div key={car.id} data-testid="home-complete-row" className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:gap-4">
                      <button type="button" className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onOpenCar(car)}>
                        <MakerDot make={car.make} />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-[15px] font-semibold">{car.make} {car.model}</span>
                          <span className="text-[13px] text-[var(--pdb-muted)]">{yearsDrive(car)}</span>
                        </span>
                      </button>
                      <div className="flex items-center gap-3">
                        {specCount > 0 ? (
                          <RowBtn onClick={() => onOpenCar(car, "specs")}>
                            {specCount} spec{specCount === 1 ? "" : "s"}
                          </RowBtn>
                        ) : null}
                        <span className="flex flex-1 items-center gap-2 md:w-40 md:flex-none">
                          <Bar value={keyParts} total={KEY_PARTS_TOTAL} />
                          <span className="pdb-num shrink-0 text-[13px]" style={{ color: readyColour(keyParts, KEY_PARTS_TOTAL) }}>
                            {keyParts} of {KEY_PARTS_TOTAL}
                          </span>
                        </span>
                        <span className="hidden md:inline-flex">
                          <IconBtn icon="chevron_right" label={`Open ${car.make} ${car.model}`} onClick={() => onOpenCar(car)} />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {mostComplete.length > 3 ? (
                <Btn className="w-full md:hidden" onClick={() => setAllComplete((v) => !v)}>{allComplete ? "Show fewer" : "See all"}</Btn>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Card>
  );

  const makersCard = (
    <Card testId="home-makers">
      <div className="flex flex-col gap-5">
        <GroupTitle right={makersToggle ? <span className="hidden md:inline-flex">{makersToggle}</span> : null}>
          <span className="flex items-center gap-2 md:text-[22px]">
            Makers <CountBubble n={makerTotal} />
          </span>
        </GroupTitle>
        {makers.length === 0 ? (
          <p className="text-[15px] text-[var(--pdb-muted)]">No makers on file yet.</p>
        ) : (
          <div className="grid grid-cols-3 gap-3 md:gap-4">
            {shownMakers.map((m) => (
              <button
                key={m.make}
                type="button"
                data-testid="home-maker-tile"
                onClick={() => onOpenMaker(m.make)}
                className="flex flex-col items-center gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-3 text-center transition hover:-translate-y-0.5 hover:shadow-[var(--pdb-shadow)] md:flex-row md:gap-3 md:p-4 md:text-left"
              >
                <MakerTile make={m.make} logoPath={m.logo_storage_path} size={48} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[13px] font-semibold md:text-[15px]">{m.make}</span>
                  <span className="text-[13px] text-[var(--pdb-muted)]">
                    {fmt(m.version_count ?? 0)}
                    <span className="hidden md:inline"> version{(m.version_count ?? 0) === 1 ? "" : "s"}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        {makersToggle ? <span className="flex md:hidden [&>button]:w-full">{makersToggle}</span> : null}
      </div>
    </Card>
  );

  const recentCard = (
    <Card testId="home-recent">
      <div className="flex flex-col gap-4">
        <GroupTitle>Recently opened</GroupTitle>
        {recentCars.length === 0 ? (
          <p className="text-[15px] text-[var(--pdb-muted)]">Cars you open will show here.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {recentCars.map((r) => {
              const keyParts = readinessById.get(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  data-testid="home-recent-row"
                  onClick={() => onOpenCar(r)}
                  className="flex min-h-[64px] items-center gap-3 rounded-[16px] bg-[var(--pdb-raised)] px-4 py-2 text-left transition hover:bg-[var(--pdb-tint)]"
                >
                  <MakerDot make={r.make} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[15px] font-semibold">{r.make} {r.model}</span>
                    <span className="text-[13px] text-[var(--pdb-muted)]">{yearsDrive(r)}</span>
                    <ManualBadge carId={r.id} />
                  </span>
                  {r.chassis_code ? <span className="hidden sm:inline-flex"><Code>{r.chassis_code}</Code></span> : null}
                  <ReadyRing ready={keyParts ?? null} total={keyParts != null ? KEY_PARTS_TOTAL : null} size={44} />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );

  const changesCard = (
    <Card testId="home-changes">
      <div className="flex flex-col gap-4">
        <GroupTitle>Recently changed cars</GroupTitle>
        {dashboardLoading && !dashboard ? (
          <Skel rows={3} />
        ) : recentChanges.length === 0 ? (
          <p className="text-[15px] text-[var(--pdb-muted)]">No edits yet.</p>
        ) : (
          <div className="flex flex-col divide-y divide-[var(--pdb-border)]">
            {recentChanges.map(({ ch, car }) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => onOpenCar(car, ch.kind === "spec" ? "specs" : "history")}
                className="flex min-h-[56px] flex-col justify-center gap-0.5 py-2 text-left transition hover:text-[var(--pdb-accent)]"
              >
                <span className="text-[15px] font-semibold">{car.make} {car.model} {yearsDrive(car)}</span>
                <span className="text-[13px] text-[var(--pdb-muted)]">{[changeText(ch), ch.actor, shortDate(ch.at)].filter(Boolean).join(" · ")}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Card>
  );

  const partsCard = (
    <Card testId="home-parts">
      <div className="flex flex-col gap-4">
        <GroupTitle>Recently added parts</GroupTitle>
        <Btn icon="inventory_2" onClick={() => onOpenPage("parts-catalog", { tab: "database" })}>Open parts database</Btn>
        {dashboardLoading && !dashboard ? (
          <Skel rows={3} />
        ) : (dashboard?.recentParts ?? []).length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <p className="text-[15px] text-[var(--pdb-muted)]">No parts saved yet.</p>
            <Btn icon="add" onClick={() => onOpenPage("parts-catalog", { tab: "add-parts" })}>Add a part</Btn>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-[var(--pdb-border)]">
            {(dashboard?.recentParts ?? []).map((p) => {
              const more = p.carCount - p.cars.length;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenPage("parts-catalog", { tab: "database", q: p.name })}
                  className="flex min-h-[56px] flex-col justify-center gap-0.5 py-2 text-left transition hover:text-[var(--pdb-accent)]"
                >
                  <span className="truncate text-[15px] font-semibold">{p.name}</span>
                  <span className="truncate text-[13px] text-[var(--pdb-muted)]">
                    {[`${p.cars.length ? p.cars.join(", ") : "No cars linked yet"}${more > 0 ? ` +${more} more` : ""}`, shortDate(p.at)].filter(Boolean).join(" · ")}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );

  const attention = <NeedsAttention {...props} pendingApproval={pendingApproval} />;

  return (
    <VehiclesFrame
      crumbs={[{ label: "Vehicles" }]}
      title="Vehicles"
      info="Every car Roam knows, and what each one needs."
      actions={
        <>
          <Btn icon="upload" onClick={onOpenLegacy} data-testid="home-import-tools">Import and tools</Btn>
          <Btn kind="primary" icon="add" onClick={onAddCar} data-testid="home-add-car">Add a car</Btn>
        </>
      }
      phoneMenu={() => setMenuOpen(true)}
      testId="home-screen"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SearchBox value={search} onChange={onSearch} placeholder="Search a car, frame code or engine code" label="Search a car" testId="home-search" />
          </div>
          {searching ? <IconBtn icon="close" label="Clear search" onClick={() => onSearch("")} /> : null}
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0" aria-label="Try a search">
          {VEHICLE_SEARCH_EXAMPLES.map((chip) => (
            <button
              key={chip}
              type="button"
              data-testid="home-try-chip"
              onClick={() => onSearch(chip)}
              className="min-h-[44px] shrink-0 whitespace-nowrap rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 text-[13px] font-semibold text-[var(--pdb-muted)] transition hover:text-[var(--pdb-text)]"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {searching && filteredSearch.length === 0 ? (
        <NoMatch
          text={`No car matches “${q}”`}
          onClear={() => onSearch("")}
          extra={<span className="hidden md:inline-flex"><Btn kind="primary" icon="add" onClick={onAddCar}>Add a car</Btn></span>}
        />
      ) : null}

      {searching && filteredSearch.length > 0 ? (
        <section className="flex flex-col gap-3 md:rounded-[24px] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-surface)] md:p-6 md:shadow-[var(--pdb-shadow)] md:backdrop-blur-xl" data-testid="home-results">
          <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">
            {fmt(filteredSearch.length)} car{filteredSearch.length === 1 ? "" : "s"}
          </p>
          <div className="flex flex-col gap-3 md:gap-0 md:divide-y md:divide-[var(--pdb-border)]">
            {shownResults.map((r) => (
              <button
                key={r.id}
                type="button"
                data-testid="home-result-row"
                onClick={() => onOpenCar(r)}
                className="flex min-h-[72px] items-center gap-3 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-surface)] shadow-[var(--pdb-shadow)] backdrop-blur-xl p-4 text-left transition hover:bg-[var(--pdb-raised)] md:rounded-none md:border-0 md:bg-transparent md:px-2 md:py-3 md:shadow-none md:backdrop-blur-none"
              >
                <MakerDot make={r.make} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-[15px] font-semibold">{r.make} {r.model} · {yearsLabel(r)}</span>
                  <span className="text-[13px] text-[var(--pdb-muted)]">{differenceLine(r)}</span>
                  <span className="flex flex-wrap gap-1.5 md:hidden">
                    {r.chassis_code ? <Code>{r.chassis_code}</Code> : null}
                    {r.engine_code ? <Code>{r.engine_code}</Code> : null}
                  </span>
                </span>
                <span className="hidden gap-1.5 md:flex">
                  {r.chassis_code ? <Code>{r.chassis_code}</Code> : null}
                  {r.engine_code ? <Code>{r.engine_code}</Code> : null}
                </span>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-accent)]">
                  <PIcon name="chevron_right" className="text-[20px]" />
                </span>
              </button>
            ))}
          </div>
          {filteredSearch.length > RESULTS_FIRST && !allResults ? (
            <Btn className="w-full md:w-auto md:self-start" onClick={() => setAllResults(true)} data-testid="home-show-all">
              Show all {fmt(filteredSearch.length)}
            </Btn>
          ) : null}
        </section>
      ) : null}

      <div className={`flex-col gap-6 ${searching ? "pointer-events-none hidden opacity-40 md:flex" : "flex"}`} aria-hidden={searching || undefined} data-testid="home-dashboard">
        {dashboardError ? (
          <div className="flex flex-wrap items-center gap-3" data-testid="home-dashboard-error">
            <ErrorLine>Couldn't load the dashboard. Nothing was changed.</ErrorLine>
            <Btn icon="refresh" onClick={onRetryDashboard}>Try again</Btn>
          </div>
        ) : null}

        <div className="lg:hidden">{attention}</div>
        {countCards}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-8">
            <div className="order-3 lg:order-none">{completeCard}</div>
            <div className="order-4 lg:order-none">{makersCard}</div>
            <div className="order-1 lg:order-none">
              <PowertrainHomeCards items={items} onReview={onOpenPowertrainCheck} />
            </div>
          </div>
          <div className="flex flex-col gap-6 lg:col-span-4">
            <div className="hidden lg:block">{attention}</div>
            {recentCard}
            {changesCard}
            {partsCard}
          </div>
        </div>
      </div>

      <PhoneBottom>
        <Btn kind="primary" icon="add" className="w-full" onClick={onAddCar} data-testid="home-add-car-phone">Add a car</Btn>
      </PhoneBottom>

      {menuOpen ? (
        <Sheet label="Vehicles menu" onClose={() => setMenuOpen(false)} testId="home-menu">
          <div className="flex flex-col gap-2">
            <MenuRow icon="upload" title="Import and tools" testId="home-menu-import" onClick={() => { setMenuOpen(false); onOpenLegacy(); }} />
            <MenuRow icon="image" title="Car pictures" testId="home-menu-pictures" onClick={() => { setMenuOpen(false); onOpenPage("vehicle-pictures"); }} />
          </div>
        </Sheet>
      ) : null}
    </VehiclesFrame>
  );
}

function CompletenessBar({ dashboard }: { dashboard: VehiclesDashboard | undefined }) {
  const c = dashboard?.completeness ?? { high: 0, mid: 0, low: 0, none: 0 };
  const total = c.high + c.mid + c.low + c.none;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  const parts = [
    { key: "high", label: "8–10 ready", short: "8–10", n: c.high, colour: "#10b981" },
    { key: "mid", label: "4–7 ready", short: "4–7", n: c.mid, colour: "#f59e0b" },
    { key: "low", label: "1–3 ready", short: "1–3", n: c.low, colour: "#f43f5e" },
    { key: "none", label: "None yet", short: "None", n: c.none, colour: "#c4b5fd" },
  ];
  return (
    <>
      <div className="flex h-4 w-full overflow-hidden rounded-full bg-[var(--pdb-raised)]" role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ")}>
        {parts.map((p) =>
          p.n > 0 ? <div key={p.key} className="h-full" style={{ width: `${pct(p.n)}%`, minWidth: 4, background: p.colour }} /> : null,
        )}
      </div>
      <div className="flex flex-wrap gap-2" data-testid="home-complete-legend">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex min-h-[32px] items-center gap-2 rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 text-[13px]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.colour }} />
            <span className="hidden md:inline">{p.label}</span>
            <span className="md:hidden">{p.short} ·</span>
            <span className="pdb-num font-semibold">{fmt(p.n)}</span>
          </span>
        ))}
      </div>
    </>
  );
}

/** Same rows and buttons as before, plus rows waiting for approval. On phone it sits at the top. */
function NeedsAttention({
  items,
  makers,
  pendingApproval,
  onReviewDuplicates,
  onReviewNoSpecs,
  onAddLogos,
  onOpenPage,
}: Props & { pendingApproval: number }) {
  const noLogoCount = makers.filter((m) => !m.logo_storage_path).length;
  const dupCount = (() => {
    const seen = new Map<string, number>();
    for (const r of items) {
      const k = rowFingerprint(r);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    return [...seen.values()].filter((n) => n > 1).length;
  })();
  const noCodes = items.filter((r) => !r.engine_code && !r.chassis_code).length;

  const rows: Array<{ key: string; icon: string; from: string; to: string; text: ReactNode; action: string; onClick: () => void }> = [];
  if (dupCount > 0) rows.push({ key: "dup", icon: "content_copy", from: "#f59e0b", to: "#f43f5e", text: `${fmt(dupCount)} version${dupCount === 1 ? " looks" : "s look"} like duplicates`, action: "Review", onClick: onReviewDuplicates });
  if (noCodes > 0) rows.push({ key: "codes", icon: "qr_code_2", from: "#6d4aff", to: "#a855f7", text: `${fmt(noCodes)} car${noCodes === 1 ? " has" : "s have"} no frame or engine code`, action: "Review", onClick: onReviewNoSpecs });
  if (noLogoCount > 0) rows.push({ key: "logo", icon: "image", from: "#3b82f6", to: "#6366f1", text: `${fmt(noLogoCount)} maker${noLogoCount === 1 ? " has" : "s have"} no logo`, action: "Add logos", onClick: onAddLogos });
  if (pendingApproval > 0) rows.push({ key: "pending", icon: "hourglass_top", from: "#ff7a59", to: "#f43f5e", text: `${fmt(pendingApproval)} waiting for approval`, action: "Open pending", onClick: () => onOpenPage("pending-motor-vehicles") });

  return (
    <Card testId="home-attention">
      <div className="flex flex-col gap-4">
        <GroupTitle>
          <span className="flex items-center gap-2">
            Needs attention {rows.length ? <CountBubble n={rows.length} tone="coral" /> : null}
          </span>
        </GroupTitle>
        {rows.length === 0 ? (
          <p className="flex items-center gap-2 text-[15px] text-[var(--pdb-muted)]">
            <PIcon name="check_circle" fill className="text-[20px] text-[var(--pdb-ok)]" /> Nothing needs attention right now.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((r) => (
              <div key={r.key} data-testid={`home-attention-${r.key}`} className="flex items-center gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#ffffff]" style={{ background: `linear-gradient(135deg, ${r.from} 0%, ${r.to} 100%)` }}>
                  <PIcon name={r.icon} fill className="text-[20px]" />
                </span>
                <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug">{r.text}</span>
                <RowBtn onClick={r.onClick}>{r.action}</RowBtn>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
