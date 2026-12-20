/**
 * "Powertrain to check" (Stitch desktop 13, phone 14): versions Roam couldn't work out. Glass rows on desktop,
 * cards on phone; status chip, what the car's record says, Powertrain + Fuel choices, Confirm; a confirmed row
 * shows its result, then leaves the list. Content: docs/powertrain-job-fit-audit.md section 4.
 */
import { useCallback, useEffect, useState } from "react";
import { versionYearsLabel } from "@roam/vehicle-catalog-core";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { confirmPowertrain, listPowertrainCheck, type PowertrainCheckItem } from "../../../../services/vehicleCatalogService";
import { FUELS, FUEL_LABEL, POWERTRAINS, POWERTRAIN_LABEL, disagreementText, fuelName, powertrainName } from "../../powertrain/powertrainModel";
import { Btn, Chip, CouldNotLoad, Empty, FIELD, IconBtn, InfoTip, PIcon } from "../../parts-database/kit/pdbKit";
import { ErrorLine, MakerDot, VehiclesFrame } from "./vehKit";

type Props = {
  token: string;
  onBack: () => void;
  onConfirmed: (patch: Partial<VehicleCatalogRecord> & { id: string }) => void;
};

type RowState = { pt: string; fu: string; busy: boolean; failed: boolean; done: boolean };

const INFO = "Versions Roam couldn't work out from the car's record. Pick what powers each one: it decides which maintenance jobs fleets with that car are offered.";

export function PowertrainCheckScreen({ token, onBack, onConfirmed }: Props) {
  const [items, setItems] = useState<PowertrainCheckItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [rows, setRows] = useState<Record<string, RowState>>({});

  const load = useCallback(async () => {
    setLoadFailed(false);
    setItems(null);
    try {
      const { items: list } = await listPowertrainCheck(token);
      setItems(list);
      setRows(Object.fromEntries(list.map((r) => [r.id, { pt: r.powertrain ?? "", fu: r.fuel ?? "", busy: false, failed: false, done: false }])));
    } catch {
      setLoadFailed(true);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchRow = (id: string, p: Partial<RowState>) => setRows((prev) => ({ ...prev, [id]: { ...prev[id], ...p } }));

  const confirm = async (r: PowertrainCheckItem) => {
    const st = rows[r.id];
    if (!st?.pt || !st.fu) return;
    patchRow(r.id, { busy: true, failed: false });
    try {
      const item = await confirmPowertrain(token, r.id, st.pt, st.fu);
      onConfirmed(item);
      patchRow(r.id, { busy: false, done: true });
      // The confirmed row shows its result, then leaves the list.
      window.setTimeout(() => setItems((prev) => (prev ? prev.filter((x) => x.id !== r.id) : prev)), 1600);
    } catch {
      patchRow(r.id, { busy: false, failed: true });
    }
  };

  const left = (items ?? []).filter((r) => !rows[r.id]?.done).length;
  const leftChip =
    items && left > 0 ? (
      <span data-testid="pt-left" className="inline-flex min-h-[32px] items-center rounded-full bg-[var(--pdb-warn-bg)] px-3 text-[13px] font-bold text-[var(--pdb-warn)]">
        {left} left
      </span>
    ) : null;
  const refresh = <IconBtn icon="refresh" label="Reload the list" onClick={() => void load()} />;

  return (
    <VehiclesFrame
      testId="powertrain-check"
      crumbs={[{ label: "Vehicles", onClick: onBack }, { label: "Powertrain to check" }]}
      title="Powertrain to check"
      info={INFO}
      actions={
        <>
          {leftChip}
          {refresh}
        </>
      }
    >
      {/* Phone: chip, (i) and reload under the title. */}
      <div className="flex items-center justify-between gap-3 md:hidden">
        <div className="flex items-center gap-2">
          {leftChip}
          <InfoTip text={INFO} />
        </div>
        {refresh}
      </div>

      {loadFailed ? <CouldNotLoad onRetry={() => void load()} /> : null}

      {!items && !loadFailed ? (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading" data-testid="pt-loading">
          {[0, 1, 2].map((i) => (
            <div key={i} className="pdb-skel h-[200px] rounded-[24px] md:h-[180px]" />
          ))}
        </div>
      ) : null}

      {items && items.length === 0 ? (
        <div data-testid="pt-empty">
          <Empty title="Every version is confirmed" action={<Btn icon="directions_car" onClick={onBack}>Back to Vehicles</Btn>}>
            New versions Roam can&apos;t work out will show here.
          </Empty>
        </div>
      ) : null}

      {items && items.length > 0 ? (
        <ul className="flex flex-col gap-4" data-testid="pt-list">
          {items.map((r) => (
            <CheckRow
              key={r.id}
              r={r}
              st={rows[r.id] ?? { pt: "", fu: "", busy: false, failed: false, done: false }}
              onPt={(v) => patchRow(r.id, { pt: v, failed: false })}
              onFu={(v) => patchRow(r.id, { fu: v, failed: false })}
              onConfirm={() => void confirm(r)}
            />
          ))}
        </ul>
      ) : null}
    </VehiclesFrame>
  );
}

function CheckRow({
  r,
  st,
  onPt,
  onFu,
  onConfirm,
}: {
  r: PowertrainCheckItem;
  st: RowState;
  onPt: (v: string) => void;
  onFu: (v: string) => void;
  onConfirm: () => void;
}) {
  const name = `${r.make} ${r.model} ${versionYearsLabel(r.production_start_year ?? 0, r.production_end_year ?? null)}`;

  /* Confirmed: mint tint, tick, then it leaves the list. */
  if (st.done) {
    return (
      <li
        data-testid="powertrain-check-row"
        data-done="true"
        className="flex flex-col gap-1 rounded-[24px] border border-[var(--pdb-ok)] bg-[var(--pdb-ok-bg)] px-5 py-4 transition-opacity duration-700 md:flex-row md:items-center md:gap-4"
      >
        <span className="flex items-center gap-3">
          <PIcon name="check_circle" className="text-[26px] text-[var(--pdb-ok)]" />
          <span className="pdb-head text-[16px] font-bold text-[var(--pdb-text)]">{name}</span>
        </span>
        <span className="pdb-head text-[16px] font-bold text-[var(--pdb-text)]">
          Confirmed: {powertrainName(st.pt)} · {fuelName(st.fu)}
        </span>
        <span className="text-[13px] text-[var(--pdb-muted)] md:ml-auto">Leaving the list…</span>
      </li>
    );
  }

  const disagree = disagreementText(r.fuel_type, r.fuel_category);
  const ready = Boolean(st.pt && st.fu);
  const noData = !r.fuel_type && !r.engine_type && !r.fuel_category;
  const said = [
    r.fuel_type ? `Fuel: ${r.fuel_type}` : null,
    r.engine_type ? `Engine: ${r.engine_type}` : null,
    r.fuel_category ? `Category: ${r.fuel_category}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const disagreeLine = disagree ? disagree.replace(/^The data disagrees:\s*/, "") : null;

  return (
    <li data-testid="powertrain-check-row" className="pdb-glass flex flex-col gap-4 rounded-[24px] p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 md:justify-start md:gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <MakerDot make={r.make} size={12} />
          <span className="pdb-head text-[17px] font-bold leading-snug text-[var(--pdb-text)] md:text-[20px]">{name}</span>
        </span>
        {ready ? (
          <Chip tone="violet" testId="pt-row-status">Ready to confirm</Chip>
        ) : disagree ? (
          <span data-testid="pt-row-status" className="inline-flex min-h-[28px] items-center whitespace-nowrap rounded-full bg-[var(--pdb-danger-bg)] px-3 text-[13px] font-semibold text-[var(--pdb-danger)]">
            Record disagrees
          </span>
        ) : (
          <Chip tone="warn" testId="pt-row-status">Needs checking</Chip>
        )}
      </div>

      {noData ? (
        <p className="self-start rounded-[12px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] px-4 py-2 text-[14px] text-[var(--pdb-danger)]" data-testid="pt-record">
          The car&apos;s record says: <strong>No fuel or engine on the car&apos;s record</strong>
        </p>
      ) : (
        <p className="self-start rounded-[12px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] px-4 py-2 text-[14px] text-[var(--pdb-muted)]" data-testid="pt-record">
          The car&apos;s record says: <strong className="text-[var(--pdb-text)]">{said}</strong>
        </p>
      )}

      {disagreeLine ? (
        <p className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]" data-testid="pt-disagree">
          <PIcon name="warning" className="text-[18px]" />
          {disagreeLine.charAt(0).toUpperCase() + disagreeLine.slice(1)}
        </p>
      ) : null}
      {r.powertrain_note ? <p className="text-[13px] italic text-[var(--pdb-muted)]">{r.powertrain_note}</p> : null}

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:gap-4">
        <RowSelect
          label="Powertrain"
          aria={`Powertrain for ${r.make} ${r.model}`}
          value={st.pt}
          disabled={st.busy}
          onChange={onPt}
          options={POWERTRAINS.map((c) => [c, POWERTRAIN_LABEL[c]] as const)}
        />
        <RowSelect
          label="Fuel"
          aria={`Fuel for ${r.make} ${r.model}`}
          value={st.fu}
          disabled={st.busy}
          onChange={onFu}
          options={FUELS.map((c) => [c, FUEL_LABEL[c]] as const)}
        />
        <Btn
          kind={ready ? "primary" : "secondary"}
          icon={ready ? "check" : undefined}
          busy={st.busy}
          disabled={!ready}
          onClick={onConfirm}
          className="w-full md:ml-auto md:w-auto md:min-w-[140px]"
          data-testid="pt-row-confirm"
        >
          Confirm
        </Btn>
      </div>

      {st.failed ? (
        <div className="flex flex-col gap-2 md:flex-row md:items-center" data-testid="save-failed">
          <div className="flex-1">
            <ErrorLine>Couldn&apos;t save this. Nothing was changed.</ErrorLine>
          </div>
          <Btn icon="refresh" busy={st.busy} onClick={onConfirm}>
            Try again
          </Btn>
        </div>
      ) : null}
    </li>
  );
}

function RowSelect({
  label,
  aria,
  value,
  disabled,
  onChange,
  options,
}: {
  label: string;
  aria: string;
  value: string;
  disabled?: boolean;
  onChange: (v: string) => void;
  options: ReadonlyArray<readonly [string, string]>;
}) {
  return (
    <label className="flex flex-col gap-2 md:w-[260px]">
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <span className="relative">
        <select
          className={`${FIELD} cursor-pointer appearance-none pr-11 disabled:cursor-not-allowed ${value ? "font-semibold" : "text-[var(--pdb-faint)]"}`}
          value={value}
          disabled={disabled}
          aria-label={aria}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="" disabled>
            Choose…
          </option>
          {options.map(([c, l]) => (
            <option key={c} value={c}>
              {l}
            </option>
          ))}
        </select>
        <PIcon name="expand_more" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-muted)]" />
      </span>
    </label>
  );
}
