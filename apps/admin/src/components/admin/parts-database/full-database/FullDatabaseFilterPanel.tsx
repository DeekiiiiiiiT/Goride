// Stitch: desktop screen 13 left panel; phone screen 13 filter sheet. Plan P1.
import { ManualModelBadge } from "../../vehicle-catalog/ManualBadge";
import type { CatalogMatch } from "../partsCatalogUrl";
import { materialIconForArea } from "../import/importAreaIcons";
import { Btn, FIELD, PIcon, Pill } from "../kit/pdbKit";

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--pdb-border)] pt-4">
      <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</p>
      {children}
    </div>
  );
}

function Select({ label, value, disabled, onChange, children }: { label: string; value: string; disabled?: boolean; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <select className={`${FIELD} appearance-none pr-10 disabled:opacity-50`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <PIcon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-faint)]" />
    </label>
  );
}

export function FullDatabaseFilterPanel({
  make,
  model,
  year,
  makes,
  models,
  years,
  onMake,
  onModel,
  onYear,
  assembly,
  areas,
  onAssembly,
  brands,
  brandChoices,
  onToggleBrand,
  status,
  statusCounts,
  onStatus,
  onReset,
}: {
  make: string;
  model: string;
  year: string;
  makes: string[];
  models: string[];
  years: number[];
  onMake: (value: string) => void;
  onModel: (value: string) => void;
  onYear: (value: string) => void;
  match?: CatalogMatch;
  assembly: string;
  areas: Array<{ name: string; count: number; icon?: string }>;
  onAssembly: (value: string) => void;
  brands: string[];
  brandChoices: Array<{ name: string; count: number }>;
  onToggleBrand: (name: string) => void;
  status: string;
  statusCounts: { all: number; verified: number; needs_checking: number };
  onStatus: (value: string) => void;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-col gap-4" data-testid="all-parts-filters">
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Car</p>
        <Select label="Make" value={make} onChange={onMake}>
          <option value="">All makes</option>
          {makes.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
        <Select label="Model" value={model} disabled={!make} onChange={onModel}>
          <option value="">All models</option>
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </Select>
        {make && model ? <ManualModelBadge make={make} model={model} /> : null}
        <Select label="Year" value={year} disabled={!model} onChange={onYear}>
          <option value="">All years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
      </div>
      <Group label="Area">
        <div className="flex flex-col gap-1">
          <AreaRow on={!assembly} icon="apps" label="All areas" count={statusCounts.all} onClick={() => onAssembly("")} />
          {areas.map((a) => (
            <AreaRow key={a.name} on={assembly === a.name} quiet={!a.count} icon={materialIconForArea(a.icon, a.name)} label={a.name} count={a.count} onClick={() => onAssembly(assembly === a.name ? "" : a.name)} />
          ))}
        </div>
      </Group>
      <Group label="Brand">
        {brandChoices.length ? (
          <div className="flex flex-col gap-1">
            {brandChoices.map((b) => (
              <label key={b.name} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[12px] px-2 hover:bg-[var(--pdb-raised)]">
                <input type="checkbox" className="h-5 w-5 accent-[#6d4aff]" checked={brands.includes(b.name)} onChange={() => onToggleBrand(b.name)} />
                <span className="flex-1 text-[14px]">{b.name}</span>
                {b.count ? <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{b.count}</span> : null}
              </label>
            ))}
          </div>
        ) : <p className="text-[14px] text-[var(--pdb-muted)]">No brands in this view.</p>}
      </Group>
      <Group label="Status">
        <div className="flex flex-wrap gap-2">
          <Pill on={!status} onClick={() => onStatus("")}>All · {statusCounts.all}</Pill>
          <Pill on={status === "verified"} onClick={() => onStatus("verified")}>Confirmed · {statusCounts.verified}</Pill>
          <Pill on={status === "needs_checking"} onClick={() => onStatus("needs_checking")}>Needs checking · {statusCounts.needs_checking}</Pill>
        </div>
      </Group>
      <div className="border-t border-[var(--pdb-border)] pt-4">
        <Btn className="w-full" onClick={onReset}>Clear filters</Btn>
      </div>
    </div>
  );
}

function AreaRow({ on, quiet, icon, label, count, onClick }: { on: boolean; quiet?: boolean; icon: string; label: string; count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex min-h-[44px] items-center gap-3 rounded-[12px] px-2 text-left text-[14px] transition ${on ? "bg-[var(--pdb-tint)] font-semibold text-[var(--pdb-accent)]" : quiet ? "text-[var(--pdb-faint)] hover:bg-[var(--pdb-raised)]" : "hover:bg-[var(--pdb-raised)]"}`}
    >
      <PIcon name={icon} className="text-[18px]" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{count}</span>
    </button>
  );
}
