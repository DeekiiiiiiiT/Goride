import { useWaitingTotal } from "./manualLedger";
import { manualFields, useManualVerification } from "./vehicles-stitch/manualVerification";
import "../parts-database/kit/pdb.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import { listVehicleCatalog, deleteVehicleCatalog, createVehicleCatalog, updateVehicleCatalog } from "../../../services/vehicleCatalogService";
import { fetchChecklist, fetchPartsOverview, fetchSpecKeys } from "../parts-database/partsDatabaseApi";
import { VehicleCatalogEditDialog, emptyForm, recordToForm, toCreatePayload, toPatchPayload, type FormState } from "./VehicleCatalogEditDialog";
import { isCatalogReferenceMake } from "../../../data/vehicleMakesReference";
import { CouldNotLoad, LoadingTiles, Btn, Empty } from "../parts-database/kit/pdbKit";
import { SpecEditorPanel } from "./SpecEditorPanel";
import {
  captureFixtureRecords,
  captureInitialRoute,
  VEHICLES_CAPTURE_CHECKLIST,
  VEHICLES_CAPTURE_DASHBOARD,
  VEHICLES_CAPTURE_MAKERS,
  VEHICLES_CAPTURE_OVERVIEW,
  VEHICLES_CAPTURE_SPEC_KEYS,
  vehiclesCaptureFromUrl,
} from "./vehiclesCaptureFixtures";
import { VEHICLES_CAPTURE_SISTER_ROWS } from "./vehiclesCaptureFixtureData";
import {
  fetchCatalogMakers,
  fetchSisterVehicles,
  fetchVariantRevisions,
  fetchVehiclesDashboard,
  type CatalogMakerSummary,
} from "./vehiclesCatalogApi";
import { VehiclesHomeScreen } from "./vehicles-stitch/VehiclesHomeScreen";
import { VehiclesMakerScreen } from "./vehicles-stitch/VehiclesMakerScreen";
import { VehiclesModelScreen } from "./vehicles-stitch/VehiclesModelScreen";
import { VehiclesOverviewTab } from "./vehicles-stitch/VehiclesOverviewTab";
import { VehiclesCarSpecsTab } from "./vehicles-stitch/VehiclesCarSpecsTab";
import { VehiclesPartsOnFileTab } from "./vehicles-stitch/VehiclesPartsOnFileTab";
import { VehiclesSisterTab } from "./vehicles-stitch/VehiclesSisterTab";
import { VehiclesHistoryTab } from "./vehicles-stitch/VehiclesHistoryTab";
import { ScheduleSourcesCard } from "./vehicles-stitch/ScheduleSourcesCard";
import { CarCoverageTab } from "../research-engine/CarCoverageTab";
import { VehiclesAddCarFlow } from "./vehicles-stitch/VehiclesAddCarFlow";
import { PowertrainCheckScreen } from "./vehicles-stitch/PowertrainCheckScreen";
import { VehiclesCarPage, CAR_TABS, type CarTab } from "./vehicles-stitch/VehiclesCarPage";
import { VehiclesFrame } from "./vehicles-stitch/vehKit";
import { keyPartsFor } from "./vehicles-stitch/keyPartsRows";
import { carJobsApi } from "../car-jobs/carJobsApi";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { rowFingerprint } from "./vehicles-stitch/vehiclesStitchShared";
import { VehicleSpecificationSheet } from "./VehicleSpecificationSheet";

const RECENT_KEY = "dominion-vehicles-recent";

type Screen = "home" | "maker" | "model" | "car" | "add" | "powertrain";
const SCREENS: Screen[] = ["home", "maker", "model", "car", "add", "powertrain"];

type JobRow = { status?: string; section?: string; label?: string; parts?: Array<{ partNumber?: string }> };

type Route = { screen: Screen; make: string; model: string; carId: string | null; tab: CarTab };

/** Where you are in Vehicles lives in the address (v, make, model, car, tab), so the browser Back button works. */
function readRoute(): Route {
  const q = new URLSearchParams(window.location.search);
  const v = q.get("v") as Screen | null;
  const tab = q.get("tab") as CarTab | null;
  const carId = q.get("car");
  // Only v=car opens a car: other pages (Find parts) use the same car/make/model names and the sidebar keeps them.
  const screen: Screen = v && SCREENS.includes(v) ? v : "home";
  return {
    screen,
    make: q.get("make") ?? "",
    model: q.get("model") ?? "",
    carId,
    tab: tab && CAR_TABS.includes(tab) ? tab : "overview",
  };
}

function writeRoute(r: Route, replace = false) {
  const url = new URL(window.location.href);
  const next = new URLSearchParams();
  next.set("page", url.searchParams.get("page") || "motor-vehicles");
  if (r.screen !== "home") next.set("v", r.screen);
  if (r.make && r.screen !== "home") next.set("make", r.make);
  if (r.model && (r.screen === "model" || r.screen === "car" || r.screen === "add")) next.set("model", r.model);
  if (r.carId && r.screen === "car") next.set("car", r.carId);
  if (r.screen === "car" && r.tab !== "overview") next.set("tab", r.tab);
  const href = `${url.pathname}?${next.toString()}`;
  if (href === `${url.pathname}${url.search}`) return;
  if (replace) window.history.replaceState({ page: "motor-vehicles" }, "", href);
  else window.history.pushState({ page: "motor-vehicles" }, "", href);
}

export function VehiclesStitchFlow({
  token,
  onOpenLegacy,
}: {
  token: string;
  onOpenLegacy: () => void;
}) {
  const cap = vehiclesCaptureFromUrl();
  const [forJob, setForJob] = useState(() => new URLSearchParams(window.location.search).get("then") === "job");
  const capRoute = useMemo(() => captureInitialRoute(cap), [cap]);
  const [route, setRoute] = useState<Route>(() => {
    if (cap) {
      const s = capRoute.screen as string;
      return {
        screen: (SCREENS.includes(s as Screen) ? s : "home") as Screen,
        make: capRoute.make ?? "",
        model: capRoute.model ?? "",
        carId: capRoute.carId ?? null,
        tab: (capRoute.tab as CarTab) ?? "overview",
      };
    }
    return readRoute();
  });
  const { screen, make, model, carId, tab } = route;
  const go = useCallback(
    (patch: Partial<Route>) => {
      setRoute((prev) => {
        const next = { ...prev, ...patch };
        if (!cap) writeRoute(next);
        return next;
      });
    },
    [cap],
  );
  useEffect(() => {
    if (cap) return;
    const onPop = () => {
      const q = new URLSearchParams(window.location.search);
      if ((q.get("page") || "") !== "motor-vehicles") return;
      setRoute(readRoute());
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [cap]);

  const [search, setSearch] = useState("");
  const [specPanel, setSpecPanel] = useState<{ specKey?: string } | null>(capRoute.specPanel ? {} : null);
  const [loadError, setLoadError] = useState<string | null>(capRoute.statesMode === "error" ? "capture" : null);
  const [loading, setLoading] = useState(() => !cap || capRoute.statesMode === "loading");
  const [items, setItems] = useState<VehicleCatalogRecord[]>(() => (cap ? captureFixtureRecords() : []));
  const [retireBusy, setRetireBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(() => emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [quickLook, setQuickLook] = useState<VehicleCatalogRecord | null>(null);
  const [addPresetMake, setAddPresetMake] = useState<string | undefined>();
  const [addPresetModel, setAddPresetModel] = useState<string | undefined>();

  const makersQuery = useQuery({
    queryKey: ["catalog-makers"],
    queryFn: fetchCatalogMakers,
    enabled: !cap,
  });
  const makers: CatalogMakerSummary[] = cap ? VEHICLES_CAPTURE_MAKERS : (makersQuery.data?.items ?? []);

  const load = useCallback(async () => {
    if (cap) {
      if (capRoute.statesMode === "loading") return;
      setItems(captureFixtureRecords());
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const { items: rows } = await listVehicleCatalog(token);
      const active = rows.filter((r) => (r as VehicleCatalogRecord & { status?: string }).status !== "retired");
      setItems(active);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "We couldn't load the cars. Nothing was changed.");
    } finally {
      setLoading(false);
    }
  }, [token, cap, capRoute.statesMode]);

  useEffect(() => {
    void load();
  }, [load]);

  const car = useMemo(() => items.find((r) => r.id === carId) ?? null, [items, carId]);

  const revisionsQuery = useQuery({
    queryKey: ["vehicle-revisions", carId],
    queryFn: () => fetchVariantRevisions(carId!),
    enabled: Boolean(carId) && tab === "history" && !cap,
  });

  const checklistQuery = useQuery({
    queryKey: ["variant-checklist", carId],
    queryFn: () => fetchChecklist(carId!),
    enabled: Boolean(carId) && !cap,
  });

  const specKeysQuery = useQuery({ queryKey: ["spec-keys"], queryFn: fetchSpecKeys, enabled: !cap });

  const logoByMake = useMemo(
    () => new Map(makers.map((m) => [m.make.toLowerCase(), m.logo_storage_path])),
    [makers],
  );

  const filteredSearch = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const terms = q.split(/\s+/);
    return items.filter((r) => {
      const hay = [r.make, r.model, r.chassis_code, r.engine_code, String(r.production_start_year)]
        .map((x) => String(x ?? "").toLowerCase())
        .join(" ");
      return terms.every((t) => hay.includes(t));
    });
  }, [items, search]);

  const modelsForMaker = useMemo(() => {
    const m = new Map<string, VehicleCatalogRecord[]>();
    for (const r of items.filter((x) => x.make.toLowerCase() === make.toLowerCase())) {
      const key = r.model;
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(r);
    }
    return [...m.entries()].map(([name, versions]) => ({
      name,
      versions,
      yearMin: Math.min(...versions.map((v) => v.production_start_year)),
      yearMax: Math.max(...versions.map((v) => v.production_end_year ?? 9999)),
    }));
  }, [items, make]);

  const versionsForModel = useMemo(
    () =>
      items
        .filter((r) => r.make.toLowerCase() === make.toLowerCase() && r.model.toLowerCase() === model.toLowerCase())
        .sort((a, b) => a.production_start_year - b.production_start_year),
    [items, make, model],
  );

  const sisterAnchorId = carId ?? (screen === "model" ? versionsForModel[0]?.id : undefined);

  const sistersQuery = useQuery({
    queryKey: ["vehicle-sisters", sisterAnchorId],
    queryFn: () => fetchSisterVehicles(sisterAnchorId ? [sisterAnchorId] : []),
    enabled: Boolean(sisterAnchorId) && !cap,
  });

  const captureSisters = useMemo(() => {
    if (!cap) return [];
    return VEHICLES_CAPTURE_SISTER_ROWS.map((s) => {
      const full = items.find((r) => r.id === s.id);
      return {
        id: s.id,
        make: s.make,
        model: s.model,
        chassis_code: s.chassis_code,
        production_start_year: full?.production_start_year ?? s.production_start_year,
        production_end_year: full?.production_end_year ?? s.production_end_year,
      };
    });
  }, [cap, items]);

  const sistersItems = cap ? captureSisters : (sistersQuery.data?.items ?? []);

  const dupes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of versionsForModel) {
      const k = rowFingerprint(v);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return counts;
  }, [versionsForModel]);

  const [recentTick, setRecentTick] = useState(0);
  const recentCars = useMemo(() => {
    void recentTick;
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const ids: string[] = raw ? JSON.parse(raw) : [];
      return ids.map((id) => items.find((r) => r.id === id)).filter(Boolean).slice(0, 4) as VehicleCatalogRecord[];
    } catch {
      return [];
    }
  }, [items, recentTick]);

  const recentIds = recentCars.map((r) => r.id);
  const dashboardQuery = useQuery({
    queryKey: ["vehicles-dashboard", recentIds.join(",")],
    queryFn: () => fetchVehiclesDashboard(recentIds),
    enabled: !cap && screen === "home",
    retry: false,
    placeholderData: (prev) => prev,
  });
  const overviewQuery = useQuery({
    queryKey: ["parts-overview"],
    queryFn: fetchPartsOverview,
    enabled: !cap && screen === "home",
    retry: false,
  });

  const carManual = useManualVerification(cap ? "" : token, carId ? [carId] : []).get(carId ?? "");
  const fromManual = manualFields(carManual, car);
  const waitingQuery = useWaitingTotal(token, !cap && screen === "home");

  const jobs = (
    cap && carId
      ? VEHICLES_CAPTURE_CHECKLIST.jobs
      : ((checklistQuery.data?.jobs as JobRow[]) ?? [])
  ) as JobRow[];
  const specs = (
    cap && carId
      ? VEHICLES_CAPTURE_CHECKLIST.specs
      : ((checklistQuery.data?.specs as Array<{ specKey?: string; value?: string | null; reach?: string }>) ?? [])
  );
  const otherParts = (
    cap && carId
      ? VEHICLES_CAPTURE_CHECKLIST.otherParts
      : ((checklistQuery.data?.otherParts as Array<{ category?: string; parts?: unknown[] }>) ?? [])
  );
  const checklistLoading = !cap && Boolean(carId) && checklistQuery.isLoading;
  const checklistError = !cap && Boolean(carId) && checklistQuery.isError;

  // Real key-parts readiness and spec counts for every version of this model (same numbers as the dashboard).
  const versionIds = versionsForModel.map((v) => v.id);
  const versionsReadinessQuery = useQuery({
    queryKey: ["vehicles-dashboard", "versions", versionIds.join(",")],
    queryFn: () => fetchVehiclesDashboard(versionIds),
    enabled: !cap && versionIds.length > 0 && (screen === "model" || screen === "car"),
    retry: false,
  });
  const keyPartsById = useMemo(() => {
    const m = new Map<string, { ready: number; total: number }>();
    if (cap) {
      const ready = jobs.filter((j) => j.status === "verified").length;
      if (carId) m.set(carId, { ready, total: keyPartsFor(items.find((r) => r.id === carId)).length });
      return m;
    }
    for (const c of versionsReadinessQuery.data?.cars ?? []) m.set(c.id, { ready: c.keyParts, total: c.keyPartsOf ?? keyPartsFor(items.find((r) => r.id === c.id)).length });
    return m;
  }, [cap, jobs, carId, items, versionsReadinessQuery.data]);
  /** Specs on file per version: from the server, never a made-up number (unknown = not in the map). */
  const specCountById = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of versionsReadinessQuery.data?.cars ?? []) m.set(c.id, c.specCount);
    if (carId && (cap || checklistQuery.data)) m.set(carId, specs.filter((s) => s.value).length);
    return m;
  }, [versionsReadinessQuery.data, carId, cap, checklistQuery.data, specs]);

  function openCar(r: VehicleCatalogRecord, nextTab: CarTab = "overview") {
    go({ make: r.make, model: r.model, carId: r.id, tab: nextTab, screen: "car" });
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const prev: string[] = raw ? JSON.parse(raw) : [];
      const next = [r.id, ...prev.filter((id) => id !== r.id)].slice(0, 4);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    setRecentTick((n) => n + 1);
  }

  /** Go to another Dominion page; AdminPortal follows the address on popstate. */
  function openPage(page: string, params: Record<string, string> = {}) {
    const next = new URLSearchParams({ page, ...params });
    window.history.pushState({ page }, "", `${window.location.pathname}?${next.toString()}`);
    window.dispatchEvent(new PopStateEvent("popstate", { state: { page } }));
  }

  function openAddCar(presetMake?: string, presetModel?: string) {
    setAddPresetMake(presetMake);
    setAddPresetModel(presetModel);
    go({ screen: "add", make: presetMake ?? "", model: presetModel ?? "" });
  }

  async function confirmRetire() {
    if (!car || !token) return;
    setRetireBusy(true);
    try {
      await deleteVehicleCatalog(token, car.id);
      const name = `${car.make} ${car.model}`;
      setItems((prev) => prev.filter((r) => r.id !== car.id));
      toast.success(`${name} retired`);
      go({ screen: "model", carId: null, tab: "overview" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't retire this car. Nothing was changed.");
      throw e;
    } finally {
      setRetireBusy(false);
    }
  }

  function openEditDetails() {
    if (!car) return;
    setEditingId(car.id);
    setEditForm(recordToForm(car));
    setEditError(null);
    setEditOpen(true);
  }

  async function saveEdit() {
    if (!token || !editingId) return;
    const start = Number(editForm.production_start_year);
    const end = editForm.production_end_year ? Number(editForm.production_end_year) : null;
    if (!start || start < 1900) {
      setEditError("Pick the first year it was built.");
      return;
    }
    if (end != null && end < start) {
      setEditError(`The last year can't be before ${start}.`);
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const patched = await updateVehicleCatalog(token, editingId, toPatchPayload(editForm));
      setItems((prev) => prev.map((r) => (r.id === editingId ? patched : r)));
      setEditOpen(false);
      toast.success("Saved");
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setEditSaving(false);
    }
  }

  const update =
    (key: keyof FormState) =>
    (value: string) => {
      setEditForm((prev) => ({ ...prev, [key]: value }));
    };

  /** A powertrain confirm only changes the 6 powertrain columns: merge them into the loaded list. */
  const mergePowertrain = (patch: Partial<VehicleCatalogRecord> & { id: string }) =>
    setItems((prev) => prev.map((r) => (r.id === patch.id ? { ...r, ...patch } : r)));

  const toHome = () => go({ screen: "home", make: "", model: "", carId: null, tab: "overview" });
  const toMaker = (m = make) => go({ screen: "maker", make: m, model: "", carId: null, tab: "overview" });
  const toModel = (m = model) => go({ screen: "model", model: m, carId: null, tab: "overview" });

  if (loading || loadError) {
    return (
      <VehiclesFrame crumbs={[{ label: "Vehicles" }]} title="Vehicles">
        {loadError ? <CouldNotLoad onRetry={() => void load()} /> : <LoadingTiles count={8} testId="vehicles-loading" />}
      </VehiclesFrame>
    );
  }

  if (screen === "powertrain") {
    return (
      <PowertrainCheckScreen
        token={token}
        onBack={toHome}
        onConfirmed={mergePowertrain}
      />
    );
  }

  if (screen === "home") {
    return (
      <VehiclesHomeScreen
        onOpenPowertrainCheck={() => go({ screen: "powertrain" })}
        makers={makers}
        items={items}
        recentCars={cap && !recentCars.length ? items.slice(0, 2) : recentCars}
        logoByMake={logoByMake}
        search={search}
        onSearch={setSearch}
        filteredSearch={filteredSearch}
        onOpenMaker={(m) => toMaker(m)}
        dashboard={cap ? VEHICLES_CAPTURE_DASHBOARD : dashboardQuery.data}
        dashboardLoading={!cap && dashboardQuery.isLoading}
        dashboardError={!cap && dashboardQuery.isError}
        onRetryDashboard={() => void dashboardQuery.refetch()}
        overview={cap ? VEHICLES_CAPTURE_OVERVIEW : overviewQuery.data}
        waiting={cap ? VEHICLES_CAPTURE_OVERVIEW.waiting : waitingQuery.data}
        overviewError={!cap && overviewQuery.isError}
        onRetryOverview={() => void overviewQuery.refetch()}
        onOpenCar={(r, nextTab) => openCar(r, (nextTab as CarTab) ?? "overview")}
        onAddCar={() => openAddCar()}
        onOpenLegacy={onOpenLegacy}
        onOpenPage={openPage}
        onReviewDuplicates={() => {
          const seen = new Map<string, VehicleCatalogRecord>();
          const dup = items.find((r) => {
            const k = rowFingerprint(r);
            if (seen.has(k)) return true;
            seen.set(k, r);
            return false;
          });
          if (!dup) return;
          go({ screen: "model", make: dup.make, model: dup.model, carId: null });
        }}
        onReviewNoSpecs={() => {
          const first = items.find((r) => !r.engine_code && !r.chassis_code);
          if (first) openCar(first, "overview");
        }}
        onAddLogos={() => {
          const first = makers.find((m) => !m.logo_storage_path);
          if (!first) return;
          toMaker(first.make);
        }}
      />
    );
  }

  if (screen === "maker") {
    const summary = makers.find((m) => m.make.toLowerCase() === make.toLowerCase());
    return (
      <VehiclesMakerScreen
        make={make}
        summary={summary}
        models={modelsForMaker}
        items={items}
        logoPath={summary?.logo_storage_path}
        onBack={toHome}
        onOpenModel={(m) => toModel(m)}
        onAddCar={() => openAddCar(make)}
      />
    );
  }

  if (screen === "model") {
    return (
      <>
        <VehiclesModelScreen
          make={make}
          model={model}
          versions={versionsForModel}
          sisters={sistersItems}
          logoPath={logoByMake.get(make.toLowerCase())}
          logoByMake={logoByMake}
          specCountById={specCountById}
          keyPartsById={keyPartsById}
          dupes={dupes}
          onHome={toHome}
          onBack={() => toMaker()}
          onOpenCar={(r) => openCar(r)}
          onAddCar={() => openAddCar(make, model)}
          token={token}
        />
      </>
    );
  }

  if (screen === "add") {
    return (
      <VehiclesAddCarFlow
        makers={makers}
        items={cap ? captureFixtureRecords() : items}
        logoByMake={logoByMake}
        sisters={sistersItems.length ? sistersItems : []}
        presetMake={addPresetMake ?? (make || undefined)}
        presetModel={addPresetModel ?? (model || undefined)}
        addCarReviewCapture={cap === "vehicles_add_a_car"}
        onBack={forJob ? () => goDominionPage("pending-motor-vehicles") : toHome}
        onOpenCar={(r) => { setForJob(false); openCar(r); }}
        onSubmit={async (draft) => {
          if (!token) throw new Error("Your sign-in ran out. Sign in again and try once more.");
          // The form stores the maker as makeSelection / makeOther (there is no "make" field). Without this every
          // new car would save as the form's default maker (Toyota).
          const knownMake = isCatalogReferenceMake(draft.make);
          const form: FormState = {
            ...emptyForm(),
            makeSelection: knownMake ? (draft.make as FormState["makeSelection"]) : "Other",
            makeOther: knownMake ? "" : draft.make,
            model: draft.model,
            production_start_year: draft.production_start_year,
            production_end_year: draft.production_end_year,
            drivetrain: draft.drivetrain,
            engine_code: draft.engine_code,
            chassis_code: draft.chassis_code,
            fuel_type: draft.fuel_type,
            transmission: draft.transmission,
            engine_displacement_l: draft.engine_displacement_l,
            ...(draft.series ? { trim_series: draft.series } : {}),
          };
          const created = await createVehicleCatalog(token, toCreatePayload(form));
          setItems((prev) => [...prev, created]);
          toast.success(`${created.make} ${created.model} added`);
          // Came from "It isn't here" in Pending catalog: start its job and go back there.
          if (forJob) {
            setForJob(false); // this one car only
            const started = await carJobsApi.start(created.id).catch(() => null /* the car is saved; said just below */);
            if (started) return goDominionPage("pending-motor-vehicles", { job: started.id });
            toast.error("The car is saved. Start it from Pending catalog.");
          }
          openCar(created);
        }}
      />
    );
  }

  if (screen === "car" && car) {
    const sisters = sistersItems;
    const otherVersions = items.filter((r) => r.id !== car.id && r.make === car.make && r.model === car.model);
    const specPanelSisters = sisters
      .map((s) => {
        const full = items.find((r) => r.id === s.id);
        return {
          ...s,
          production_start_year: full?.production_start_year ?? (s as { production_start_year?: number }).production_start_year,
          production_end_year: full?.production_end_year ?? (s as { production_end_year?: number | null }).production_end_year,
        };
      })
      .filter((s) => s.make !== car.make || s.model !== car.model);
    const sisterCars = sisters.filter((s) => s.make !== car.make || s.model !== car.model);
    const partsOnFile = otherParts.reduce((n, g) => n + (Array.isArray(g.parts) ? g.parts.length : 0), 0);
    const counts = {
      specs: checklistQuery.data || cap ? specs.filter((s) => s.value).length : null,
      parts: checklistQuery.data || cap ? partsOnFile : null,
      sisters: sistersQuery.data || cap ? new Set(sisterCars.map((s) => `${s.make}|${s.model}`)).size : null,
    };
    const crumbs = [
      { label: "Vehicles", onClick: toHome },
      { label: car.make, onClick: () => toMaker(car.make) },
      { label: car.model, onClick: () => go({ screen: "model", make: car.make, model: car.model, carId: null, tab: "overview" }) },
      { label: `${car.production_start_year}–${car.production_end_year && car.production_end_year < 9999 ? car.production_end_year : "now"}` },
    ];
    return (
      <>
        <VehiclesCarPage
          car={car}
          logoPath={logoByMake.get(car.make.toLowerCase())}
          tab={tab}
          onTab={(t) => go({ tab: t })}
          phonePrimary={tab === "specs" || tab === "coverage" ? null : undefined}
          counts={counts}
          crumbs={crumbs}
          onAddSpec={() => setSpecPanel({})}
          onEditDetails={openEditDetails}
          onQuickLook={() => setQuickLook(car)}
          onRetire={confirmRetire}
          retireBusy={retireBusy}
        >
          {tab === "overview" ? (
            <VehiclesOverviewTab
              car={car}
              specs={specs}
              jobs={jobs}
              loading={checklistLoading}
              error={checklistError}
              onRetry={() => void checklistQuery.refetch()}
              sisters={sisters}
              logoByMake={logoByMake}
              items={items}
              onOpenCar={openCar}
              onTabParts={() => go({ tab: "parts" })}
              onAddFact={openEditDetails}
              token={token}
              onPowertrainSaved={mergePowertrain}
            />
          ) : null}
          {tab === "specs" ? (
            <VehiclesCarSpecsTab
              car={car}
              specKeys={cap ? VEHICLES_CAPTURE_SPEC_KEYS : (specKeysQuery.data?.items ?? [])}
              specs={specs}
              loading={checklistLoading}
              error={checklistError}
              onRetry={() => void checklistQuery.refetch()}
              onAddSpec={() => setSpecPanel({})}
              onEditSpec={(specKey) => setSpecPanel({ specKey })}
            />
          ) : null}
          {tab === "schedule" ? <ScheduleSourcesCard token={token} vehicleCatalogId={car.id} onOpen={() => openPage("maintenance-templates", { car: car.id })} /> : null}
          {tab === "parts" ? (
            <VehiclesPartsOnFileTab
              car={car}
              jobs={jobs}
              loading={checklistLoading}
              error={checklistError}
              onRetry={() => void checklistQuery.refetch()}
              otherParts={otherParts as Parameters<typeof VehiclesPartsOnFileTab>[0]["otherParts"]}
              onOpenPage={openPage}
            />
          ) : null}
          {tab === "coverage" ? (
            <CarCoverageTab carId={car.id} make={car.make} model={car.model} onOpenParts={() => go({ tab: "parts" })} />
          ) : null}
          {tab === "sisters" ? (
            <VehiclesSisterTab
              car={car}
              sisters={sisters}
              loading={!cap && sistersQuery.isLoading}
              error={!cap && sistersQuery.isError}
              onRetry={() => void sistersQuery.refetch()}
              items={items}
              logoByMake={logoByMake}
              onOpenCar={openCar}
            />
          ) : null}
          {tab === "history" ? (
            <VehiclesHistoryTab
              revisions={revisionsQuery.data?.items ?? []}
              loading={!cap && revisionsQuery.isLoading}
              error={!cap && revisionsQuery.isError}
              onRetry={() => void revisionsQuery.refetch()}
            />
          ) : null}
        </VehiclesCarPage>
        {specPanel ? (
          <SpecEditorPanel
            car={car}
            initialSpecKey={specPanel.specKey}
            otherVersions={otherVersions}
            sisters={specPanelSisters}
            onClose={() => setSpecPanel(null)}
            onSaved={() => void checklistQuery.refetch()}
          />
        ) : null}
        {quickLook ? <VehicleSpecificationSheet record={quickLook} onClose={() => setQuickLook(null)} /> : null}
        <VehicleCatalogEditDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          editingId={editingId}
          form={editForm}
          setForm={setEditForm}
          update={update}
          saving={editSaving}
          error={editError}
          fromManual={fromManual}
          onSave={() => void saveEdit()}
        />
      </>
    );
  }

  if (screen === "car" && carId) {
    return (
      <VehiclesFrame crumbs={[{ label: "Vehicles", onClick: toHome }, { label: "Car" }]} title="Car">
        <Empty title="We couldn't find that car." action={<Btn kind="primary" onClick={toHome}>Back to Vehicles</Btn>} />
      </VehiclesFrame>
    );
  }

  // No car id (an old address): start at the Vehicles home.
  return (
    <VehiclesFrame crumbs={[{ label: "Vehicles" }]} title="Vehicles">
      <Empty title="Nothing open." action={<Btn kind="primary" onClick={toHome}>Back to Vehicles</Btn>} />
    </VehiclesFrame>
  );
}
