/**
 * Add a car — 6 steps (Stitch desktop 7–12, phone 8–13). Desktop: stepper + centred card with Back / Next in
 * the card footer. Phone: full-screen step page, thin step bar, one main button in PhoneBottom.
 * Starts empty (maker / model come from the page it was opened on); every step is checked before Next.
 */
import { useMemo, useState, type ReactNode } from "react";
import { versionYearsLabel } from "@roam/vehicle-catalog-core";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { Btn, Chip, Crumbs, FIELD, IconBtn, InfoTip, PIcon, RowBtn, SearchBox, NoMatch } from "../../parts-database/kit/pdbKit";
import type { CatalogMakerSummary } from "../vehiclesCatalogApi";
import { Code, ErrorLine, MakerDot, MakerTile, PhoneBottom, VehiclesFrame } from "./vehKit";
import { duplicateLine, duplicateOfExisting } from "./vehiclesStitchShared";

const STEPS = ["Maker", "Model", "Years", "What's different", "Codes", "Check"] as const;
type Step = 1 | 2 | 3 | 4 | 5 | 6;
const MAKERS_FIRST = 24;
const NEXT_YEAR = new Date().getFullYear() + 1;

export type Draft = {
  make: string;
  model: string;
  production_start_year: string;
  production_end_year: string;
  drivetrain: string;
  engine_displacement_l: string;
  fuel_type: string;
  transmission: string;
  facelift: boolean;
  chassis_code: string;
  engine_code: string;
  /** "Facelift" when the owner picks "After the update"; the flow spreads it into the create form. */
  series?: string;
};

const emptyDraft = (): Draft => ({
  make: "",
  model: "",
  production_start_year: "",
  production_end_year: "",
  drivetrain: "",
  engine_displacement_l: "",
  fuel_type: "",
  transmission: "",
  facelift: false,
  chassis_code: "",
  engine_code: "",
});

type Props = {
  makers: CatalogMakerSummary[];
  items: VehicleCatalogRecord[];
  logoByMake: Map<string, string | null | undefined>;
  sisters: Array<{ id: string; make: string; model: string }>;
  onBack: () => void;
  onOpenCar: (r: VehicleCatalogRecord) => void;
  onSubmit: (draft: Draft) => Promise<void>;
  presetMake?: string;
  presetModel?: string;
  /** Dominion vehicles capture: open Check with the Roomy duplicate draft. */
  addCarReviewCapture?: boolean;
};

/* ---------- checks ---------- */
function yearError(v: string, label: string): string | null {
  const t = v.trim();
  if (!t) return `${label} is needed.`;
  if (!/^\d{4}$/.test(t)) return `${label} must be a 4-digit year.`;
  const n = Number(t);
  if (n < 1900 || n > NEXT_YEAR) return `${label} must be between 1900 and ${NEXT_YEAR}.`;
  return null;
}
function yearsErrors(d: Draft, stillMade: boolean): { from: string | null; to: string | null } {
  const from = yearError(d.production_start_year, "From year");
  if (stillMade) return { from, to: null };
  let to = yearError(d.production_end_year, "To year");
  if (!to && !from && Number(d.production_end_year) < Number(d.production_start_year)) to = "To year can't be before From year.";
  return { from, to };
}
function engineSizeError(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= 10 ? null : "Engine size is litres, e.g. 1.0";
}

export function VehiclesAddCarFlow({
  makers,
  items,
  logoByMake,
  sisters,
  onBack,
  onOpenCar,
  onSubmit,
  presetMake,
  presetModel,
  addCarReviewCapture = false,
}: Props) {
  const [step, setStep] = useState<Step>(addCarReviewCapture ? 6 : presetMake ? (presetModel ? 3 : 2) : 1);
  const [draft, setDraft] = useState<Draft>(() => {
    if (addCarReviewCapture) {
      return {
        ...emptyDraft(),
        make: "Toyota",
        model: "Roomy",
        production_start_year: "2016",
        production_end_year: "2020",
        drivetrain: "2WD",
        engine_displacement_l: "1.0",
        fuel_type: "Petrol",
        transmission: "CVT",
        engine_code: "1KR-FE",
        chassis_code: "M900A",
      };
    }
    return { ...emptyDraft(), make: presetMake?.trim() ?? "", model: presetModel?.trim() ?? "" };
  });
  const [stillMade, setStillMade] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [makerQ, setMakerQ] = useState("");
  const [showAllMakers, setShowAllMakers] = useState(false);
  const [otherMaker, setOtherMaker] = useState(false);
  const [touchedYears, setTouchedYears] = useState(false);

  const set = (p: Partial<Draft>) => {
    setSaveError(null);
    setDraft((d) => ({ ...d, ...p }));
  };

  const yErr = yearsErrors(draft, stillMade);
  const sizeErr = engineSizeError(draft.engine_displacement_l);
  const valid: Record<Step, boolean> = {
    1: Boolean(draft.make.trim()),
    2: Boolean(draft.model.trim()),
    3: !yErr.from && !yErr.to,
    4: Boolean(draft.drivetrain) && !sizeErr,
    5: true,
    6: true,
  };
  /** Furthest step the owner may jump to: every step before it is valid. */
  const reachable = (to: Step) => ([1, 2, 3, 4, 5] as Step[]).filter((s) => s < to).every((s) => valid[s]);
  const go = (to: Step) => {
    if (to < step || reachable(to)) setStep(to);
  };
  const back = () => (step > 1 ? setStep((s) => (s - 1) as Step) : onBack());

  const duplicate = useMemo(() => {
    if (step !== 6) return null;
    return duplicateOfExisting(items, {
      make: draft.make,
      model: draft.model,
      production_start_year: Number(draft.production_start_year),
      production_end_year: draft.production_end_year ? Number(draft.production_end_year) : null,
      drivetrain: draft.drivetrain,
      engine_code: draft.engine_code,
      chassis_code: draft.chassis_code,
    } as VehicleCatalogRecord);
  }, [draft, items, step]);

  const q = makerQ.trim().toLowerCase();
  const filteredMakers = makers.filter((m) => m.make.toLowerCase().includes(q));
  const shownMakers = q || showAllMakers ? filteredMakers : filteredMakers.slice(0, MAKERS_FIRST);

  const modelsOnFile = useMemo(() => {
    const mk = draft.make.trim().toLowerCase();
    if (!mk) return [];
    return [...new Set(items.filter((r) => r.make.toLowerCase() === mk).map((r) => r.model))].sort((a, b) => a.localeCompare(b)).slice(0, 12);
  }, [items, draft.make]);
  const fuelsOnFile = useMemo(() => [...new Set(items.map((r) => (r.fuel_type ?? "").trim()).filter(Boolean))].sort(), [items]);
  const gearboxesOnFile = useMemo(() => [...new Set(items.map((r) => (r.transmission ?? "").trim()).filter(Boolean))].sort(), [items]);

  const yearsText = draft.production_start_year
    ? versionYearsLabel(Number(draft.production_start_year), stillMade ? null : Number(draft.production_end_year) || null)
    : "";
  const doneValue: Record<number, string> = { 1: draft.make, 2: draft.model, 3: valid[3] ? yearsText : "" };

  async function finish() {
    setSaving(true);
    setSaveError(null);
    try {
      await onSubmit({
        ...draft,
        make: draft.make.trim(),
        model: draft.model.trim(),
        production_end_year: stillMade ? "" : draft.production_end_year.trim(),
        chassis_code: draft.chassis_code.trim().toUpperCase(),
        engine_code: draft.engine_code.trim().toUpperCase(),
        series: draft.facelift ? "Facelift" : undefined,
      });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e ?? ""));
    } finally {
      setSaving(false);
    }
  }

  /* ---------- step bodies ---------- */
  const question = (text: string, info?: string, extra?: ReactNode) => (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="pdb-head text-[24px] font-extrabold leading-tight tracking-tight md:text-[28px]">{text}</h2>
      {info ? <InfoTip text={info} /> : null}
      {extra}
    </div>
  );

  let body: ReactNode = null;
  if (step === 1) {
    body = (
      <div className="flex flex-col gap-6" data-testid="add-step-maker">
        {question("Which maker?")}
        <SearchBox value={makerQ} onChange={setMakerQ} placeholder="Search makers" label="Search makers" testId="add-maker-search" />
        {filteredMakers.length === 0 && q ? (
          <NoMatch text={`No maker matches “${makerQ.trim()}”`} onClear={() => setMakerQ("")} />
        ) : (
          <div className="grid grid-cols-3 gap-3 md:grid-cols-4 md:gap-4" data-testid="add-maker-grid">
            {shownMakers.map((m) => {
              const on = draft.make === m.make && !otherMaker;
              return (
                <button
                  key={m.make}
                  type="button"
                  aria-pressed={on}
                  data-testid="add-maker-tile"
                  onClick={() => {
                    setOtherMaker(false);
                    set({ make: m.make, model: draft.make === m.make ? draft.model : "" });
                    setStep(2);
                  }}
                  className={`flex min-h-[120px] flex-col items-center justify-center gap-3 rounded-[24px] border-[1.5px] p-3 transition hover:-translate-y-0.5 hover:shadow-[var(--pdb-shadow)] ${
                    on ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)]"
                  }`}
                >
                  <MakerTile make={m.make} logoPath={m.logo_storage_path} size={56} />
                  <span className="text-center text-[15px] font-semibold text-[var(--pdb-text)]">{m.make}</span>
                </button>
              );
            })}
          </div>
        )}
        {!q && !showAllMakers && filteredMakers.length > MAKERS_FIRST ? (
          <Btn kind="quiet" icon="expand_more" className="self-start" onClick={() => setShowAllMakers(true)} data-testid="add-maker-show-all">
            Show all {filteredMakers.length} makers
          </Btn>
        ) : null}
        {otherMaker ? (
          <label className="flex flex-col gap-2" data-testid="add-other-maker">
            <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Maker name</span>
            <input
              className={`${FIELD} h-14 text-[17px]`}
              autoFocus
              value={draft.make}
              placeholder="e.g. Perodua"
              data-testid="add-other-maker-input"
              onChange={(e) => set({ make: e.target.value, model: "" })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.make.trim()) setStep(2);
              }}
            />
          </label>
        ) : (
          <span className="hidden md:block">
            <Btn
              icon="add"
              data-testid="add-another-maker"
              onClick={() => {
                setOtherMaker(true);
                set({ make: "", model: "" });
              }}
            >
              Another maker
            </Btn>
          </span>
        )}
      </div>
    );
  } else if (step === 2) {
    body = (
      <div className="flex flex-col gap-6" data-testid="add-step-model">
        <div className="flex items-center gap-4">
          <MakerTile make={draft.make} logoPath={logoByMake.get(draft.make.toLowerCase())} size={48} />
          {question(`Which ${draft.make} model?`)}
        </div>
        <label className="flex flex-col gap-2">
          <span className="sr-only">Model name</span>
          <input
            className={`${FIELD} h-[60px] text-[18px] font-semibold`}
            autoFocus
            value={draft.model}
            placeholder="Model name"
            data-testid="add-model-input"
            onChange={(e) => set({ model: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && valid[2]) setStep(3);
            }}
          />
        </label>
        {modelsOnFile.length ? (
          <div className="flex flex-wrap gap-2" data-testid="add-model-chips">
            {modelsOnFile.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set({ model: m })}
                className={`inline-flex min-h-[48px] items-center rounded-full px-4 text-[14px] font-semibold transition md:min-h-[44px] ${
                  draft.model === m ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "bg-[var(--pdb-raised)] text-[var(--pdb-muted)] hover:text-[var(--pdb-text)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  } else if (step === 3) {
    body = (
      <div className="flex flex-col gap-6" data-testid="add-step-years">
        {question("Which years?", "The years this version was made. Turn on “Still being made” if it is still sold new.")}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <YearField
            label="From"
            value={draft.production_start_year}
            placeholder="e.g. 2016"
            error={touchedYears ? yErr.from : null}
            onChange={(v) => set({ production_start_year: v })}
            onBlur={() => setTouchedYears(true)}
            testId="add-year-from"
          />
          <YearField
            label="To"
            value={stillMade ? "" : draft.production_end_year}
            placeholder="Still made"
            disabled={stillMade}
            error={touchedYears ? yErr.to : null}
            onChange={(v) => set({ production_end_year: v })}
            onBlur={() => setTouchedYears(true)}
            testId="add-year-to"
          />
        </div>
        <Switch
          on={stillMade}
          label="Still being made"
          testId="add-still-made"
          onChange={(v) => {
            setStillMade(v);
            if (v) set({ production_end_year: "" });
          }}
        />
      </div>
    );
  } else if (step === 4) {
    body = (
      <div className="flex flex-col gap-6" data-testid="add-step-different">
        {question("What makes this version different?", "Only fill in what tells it apart from the other versions of this model.")}
        <FieldGroup label="Drive">
          <div className="grid grid-cols-2 gap-3 md:gap-4">
            {["2WD", "4WD"].map((d) => (
              <ChoiceCard key={d} on={draft.drivetrain === d} onClick={() => set({ drivetrain: d })} testId={`add-drive-${d.toLowerCase()}`}>
                {d}
              </ChoiceCard>
            ))}
          </div>
        </FieldGroup>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Engine size (L)</span>
            <input
              className={FIELD}
              inputMode="decimal"
              value={draft.engine_displacement_l}
              placeholder="e.g. 1.0"
              aria-invalid={Boolean(sizeErr) || undefined}
              data-testid="add-engine-size"
              onChange={(e) => set({ engine_displacement_l: e.target.value })}
            />
            {sizeErr ? <span className="text-[13px] font-semibold text-[var(--pdb-danger)]">{sizeErr}</span> : null}
          </label>
          <ListField label="Fuel" value={draft.fuel_type} options={fuelsOnFile} placeholder="e.g. Petrol" onChange={(v) => set({ fuel_type: v })} testId="add-fuel" />
          <ListField label="Gearbox" value={draft.transmission} options={gearboxesOnFile} placeholder="e.g. CVT" onChange={(v) => set({ transmission: v })} testId="add-gearbox" />
        </div>
        <FieldGroup label="Update">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
            <ChoiceCard on={!draft.facelift} onClick={() => set({ facelift: false })} testId="add-update-before">
              Before the update
            </ChoiceCard>
            <ChoiceCard on={draft.facelift} onClick={() => set({ facelift: true })} testId="add-update-after">
              After the update
            </ChoiceCard>
          </div>
        </FieldGroup>
      </div>
    );
  } else if (step === 5) {
    body = (
      <div className="flex flex-col gap-6" data-testid="add-step-codes">
        {question("Frame and engine codes", "From the car's ID plate, usually under the bonnet or in a door frame.", <Chip>Optional</Chip>)}
        <div className="flex flex-col gap-4 md:flex-row md:items-stretch">
          <div className="flex h-32 items-center justify-center rounded-[24px] bg-[var(--pdb-raised)] text-[var(--pdb-faint)] md:h-auto md:w-56 md:shrink-0">
            <PIcon name="badge" className="text-[56px]" />
          </div>
          <div className="flex flex-1 flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Frame code</span>
              <input className={`${FIELD} pdb-num uppercase`} value={draft.chassis_code} placeholder="e.g. M900A" data-testid="add-frame-code" onChange={(e) => set({ chassis_code: e.target.value })} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Engine code</span>
              <input className={`${FIELD} pdb-num uppercase`} value={draft.engine_code} placeholder="e.g. 1KR-FE" data-testid="add-engine-code" onChange={(e) => set({ engine_code: e.target.value })} />
            </label>
          </div>
        </div>
      </div>
    );
  } else {
    const driveLine = [draft.drivetrain, draft.transmission.trim(), draft.facelift ? "after the update" : "before the update"].filter(Boolean).join(" · ");
    const engineLine = [draft.engine_displacement_l.trim() ? `${draft.engine_displacement_l.trim()} L` : "", draft.fuel_type.trim()].filter(Boolean).join(" · ");
    const codes = [draft.chassis_code.trim().toUpperCase(), draft.engine_code.trim().toUpperCase()].filter(Boolean);
    body = (
      <div className="flex flex-col gap-6" data-testid="add-step-check">
        <div className="flex items-center gap-4">
          <MakerTile make={draft.make} logoPath={logoByMake.get(draft.make.toLowerCase())} size={56} />
          <h2 className="pdb-head text-[24px] font-extrabold leading-tight tracking-tight md:text-[28px]">
            {draft.make} {draft.model}
          </h2>
        </div>
        {duplicate ? (
          <div className="flex flex-col gap-3 rounded-[20px] border border-[var(--pdb-warn)] bg-[var(--pdb-warn-bg)] p-4 md:flex-row md:items-center md:justify-between" data-testid="add-duplicate">
            <p className="flex items-center gap-3 text-[15px] font-semibold text-[var(--pdb-text)]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-solid)] text-[var(--pdb-warn)]">
                <PIcon name="content_copy" className="text-[20px]" />
              </span>
              {duplicateLine(duplicate)}
            </p>
            <Btn className="w-full shrink-0 md:w-auto" onClick={() => onOpenCar(duplicate)} data-testid="add-open-duplicate">
              Open that car
            </Btn>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <SummaryTile label="Years" onChange={() => setStep(3)} testId="add-sum-years">
            {yearsText || "Not on file"}
          </SummaryTile>
          <SummaryTile label="Drive and gearbox" onChange={() => setStep(4)} testId="add-sum-drive">
            {driveLine}
          </SummaryTile>
          <SummaryTile label="Engine and fuel" onChange={() => setStep(4)} testId="add-sum-engine">
            {engineLine || <span className="font-semibold text-[var(--pdb-muted)]">Not on file</span>}
          </SummaryTile>
          <SummaryTile label="Codes" onChange={() => setStep(5)} testId="add-sum-codes">
            {codes.length ? (
              <span className="flex flex-wrap gap-2">
                {codes.map((c) => (
                  <Code key={c}>{c}</Code>
                ))}
              </span>
            ) : (
              <span className="font-semibold text-[var(--pdb-muted)]">Not on file</span>
            )}
          </SummaryTile>
        </div>
        {sisters.length > 0 ? (
          <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0" data-testid="add-same-car">
            <span className="shrink-0 text-[13px] font-semibold text-[var(--pdb-muted)]">Same car:</span>
            {sisters.map((s) => (
              <span key={s.id} className="inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 text-[13px] font-semibold text-[var(--pdb-text)]">
                <MakerDot make={s.make} />
                {s.make} {s.model}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  const addLabel = saveError ? "Try again" : "Add car";
  const errorLine = saveError != null ? (
    <ErrorLine>
      Couldn&apos;t add the car. Nothing was changed.{saveError ? ` ${saveError}` : ""}
    </ErrorLine>
  ) : null;

  return (
    <VehiclesFrame testId="add-car">
      {/* Desktop header: crumbs, title, stepper. */}
      <div className="hidden flex-col gap-6 md:flex">
        <Crumbs parts={[{ label: "Vehicles", onClick: onBack }, { label: "Add a car" }]} />
        <h1 className="pdb-head text-[40px] font-extrabold leading-tight tracking-tight">Add a car</h1>
        <Stepper step={step} doneValue={doneValue} canJump={(s) => s < step || reachable(s)} onJump={go} />
      </div>

      {/* Phone header: back, title, close; thin step bar. */}
      <div className="flex flex-col gap-3 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <IconBtn icon="arrow_back" label={step > 1 ? "Back a step" : "Back to Vehicles"} onClick={back} />
          <h1 className="pdb-head text-[20px] font-bold">Add a car</h1>
          <IconBtn icon="close" label="Close" onClick={onBack} />
        </div>
        <div className="flex gap-1.5" aria-hidden>
          {STEPS.map((_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-[var(--pdb-primary)]" : "bg-[var(--pdb-border)]"}`} />
          ))}
        </div>
        <p className="text-[13px] font-semibold text-[var(--pdb-muted)]" data-testid="add-step-count">
          Step {step} of 6
        </p>
        {step > 1 && step < 6 ? (
          <div className="flex flex-wrap gap-2">
            {[doneValue[1], step > 2 ? doneValue[2] : "", step > 3 ? doneValue[3] : ""].filter(Boolean).map((v) => (
              <Chip key={v}>{v}</Chip>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mx-auto w-full max-w-[760px] md:rounded-[32px] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-solid)] md:p-10 md:shadow-[var(--pdb-shadow)]" data-testid="add-card">
        {body}

        {/* Desktop card footer. */}
        <div className="mt-8 hidden flex-col gap-4 border-t border-[var(--pdb-border)] pt-6 md:flex">
          {step === 6 ? errorLine : null}
          <div className="flex items-center justify-between gap-3">
            {step > 1 ? (
              <Btn onClick={back} disabled={saving} data-testid="add-back">
                Back
              </Btn>
            ) : (
              <Btn onClick={onBack} data-testid="add-cancel">
                Cancel
              </Btn>
            )}
            <div className="flex items-center gap-3">
              {step === 5 ? (
                <Btn onClick={() => setStep(6)} data-testid="add-skip">
                  Skip
                </Btn>
              ) : null}
              {step === 6 ? (
                <Btn kind="primary" icon={saveError ? "refresh" : "add"} busy={saving} onClick={() => void finish()} data-testid="add-submit">
                  {addLabel}
                </Btn>
              ) : step > 1 || otherMaker ? (
                <Btn kind="primary" disabled={!valid[step]} onClick={() => setStep((step + 1) as Step)} data-testid="add-next">
                  Next <PIcon name="arrow_forward" className="text-[18px]" />
                </Btn>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Phone sticky bottom: one main button. */}
      <PhoneBottom>
        {step === 6 ? errorLine : null}
        {step === 1 && !otherMaker ? (
          <Btn
            className="w-full"
            icon="add"
            data-testid="add-another-maker"
            onClick={() => {
              setOtherMaker(true);
              set({ make: "", model: "" });
            }}
          >
            Another maker
          </Btn>
        ) : step === 6 ? (
          <Btn kind="primary" className="w-full" icon={saveError ? "refresh" : "add"} busy={saving} onClick={() => void finish()} data-testid="add-submit">
            {addLabel}
          </Btn>
        ) : (
          <>
            <Btn kind="primary" className="w-full" disabled={!valid[step]} onClick={() => setStep((step + 1) as Step)} data-testid="add-next">
              Next
            </Btn>
            {step === 5 ? (
              <Btn className="w-full" onClick={() => setStep(6)} data-testid="add-skip">
                Skip
              </Btn>
            ) : null}
          </>
        )}
      </PhoneBottom>
    </VehiclesFrame>
  );
}

/* ---------- local pieces ---------- */

function Stepper({ step, doneValue, canJump, onJump }: { step: Step; doneValue: Record<number, string>; canJump: (s: Step) => boolean; onJump: (s: Step) => void }) {
  return (
    <ol className="relative grid grid-cols-6 gap-2" data-testid="add-stepper">
      <span aria-hidden className="absolute left-[8%] right-[8%] top-6 h-[2px] bg-[var(--pdb-border)]" />
      <span aria-hidden className="absolute left-[8%] top-6 h-[2px] bg-[var(--pdb-primary)] transition-all" style={{ width: `${((step - 1) / 5) * 84}%` }} />
      {STEPS.map((label, i) => {
        const n = (i + 1) as Step;
        const done = n < step;
        const current = n === step;
        return (
          <li key={label} className="relative flex flex-col items-center gap-1 text-center">
            <button
              type="button"
              disabled={!canJump(n) || current}
              aria-current={current ? "step" : undefined}
              aria-label={`Step ${n}: ${label}`}
              onClick={() => onJump(n)}
              className={`flex h-12 w-12 items-center justify-center rounded-full text-[15px] font-bold transition disabled:cursor-default ${
                current
                  ? "bg-gradient-to-br from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
                  : done
                    ? "bg-gradient-to-br from-[#10b981] to-[#34d399] text-[#ffffff]"
                    : "border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-muted)]"
              }`}
            >
              {done ? <PIcon name="check" className="text-[20px]" /> : n}
            </button>
            <span className={`mt-1 text-[13px] font-semibold ${current ? "text-[var(--pdb-accent)]" : "text-[var(--pdb-text)]"}`}>{label}</span>
            {done && doneValue[n] ? <span className="max-w-full truncate text-[13px] text-[var(--pdb-muted)]">{doneValue[n]}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function FieldGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      {children}
    </div>
  );
}

function ChoiceCard({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid={testId}
      onClick={onClick}
      className={`flex min-h-[64px] items-center justify-between gap-3 rounded-[20px] border-[1.5px] px-5 text-left text-[17px] font-bold transition ${
        on ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] text-[var(--pdb-text)]" : "border-[var(--pdb-border)] bg-[var(--pdb-raised)] text-[var(--pdb-text)] hover:border-[var(--pdb-control)]"
      }`}
    >
      {children}
      {on ? (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]">
          <PIcon name="check" className="text-[18px]" />
        </span>
      ) : null}
    </button>
  );
}

function YearField({
  label,
  value,
  placeholder,
  disabled,
  error,
  onChange,
  onBlur,
  testId,
}: {
  label: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  error: string | null;
  onChange: (v: string) => void;
  onBlur: () => void;
  testId: string;
}) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <input
        className={`${FIELD} h-14 text-[18px] font-semibold ${error ? "border-[var(--pdb-danger)]" : ""}`}
        inputMode="numeric"
        maxLength={4}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        data-testid={testId}
        onBlur={onBlur}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      />
      {error ? <span className="text-[13px] font-semibold text-[var(--pdb-danger)]">{error}</span> : null}
    </label>
  );
}

function Switch({ on, label, onChange, testId }: { on: boolean; label: string; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} data-testid={testId} onClick={() => onChange(!on)} className="flex min-h-[48px] items-center gap-3 self-start text-[15px] font-semibold text-[var(--pdb-text)]">
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? "bg-[var(--pdb-primary)]" : "bg-[var(--pdb-border)]"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-[#ffffff] shadow transition-all ${on ? "left-6" : "left-1"}`} />
      </span>
      {label}
    </button>
  );
}

/** Free-text field with the values already on file offered as a list (the catalogue keeps any wording). */
function ListField({ label, value, options, placeholder, onChange, testId }: { label: string; value: string; options: string[]; placeholder: string; onChange: (v: string) => void; testId: string }) {
  const listId = `${testId}-list`;
  return (
    <label className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <span className="relative">
        <input className={`${FIELD} pr-11`} list={listId} value={value} placeholder={placeholder} data-testid={testId} onChange={(e) => onChange(e.target.value)} />
        <PIcon name="expand_more" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-muted)]" />
      </span>
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </label>
  );
}

function SummaryTile({ label, children, onChange, testId }: { label: string; children: ReactNode; onChange: () => void; testId?: string }) {
  return (
    <div data-testid={testId} className="flex items-center justify-between gap-3 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
        <div className="pdb-head text-[18px] font-bold text-[var(--pdb-text)]">{children}</div>
      </div>
      <RowBtn onClick={onChange}>Change</RowBtn>
    </div>
  );
}
