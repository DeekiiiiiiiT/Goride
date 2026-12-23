import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Btn, Chip, ConfirmDanger } from "../../kit/pdbKit";
import { emptyCatalogDraft, type CatalogPageDraft } from "../addPartsTypes";
import type { ShopPartRequest } from "../addPartsApi";
import { fetchAddPartVehicle, fetchSelfServePartTypes, saveCatalogPage, undoSelfServePart } from "../addPartsApi";
import { CatalogStepper } from "./CatalogStepper";
import { catalogCaptureDraft, catalogCaptureStepFor } from "./catalogCaptureFixtures";
import { vehicleDiffLabel } from "./vehicleDiffLabel";
import { CatalogStep1Page } from "./CatalogStep1Page";
import { CatalogStep2Cars, catalogCarYearsProblem, catalogPageYearsProblem } from "./CatalogStep2Cars";
import { CatalogStep3Parts } from "./CatalogStep3Parts";
import { CatalogStep4Save } from "./CatalogStep4Save";
import { CatalogStep4Trust } from "./CatalogStep4Trust";
import { CatalogSaved } from "./CatalogSaved";
import { D_CARD, DSourceStrip } from "./dominionKit";

export function CatalogAddPartsFlow({
  singlePart,
  onHome,
  onFindParts,
  owner = false,
  asked,
}: {
  singlePart?: boolean;
  /** A part that shops asked for: its maker and number are filled in. */
  asked?: ShopPartRequest;
  onHome: () => void;
  onFindParts: () => void;
  owner?: boolean;
}) {
  const qc = useQueryClient();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [draft, setDraft] = useState<CatalogPageDraft>(() => asked
    ? { ...emptyCatalogDraft(), brandDefault: asked.maker, partRows: [{ clientId: crypto.randomUUID(), partTypeId: "", brand: asked.maker, partNumber: asked.partNumber }] }
    : emptyCatalogDraft());
  const [framePreTickDone, setFramePreTickDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveResult, setSaveResult] = useState<Record<string, unknown> | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [undoAsk, setUndoAsk] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [reviewPhase, setReviewPhase] = useState<"trust" | "save">("trust");
  const [preselectLoading, setPreselectLoading] = useState(false);
  const [preselectError, setPreselectError] = useState("");

  const typesQuery = useQuery({ queryKey: ["self-serve-part-types"], queryFn: fetchSelfServePartTypes });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preVehicle = params.get("vehiclesPreselectVehicleId")?.trim();
    let cancelled = false;
    if (preVehicle) {
      // "Add parts to this car": open at Step 2 and load that car's real details, then add it.
      setStep(2);
      setFramePreTickDone(true);
      setPreselectLoading(true);
      setPreselectError("");
      fetchAddPartVehicle(preVehicle)
        .then((v) => {
          if (cancelled) return;
          if (!v) {
            setPreselectError("We couldn't load that car. Search for it below, or go back and pick another car.");
            return;
          }
          setDraft((prev) => ({
            ...prev,
            vehicleListings: [
              ...prev.vehicleListings,
              {
                vehicleId: v.id,
                label: `${v.make} ${v.model}`.trim(),
                make: v.make,
                model: v.model,
                chassisCode: v.chassis_code ?? undefined,
                diffLabel: vehicleDiffLabel(v),
                yearFrom: v.production_start_year ?? undefined,
                yearTo: v.production_end_year ?? undefined,
                locked: true,
                trust: "confirmed",
              },
            ],
          }));
        })
        .catch(() => {
          if (!cancelled) {
            setPreselectError("We couldn't load that car. Search for it below, or go back and pick another car.");
          }
        })
        .finally(() => {
          if (!cancelled) setPreselectLoading(false);
        });
    }
    const cap = params.get("addPartsCapture");
    if (!cap) return () => { cancelled = true; };
    const map = catalogCaptureStepFor(cap);
    const capDraft = catalogCaptureDraft(cap);
    if (map && capDraft) {
      setDraft(capDraft);
      setStep(map.step);
      setFramePreTickDone(true);
      if (map.reviewPhase) setReviewPhase(map.reviewPhase);
      if (cap === "saved_confirmation_next_steps") {
        setSaveResult({ batchId: "00000000-0000-4000-8000-00000000c001", partCount: 3, fitCount: 6 });
        setStep(5);
      }
    }
    return () => { cancelled = true; };
  }, []);

  async function onSave() {
    setSaving(true);
    setSaveError("");
    try {
      // F-09: a blank brand is never filled with the car maker's name.
      if (draft.partKind === "aftermarket" && !(draft.brandDefault.trim() || draft.partRows.some((r) => r.brand.trim()))) {
        setSaveError("Type or pick the brand before saving.");
        return;
      }
      // CR-04: never save years that are not real years or that end before they start.
      const yearsProblem = catalogPageYearsProblem(draft) || catalogCarYearsProblem(draft);
      if (yearsProblem) {
        setSaveError(`${yearsProblem} Fix it on the cars step.`);
        return;
      }
      const listings = draft.vehicleListings.map((l) => ({
        vehicleId: l.vehicleId,
        label: l.label,
        // F-04: the years the page lists apply to the cars ticked from it.
        yearFrom: l.yearFrom ?? draft.pageYearsFrom ?? undefined,
        yearTo: draft.pageYearsStillMade ? undefined : (l.yearTo ?? draft.pageYearsTo ?? undefined),
        trust: l.trust,
        reason: l.reason,
      }));
      const inverted = listings.find((l) => l.yearFrom != null && l.yearTo != null && l.yearFrom > l.yearTo);
      if (inverted) {
        setSaveError(
          `The years for ${inverted.label} end before they start (${inverted.yearFrom} to ${inverted.yearTo}). Fix it on the cars step.`,
        );
        return;
      }
      const parts = draft.partRows
        .filter((r) => r.partTypeId && r.partNumber.trim())
        .map((r) => ({
          partTypeId: r.partTypeId,
          brand: r.brand.trim() || draft.brandDefault.trim(),
          partNumber: r.partNumber.trim(),
          position: r.position,
          side: r.side,
          catalogueNumber: r.catalogueNumber,
          existingPartId: r.existingPartId,
          factoryNumbers: r.factoryNumbers,
        }));
      const result = await saveCatalogPage({
        evidenceUrl: draft.evidenceUrl.trim(),
        sourceType: draft.sourceType,
        catalogCarMaker: draft.catalogCarMaker.trim() || undefined,
        partKind: draft.partKind,
        brand: draft.brandDefault.trim() || undefined,
        vehicleListings: listings.map(({ label: _label, ...rest }) => rest),
        parts,
      });
      setSaveResult(result);
      setStep(5);
      void qc.invalidateQueries({ queryKey: ["self-serve-recent"] });
      void qc.invalidateQueries({ queryKey: ["shop-part-requests"] });
      toast.success("Parts saved");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  function resetKeepSession(keepCars: boolean) {
    const next = emptyCatalogDraft();
    if (keepCars) {
      next.evidenceUrl = draft.evidenceUrl;
      next.linkHints = draft.linkHints;
      next.catalogCarMaker = draft.catalogCarMaker;
      next.vehicleListings = draft.vehicleListings;
      next.sourceType = draft.sourceType;
      next.partKind = draft.partKind;
      next.brandDefault = draft.brandDefault;
      next.pageYearsFrom = draft.pageYearsFrom;
      next.pageYearsTo = draft.pageYearsTo;
      next.pageYearsStillMade = draft.pageYearsStillMade;
    }
    setDraft(next);
    setStep(keepCars ? 3 : 1);
    setSaveResult(null);
    setFramePreTickDone(keepCars);
  }

  if (step === 5 && saveResult) {
    return (
      <>
      {undoAsk ? (
        <ConfirmDanger
          title="Undo this save?"
          body="The parts and car matches from this save will be removed."
          confirmLabel="Undo save"
          busy={undoing}
          onClose={() => { if (!undoing) setUndoAsk(false); }}
          onConfirm={() => {
            setUndoing(true);
            void undoSelfServePart(String(saveResult.batchId))
              .then(() => { toast.success("Save undone"); setUndoAsk(false); onHome(); })
              .catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't undo. Nothing was changed."))
              .finally(() => setUndoing(false));
          }}
        />
      ) : null}
      <CatalogSaved
        saveResult={saveResult}
        draft={draft}
        types={typesQuery.data ?? []}
        onAddMoreFromPage={() => resetKeepSession(true)}
        onSameCarsNewPage={() => {
          setDraft({ ...draft, evidenceUrl: "", linkHints: null, partRows: [] });
          setStep(1);
          setSaveResult(null);
        }}
        onFindParts={onFindParts}
        onHome={onHome}
        onUndo={() => setUndoAsk(true)}
      />
      </>
    );
  }

  const carNames = draft.vehicleListings.map((l) => `${l.make ?? ""} ${l.model ?? l.label ?? ""} ${l.diffLabel ? `· ${l.diffLabel}` : ""}`.replace(/\s+/g, " ").trim());
  const filledParts = draft.partRows.filter((r) => r.partNumber.trim()).length;

  return (
    <div className="catalog-add-parts mx-auto grid w-full max-w-[1280px] grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      {leaveOpen ? (
        <ConfirmDanger
          title="Leave without saving?"
          body={`The ${draft.partRows.length} part row${draft.partRows.length === 1 ? "" : "s"} will be lost.`}
          confirmLabel="Leave without saving"
          keepLabel="Keep editing"
          onConfirm={onHome}
          onClose={() => setLeaveOpen(false)}
        />
      ) : null}
      <div className="min-w-0">
      {asked ? (
        <div className={`${D_CARD} mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 p-4`} data-testid="asked-part">
          <p className="min-w-0 flex-1 text-[15px]"><span className="font-semibold">{asked.name}</span><span className="block text-[13px] text-[var(--pdb-muted)]">{asked.maker} · {asked.partNumber}</span></p>
          {asked.cars.map((c) => <Chip key={c}>{c}</Chip>)}
        </div>
      ) : null}
      <CatalogStepper
        step={step <= 4 ? (step as 1 | 2 | 3 | 4) : 4}
        singlePart={singlePart}
        onJump={(s) => { if (step <= 4 && s < step) setStep(s); }}
      />
      {step >= 3 && step <= 4 ? (
        <div className="lg:hidden">
          <DSourceStrip
            source={sourceLabel(draft)}
            cars={carNames}
            onChangeLink={() => setStep(1)}
            onEditCars={() => setStep(2)}
          />
        </div>
      ) : null}
      <div className={`${D_CARD} p-5 sm:p-8`}>
      {step === 1 ? (
        <CatalogStep1Page
          draft={draft}
          setDraft={setDraft}
          onNext={() => setStep(2)}
          onCancel={() => setLeaveOpen(true)}
          owner={owner}
        />
      ) : null}
      {step === 2 ? (
        <CatalogStep2Cars
          draft={draft}
          setDraft={setDraft}
          onNext={() => setStep(3)}
          onBack={() => setStep(1)}
          framePreTickDone={framePreTickDone}
          setFramePreTickDone={setFramePreTickDone}
          preselectLoading={preselectLoading}
          preselectError={preselectError}
        />
      ) : null}
      {step === 3 ? (
        <CatalogStep3Parts
          draft={draft}
          setDraft={setDraft}
          singlePart={singlePart}
          onEditCars={() => setStep(2)}
          onNext={() => {
            setReviewPhase("trust");
            setStep(4);
          }}
          onBack={() => setStep(2)}
        />
      ) : null}
      {step === 4 && reviewPhase === "trust" ? (
        <CatalogStep4Trust
          draft={draft}
          types={typesQuery.data ?? []}
          onBack={() => setStep(3)}
          onNext={() => setReviewPhase("save")}
          onTrustChange={(vehicleId, trust, reason) => {
            setDraft({
              ...draft,
              vehicleListings: draft.vehicleListings.map((l) =>
                l.vehicleId === vehicleId ? { ...l, trust, reason: reason ?? l.reason } : l),
            });
          }}
          onYearsChange={(vehicleId, yearFrom, yearTo) => {
            setDraft({
              ...draft,
              vehicleListings: draft.vehicleListings.map((l) =>
                l.vehicleId === vehicleId ? { ...l, yearFrom, yearTo } : l),
            });
          }}
        />
      ) : null}
      {step === 4 && reviewPhase === "save" ? (
        <CatalogStep4Save
          draft={draft}
          types={typesQuery.data ?? []}
          saving={saving}
          saveError={saveError}
          onSave={() => void onSave()}
          onBack={() => setReviewPhase("trust")}
        />
      ) : null}
      </div>
      </div>
      <aside className="hidden lg:block" aria-label="Summary">
        <div className={`${D_CARD} sticky top-24 flex flex-col gap-5 p-6`} data-testid="catalog-summary">
          <h3 className="pdb-head text-[17px] font-bold">This save</h3>
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">The page</p>
            <p className="break-words text-[14px]">{draft.evidenceUrl.trim() ? sourceLabel(draft) : "Not added yet"}</p>
            {step > 1 && step <= 4 ? <div><Btn onClick={() => setStep(1)}>Change link</Btn></div> : null}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Cars · {carNames.length}</p>
            {carNames.length ? (
              <ul className="flex flex-col gap-1 text-[14px]">{carNames.slice(0, 8).map((c, i) => <li key={`${c}-${i}`}>{c}</li>)}</ul>
            ) : <p className="text-[14px]">None ticked yet</p>}
            {carNames.length > 8 ? <p className="text-[13px] text-[var(--pdb-muted)]">and {carNames.length - 8} more</p> : null}
            {step > 2 && step <= 4 ? <div><Btn onClick={() => setStep(2)}>Edit cars</Btn></div> : null}
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Parts</p>
            <p className="text-[14px]">{filledParts ? `${filledParts} part${filledParts === 1 ? "" : "s"}` : "None yet"}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}

/** "Partsouq · Toyota's own catalogue" — plain words for the page the parts came from. */
function sourceLabel(draft: CatalogPageDraft): string {
  const host = draft.linkHints?.host || draft.evidenceUrl.replace(/^https?:\/\//, "").split("/")[0] || "";
  const site = host.replace(/^www\./, "");
  const pretty = site ? site.charAt(0).toUpperCase() + site.slice(1).replace(/\.(com|net|org|co\.jp|jp)$/i, "") : "The page";
  const maker = draft.catalogCarMaker?.trim();
  return maker && draft.partKind === "oem" ? `${pretty} · ${maker}'s own catalogue` : pretty;
}
