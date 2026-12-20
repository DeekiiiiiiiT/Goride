import { useEffect, useState, type ReactNode } from "react";
import { BULB_POSITION_GROUPS } from "@roam/vehicle-catalog-core";
import { OUTSIDE_RANGE_NOTE, getVehicleMakerSpecs, makerOptionText, type VehicleMakerSpecs } from "../../maintenance-master/manuals/manualsApi";
import { Card, InfoTip, PIcon } from "../../parts-database/kit/pdbKit";

/**
 * Build step 6b, screen 6: the car maker's tyres, battery and bulbs for one catalogue version, read from the owner's
 * manual and approved in Maintenance templates → Manuals. Read-only; shows nothing until something is approved.
 * Stitch: vehicles desktop 14 / phone 15 (Tyres · Battery · Bulbs cards under Facts).
 */

function CardHead({ icon, title }: { icon: string; title: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
        <PIcon name={icon} className="text-[20px]" />
      </span>
      <h3 className="pdb-head flex-1 text-[19px] font-bold">{title}</h3>
      <InfoTip label={`About ${title.toLowerCase()}`} text="From the car maker's owner's manual, approved in Manuals." />
    </div>
  );
}

function PageLine({ children }: { children: ReactNode }) {
  return <p className="mt-auto pt-4 text-[13px] text-[var(--pdb-muted)]">{children}</p>;
}

function WarnLine({ testId }: { testId: string }) {
  return (
    <p className="text-[13px] font-semibold text-[var(--pdb-warn)]" data-testid={testId}>
      {OUTSIDE_RANGE_NOTE}
    </p>
  );
}

export function MakerSpecsCards({ token, vehicleCatalogId }: { token: string; vehicleCatalogId: string }) {
  const [data, setData] = useState<VehicleMakerSpecs | null>(null);

  useEffect(() => {
    if (!token || !vehicleCatalogId) return;
    let live = true;
    void getVehicleMakerSpecs(token, vehicleCatalogId)
      .then((d) => live && setData(d))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [token, vehicleCatalogId]);

  if (!data) return null;
  const battery = data.specs.filter((s) => s.key === "battery_jis" || s.key === "battery_type");
  if (!data.tyres.length && !data.bulbs.length && !battery.length) return null;

  const valueText = (v: unknown) => {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      return String(o.value ?? o.text ?? "");
    }
    return String(v ?? "");
  };
  const positionWord = (p: string) => (p === "spare" ? "Spare" : p === "front" ? "Front" : p === "rear" ? "Rear" : p);
  // G9-6: bulbs are listed by the fixed lamp list, grouped outside front / side / rear / inside, with the words the
  // page printed kept under each lamp. A lamp Roam does not know yet waits under one last heading.
  const bulbOrder = (a: VehicleMakerSpecs["bulbs"][number], b: VehicleMakerSpecs["bulbs"][number]) =>
    a.position_sort - b.position_sort || a.position_name.localeCompare(b.position_name);
  const knownGroups = new Set<string>(BULB_POSITION_GROUPS.map((g) => g.group));
  const bulbSections = [
    ...BULB_POSITION_GROUPS.map((g) => ({
      key: g.group,
      label: g.label,
      rows: data.bulbs.filter((b) => b.position_group === g.group).sort(bulbOrder),
    })),
    {
      key: "not_listed",
      label: "Not on the lamp list",
      rows: data.bulbs.filter((b) => !b.position_group || !knownGroups.has(b.position_group)).sort(bulbOrder),
    },
  ].filter((g) => g.rows.length);

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="vehicle-maker-specs">
      {data.tyres.length ? (
        <Card className="flex flex-col gap-4" testId="maker-specs-tyres">
          <CardHead icon="tire_repair" title="Tyres" />
          <ul className="flex flex-col gap-2">
            {data.tyres.map((t) => (
              <li key={t.id} className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-raised)] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{positionWord(t.position)}</span>
                  <span className="pdb-num text-right text-[14px] text-[var(--pdb-text)]">
                    {[[t.size, t.load_speed_index].filter(Boolean).join(" "), t.pressure_kpa ? `${t.pressure_kpa} kPa` : ""].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-2 text-[12px] text-[var(--pdb-muted)]">
                  <span>Wheel {t.wheel_size ?? "—"}</span>
                  {/* Step C (W-04): one size can hold several pressures, each under the book's own words. */}
                  <span>{t.label ? t.label : t.position === "spare" ? "" : t.is_optional ? "Optional" : "Standard"}</span>
                </div>
              </li>
            ))}
          </ul>
          {data.tyres[0]?.printed_page ? <PageLine>Owner&apos;s manual · page {data.tyres[0].printed_page}</PageLine> : null}
        </Card>
      ) : null}

      {battery.length ? (
        <Card className="flex flex-col gap-4" testId="maker-specs-battery">
          <CardHead icon="battery_charging_full" title="Battery" />
          {battery.map((b) => {
            const o = (b.value && typeof b.value === "object" ? b.value : {}) as Record<string, unknown>;
            // C4c-7: an option figure sits under the base one it qualifies ("95D23L — Cold climate specification").
            const optionFigures = (data.options ?? []).filter((option) => option.key === b.key);
            return (
              <div key={b.key} className="flex flex-col gap-1.5">
                <span className="pdb-num self-start rounded-[16px] bg-[var(--pdb-raised)] px-5 py-3 text-[22px] font-bold text-[var(--pdb-text)]">{valueText(b.value)}</span>
                {o.note ? <p className="text-[13px] text-[var(--pdb-muted)]">{String(o.note)}</p> : null}
                {/* Step 4e: the maker prints a figure Roam's own range did not expect. Information only. */}
                {b.outside_range ? <WarnLine testId="maker-spec-outside-range" /> : null}
                {optionFigures.map((option) => (
                  <div key={`${option.key}-${option.condition}-${option.printed_label ?? ""}`}>
                    <p className="text-[13px] text-[var(--pdb-muted)]" data-testid="maker-spec-option">
                      {makerOptionText(option)}
                    </p>
                    {option.outside_range ? <WarnLine testId="maker-spec-option-outside-range" /> : null}
                  </div>
                ))}
              </div>
            );
          })}
          {battery[0]?.source_note ? <PageLine>{battery[0].source_note}</PageLine> : null}
        </Card>
      ) : null}

      {data.bulbs.length ? (
        <Card className="flex flex-col gap-4" testId="maker-specs-bulbs">
          <CardHead icon="lightbulb" title="Bulbs" />
          <div className="flex flex-col gap-4">
            {bulbSections.map((g) => (
              <div key={g.key} className="flex flex-col gap-1">
                <p className="text-[12px] font-semibold text-[var(--pdb-faint)]">{g.label}</p>
                <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
                  {g.rows.map((b) => (
                    <li key={b.id} className="flex justify-between gap-3 py-2 text-[14px]">
                      <span className="min-w-0 text-[var(--pdb-text)]">
                        <span>{b.position_name}</span>
                        {/* Step C (W-06): one lamp can hold the halogen and the LED figure, each under its own words. */}
                        {b.label ? <span className="block text-[13px] font-semibold">{b.label}</span> : null}
                        {b.printed_name ? <span className="block text-[13px] text-[var(--pdb-muted)]">{b.printed_name}</span> : null}
                      </span>
                      <span className="pdb-num shrink-0 text-right text-[var(--pdb-text)]">
                        {b.is_led ? "LED" : b.bulb_ref === "Unknown" ? "—" : [b.bulb_ref, b.wattage_w ? `${b.wattage_w.replace(/\s*W$/i, "")} W` : ""].filter(Boolean).join(" ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {data.bulbs[0]?.printed_page ? <PageLine>Owner&apos;s manual · page {data.bulbs[0].printed_page}</PageLine> : null}
        </Card>
      ) : null}
    </div>
  );
}
