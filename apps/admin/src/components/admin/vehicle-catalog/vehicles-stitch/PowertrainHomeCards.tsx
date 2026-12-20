/**
 * Vehicles home — "Powertrain to check" + "Powertrain mix" cards (Stitch: vehicles_home, desktop + phone).
 * Counts come from the vehicle_catalog rows the home page already loaded (Dominion data only).
 * Every row is one version, so the words say "versions" (inventory fault 17).
 */
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { POWERTRAINS } from "../../powertrain/powertrainModel";
import { Btn, Card, Chip, InfoTip, PIcon, makerGradient } from "../../parts-database/kit/pdbKit";

const fmt = (n: number) => n.toLocaleString("en-US");

export function powertrainMix(items: VehicleCatalogRecord[]) {
  const counts: Record<string, number> = Object.fromEntries(POWERTRAINS.map((c) => [c, 0]));
  let needsCheck = 0;
  for (const r of items) {
    if (r.powertrain_status === "needs_check") needsCheck += 1;
    else if (r.powertrain && r.powertrain in counts) counts[r.powertrain] += 1;
  }
  return { counts, needsCheck, total: items.length };
}

/** Bar colours and names (fixed hex: the same in dark mode). */
const SEG: Record<string, { label: string; colour: string }> = {
  ice: { label: "Petrol / Diesel", colour: "#6d4aff" },
  bev: { label: "Electric", colour: "#10b981" },
  hev: { label: "Hybrid (HEV)", colour: "#14b8a6" },
  erev: { label: "Range-extender", colour: "#22d3ee" },
  phev: { label: "Plug-in hybrid", colour: "#3b82f6" },
  mhev: { label: "Mild hybrid", colour: "#6366f1" },
  fcev: { label: "Hydrogen (FCEV)", colour: "#a855f7" },
  needs_check: { label: "Needs checking", colour: "#f59e0b" },
};

export function PowertrainHomeCards({
  items,
  onReview,
}: {
  items: VehicleCatalogRecord[];
  onReview: () => void;
}) {
  // Before D1 the columns don't exist; show nothing rather than a misleading empty mix.
  if (!items.some((r) => r.powertrain_status)) return null;
  const { counts, needsCheck, total } = powertrainMix(items);
  const segments = [
    ...POWERTRAINS.map((c) => ({ id: c as string, n: counts[c] })).sort((a, b) => b.n - a.n),
    { id: "needs_check", n: needsCheck },
  ].filter((s) => s.n > 0);
  const makes = [...new Set(items.filter((r) => r.powertrain_status === "needs_check").map((r) => r.make))];
  const pending = needsCheck > 0;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2" data-testid="powertrain-home-cards">
      <Card testId="home-powertrain-check" className="relative overflow-hidden">
        {pending ? (
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full opacity-30 blur-3xl" style={{ background: "#f59e0b" }} />
        ) : null}
        <div className="relative flex h-full flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <h3 className="pdb-head text-[17px] font-bold">Powertrain to check</h3>
            {pending ? (
              <Chip tone="warn">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--pdb-warn)]" /> Needs you
              </Chip>
            ) : (
              <Chip tone="ok" icon="check">All done</Chip>
            )}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="pdb-num text-[40px] font-extrabold leading-none" data-testid="pt-check-count">{fmt(needsCheck)}</span>
            <span className="text-[13px] text-[var(--pdb-muted)]">{needsCheck === 1 ? "version to check" : "versions to check"}</span>
          </div>
          <div className="mt-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {makes.slice(0, 2).map((m) => (
                <span
                  key={m}
                  title={m}
                  className="pdb-head flex h-8 w-8 items-center justify-center rounded-[10px] text-[13px] font-extrabold text-[#ffffff]"
                  style={{ background: makerGradient(m) }}
                >
                  {(m.trim()[0] ?? "?").toUpperCase()}
                </span>
              ))}
              {makes.length > 2 ? (
                <span className="pdb-num flex h-8 min-w-8 items-center justify-center rounded-[10px] bg-[var(--pdb-raised)] px-2 text-[12px] text-[var(--pdb-muted)]">
                  +{makes.length - 2}
                </span>
              ) : null}
            </div>
            <Btn onClick={onReview} data-testid="home-powertrain-review">
              Review <PIcon name="arrow_forward" className="text-[18px]" />
            </Btn>
          </div>
        </div>
      </Card>

      <Card testId="home-powertrain-mix">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <h3 className="pdb-head text-[17px] font-bold">Powertrain mix</h3>
            <InfoTip text={`What powers the ${fmt(total)} versions in the catalogue.`} />
          </div>
          <div
            className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--pdb-raised)]"
            role="img"
            aria-label={segments.map((s) => `${SEG[s.id].label} ${s.n}`).join(", ")}
          >
            {segments.map((s) => (
              <div
                key={s.id}
                className="h-full"
                title={`${SEG[s.id].label}: ${fmt(s.n)} (${((s.n / Math.max(total, 1)) * 100).toFixed(1)}%)`}
                style={{ width: `${(s.n / Math.max(total, 1)) * 100}%`, background: SEG[s.id].colour }}
              />
            ))}
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
            {segments.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 text-[13px]" data-testid={`mix-${s.id}`}>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: SEG[s.id].colour }} />
                  <span title={SEG[s.id].label} className="truncate text-[var(--pdb-muted)]">{SEG[s.id].label}</span>
                </span>
                <span className="pdb-num font-semibold">{fmt(s.n)}</span>
              </li>
            ))}
          </ul>
          <p className="sr-only">{fmt(total)} versions</p>
        </div>
      </Card>
    </div>
  );
}
