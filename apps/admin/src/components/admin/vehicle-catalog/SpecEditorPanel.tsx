/**
 * Add / edit a spec. Stitch: vehicles desktop 22 (add_or_edit_a_spec_side_sheet), phone 24 (add_a_spec).
 * Kit Sheet: right side sheet on desktop, full-height sheet on phone. Starts empty; "Edit" on a spec row opens on that
 * spec. The current car is always saved (ticked and locked); other versions and sister cars can be ticked too.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { versionDifferenceLabel, versionYearsLabel } from "@roam/vehicle-catalog-core";
import { fetchSpecKeys } from "../parts-database/partsDatabaseApi";
import { fetchCatalogMakers, saveCatalogSpecsBulk } from "./vehiclesCatalogApi";
import type { VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import { saveToCarsLabel } from "./vehicles-stitch/vehiclesStitchShared";
import { Btn, CloseX, FIELD, PIcon, Pill, RowBtn, SearchBox, Sheet } from "../parts-database/kit/pdbKit";
import { ErrorLine, MakerTile } from "./vehicles-stitch/vehKit";

type SisterRow = {
  id: string;
  make: string;
  model: string;
  production_start_year?: number;
  production_end_year?: number | null;
};

/** The three wiper sizes are edited together and each saved to its own spec. */
const WIPER_KEYS = ["wiper_driver_mm", "wiper_passenger_mm", "wiper_rear_mm"] as const;
type WiperKey = (typeof WIPER_KEYS)[number];
const WIPER_LABEL: Record<WiperKey, string> = { wiper_driver_mm: "Driver (mm)", wiper_passenger_mm: "Passenger (mm)", wiper_rear_mm: "Rear (mm)" };
const isWiper = (key: string): key is WiperKey => (WIPER_KEYS as readonly string[]).includes(key);

/** Spec rows the car page shows that are not in the spec list (brakes come from the car's own columns). */
const EXTRA_LABELS: Record<string, string> = { front_brake_type: "Front brakes", rear_brake_type: "Rear brakes" };

type SourceKind = "manual" | "catalogue" | "other";
const SOURCE_LABEL: Record<SourceKind, string> = { manual: "Owner's manual", catalogue: "Maker's catalogue", other: "Other" };

function yearsOverlap(a: VehicleCatalogRecord, b: SisterRow): boolean {
  const aEnd = a.production_end_year ?? 9999;
  const bEnd = b.production_end_year ?? 9999;
  return a.production_start_year <= bEnd && (b.production_start_year ?? 0) <= aEnd;
}

function CarTick({
  checked,
  locked,
  onToggle,
  make,
  logoPath,
  children,
  testId,
}: {
  checked: boolean;
  locked?: boolean;
  onToggle?: () => void;
  make: string;
  logoPath?: string | null;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <label
      data-testid={testId}
      className={`flex min-h-[56px] items-center gap-3 px-4 py-2 ${locked ? "bg-[var(--pdb-tint)]" : "cursor-pointer hover:bg-[var(--pdb-raised)]"}`}
    >
      <input
        type="checkbox"
        className="h-5 w-5 shrink-0 accent-[#6d4aff]"
        checked={checked}
        disabled={locked}
        onChange={() => onToggle?.()}
      />
      <MakerTile make={make} logoPath={logoPath} size={32} />
      <span className="min-w-0 flex-1 text-[15px] text-[var(--pdb-text)]">{children}</span>
      {locked ? (
        <span title="This car is always saved" className="text-[var(--pdb-muted)]">
          <PIcon name="lock" className="text-[20px]" />
        </span>
      ) : null}
    </label>
  );
}

export function SpecEditorPanel({
  car,
  initialSpecKey,
  otherVersions,
  sisters,
  onClose,
  onSaved,
}: {
  car: VehicleCatalogRecord;
  /** Opens on this spec ("Edit a spec"); without it the sheet is "Add a spec" and nothing is picked. */
  initialSpecKey?: string;
  otherVersions: VehicleCatalogRecord[];
  sisters: SisterRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const keys = useQuery({ queryKey: ["spec-keys"], queryFn: fetchSpecKeys });
  const makers = useQuery({ queryKey: ["catalog-makers"], queryFn: fetchCatalogMakers });
  const editing = Boolean(initialSpecKey);
  // Every wiper size row opens the three-size editor.
  const [specKey, setSpecKey] = useState(initialSpecKey ?? "");
  const [specQ, setSpecQ] = useState("");
  const [value, setValue] = useState("");
  const [wipers, setWipers] = useState<Record<WiperKey, string>>({ wiper_driver_mm: "", wiper_passenger_mm: "", wiper_rear_mm: "" });
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [sourceKind, setSourceKind] = useState<SourceKind>("manual");
  const [picked, setPicked] = useState<Set<string>>(() => {
    const initial = new Set<string>([car.id]);
    for (const s of sisters) {
      if (yearsOverlap(car, s)) initial.add(s.id);
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const logoByMake = new Map((makers.data?.items ?? []).map((m) => [m.make.toLowerCase(), m.logo_storage_path]));
  const keyList = keys.data?.items ?? [];
  const labelOf = (key: string) =>
    isWiper(key) ? "Wiper sizes" : keyList.find((k) => k.key === key)?.label ?? EXTRA_LABELS[key] ?? key.replace(/_/g, " ");
  const selectedKey = keyList.find((k) => k.key === specKey);

  const filteredKeys = useMemo(() => {
    const q = specQ.trim().toLowerCase();
    if (!q) return keyList;
    return keyList.filter((k) => k.label.toLowerCase().includes(q) || k.key.toLowerCase().includes(q));
  }, [keyList, specQ]);

  const wiperMode = isWiper(specKey);

  function toggle(id: string) {
    if (id === car.id) return;
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function close() {
    if (!saving) onClose();
  }

  async function save() {
    const link = evidenceUrl.trim();
    const entries: Array<{ specKey: string; value: string }> = wiperMode
      ? WIPER_KEYS.map((k) => ({ specKey: k, value: wipers[k].trim() })).filter((e) => e.value)
      : [{ specKey, value: value.trim() }].filter((e) => e.value);
    if (!specKey) return setProblem("Pick a spec.");
    if (!entries.length) return setProblem(wiperMode ? "Enter at least one wiper size." : "Enter the value.");
    if (!link) return setProblem("Add the page link where you found it.");
    if (!/^https?:\/\/\S+$/i.test(link)) return setProblem("The page link must start with http:// or https://");
    setProblem(null);
    setSaving(true);
    const vehicleIds = [...picked];
    let savedEntries = 0;
    try {
      for (const e of entries) {
        await saveCatalogSpecsBulk({ specKey: e.specKey, value: e.value, evidenceUrl: link, vehicleIds });
        savedEntries += 1;
      }
      toast.success(`${labelOf(specKey)} saved to ${vehicleIds.length} car${vehicleIds.length === 1 ? "" : "s"}`);
      onSaved();
      onClose();
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "Couldn't save.";
      // Wipers save one size at a time: say which sizes are already in.
      const done = savedEntries ? ` ${entries.slice(0, savedEntries).map((x) => WIPER_LABEL[x.specKey as WiperKey] ?? labelOf(x.specKey)).join(", ")} saved; the rest was not.` : " Nothing was changed.";
      setProblem(`${msg.replace(/\.$/, "")}.${done}`);
      toast.error("Couldn't save the spec.");
      if (savedEntries) onSaved();
    } finally {
      setSaving(false);
    }
  }

  const carLine = `${car.make} ${car.model} ${versionYearsLabel(car.production_start_year, car.production_end_year)} · ${versionDifferenceLabel(car).split(" · ")[0]}`;

  return (
    <Sheet
      label={editing ? "Edit a spec" : "Add a spec"}
      onClose={close}
      testId="spec-sheet"
      footer={
        <>
          <Btn onClick={close} disabled={saving} className="md:ml-auto" data-testid="spec-sheet-cancel">
            Cancel
          </Btn>
          <Btn kind="primary" busy={saving} onClick={() => void save()} data-testid="spec-sheet-save">
            {saveToCarsLabel(picked.size)}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="pdb-head text-[26px] font-bold leading-tight">{editing ? "Edit a spec" : "Add a spec"}</h2>
            <p className="text-[15px] text-[var(--pdb-muted)]">{carLine}</p>
          </div>
          <CloseX onClick={close} disabled={saving} />
        </div>

        <section className="flex flex-col gap-3">
          <p className="text-[14px] font-semibold text-[var(--pdb-text)]">Which spec?</p>
          {editing && specKey ? (
            <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-[16px] border-[1.5px] border-[var(--pdb-primary)] bg-[var(--pdb-tint)] px-4" data-testid="spec-sheet-picked">
              <span className="text-[16px] font-semibold text-[var(--pdb-accent)]">{labelOf(specKey)}</span>
              <RowBtn onClick={() => setSpecKey("") /* back to the list */}>Change</RowBtn>
            </div>
          ) : null}
          {!editing || !specKey ? (
            <>
              <SearchBox value={specQ} onChange={setSpecQ} placeholder="Search specs" label="Search specs" testId="spec-sheet-search" />
              {keys.isLoading ? (
                <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="pdb-skel h-[56px] rounded-[16px]" />
                  ))}
                </div>
              ) : keys.isError ? (
                <div className="flex flex-col gap-2">
                  <ErrorLine>Couldn&apos;t load the spec list.</ErrorLine>
                  <Btn icon="refresh" onClick={() => void keys.refetch()}>Try again</Btn>
                </div>
              ) : filteredKeys.length === 0 ? (
                <p className="text-[14px] text-[var(--pdb-muted)]">No spec matches “{specQ.trim()}”.</p>
              ) : (
                <ul className="flex max-h-[320px] flex-col gap-2 overflow-y-auto" data-testid="spec-sheet-list">
                  {filteredKeys.map((k) => {
                    const on = specKey === k.key || (wiperMode && isWiper(k.key));
                    return (
                      <li key={k.key}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            setSpecKey(k.key);
                            setProblem(null);
                          }}
                          className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[16px] border-[1.5px] px-4 text-left text-[16px] transition ${
                            on
                              ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] font-semibold text-[var(--pdb-accent)]"
                              : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
                          }`}
                        >
                          {k.label}
                          {on ? <PIcon name="check_circle" className="text-[22px]" /> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : null}
        </section>

        {specKey ? (
          wiperMode ? (
            <section className="flex flex-col gap-3">
              <p className="text-[14px] font-semibold text-[var(--pdb-text)]">Wiper sizes</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {WIPER_KEYS.map((k) => (
                  <label key={k} className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{WIPER_LABEL[k]}</span>
                    <input
                      className={`${FIELD} pdb-num`}
                      inputMode="numeric"
                      value={wipers[k]}
                      data-testid={`spec-sheet-${k}`}
                      onChange={(e) => setWipers((prev) => ({ ...prev, [k]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            </section>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-[14px] font-semibold text-[var(--pdb-text)]">Value</span>
              <input
                className={`${FIELD} pdb-num`}
                value={value}
                data-testid="spec-sheet-value"
                placeholder={selectedKey?.unit ? `In ${selectedKey.unit}` : undefined}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
          )
        ) : null}

        <section className="flex flex-col gap-3">
          <p className="text-[14px] font-semibold text-[var(--pdb-text)]">Where did you find it?</p>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(SOURCE_LABEL) as SourceKind[]).map((k) => (
              <Pill key={k} on={sourceKind === k} onClick={() => setSourceKind(k)} testId={`spec-sheet-source-${k}`}>
                {SOURCE_LABEL[k]}
              </Pill>
            ))}
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Page link</span>
            <input
              className={FIELD}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={evidenceUrl}
              data-testid="spec-sheet-link"
              onChange={(e) => setEvidenceUrl(e.target.value)}
            />
          </label>
        </section>

        <section className="flex flex-col gap-3">
          <p className="text-[14px] font-semibold text-[var(--pdb-text)]">Also save to</p>
          <div className="flex flex-col divide-y divide-[var(--pdb-border)] overflow-hidden rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)]">
            <CarTick checked locked make={car.make} logoPath={logoByMake.get(car.make.toLowerCase())} testId="spec-sheet-this-car">
              This car · {versionYearsLabel(car.production_start_year, car.production_end_year)} · {versionDifferenceLabel(car)}
            </CarTick>
            {otherVersions.map((v) => (
              <CarTick key={v.id} checked={picked.has(v.id)} onToggle={() => toggle(v.id)} make={v.make} logoPath={logoByMake.get(v.make.toLowerCase())} testId="spec-sheet-version">
                {v.model} {versionYearsLabel(v.production_start_year, v.production_end_year)} · {versionDifferenceLabel(v)}
              </CarTick>
            ))}
          </div>
          {sisters.length ? (
            <>
              <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Sister cars</p>
              <div className="flex flex-col divide-y divide-[var(--pdb-border)] overflow-hidden rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)]">
                {sisters.map((s) => (
                  <CarTick key={s.id} checked={picked.has(s.id)} onToggle={() => toggle(s.id)} make={s.make} logoPath={logoByMake.get(s.make.toLowerCase())} testId="spec-sheet-sister">
                    {s.make} {s.model}
                    {s.production_start_year ? ` ${versionYearsLabel(s.production_start_year, s.production_end_year ?? null)}` : ""}
                  </CarTick>
                ))}
              </div>
            </>
          ) : null}
        </section>

        {problem ? <ErrorLine>{problem}</ErrorLine> : null}
      </div>
    </Sheet>
  );
}
