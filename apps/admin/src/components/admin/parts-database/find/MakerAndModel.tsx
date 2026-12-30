// Stitch: desktop screens 3 (Maker) and 4 (Model: choose your version); phone 3–4. Plan F2, F3.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchFindParts, fetchFindPartsCoverage, type CatalogVariantPick } from "../partsDatabaseApi";
import { Btn, Card, Chip, CouldNotLoad, Empty, InfoTip, LoadingTiles, PIcon, Pill, SearchBox, makerGradient } from "../kit/pdbKit";
import { ManualBadge, ManualModelBadge } from "../../vehicle-catalog/ManualBadge";
import { MANUAL_WORDS, useManualIndex } from "../../vehicle-catalog/manualLedger";
import { driveName, engineLine, engineText, useCarLines, yearsText } from "./findShared";

export type Version = CatalogVariantPick & {
  engine_displacement_l?: number | null;
  fuel_type?: string | null;
  engine_type?: string | null;
  transmission?: string | null;
  body_type?: string | null;
  trim_series?: string | null;
};

export function MakerPage({ make, onModel, onBack }: { make: string; onModel: (model: string) => void; onBack: () => void }) {
  const lines = useCarLines();
  const [q, setQ] = useState("");
  const manuals = useManualIndex();
  const [backedOnly, setBackedOnly] = useState(false);
  const hasManual = (model: string) => (manuals.model(make, model)?.[0] ?? 0) > 0;
  const models = (lines.data ?? []).filter((l) => l.make.toLowerCase() === make.toLowerCase());
  const backed = models.filter((l) => hasManual(l.model)).length;
  const shown = models.filter((l) => (!backedOnly || hasManual(l.model)) && l.model.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="flex flex-col gap-6" data-testid="fp-maker-page">
      <div className="flex flex-wrap items-center gap-3">
        <Btn icon="arrow_back" onClick={onBack}>Find parts</Btn>
      </div>
      <div className="flex items-center gap-4 rounded-[24px] p-6 text-[#ffffff] shadow-[var(--pdb-shadow)]" style={{ background: makerGradient(make) }}>
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#ffffff]/25 text-[24px] font-bold">{make.charAt(0).toUpperCase()}</span>
        <div>
          <h2 className="pdb-head text-[28px] font-extrabold leading-tight">{make}</h2>
          {lines.data ? <p className="text-[14px] font-semibold opacity-90">{models.length} model{models.length === 1 ? "" : "s"}</p> : null}
        </div>
      </div>
      <SearchBox value={q} onChange={setQ} label={`Search ${make} models`} placeholder={`Search ${make} models`} testId="fp-model-search" />
      {backed > 0 && backed < models.length ? (
        <div className="flex flex-wrap gap-2">
          <Pill on={backedOnly} onClick={() => setBackedOnly(!backedOnly)} testId="fp-maker-manual">{MANUAL_WORDS.verified} <span className="pdb-num">{backed}</span></Pill>
        </div>
      ) : null}
      {lines.isLoading ? <LoadingTiles /> : null}
      {lines.isError ? <CouldNotLoad onRetry={() => { void lines.refetch(); }} /> : null}
      {lines.data && !shown.length ? (
        q || backedOnly ? <Empty title={q ? `No ${make} model matches '${q}'.` : `No ${make} model has a manual yet.`} action={<Btn onClick={() => { setQ(""); setBackedOnly(false); }}>Show all models</Btn>} /> : <Empty title={`No ${make} models on file yet.`} />
      ) : null}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((l) => (
          <button
            key={l.model}
            type="button"
            data-testid="fp-model-card"
            onClick={() => onModel(l.model)}
            className="pdb-glass flex min-h-[96px] items-center gap-4 rounded-[24px] p-4 text-left transition hover:-translate-y-0.5"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#ffffff]" style={{ background: makerGradient(make) }}>
              <PIcon name="directions_car" fill className="text-[24px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="pdb-head block text-[17px] font-bold">{l.model}</span>
              <span className="block text-[13px] text-[var(--pdb-muted)]">
                {[yearsText(l.yearFrom, l.yearTo), l.versions != null ? `${l.versions} version${l.versions === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}
              </span>
              <span className="mt-1 block"><ManualModelBadge make={make} model={l.model} /></span>
            </span>
            {l.hasParts === true ? <Chip tone="violet">Parts on file</Chip> : l.hasParts === false ? <Chip tone="slate">No parts yet</Chip> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

function versionTitle(v: Version) {
  return [driveName(v.drivetrain), engineLine(v)].filter(Boolean).join(" · ") || v.chassis_code || v.model;
}

export function ModelPage({
  make,
  model,
  year: initialYear,
  onVersion,
  onAny,
  onBack,
}: {
  make: string;
  model: string;
  year?: string;
  onVersion: (v: Version, label: string, onlyOne: boolean) => void;
  onAny: () => void;
  onBack: () => void;
}) {
  const query = useQuery({
    queryKey: ["fp-model-versions", make, model],
    queryFn: () => fetchFindParts({ make, model }),
    staleTime: 5 * 60_000,
  });
  const lines = useCarLines();
  const line = (lines.data ?? []).find((l) => l.make.toLowerCase() === make.toLowerCase() && l.model.toLowerCase() === model.toLowerCase());
  const versions = (query.data?.variants ?? []) as Version[];
  const [year, setYear] = useState(initialYear ?? "");
  const [engine, setEngine] = useState("");
  const [drive, setDrive] = useState("");
  const manuals = useManualIndex();
  const [manual, setManual] = useState<"" | "with" | "without">("");

  useEffect(() => {
    if (versions.length === 1) onVersion(versions[0], versionTitle(versions[0]), true);
    // Only when the list first arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);

  const years = useMemo(() => {
    const set = new Set<number>();
    const now = new Date().getFullYear();
    for (const v of versions) {
      const a = v.production_start_year ?? null;
      if (!a) continue;
      for (let y = a; y <= (v.production_end_year ?? now); y += 1) set.add(y);
    }
    return [...set].sort((a, b) => a - b);
  }, [versions]);
  const engines = [...new Set(versions.map((v) => engineText(v)).filter(Boolean))];
  const drives = [...new Set(versions.map((v) => driveName(v.drivetrain)).filter(Boolean))].sort();
  const matches = versions.filter((v) => {
    const y = Number(year);
    if (y && !((v.production_start_year ?? 0) <= y && (v.production_end_year == null || v.production_end_year >= y))) return false;
    if (engine && engineText(v) !== engine) return false;
    if (drive && driveName(v.drivetrain) !== drive) return false;
    if (manual && (manuals.car(v.id) === "verified") !== (manual === "with")) return false;
    return true;
  });
  const narrowed = Boolean(year || engine || drive || manual);
  const backed = versions.filter((v) => manuals.car(v.id) === "verified").length;
  const others = versions.filter((v) => !matches.includes(v));

  return (
    <div className="flex flex-col gap-6" data-testid="fp-model-page">
      <div className="flex flex-wrap items-center gap-3">
        <Btn icon="arrow_back" onClick={onBack}>{make}</Btn>
      </div>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="pdb-head text-[28px] font-extrabold leading-tight md:text-[34px]">Which {make} {model}?</h2>
          {line?.frames.length ? <p className="mt-1 text-[14px] text-[var(--pdb-muted)]">Frame {line.frames.join(", ")}</p> : null}
        </div>
        <InfoTip label="Where to find it" text="The registration paper or the plate in the door frame shows the year, engine and frame code." />
      </div>
      {query.isLoading ? <LoadingTiles count={4} /> : null}
      {query.isError ? <CouldNotLoad onRetry={() => { void query.refetch(); }} /> : null}
      {query.data && !versions.length ? <Empty title={`No ${make} ${model} versions on file yet.`} /> : null}
      {versions.length > 1 ? (
        <>
          <Card className="flex flex-col gap-4">
            {years.length > 1 ? (
              <ChoiceRow label="Years built">
                {years.map((y) => <Pill key={y} on={year === String(y)} onClick={() => setYear(year === String(y) ? "" : String(y))}>{y}</Pill>)}
              </ChoiceRow>
            ) : null}
            {engines.length > 1 ? (
              <ChoiceRow label="Engine">
                {engines.map((e) => <Pill key={e} on={engine === e} onClick={() => setEngine(engine === e ? "" : e)}>{e}</Pill>)}
              </ChoiceRow>
            ) : null}
            {drives.length > 1 ? (
              <ChoiceRow label="Drive">
                {drives.map((d) => <Pill key={d} on={drive === d} onClick={() => setDrive(drive === d ? "" : d)}>{d}</Pill>)}
              </ChoiceRow>
            ) : null}
            {manuals.ready && backed > 0 && backed < versions.length ? (
              <ChoiceRow label="Manual">
                <Pill on={manual === "with"} onClick={() => setManual(manual === "with" ? "" : "with")} testId="fp-manual-with">{MANUAL_WORDS.verified} <span className="pdb-num">{backed}</span></Pill>
                <Pill on={manual === "without"} onClick={() => setManual(manual === "without" ? "" : "without")} testId="fp-manual-without">No manual <span className="pdb-num">{versions.length - backed}</span></Pill>
              </ChoiceRow>
            ) : null}
          </Card>
          {narrowed ? (
            <section className="flex flex-col gap-3">
              <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">{matches.length} version{matches.length === 1 ? "" : "s"} match{matches.length === 1 ? "es" : ""}</p>
              {matches.length ? matches.map((v) => <VersionCard key={v.id} v={v} make={make} strong onPick={() => onVersion(v, versionTitle(v), false)} />) : (
                <Empty title="No version matches these picks." action={<Btn onClick={() => { setYear(""); setEngine(""); setDrive(""); setManual(""); }}>Clear filters</Btn>} />
              )}
            </section>
          ) : null}
          <section className="flex flex-col gap-3">
            <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Every version</p>
            {(narrowed ? others : versions).map((v) => <VersionCard key={v.id} v={v} make={make} onPick={() => onVersion(v, versionTitle(v), false)} />)}
          </section>
          <div className="flex flex-col items-start justify-between gap-3 rounded-[24px] border-2 border-dashed border-[var(--pdb-border)] bg-[var(--pdb-surface)] p-5 md:flex-row md:items-center">
            <p className="pdb-head text-[16px] font-bold">Not sure which one?</p>
            <Btn onClick={onAny} data-testid="fp-not-sure">Show parts for every version</Btn>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ChoiceRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
      <span className="w-28 shrink-0 text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">{children}</div>
    </div>
  );
}

function VersionCard({ v, make, strong, onPick }: { v: Version; make: string; strong?: boolean; onPick: () => void }) {
  const cov = useQuery({
    queryKey: ["find-parts-coverage", v.id],
    queryFn: () => fetchFindPartsCoverage(v.id),
    enabled: Boolean(strong),
    staleTime: 5 * 60_000,
  });
  const count = cov.data ? cov.data.areas.reduce((s, a) => s + a.count, 0) : null;
  const built = yearsText(v.production_start_year, v.production_end_year);
  return (
    <button
      type="button"
      data-testid="fp-version-card"
      onClick={onPick}
      className={`flex min-h-[72px] w-full items-center gap-4 rounded-[20px] border border-[var(--pdb-border)] px-4 py-3 text-left transition hover:bg-[var(--pdb-raised)] ${strong ? "pdb-glass" : "bg-[var(--pdb-surface)]"}`}
    >
      {strong ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#ffffff]" style={{ background: makerGradient(make) }}>
          <PIcon name="directions_car" fill className="text-[20px]" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="pdb-head block text-[16px] font-bold">{versionTitle(v)}</span>
        <span className="block text-[13px] text-[var(--pdb-muted)]">{[built ? `Built ${built}` : "", v.transmission].filter(Boolean).join(" · ")}</span>
        <span className="mt-1 block"><ManualBadge carId={v.id} /></span>
      </span>
      {v.chassis_code ? <span className="pdb-num hidden text-[13px] text-[var(--pdb-muted)] sm:block">{v.chassis_code}</span> : null}
      {count != null ? <Chip tone="violet">{count} part{count === 1 ? "" : "s"}</Chip> : null}
      <PIcon name="chevron_right" className="text-[22px] text-[var(--pdb-faint)]" />
    </button>
  );
}
