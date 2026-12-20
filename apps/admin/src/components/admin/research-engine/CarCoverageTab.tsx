/**
 * Car page → Coverage. Stitch: vehicles desktop 19 (car_page_coverage), phone 20; the review drawer and saved page
 * overlay are the Pending catalog drawings (shared pieces, unchanged).
 * Tiles: the core part types + the core spec keys, each with its state and one action (audit §4 S6).
 * Values come from parts_for_vehicle / catalog_spec_value with their trust; states from readiness + the latest job.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../../auth/AuthContext";
import {
  researchApi,
  type CarCoverage,
  type CoveragePart,
  type CoverageSpec,
  type SavedPageListItem,
} from "../../../services/researchEngineService";
import { ResearchJobDrawer } from "./ResearchJobDrawer";
import { SavedPageOverlay } from "./SavedPageOverlay";
import { RePill, ReToast } from "./ReKit";
import { partTileState, siteName, specTileState, TILE_META, tileSummary, type TileState } from "./researchModel";
import { Btn, Card, CouldNotLoad, IconBtn, InfoTip, LoadingTiles, PIcon, RowBtn, Sheet } from "../parts-database/kit/pdbKit";
import { Code, ErrorLine, MenuRow, PhoneBottom } from "../vehicle-catalog/vehicles-stitch/vehKit";
import { KEY_PARTS_TOTAL } from "../vehicle-catalog/vehicles-stitch/keyPartsRows";

const AREA: Record<string, { label: string; icon: string }> = {
  ENG: { label: "Engine", icon: "oil_barrel" },
  FILT: { label: "Intake", icon: "air" },
  HVAC: { label: "Cabin air", icon: "hvac" },
  BRK: { label: "Brakes", icon: "album" },
  BELT: { label: "Engine", icon: "settings" },
  LGT: { label: "Wipers", icon: "water_drop" },
  SUS: { label: "Suspension", icon: "height" },
};

export function areaOf(opCode: string): { label: string; icon: string } {
  return AREA[opCode.split("-")[0]] ?? { label: "Part", icon: "build" };
}

type Props = {
  carId: string;
  make: string;
  model: string;
  /** Opens the car page's "Parts" tab (Confirmed → Open). */
  onOpenParts: () => void;
};

function PercentRing({ pct }: { pct: number }) {
  const size = 88;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--pdb-raised)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--pdb-primary)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} />
      </svg>
      <span className="pdb-num absolute text-[20px] font-bold text-[var(--pdb-text)]">{pct}%</span>
    </span>
  );
}

export function CarCoverageTab({ carId, make, model, onOpenParts }: Props) {
  const { session, role } = useAuth();
  const token = session?.access_token ?? "";
  const [cov, setCov] = useState<CarCoverage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drawerJob, setDrawerJob] = useState<{ jobId: string; title: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Saved catalogue pages (docs/saved-page-parts-audit.md S2): the upload overlay, opened fresh or on one upload.
  const [savedPage, setSavedPage] = useState<{ id: string | null } | null>(null);
  const [savedList, setSavedList] = useState<SavedPageListItem[] | null>(null);
  const [savedError, setSavedError] = useState<string | null>(null);

  const loadSaved = useCallback(async () => {
    if (!token) return;
    setSavedError(null);
    try {
      setSavedList(await researchApi.savedPages(token, carId));
    } catch (e) {
      setSavedError(e instanceof Error ? e.message : "Couldn't load saved pages");
    }
  }, [token, carId]);
  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      setCov(await researchApi.coverage(token, carId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load coverage");
    }
  }, [token, carId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      setToastMsg(msg);
      await fn();
      await load();
    } catch (e) {
      setToastMsg(null);
      toast.error(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  const identityMissing = Boolean(cov && !cov.chassisCode);
  const partStates = useMemo(() => (cov?.parts ?? []).map((p) => partTileState(p, identityMissing)), [cov, identityMissing]);
  const specStates = useMemo(() => (cov?.specs ?? []).map((s) => specTileState(s, identityMissing)), [cov, identityMissing]);

  if (error && !cov) return <CouldNotLoad onRetry={() => void load()} />;
  if (!cov) return <LoadingTiles count={8} testId="coverage-loading" />;

  const ready = identityMissing ? 0 : cov.partsReady;
  // The server's own count of key parts when it sends one; else the one Vehicles total.
  const total = cov.parts.length || KEY_PARTS_TOTAL;
  const pct = Math.round((ready / total) * 100);

  const researchModel = () => void run(() => researchApi.researchModel(token, make, model), `Roam is researching every ${make} ${model} version`);
  const fillModel = () => void run(() => researchApi.fillModel(token, make, model), `Every ${model} version is in the queue`);
  const fillCar = () =>
    void run(async () => {
      const r = await researchApi.fillCar(token, carId);
      if (r.result.identityFirst) setToastMsg("Roam is finding this car's frame code first. The parts and specs follow.");
    }, "This car's missing parts and specs are in the queue");

  function partAction(p: CoveragePart, state: TileState) {
    const meta = TILE_META[state];
    if (!meta.action) return null;
    const click = () => {
      switch (meta.action) {
        case "open":
          onOpenParts();
          break;
        case "review":
        case "open_browser_check":
        case "choose":
          if (p.jobId) setDrawerJob({ jobId: p.jobId, title: p.name });
          else onOpenParts();
          break;
        case "research_part":
          void run(() => researchApi.fillItem(token, { vehicleCatalogId: carId, componentId: p.componentId }), `${p.name} is in the queue`);
          break;
        case "research_again":
          void run(
            () => (p.jobId ? researchApi.retry(token, p.jobId) : researchApi.fillItem(token, { vehicleCatalogId: carId, componentId: p.componentId })),
            `${p.name} is back in the queue`,
          );
          break;
      }
    };
    if (meta.action === "review") {
      return (
        <Btn kind="primary" className="!px-4 !text-[13px]" disabled={busy} onClick={click} data-testid={`tile-action-${meta.action}`}>
          {meta.actionLabel}
        </Btn>
      );
    }
    return (
      <RowBtn disabled={busy} onClick={click} data-testid={`tile-action-${meta.action}`}>
        {meta.actionLabel}
      </RowBtn>
    );
  }

  function specAction(s: CoverageSpec, state: TileState) {
    const meta = TILE_META[state];
    if (!meta.action || meta.action === "open") return null;
    const label = meta.action === "research_part" ? "Research this spec" : meta.actionLabel;
    const click = () => {
      if ((meta.action === "review" || meta.action === "open_browser_check") && s.jobId) {
        setDrawerJob({ jobId: s.jobId, title: s.label });
        return;
      }
      if (meta.action === "research_again" && s.jobId) {
        void run(() => researchApi.retry(token, s.jobId!), `${s.label} is back in the queue`);
        return;
      }
      void run(() => researchApi.fillItem(token, { vehicleCatalogId: carId, specKey: s.specKey }), `${s.label} is in the queue`);
    };
    return (
      <RowBtn disabled={busy} onClick={click} data-testid={`spec-action-${meta.action}`}>
        {label}
      </RowBtn>
    );
  }

  return (
    <div className="flex flex-col gap-8" data-testid="car-coverage">
      {toastMsg ? <ReToast onClose={() => setToastMsg(null)}>{toastMsg}</ReToast> : null}

      <Card className="flex flex-col gap-6" testId="coverage-summary-card">
        <div className="flex items-center gap-4 md:gap-6" data-testid="coverage-ring">
          <PercentRing pct={pct} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="pdb-head text-[19px] font-bold md:text-[24px]">
              {ready} of {total} key parts ready
            </p>
            <span className="hidden md:inline-flex">
              <InfoTip label="About coverage" text="Roam's key parts and specs for this car, with what it found and how sure it is." />
            </span>
          </div>
          <span className="md:hidden" data-testid="coverage-more">
            <IconBtn icon="more_horiz" label="More research" onClick={() => setMoreOpen(true)} />
          </span>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
          <span className="hidden md:contents">
            <Btn disabled={busy} onClick={researchModel} data-testid="research-this-model">
              Research this model
            </Btn>
            <Btn disabled={busy} onClick={fillModel} data-testid="fill-every-version">
              Fill every {model} version
            </Btn>
            <Btn icon="upload_file" disabled={busy} onClick={() => setSavedPage({ id: null })} data-testid="add-from-saved-page">
              Add from a saved page
            </Btn>
          </span>
          <span className="hidden md:contents">
            <Btn kind="primary" icon="bolt" disabled={busy} data-testid="fill-this-car" onClick={fillCar}>
              Fill this car
            </Btn>
          </span>
          <PhoneBottom>
            <Btn kind="primary" icon="bolt" disabled={busy} data-testid="fill-this-car-phone" onClick={fillCar} className="w-full">
              Fill this car
            </Btn>
          </PhoneBottom>
        </div>
      </Card>

      {identityMissing ? (
        <Card className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between" testId="identity-first">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-slate-bg)] text-[var(--pdb-slate)]">
              <PIcon name="fingerprint" className="text-[22px]" />
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-[15px] font-semibold text-[var(--pdb-text)]">Roam needs this car&apos;s frame code before it can look up parts.</span>
              <span className="text-[13px] text-[var(--pdb-muted)]">Once the frame code is found, Roam looks up the parts and specs below.</span>
            </span>
          </div>
          <Btn
            kind="primary"
            icon="travel_explore"
            disabled={busy}
            data-testid="find-identity"
            onClick={() => void run(() => researchApi.researchIdentity(token, carId), "Roam is finding this car's identity")}
          >
            Find this car&apos;s identity
          </Btn>
        </Card>
      ) : null}

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h2 className="pdb-head text-[22px] font-bold">Key parts</h2>
          <SummaryChips states={partStates} />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {cov.parts.map((p, i) => {
            const state = partStates[i];
            const meta = TILE_META[state];
            const area = areaOf(p.opCode);
            const muted = state === "not_applicable";
            const action = partAction(p, state);
            return (
              <div key={p.componentId} className="flex" data-testid="coverage-tile" data-state={state}>
              <Card className={`flex w-full flex-col justify-between gap-4 ${muted ? "opacity-60" : ""}`}>
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--pdb-muted)]">
                      <PIcon name={area.icon} className="text-[16px]" />
                      {area.label}
                    </span>
                    <RePill tone={meta.tone} pulse={state === "researching"}>
                      {meta.label}
                    </RePill>
                  </div>
                  <h3 className="pdb-head text-[18px] font-bold">{p.name}</h3>
                  {p.partNumber && !identityMissing ? (
                    <span className="self-start">
                      <Code>{[p.maker, p.partNumber].filter(Boolean).join(" ")}</Code>
                    </span>
                  ) : (
                    <span className="text-[14px] text-[var(--pdb-faint)]">Not on file</span>
                  )}
                  {!identityMissing && p.sourceUrl ? (
                    <span className="truncate text-[12px] text-[var(--pdb-muted)]">Source · {siteName(p.sourceUrl)}</span>
                  ) : null}
                </div>
                {action ? <div className="flex justify-start">{action}</div> : null}
              </Card>
              </div>
            );
          })}
        </div>
      </section>

      <SavedPagesCard items={savedList} error={savedError} onRetry={() => void loadSaved()} onOpen={(id) => setSavedPage({ id })} />

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h2 className="pdb-head text-[22px] font-bold">Specs</h2>
          <SummaryChips states={specStates} />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {cov.specs.map((s, i) => {
            const state = specStates[i];
            const meta = TILE_META[state];
            const action = specAction(s, state);
            return (
              <div key={s.specKey} className="flex" data-testid="spec-tile" data-state={state}>
              <Card className="flex w-full flex-col justify-between gap-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="pdb-head text-[17px] font-bold">{s.label}</span>
                    <RePill tone={meta.tone} pulse={state === "researching"}>
                      {meta.label}
                    </RePill>
                  </div>
                  <span className={`pdb-num text-[20px] ${s.value && !identityMissing ? "font-bold text-[var(--pdb-text)]" : "text-[15px] text-[var(--pdb-faint)]"}`}>
                    {s.value && !identityMissing ? [s.value, s.unit].filter(Boolean).join(" ") : "Not on file"}
                  </span>
                </div>
                {action ? <div className="flex justify-start">{action}</div> : null}
              </Card>
              </div>
            );
          })}
        </div>
      </section>

      {moreOpen ? (
        <Sheet label="More research" onClose={() => setMoreOpen(false)} width={480} testId="coverage-more-sheet" footer={<Btn onClick={() => setMoreOpen(false)}>Close</Btn>}>
          <p className="pdb-head mb-4 text-[19px] font-bold">More research</p>
          <div className="flex flex-col gap-2">
            <MenuRow icon="manage_search" title="Research this model" disabled={busy} onClick={() => { setMoreOpen(false); researchModel(); }} testId="more-research-this-model" />
            <MenuRow icon="auto_mode" title={`Fill every ${model} version`} disabled={busy} onClick={() => { setMoreOpen(false); fillModel(); }} testId="more-fill-every-version" />
            <MenuRow icon="upload_file" title="Add from a saved page" disabled={busy} onClick={() => { setMoreOpen(false); setSavedPage({ id: null }); }} testId="more-add-from-saved-page" />
          </div>
        </Sheet>
      ) : null}

      {drawerJob ? (
        <ResearchJobDrawer
          token={token}
          jobId={drawerJob.jobId}
          fallbackTitle={drawerJob.title}
          onClose={() => setDrawerJob(null)}
          onChanged={(o) => {
            if (o) setToastMsg(o.message);
            void load();
          }}
        />
      ) : null}

      {savedPage ? (
        <SavedPageOverlay
          token={token}
          carId={carId}
          carLabel={[`${cov.make} ${cov.model}`.trim(), cov.chassisCode].filter(Boolean).join(" · ")}
          savedPageId={savedPage.id}
          owner={role === "platform_owner"}
          onClose={() => setSavedPage(null)}
          onChanged={() => {
            void load();
            void loadSaved();
          }}
          onCheckPart={(jobId, partType) => {
            setSavedPage(null);
            setDrawerJob({ jobId, title: partType });
          }}
        />
      ) : null}
    </div>
  );
}

/** S2: "Saved pages read" — each upload with its counts; a row opens that upload's result (S5). */
function SavedPagesCard({
  items,
  error,
  onRetry,
  onOpen,
}: {
  items: SavedPageListItem[] | null;
  error: string | null;
  onRetry: () => void;
  onOpen: (id: string) => void;
}) {
  const day = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  };
  return (
    <Card className="flex flex-col gap-4" testId="saved-pages-read">
      <div className="flex items-center gap-2">
        <h2 className="pdb-head text-[22px] font-bold">Saved pages read</h2>
        <InfoTip label="About saved pages" text="Pages you saved and uploaded for this car. Nothing from the file is kept except the part facts." />
      </div>
      {error && !items ? (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between" data-testid="saved-pages-error">
          <ErrorLine>Couldn&apos;t load saved pages.</ErrorLine>
          <Btn icon="refresh" onClick={onRetry}>
            Try again
          </Btn>
        </div>
      ) : !items ? (
        <div className="flex flex-col gap-2" data-testid="saved-pages-loading" aria-busy>
          {[0, 1].map((i) => (
            <div key={i} className="pdb-skel h-[68px] rounded-[16px]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="text-[15px] text-[var(--pdb-muted)]" data-testid="saved-pages-empty">
          No saved pages yet. Use Add from a saved page.
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-[var(--pdb-border)]">
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => onOpen(it.id)}
              data-testid="saved-page-list-row"
              className="flex min-h-[64px] w-full items-center gap-3 rounded-[16px] px-2 py-3 text-left transition hover:bg-[var(--pdb-raised)]"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:flex-wrap md:items-center md:gap-3">
                <span className="pdb-head text-[16px] font-bold text-[var(--pdb-text)]">
                  {day(it.createdAt)}
                  {it.domain ? ` · ${it.domain}` : ""}
                </span>
                {it.status === "stopped" ? (
                  <span className="flex flex-wrap gap-1.5">
                    <RePill tone="grey">Stopped, nothing saved</RePill>
                  </span>
                ) : (
                  <span className="flex flex-wrap gap-1.5">
                    <RePill tone={it.counts.saved ? "green" : "grey"}>Saved {it.counts.saved}</RePill>
                    <RePill tone={it.counts.held ? "amber" : "grey"}>Needs you {it.counts.held}</RePill>
                    <RePill tone="grey-outline">Not a Roam part type {it.counts.not_roam_type}</RePill>
                  </span>
                )}
              </span>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-muted)]">
                <PIcon name="chevron_right" className="text-[22px]" />
              </span>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

function SummaryChips({ states }: { states: TileState[] }) {
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0" data-testid="coverage-summary">
      {tileSummary(states).map(({ state, count }) => (
        <RePill key={state} tone={TILE_META[state].tone} pulse={state === "researching"}>
          {count} {TILE_META[state].label}
        </RePill>
      ))}
    </div>
  );
}
