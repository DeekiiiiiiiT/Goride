/**
 * "What powers this car" on the car Overview tab (Stitch desktop 14/15, phone 15/16).
 * Four looks: pick / edit (choice fields; on phone a bottom sheet), confirmed (two big chips + date + Change),
 * re-confirm after the record changed, worked out (Confirm or Change). Content: docs/powertrain-job-fit-audit.md 3b + 4.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { confirmPowertrain } from "../../../../services/vehicleCatalogService";
import { FUELS, FUEL_LABEL, POWERTRAINS, POWERTRAIN_SHORT, fuelName, powertrainName } from "../../powertrain/powertrainModel";
import { Btn, Chip, CloseX, InfoTip, PIcon, Pill, Sheet } from "../../parts-database/kit/pdbKit";
import { ErrorLine } from "./vehKit";

type Props = {
  car: VehicleCatalogRecord;
  token: string;
  canWrite: boolean;
  onSaved: (patch: Partial<VehicleCatalogRecord> & { id: string }) => void;
};

/** Icon per powertrain. */
export const PT_ICON: Record<string, string> = {
  ice: "local_gas_station",
  mhev: "battery_plus",
  hev: "eco",
  phev: "ev_station",
  erev: "alt_route",
  bev: "bolt",
  fcev: "water_drop",
};

/** One plain line under each powertrain choice. */
export const PT_HINT: Record<string, string> = {
  ice: "Engine only, no drive battery",
  mhev: "Small 48-volt helper battery, can't drive on electric alone",
  hev: "Self-charging battery, no plug",
  phev: "Engine plus a battery you plug in",
  erev: "Electric drive, small engine only charges it",
  bev: "Battery and motor only, no engine",
  fcev: "Electric drive powered by hydrogen",
};

export const FUEL_ICON: Record<string, string> = {
  petrol: "local_gas_station",
  diesel: "local_gas_station",
  cng: "propane_tank",
  hydrogen: "water_drop",
  electric: "electric_bolt",
};

export function fmtPtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** The raw text the rule read, e.g. "Hybrid(petrol) / Hybrid". */
function rawText(car: VehicleCatalogRecord): string {
  return [car.fuel_type, car.engine_type]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(" / ");
}

export type CardMode = "derived" | "editing" | "pick" | "confirmed" | "reconfirm";

export function cardMode(car: Pick<VehicleCatalogRecord, "powertrain_status" | "powertrain_note">, editing: boolean): CardMode {
  if (editing) return "editing";
  const status = car.powertrain_status ?? null;
  if (status === "confirmed") return "confirmed";
  if (status === "derived") return "derived";
  return car.powertrain_note ? "reconfirm" : "pick";
}

const isPhone = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;

const PT_OPTIONS: Option[] = POWERTRAINS.map((c) => ({ code: c, name: POWERTRAIN_SHORT[c], hint: PT_HINT[c], icon: PT_ICON[c] }));
const FUEL_OPTIONS: Option[] = FUELS.map((c) => ({ code: c, name: FUEL_LABEL[c], icon: FUEL_ICON[c] }));

export function PowertrainCard({ car, token, canWrite, onSaved }: Props) {
  const [editing, setEditing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pt, setPt] = useState(car.powertrain ?? "");
  const [fu, setFu] = useState(car.fuel ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<null | [string, string]>(null);

  const mode = cardMode(car, editing);
  const showForm = mode === "editing" || (mode === "pick" && canWrite);

  const save = async (powertrain: string, fuel: string) => {
    if (!powertrain || !fuel) return;
    setBusy(true);
    setFailed(null);
    try {
      const item = await confirmPowertrain(token, car.id, powertrain, fuel);
      onSaved(item);
      setEditing(false);
      setSheetOpen(false);
      toast.success(`${car.make} ${car.model}: ${powertrainName(powertrain)} · ${fuelName(fuel)} confirmed`);
    } catch {
      setFailed([powertrain, fuel]);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = () => {
    setPt(car.powertrain ?? "");
    setFu(car.fuel ?? "");
    setFailed(null);
    setEditing(true);
    if (isPhone()) setSheetOpen(true);
  };
  const cancelEdit = () => {
    setSheetOpen(false);
    setEditing(false);
    setFailed(null);
  };

  const confirmedOn = fmtPtDate(car.powertrain_last_confirmed_at);
  const ptName = powertrainName(car.powertrain);
  const fuName = fuelName(car.fuel);
  const ptIcon = PT_ICON[car.powertrain ?? ""] ?? "help";
  const fuIcon = FUEL_ICON[car.fuel ?? ""] ?? "local_gas_station";
  const raw = rawText(car);

  const statusChip =
    mode === "confirmed" ? (
      <Chip tone="ok" icon="check_circle" testId="pt-status">Confirmed</Chip>
    ) : mode === "derived" ? (
      <Chip tone="plain" icon="auto_awesome" testId="pt-status">Worked out</Chip>
    ) : mode === "editing" ? (
      <Chip tone="violet" testId="pt-status">Editing</Chip>
    ) : (
      <Chip tone="warn" icon="help" testId="pt-status">Needs checking</Chip>
    );

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="pdb-head text-[20px] font-bold md:text-[22px]">What powers this car</h2>
      {statusChip}
    </div>
  );

  const failedBlock = failed ? (
    <div className="flex flex-col gap-2 md:flex-row md:items-center" data-testid="save-failed">
      <div className="flex-1">
        <ErrorLine>Couldn&apos;t save this. Nothing was changed.</ErrorLine>
      </div>
      <Btn icon="refresh" busy={busy} onClick={() => void save(failed[0], failed[1])}>
        Try again
      </Btn>
    </div>
  ) : null;

  const strip = (icon: string, text: string, tip: string, tone: "warn" | "info" = "warn", testId?: string) => (
    <div
      data-testid={testId}
      className={`flex items-center gap-3 rounded-[16px] border px-4 py-2 ${
        tone === "warn" ? "border-[var(--pdb-warn)] bg-[var(--pdb-warn-bg)]" : "border-[var(--pdb-border)] bg-[var(--pdb-tint)]"
      }`}
    >
      <PIcon name={icon} className={`text-[22px] ${tone === "warn" ? "text-[var(--pdb-warn)]" : "text-[var(--pdb-accent)]"}`} />
      <span className="flex-1 text-[14px] font-semibold text-[var(--pdb-text)]">{text}</span>
      <InfoTip text={tip} />
    </div>
  );

  /* ---------- pick / edit ---------- */
  if (showForm) {
    const formStrip =
      mode === "pick"
        ? strip("help", "Roam couldn't work this one out.", "Pick what powers it. Until then, fleets with this car see every job.")
        : strip("info", "This changes which jobs this car is offered.", "Fleets with this car will see the jobs that fit what you pick here.", "info");
    const footerNote = (
      <span className="text-[13px] text-[var(--pdb-muted)]">{confirmedOn ? `Last confirmed ${confirmedOn}` : "Never confirmed"}</span>
    );
    return (
      <section className="pdb-glass relative flex flex-col gap-5 rounded-[24px] p-4 md:p-6" data-testid="powertrain-card" data-mode={mode}>
        {header}
        {formStrip}

        {/* Desktop: two choice fields with inline glass lists. */}
        <div className="hidden grid-cols-2 gap-6 md:grid">
          <PickField label="Powertrain" value={pt} current={car.powertrain ?? null} disabled={busy} onChange={setPt} options={PT_OPTIONS} testId="pt-pick-powertrain" />
          <PickField label="Fuel" value={fu} current={car.fuel ?? null} disabled={busy} onChange={setFu} options={FUEL_OPTIONS} testId="pt-pick-fuel" />
        </div>
        <div className="hidden md:block">{failedBlock}</div>
        <div className="hidden items-center justify-between gap-3 md:flex">
          {footerNote}
          <div className="flex items-center gap-3">
            {mode === "editing" ? (
              <Btn disabled={busy} onClick={cancelEdit}>
                Cancel
              </Btn>
            ) : null}
            <Btn kind="primary" icon="check" busy={busy} disabled={!pt || !fu} onClick={() => void save(pt, fu)} data-testid="pt-save">
              Save and confirm
            </Btn>
          </div>
        </div>

        {/* Phone: the choices open in a bottom sheet. */}
        <div className="flex flex-col gap-3 md:hidden">
          {pt || fu ? (
            <div className="flex flex-wrap gap-2">
              {pt ? <BigChip icon={PT_ICON[pt] ?? "help"} tone="violet">{powertrainName(pt)}</BigChip> : null}
              {fu ? <BigChip icon={FUEL_ICON[fu] ?? "local_gas_station"} tone="teal">{fuelName(fu)}</BigChip> : null}
            </div>
          ) : null}
          {footerNote}
          <Btn kind="primary" icon="tune" className="w-full" onClick={() => setSheetOpen(true)} data-testid="pt-open-sheet">
            {mode === "editing" ? "Change what powers it" : "Pick what powers it"}
          </Btn>
          {mode === "editing" ? (
            <Btn className="w-full" disabled={busy} onClick={cancelEdit}>
              Cancel
            </Btn>
          ) : null}
        </div>

        {sheetOpen ? (
          <Sheet
            label="What powers this car"
            onClose={() => (mode === "editing" ? cancelEdit() : setSheetOpen(false))}
            testId="pt-sheet"
            footer={
              <>
                <Btn className="w-full md:w-auto" disabled={busy} onClick={() => (mode === "editing" ? cancelEdit() : setSheetOpen(false))}>
                  Cancel
                </Btn>
                <Btn kind="primary" icon="check" className="w-full md:w-auto" busy={busy} disabled={!pt || !fu} onClick={() => void save(pt, fu)}>
                  Save and confirm
                </Btn>
              </>
            }
          >
            <div className="flex flex-col gap-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-2">
                  <h2 className="pdb-head text-[22px] font-bold">What powers this car</h2>
                  <span>{statusChip}</span>
                </div>
                <CloseX onClick={() => (mode === "editing" ? cancelEdit() : setSheetOpen(false))} disabled={busy} />
              </div>
              {formStrip}
              <div className="flex flex-col gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--pdb-muted)]">Powertrain</span>
                <OptionList options={PT_OPTIONS} value={pt} current={car.powertrain ?? null} onPick={setPt} label="Powertrain" />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--pdb-muted)]">Fuel</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Fuel">
                  {FUEL_OPTIONS.map((o) => (
                    <Pill key={o.code} on={fu === o.code} onClick={() => setFu(o.code)} testId={`pt-sheet-fuel-${o.code}`}>
                      {o.name}
                    </Pill>
                  ))}
                </div>
              </div>
              {failedBlock}
            </div>
          </Sheet>
        ) : null}
      </section>
    );
  }

  /* ---------- confirmed ---------- */
  if (mode === "confirmed") {
    return (
      <section className="pdb-glass relative flex flex-col gap-5 rounded-[24px] p-4 md:p-6" data-testid="powertrain-card" data-mode={mode}>
        {header}
        <div className="flex flex-wrap gap-3">
          <BigChip icon={ptIcon} tone="violet" testId="pt-value">{ptName}</BigChip>
          <BigChip icon={fuIcon} tone="teal" testId="fuel-value">{fuName}</BigChip>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] text-[var(--pdb-muted)]" data-testid="pt-confirmed-on">
            {confirmedOn ? `Confirmed ${confirmedOn}` : "Confirmed"}
          </span>
          {canWrite ? (
            <Btn icon="edit" disabled={busy} onClick={startEdit} data-testid="pt-change">
              Change
            </Btn>
          ) : null}
        </div>
        {failedBlock}
      </section>
    );
  }

  /* ---------- re-confirm (the record changed after it was confirmed) ---------- */
  if (mode === "reconfirm") {
    const canConfirm = Boolean(car.powertrain && car.fuel);
    return (
      <section className="pdb-glass relative flex flex-col gap-5 rounded-[24px] p-4 md:p-6" data-testid="powertrain-card" data-mode={mode}>
        {header}
        {strip("history_toggle_off", "The car's details changed after it was confirmed.", "Please check the powertrain again, then confirm it or change it.", "warn", "pt-reconfirm-strip")}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4">
            <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Last confirmed{confirmedOn ? ` ${confirmedOn}` : ""}</span>
            <div className="flex flex-wrap gap-2">
              <Chip tone="violet" icon={ptIcon}>{ptName}</Chip>
              <Chip tone="ok" icon={fuIcon}>{fuName}</Chip>
            </div>
          </div>
          <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-4">
            <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">What changed</span>
            <p className="text-[14px] text-[var(--pdb-text)]">
              {raw ? (
                <>
                  The car&apos;s record now says <span className="pdb-num font-semibold">&lsquo;{raw}&rsquo;</span>.
                </>
              ) : (
                "The car's record changed."
              )}
            </p>
          </div>
        </div>
        {failedBlock}
        {canWrite ? (
          <div className="flex flex-col-reverse gap-3 md:flex-row md:justify-end">
            <Btn icon="edit" disabled={busy} onClick={startEdit} data-testid="pt-change">
              Change
            </Btn>
            {canConfirm ? (
              <Btn kind="primary" icon="check_circle" busy={busy} onClick={() => void save(car.powertrain!, car.fuel!)} data-testid="pt-confirm">
                {`Confirm ${ptName} · ${fuName}`}
              </Btn>
            ) : null}
          </div>
        ) : null}
      </section>
    );
  }

  /* ---------- worked out (and a read-only needs-checking view) ---------- */
  return (
    <section className="pdb-glass relative flex flex-col gap-5 rounded-[24px] p-4 md:p-6" data-testid="powertrain-card" data-mode={mode}>
      {header}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-4">
          <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Powertrain</span>
          <BigChip icon={ptIcon} tone="violet" testId="pt-value">{ptName}</BigChip>
          <span className="flex items-center gap-1 text-[13px] text-[var(--pdb-muted)]">
            <PIcon name="auto_awesome" className="text-[16px]" />
            <span>
              Worked out from {raw ? <span className="pdb-num font-semibold">&quot;{raw}&quot;</span> : "the car's record"}
            </span>
          </span>
        </div>
        <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-4">
          <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Fuel</span>
          <BigChip icon={fuIcon} tone="teal" testId="fuel-value">{fuName}</BigChip>
        </div>
      </div>
      {failedBlock}
      {canWrite ? (
        <div className="flex flex-col-reverse gap-3 md:flex-row md:items-center md:justify-end">
          <span className="hidden flex-1 md:flex">
            <InfoTip text="Roam worked this out from the car's record. It decides which maintenance jobs fleets with this car are offered. Check it, then confirm it or change it." />
          </span>
          <Btn icon="tune" disabled={busy} onClick={startEdit} data-testid="pt-change">
            Change
          </Btn>
          {car.powertrain && car.fuel ? (
            <Btn kind="primary" icon="check_circle" busy={busy} onClick={() => void save(car.powertrain!, car.fuel!)} data-testid="pt-confirm">
              Confirm
            </Btn>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/* ---------- local pieces ---------- */

type Option = { code: string; name: string; hint?: string; icon: string };

function BigChip({ icon, tone, children, testId }: { icon: string; tone: "violet" | "teal"; children: ReactNode; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex min-h-[44px] items-center gap-2 self-start rounded-full px-4 text-[15px] font-bold ${
        tone === "violet" ? "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"
      }`}
    >
      <PIcon name={icon} fill className="text-[20px]" />
      {children}
    </span>
  );
}

/** Choice rows (icon, name, soft hint, tick) — the glass list on desktop and the sheet list on phone. */
function OptionList({ options, value, current, onPick, label }: { options: Option[]; value: string; current: string | null; onPick: (code: string) => void; label: string }) {
  return (
    <div role="listbox" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => {
        const sel = o.code === value;
        return (
          <button
            key={o.code}
            type="button"
            role="option"
            aria-selected={sel}
            data-testid={`pt-option-${o.code}`}
            onClick={() => onPick(o.code)}
            className={`flex min-h-[56px] items-center gap-3 rounded-[16px] border-[1.5px] px-3 py-2 text-left transition ${
              sel ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] hover:bg-[var(--pdb-raised)]"
            }`}
          >
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${
                sel ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "bg-[var(--pdb-raised)] text-[var(--pdb-accent)]"
              }`}
            >
              <PIcon name={o.icon} className="text-[20px]" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-2">
                <span className={`text-[15px] font-bold ${sel ? "text-[var(--pdb-accent)]" : "text-[var(--pdb-text)]"}`}>{o.name}</span>
                {o.code === current ? <Chip tone="plain">Current</Chip> : null}
              </span>
              {o.hint ? <span className="text-[13px] text-[var(--pdb-muted)]">{o.hint}</span> : null}
            </span>
            {sel ? <PIcon name="check_circle" className="text-[22px] text-[var(--pdb-accent)]" /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Desktop choice field: a trigger that opens an inline glass list; Escape or a click outside closes it. */
function PickField({
  label,
  value,
  current,
  options,
  onChange,
  disabled,
  testId,
}: {
  label: string;
  value: string;
  current: string | null;
  options: Option[];
  onChange: (code: string) => void;
  disabled?: boolean;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const chosen = options.find((o) => o.code === value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex flex-col gap-2" data-testid={testId}>
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-[48px] items-center justify-between gap-2 rounded-[16px] border-[1.5px] bg-[var(--pdb-solid)] px-4 text-left transition disabled:text-[var(--pdb-disabled)] ${
          open ? "border-[var(--pdb-primary)]" : "border-[var(--pdb-control)]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {chosen ? (
            <>
              <PIcon name={chosen.icon} className="text-[20px] text-[var(--pdb-accent)]" />
              <span className="truncate text-[15px] font-semibold text-[var(--pdb-text)]">{chosen.name}</span>
            </>
          ) : (
            <span className="text-[15px] text-[var(--pdb-faint)]">Choose…</span>
          )}
        </span>
        <PIcon name="expand_more" className={`text-[20px] text-[var(--pdb-muted)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div className="pdb-glass rounded-[20px] p-2 shadow-[var(--pdb-shadow)]">
          <OptionList
            options={options}
            value={value}
            current={current}
            label={label}
            onPick={(c) => {
              onChange(c);
              setOpen(false);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
