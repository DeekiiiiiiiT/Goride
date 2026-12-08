/**
 * Group "Fits" drawer — ported exactly from Stitch powertrain-job-fit-dominion screen 9 (header, 2×2 preset cards, Custom…,
 * "Jobs that set their own", no high-voltage switch). Content: docs/powertrain-job-fit-audit.md section 4.
 */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { getPowertrainSummary } from "../../../../services/vehicleCatalogService";
import { updateGroupFits, type JobGroup, type JobsPayload } from "./jobsApi";
import { FitsSection, HvChip } from "./FitsSection";
import { BTN_CANCEL, BTN_MAIN, Blob, CloseX, HEAD, INK, LIcon, SOFT, worldOf } from "./jobsLook";
import {
  FUELS,
  FUEL_LABEL,
  FUEL_PRESETS,
  POWERTRAINS,
  POWERTRAIN_LABEL,
  POWERTRAIN_PRESETS,
  describeList,
  presetFor,
  rowFromSaved,
  rowToSave,
  type FitRow,
} from "../../powertrain/powertrainModel";

type Props = {
  token: string;
  data: JobsPayload;
  group: JobGroup;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export function GroupFitsDrawer({ token, data, group, canWrite, onClose, onSaved }: Props) {
  const [pt, setPt] = useState<FitRow>(() => rowFromSaved(group.fitsPowertrains, POWERTRAINS, true));
  const [fu, setFu] = useState<FitRow>(() => rowFromSaved(group.fitsFuels, FUELS, true));
  const [byPowertrain, setByPowertrain] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    getPowertrainSummary(token)
      .then((s) => live && setByPowertrain(s.byPowertrain))
      .catch(() => live && setByPowertrain(null));
    return () => {
      live = false;
    };
  }, [token]);

  const jobs = useMemo(
    () => data.jobs.filter((j) => j.homeGroupId === group.id && j.status === "active"),
    [data.jobs, group.id],
  );
  const ownRules = jobs.filter((j) => j.fitsPowertrains != null || j.fitsFuels != null);
  // A job that inherits both lists counts exactly as the group does (exceptions aside).
  const sampleJobId = (jobs.find((j) => j.fitsPowertrains == null && j.fitsFuels == null) ?? jobs[0])?.id ?? null;

  const ptSave = rowToSave(pt, POWERTRAINS, true);
  const fuSave = rowToSave(fu, FUELS, true);
  const invalid = ptSave === undefined || fuSave === undefined;
  const changed =
    JSON.stringify(ptSave ?? null) !== JSON.stringify(group.fitsPowertrains ?? null) ||
    JSON.stringify(fuSave ?? null) !== JSON.stringify(group.fitsFuels ?? null);

  const save = async () => {
    if (invalid || !changed) return;
    setBusy(true);
    try {
      await updateGroupFits(token, group.id, { fitsPowertrains: ptSave ?? null, fitsFuels: fuSave ?? null });
      toast.success(`${group.name}: fits saved`);
      onSaved();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save this. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const own = (j: (typeof jobs)[number]) =>
    [
      j.fitsPowertrains != null ? describeList(j.fitsPowertrains, POWERTRAIN_PRESETS, POWERTRAIN_LABEL) : null,
      j.fitsFuels != null ? describeList(j.fitsFuels, FUEL_PRESETS, FUEL_LABEL) : null,
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <>
      <div className="fixed inset-0 z-40 bg-[#2f2d4d]/35 backdrop-blur-md" />
      <div className="fixed inset-0 z-50 flex justify-end" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby="mm-group-fits-title"
          className={`flex h-full w-full max-w-[600px] flex-col overflow-hidden rounded-l-[32px] bg-[#ffffff] [color-scheme:light] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] ${INK}`}
        >
          {/* Stitch jobs-library screen 6: "Job group", plain question title in the group's colour. */}
          <header className="shrink-0 px-8 pb-4 pt-8">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-3">
                <span className={`text-[13px] font-semibold ${SOFT}`}>Job group</span>
                <div className="flex items-center gap-4">
                  <Blob world={worldOf(group)} size={48} iconSize={24} />
                  <h2 id="mm-group-fits-title" className={`${HEAD} text-[28px] font-extrabold leading-[34px] tracking-[-0.02em]`}>
                    Which cars get {group.name} jobs?
                  </h2>
                </div>
                <p className={`text-[15px] ${SOFT}`}>
                  Jobs in this group follow this unless they set their own. {jobs.length} active job{jobs.length === 1 ? "" : "s"}.
                </p>
              </div>
              <CloseX onClick={onClose} disabled={busy} />
            </div>
          </header>

          <div className="flex-1 space-y-6 overflow-y-auto px-8 pb-8 pt-2">
            <FitsSection
              kind="group"
              token={token}
              canWrite={canWrite}
              sampleJobId={sampleJobId}
              byPowertrain={byPowertrain}
              pt={pt}
              fu={fu}
              onPt={setPt}
              onFu={setFu}
            />

            <section className="space-y-4 rounded-2xl border border-[#e8e9f2] bg-[#ffffff] p-5 shadow-sm" data-testid="jobs-set-own">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[18px] font-semibold leading-[26px] tracking-tight text-[#1a1837]">Jobs that set their own</h3>
                    <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#e7e7f2] px-1.5 text-[11px] font-bold leading-[14px] text-[#484556]">
                      {ownRules.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] leading-[18px] text-[#484556]">These jobs don&apos;t follow the group. Change them in the job drawer.</p>
                </div>
                <span className="material-symbols-outlined text-[#797588]" style={{ fontSize: 20 }}>rule_folder</span>
              </div>
              {ownRules.length === 0 ? (
                <p className="text-[12px] leading-[18px] text-[#484556]">None. Every job in this group follows the group.</p>
              ) : (
                <ul className="space-y-2">
                  {ownRules.map((j) => (
                    <li
                      key={j.id}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[#f6f2ff]/40 p-2.5 transition-colors hover:bg-[#f6f2ff]"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#5427e6]" />
                        <span className="truncate text-[12px] font-medium leading-4 text-[#1a1837]">{j.name}</span>
                        {j.isHighVoltage ? <HvChip small /> : null}
                      </span>
                      <span
                        className={`block max-w-[230px] shrink-0 truncate rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-[14px] ${ownChip(j.fitsPowertrains)}`}
                      >
                        {own(j)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-[#e9e5ff] bg-[#ffffff] px-8 py-6">
            <button type="button" onClick={onClose} disabled={busy} className={BTN_CANCEL}>
              Cancel
            </button>
            {canWrite ? (
              <button type="button" className={BTN_MAIN} disabled={busy || invalid || !changed} onClick={() => void save()}>
                <LIcon name="done" className="text-[18px]" />
                {busy ? "Saving…" : "Save"}
              </button>
            ) : null}
          </footer>
        </aside>
      </div>
    </>
  );
}

/** Stitch 09 colours the "own" chip by the job's powertrain preset. */
function ownChip(list: string[] | null | undefined): string {
  switch (list == null ? "none" : presetFor(list, POWERTRAIN_PRESETS)) {
    case "plugin":
      return "bg-[#ccfbf1] text-[#0f766e]";
    case "electrified":
      return "bg-[#f6f2ff] text-[#5427e6]";
    case "combustion":
      return "bg-[#fef3e2] text-[#8a5a00]";
    case "all":
      return "bg-[#e5deff] text-[#6d4aff]";
    default:
      return "bg-[#e1e2ec] text-[#484556]";
  }
}
