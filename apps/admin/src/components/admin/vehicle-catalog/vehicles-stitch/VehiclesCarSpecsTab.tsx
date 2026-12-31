/**
 * Car page → Specs. Stitch: vehicles desktop 16 (car_page_specs), phone 17.
 * Desktop: one glass list grouped by area, columns Spec / Value / Trust / Source / buttons. Phone: cards per group.
 * Every spec shows its value, trust (Confirmed / Needs checking / Not on file), one source line, "Research it" and
 * "Edit" (opens that spec). Brakes rows read the front_brake_type / rear_brake_type spec keys (RE-05).
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { useAuth } from "../../../auth/AuthContext";
import { researchApi, type CarCoverage, type CoverageSpec } from "../../../../services/researchEngineService";
import { specSourceLine } from "../../research-engine/researchModel";
import { OUTSIDE_RANGE_NOTE, getVehicleMakerSpecs, makerOptionText, type VehicleMakerSpecs } from "../../maintenance-master/manuals/manualsApi";
import { Btn, Card, Chip, CouldNotLoad, InfoTip, PIcon, RowBtn } from "../../parts-database/kit/pdbKit";
import { PhoneBottom } from "./vehKit";
import { VEHICLE_SPEC_GROUP_DEFS, type SpecGroupId } from "./vehiclesSpecGroups";
import { manualFigure, useManualVerification } from "./manualVerification";
import { keyPartsFor } from "./keyPartsRows";

type SpecKey = { key: string; label: string; unit?: string | null };
type SpecRow = { specKey?: string; label?: string; value?: string | null; reach?: string | null; unit?: string | null };

type Props = {
  car: VehicleCatalogRecord;
  specKeys: SpecKey[];
  specs: SpecRow[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onAddSpec: () => void;
  /** Opens the spec sheet on this spec ("Edit a spec"). */
  onEditSpec: (specKey: string) => void;
};

/** The table's key for a row: the brakes rows are the front_brake_type / rear_brake_type spec keys. */
export function specRowKey(groupKey: string): string {
  if (groupKey === "front_brakes") return "front_brake_type";
  if (groupKey === "rear_brakes") return "rear_brake_type";
  return groupKey;
}

/** "battery_type" → "Battery type" when a spec has no label on file. */
function plainKey(key: string): string {
  const t = key.replace(/_/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export type SpecTableRow = {
  key: string;
  label: string;
  icon: string;
  group: SpecGroupId;
  value: string | null;
  trust: "confirmed" | "needs_checking" | null;
  source: string;
  researching: boolean;
};

export function buildSpecTableRows(
  car: Pick<VehicleCatalogRecord, "front_brake_type" | "rear_brake_type">,
  specKeys: SpecKey[],
  specs: SpecRow[],
  allSpecs: CoverageSpec[],
): SpecTableRow[] {
  const trusted = new Map(allSpecs.map((s) => [s.specKey, s]));
  const plain = new Map(specs.filter((s) => s.specKey).map((s) => [String(s.specKey), s]));
  const label = (key: string) =>
    key === "front_brake_type" ? "Front brakes" : key === "rear_brake_type" ? "Rear brakes" : specKeys.find((k) => k.key === key)?.label ?? trusted.get(key)?.label ?? plainKey(key);
  const rows: SpecTableRow[] = [];
  for (const g of VEHICLE_SPEC_GROUP_DEFS) {
    for (const gk of g.keys) {
      const key = specRowKey(gk);
      const t = trusted.get(key);
      const p = plain.get(key);
      let value: string | null = null;
      if (t?.value) value = [t.value, t.unit].filter(Boolean).join(" ");
      else if (p?.value) value = [p.value, p.unit].filter(Boolean).join(" ");
      else if (key === "front_brake_type" && car.front_brake_type) value = car.front_brake_type;
      else if (key === "rear_brake_type" && car.rear_brake_type) value = car.rear_brake_type;
      // A value with no trust row came from the old import: it always needs checking.
      const trust = value ? (t?.trust ?? "needs_checking") : null;
      const source = value ? (t ? specSourceLine(t) : "From the old import") : "Not on file";
      rows.push({
        key,
        label: label(key),
        icon: g.icon,
        group: g.id,
        value,
        trust,
        source,
        researching: Boolean(t?.jobState && ["queued", "researching", "checking", "browser_check", "browser_check_queued"].includes(t.jobState)),
      });
    }
  }
  return rows;
}

function TrustChip({ trust }: { trust: SpecTableRow["trust"] }) {
  if (trust === "confirmed") return <Chip tone="ok" icon="check">Confirmed</Chip>;
  if (trust === "needs_checking") return <Chip tone="warn">Needs checking</Chip>;
  return <Chip tone="plain">Not on file</Chip>;
}

export function VehiclesCarSpecsTab({ car, specKeys, specs, loading, error, onRetry, onAddSpec, onEditSpec }: Props) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const [cov, setCov] = useState<CarCoverage | null>(null);
  const [covDone, setCovDone] = useState(false);
  const [busy, setBusy] = useState(false);
  // C4c-7: the car's option figures, shown under the base figure of the same key (the same cheap call the overview
  // tab makes). No options: nothing changes.
  const [makerSpecs, setMakerSpecs] = useState<VehicleMakerSpecs | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setCovDone(true);
      return;
    }
    try {
      setCov(await researchApi.coverage(token, car.id));
    } catch {
      setCov(null);
    } finally {
      setCovDone(true);
    }
  }, [token, car.id]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!token || !car.id) return;
    let live = true;
    void getVehicleMakerSpecs(token, car.id)
      .then((d) => live && setMakerSpecs(d))
      .catch(() => live && setMakerSpecs(null));
    return () => {
      live = false;
    };
  }, [token, car.id]);

  const rows = useMemo(() => buildSpecTableRows(car, specKeys, specs, cov?.allSpecs ?? []), [car, specKeys, specs, cov]);
  const optionsOf = useMemo(() => {
    const byKey = new Map<string, VehicleMakerSpecs["options"]>();
    for (const option of makerSpecs?.options ?? []) {
      const at = byKey.get(option.key);
      if (at) at.push(option);
      else byKey.set(option.key, [option]);
    }
    return byKey;
  }, [makerSpecs]);
  // Step 4e: the keys whose maker figure sits outside Roam's own normal range (information only, never a doubt about
  // the book). One map, built from the same small call the option figures come from.
  const outsideRangeOf = useMemo(() => {
    const set = new Set<string>();
    for (const spec of makerSpecs?.specs ?? []) if (spec.outside_range) set.add(spec.key);
    return set;
  }, [makerSpecs]);
  // C4c-7 (Claude R4d-02): option figures for keys the table has no row for (coolant, washer, differential…). They are
  // listed under the table, grouped by key, so no stored option figure is invisible on the car page.
  const otherOptions = useMemo(() => {
    const shown = new Set(rows.map((r) => r.key));
    return [...optionsOf.entries()].filter(([key]) => !shown.has(key));
  }, [rows, optionsOf]);
  // Which figures a maker's manual stands behind; the rest is placeholder data (Dominion only).
  const verification = useManualVerification(token, [car.id]).get(car.id);
  const fromManual = rows.filter((r) => r.value && manualFigure(verification, r.key)).length;
  const confirmed = rows.filter((r) => r.trust === "confirmed").length;

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  const research = (r: SpecTableRow) =>
    void run(() => researchApi.fillItem(token, { vehicleCatalogId: car.id, specKey: r.key }), `${r.label} is in the queue`);

  const fillCar = () => void run(() => researchApi.fillCar(token, car.id), "This car's missing parts and specs are in the queue");

  if (error) return <CouldNotLoad onRetry={onRetry} />;
  const waiting = loading || !covDone;

  function valueCell(r: SpecTableRow, big?: boolean) {
    return (
      <div className="flex flex-col items-start gap-0.5">
        {r.value ? (
          <span className={`pdb-num ${big ? "text-[22px] font-bold" : "text-[15px] font-semibold"} text-[var(--pdb-text)]`}>{r.value}</span>
        ) : (
          <span className={`${big ? "text-[17px]" : "text-[15px]"} text-[var(--pdb-faint)]`}>Not on file</span>
        )}
        {/* Step 4e: the maker prints a figure Roam's own range did not expect. Information only. */}
        {outsideRangeOf.has(r.key) ? (
          <span className="text-[12px] font-semibold text-[var(--pdb-warn)]" data-testid="spec-outside-range">
            {OUTSIDE_RANGE_NOTE}
          </span>
        ) : null}
        {(optionsOf.get(r.key) ?? []).map((option) => (
          <span key={`${option.key}-${option.condition}-${option.printed_label ?? ""}`} className="flex flex-col items-start gap-0.5">
            <span className="text-[12px] text-[var(--pdb-muted)]" data-testid="spec-option">
              {makerOptionText(option)}
            </span>
            {option.outside_range ? (
              <span className="text-[12px] font-semibold text-[var(--pdb-warn)]" data-testid="spec-option-outside-range">
                {OUTSIDE_RANGE_NOTE}
              </span>
            ) : null}
          </span>
        ))}
      </div>
    );
  }

  function sourceCell(r: SpecTableRow) {
    const m = r.value && verification ? manualFigure(verification, r.key) : null;
    return (
      <div className="flex flex-col gap-1">
        <span className={`text-[13px] ${r.value ? "text-[var(--pdb-muted)]" : "text-[var(--pdb-faint)]"}`} data-testid="spec-source">
          {r.value ? r.source : "Nothing yet"}
        </span>
        {r.value && verification ? (
          m ? (
            <span className="flex items-center gap-1 text-[12px] font-semibold text-[var(--pdb-ok)]" data-testid="spec-from-manual">
              <PIcon name="verified" className="text-[14px]" />
              From {m.title}
              {m.printed_page != null ? `, page ${m.printed_page}` : ""}
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[12px] font-semibold text-[var(--pdb-warn)]" data-testid="spec-placeholder">
              <PIcon name="help" className="text-[14px]" />
              Placeholder: not from a manual yet
            </span>
          )
        ) : null}
      </div>
    );
  }

  function rowButtons(r: SpecTableRow) {
    const researchBtn = r.value ? (
      <RowBtn disabled={busy || r.researching} data-testid="research-this-spec" onClick={() => research(r)}>
        {r.researching ? "Researching" : "Research"}
      </RowBtn>
    ) : (
      <Btn kind="primary" className="!px-4 !text-[13px]" disabled={busy || r.researching} data-testid="research-this-spec" onClick={() => research(r)}>
        {r.researching ? "Researching" : "Research it"}
      </Btn>
    );
    return (
      <div className="flex items-center justify-end gap-2">
        {researchBtn}
        <RowBtn data-testid="spec-edit" aria-label={`Edit ${r.label}`} onClick={() => onEditSpec(r.key)}>
          Edit
        </RowBtn>
      </div>
    );
  }

  const groups = VEHICLE_SPEC_GROUP_DEFS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.id) })).filter((g) => g.rows.length);

  return (
    <div className="flex flex-col gap-6" data-testid="car-specs-trust">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0" data-testid="specs-header-chips">
          {waiting ? (
            <>
              <span className="pdb-skel h-[28px] w-40 shrink-0 rounded-full" />
              <span className="pdb-skel h-[28px] w-36 shrink-0 rounded-full" />
            </>
          ) : (
            <>
              {cov ? (
                <Chip tone="plain">
                  {cov.chassisCode ? cov.partsReady : 0} of {cov.parts.length || keyPartsFor(car).length} key parts ready
                </Chip>
              ) : null}
              <Chip tone="violet">
                {confirmed} of {rows.length} specs confirmed
              </Chip>
              {verification ? (
                <Chip tone="ok" testId="specs-from-manual">
                  {fromManual} from a maker&apos;s manual
                </Chip>
              ) : null}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Btn icon="add" onClick={onAddSpec} data-testid="specs-add-spec" className="flex-1 md:flex-none">
            Add spec
          </Btn>
          <span className="hidden md:contents">
            <Btn kind="primary" icon="bolt" disabled={busy} data-testid="specs-fill-this-car" onClick={fillCar}>
              Fill this car
            </Btn>
          </span>
        </div>
        <PhoneBottom>
          <Btn kind="primary" icon="bolt" disabled={busy} data-testid="specs-fill-this-car-phone" onClick={fillCar} className="w-full">
            Fill this car
          </Btn>
        </PhoneBottom>
      </div>

      {waiting ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading" data-testid="specs-loading">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="pdb-skel h-[64px] rounded-[16px]" />
          ))}
        </div>
      ) : (
        <>
          {/* Desktop: grouped glass list. */}
          <Card className="hidden md:block" testId="specs-list">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--pdb-border)] text-[13px] font-semibold text-[var(--pdb-muted)]">
                  <th className="w-[22%] py-3 pr-4" scope="col">Spec</th>
                  <th className="w-[22%] py-3 pr-4" scope="col">Value</th>
                  <th className="w-[14%] py-3 pr-4" scope="col">Trust</th>
                  <th className="py-3 pr-4" scope="col">Source</th>
                  <th className="py-3" scope="col"><span className="sr-only">Buttons</span></th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <Fragment key={g.id}>
                    <tr>
                      <th colSpan={5} scope="colgroup" className="pt-6 pb-2 text-left">
                        <span className="pdb-head flex items-center gap-2.5 text-[17px] font-bold">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.dot }} />
                          {g.title}
                        </span>
                      </th>
                    </tr>
                    {g.rows.map((r) => (
                      <tr key={r.key} data-testid="spec-row" className="border-t border-[var(--pdb-border)]">
                        <td className="py-3 pr-4 align-top text-[15px] font-medium text-[var(--pdb-text)]">{r.label}</td>
                        <td className="py-3 pr-4 align-top">{valueCell(r)}</td>
                        <td className="py-3 pr-4 align-top"><TrustChip trust={r.trust} /></td>
                        <td className="py-3 pr-4 align-top">{sourceCell(r)}</td>
                        <td className="py-3 align-top">{rowButtons(r)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </Card>

          {/* Phone: cards per group. */}
          <div className="flex flex-col gap-6 md:hidden" data-testid="specs-cards">
            {groups.map((g) => (
              <section key={g.id} className="flex flex-col gap-3">
                <h3 className="pdb-head flex items-center gap-2.5 text-[17px] font-bold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.dot }} />
                  {g.title}
                </h3>
                {g.rows.map((r) => (
                  <Card key={r.key} className="flex flex-col gap-3" testId="spec-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-[13px] font-semibold text-[var(--pdb-text)]">{r.label}</span>
                        {valueCell(r, true)}
                      </div>
                      <TrustChip trust={r.trust} />
                    </div>
                    <div className="flex items-end justify-between gap-3">
                      {sourceCell(r)}
                      {rowButtons(r)}
                    </div>
                  </Card>
                ))}
              </section>
            ))}
          </div>
        </>
      )}

      {otherOptions.length ? (
        <Card className="flex flex-col gap-3" testId="spec-other-options">
          <div className="flex items-center gap-2">
            <h3 className="pdb-head text-[19px] font-bold">Option figures</h3>
            <InfoTip label="About option figures" text="Figures the maker's manual prints for one option of this car (a rear heater, cold climate, a gearbox)." />
          </div>
          <dl className="flex flex-col divide-y divide-[var(--pdb-border)]">
            {otherOptions.map(([key, options]) => (
              <div key={key} className="flex flex-col gap-1 py-3" data-testid="spec-other-option-key">
                <dt className="text-[14px] font-semibold text-[var(--pdb-text)]">{options[0]?.label || plainKey(key)}</dt>
                {options.map((option) => (
                  <dd key={`${option.key}-${option.condition}-${option.printed_label ?? ""}`} className="pdb-num text-[14px] text-[var(--pdb-text)]" data-testid="spec-option">
                    {makerOptionText(option)}
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        </Card>
      ) : null}
    </div>
  );
}
