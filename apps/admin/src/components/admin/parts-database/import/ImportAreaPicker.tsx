// Stitch: Add parts screen 16 (Bulk upload: choose an area).
import type { ImportAreaSummary, ImportSpecialTemplate } from "./partsImportApi";
import { materialIconForArea } from "./importAreaIcons";
import { Blob, Btn, Chip, CouldNotLoad, Empty, LoadingTiles, PIcon, areaWorld } from "../kit/pdbKit";

function formatImportDate(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function specialAsArea(t: ImportSpecialTemplate): ImportAreaSummary {
  return {
    id: t.areaId,
    name: t.name,
    opCode: "AM-IMP",
    iconKey: t.iconKey,
    partsOnFile: 0,
    fitsOnFile: 0,
    partTypes: [],
    needsChecking: 0,
    lastImportAt: null,
    templateVersion: t.templateVersion,
    sortOrder: 9000,
    importKind: t.importKind,
  };
}

const CARD =
  "group flex min-h-[48px] flex-col gap-4 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-5 text-left shadow-[var(--pdb-shadow)] transition hover:border-[var(--pdb-primary)] active:scale-[0.99]";

export function ImportAreaPicker({
  areas,
  specialTemplates = [],
  onPick,
  onOpenLedger,
  loading,
  error,
  onRetry,
}: {
  areas: ImportAreaSummary[];
  specialTemplates?: ImportSpecialTemplate[];
  onPick: (area: ImportAreaSummary) => void;
  onOpenLedger: () => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1">
          <h2 className="pdb-head text-[22px] font-bold text-[var(--pdb-text)]">Which area are you importing?</h2>
          <p className="text-[15px] text-[var(--pdb-muted)]">Each area has its own template and checks. Pick one to start.</p>
        </div>
        <Btn icon="history" onClick={onOpenLedger}>
          Import history
        </Btn>
      </div>

      {loading ? (
        <LoadingTiles count={4} />
      ) : error && onRetry ? (
        <CouldNotLoad onRetry={onRetry} />
      ) : areas.length === 0 ? (
        <Empty title="No areas to import into yet." />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {areas.map((area) => {
            const lastDate = formatImportDate(area.lastImportAt);
            const typesLine = (area.partTypes ?? []).length ? (area.partTypes ?? []).join(" · ") : "No part types yet";
            const world = areaWorld(area.name, materialIconForArea(area.iconKey, area.name));
            return (
              <button key={area.id} type="button" className={CARD} onClick={() => onPick(area)}>
                <div className="flex items-start justify-between gap-2">
                  <Blob from={world.from} to={world.to} icon={world.icon} size={48} />
                  {area.needsChecking > 0 ? (
                    <Chip tone="warn" icon="schedule">Needs checking {area.needsChecking}</Chip>
                  ) : area.partsOnFile === 0 ? (
                    <Chip>No parts yet</Chip>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)] group-hover:text-[var(--pdb-accent)]">{area.name}</h3>
                  <p className="line-clamp-2 text-[14px] text-[var(--pdb-muted)]">{typesLine}</p>
                </div>
                <div className="mt-auto flex flex-col gap-1 border-t border-[var(--pdb-border)] pt-3 text-[14px]">
                  <span className={area.partsOnFile ? "font-semibold text-[var(--pdb-text)]" : "text-[var(--pdb-muted)]"}>
                    {area.partsOnFile} parts · {area.fitsOnFile} fits
                  </span>
                  <span className="text-[var(--pdb-muted)]">{lastDate ? `Last import ${lastDate}` : "Nothing imported yet"}</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--pdb-accent)]">
                  Start <PIcon name="arrow_forward" className="text-[18px]" />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {specialTemplates.length ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">Auto-match data</h3>
            <p className="text-[14px] text-[var(--pdb-muted)]">
              Factory numbers, cross-references and shared platform links. They show in Import history and can be undone the same way.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {specialTemplates.map((t) => {
              const card = specialAsArea(t);
              return (
                <button key={t.importKind} type="button" className={CARD} onClick={() => onPick(card)}>
                  <span className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
                      <PIcon name={t.iconKey} className="text-[22px]" />
                    </span>
                    <span className="pdb-head text-[16px] font-bold text-[var(--pdb-text)] group-hover:text-[var(--pdb-accent)]">{t.name}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--pdb-accent)]">
                    Start <PIcon name="arrow_forward" className="text-[18px]" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex gap-3 rounded-[24px] bg-[var(--pdb-raised)] p-4 md:p-5">
        <PIcon name="info" className="mt-0.5 shrink-0 text-[22px] text-[var(--pdb-accent)]" />
        <p className="text-[14px] text-[var(--pdb-muted)]">
          Every row is checked against the car list before anything is saved. No prices or customer details are stored.
        </p>
      </div>
    </div>
  );
}
