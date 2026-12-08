/**
 * Add / Edit job drawer. Look: docs/stitch/jobs-library-dominion screens 4 (Details), 7 (Fits), 12 (Also do),
 * 5 (May need). Content: docs/jobs-section-full-review.md §3 Screen 4 + E3/E4/E5/E7. Kept: every field and lock
 * rule, createJob then fits updateJob, home group / type only sent while unused, Also do add/remove on save,
 * "Suggested with" links (now on Also do), May need saves straight away.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  addAlsoCalled,
  addAlsoDo,
  createJob,
  JOB_ACTION_LABEL,
  JOB_ACTIONS,
  JOB_ICON_KEYS,
  removeAlsoCalled,
  removeAlsoDo,
  updateJob,
  type Job,
  type JobAction,
  type JobNames,
  type JobsPayload,
  type Supply,
} from "./jobsApi";
import { partIconKey } from "../MmChips";
import { inMayNeed } from "./mayNeedModel";
import { MayNeedSection } from "./MayNeedSection";
import { FitsSection, HvChip } from "./FitsSection";
import { FUELS, POWERTRAINS, rowFromSaved, rowToSave, type FitRow } from "../../powertrain/powertrainModel";
import { BTN_CANCEL, BTN_MAIN, BTN_STOP, CloseX, FIELD, HEAD, INK, JobDot, LIcon, Pill, SOFT, SwitchRow, worldOf } from "./jobsLook";

type Link = { relationId?: string; jobId: string; jobName: string; note: string };
type Tab = "details" | "fits" | "also" | "mayneed";

type Props = {
  token: string;
  data: JobsPayload;
  mode: "add" | "edit";
  job: Job | null;
  presetGroupId?: string;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
  onOpenJob: (job: Job) => void;
  /** Retire job (footer, edit mode): opens the Retire dialog (Screen 10). */
  onRetire?: (job: Job) => void;
  /** May-need links save straight away; this refreshes the list behind the drawer. */
  onItemsChanged?: () => void;
};

const LOCK_REASON = "Apps already use this job, so its group and type can't change.";

export function JobDrawer({ token, data, mode, job, presetGroupId, canWrite, onClose, onSaved, onOpenJob, onRetire, onItemsChanged }: Props) {
  const locked = mode === "edit" && Boolean(job?.used);
  const [tab, setTab] = useState<Tab>("details");
  const [name, setName] = useState(job?.name ?? "");
  // Empty = the apps use the name (server falls back). Shown empty when the short name is just the name.
  const [plainName, setPlainName] = useState(job?.plainName && job.plainName !== job.name ? job.plainName : "");
  const [homeGroupId, setHomeGroupId] = useState(job?.homeGroupId ?? presetGroupId ?? data.groups[0]?.id ?? "");
  const [isPart, setIsPart] = useState(job?.isPart ?? false);
  const [defaultAction, setDefaultAction] = useState<JobAction>(job?.defaultAction ?? (job?.isPart ? "replace" : "inspect"));
  const [description, setDescription] = useState(job?.description ?? "");
  const [iconKey, setIconKey] = useState(job?.iconKey ?? (isPart ? "gears" : "wrench"));
  const [quick, setQuick] = useState(job ? job.quickJobEligible === true : true);
  const [findings, setFindings] = useState(job?.recordsFindings === true);
  const [links, setLinks] = useState<Link[]>(
    (job?.alsoDo ?? []).map((l) => ({ relationId: l.relationId, jobId: l.jobId, jobName: l.jobName, note: l.note })),
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [newLinkJobId, setNewLinkJobId] = useState("");
  const [newLinkNote, setNewLinkNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [localData, setLocalData] = useState(data);
  // Powertrain job fit: NULL on a job = "Same as group".
  const [fitPt, setFitPt] = useState<FitRow>(() => rowFromSaved(job?.fitsPowertrains, POWERTRAINS, false));
  const [fitFu, setFitFu] = useState<FitRow>(() => rowFromSaved(job?.fitsFuels, FUELS, false));
  const [hv, setHv] = useState(job?.isHighVoltage ?? false);
  const ptSave = rowToSave(fitPt, POWERTRAINS, false);
  const fuSave = rowToSave(fitFu, FUELS, false);
  const fitsInvalid = ptSave === undefined || fuSave === undefined;
  const sameList = (a: string[] | null | undefined, b: string[] | null | undefined) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const fitPatch = () => {
    const p: { fitsPowertrains?: string[] | null; fitsFuels?: string[] | null; isHighVoltage?: boolean } = {};
    if (!sameList(ptSave, job?.fitsPowertrains)) p.fitsPowertrains = ptSave ?? null;
    if (!sameList(fuSave, job?.fitsFuels)) p.fitsFuels = fuSave ?? null;
    if (hv !== (job?.isHighVoltage ?? false)) p.isHighVoltage = hv;
    return p;
  };

  const jobsById = useMemo(() => new Map(localData.jobs.map((j) => [j.id, j])), [localData.jobs]);
  const groupName = useMemo(() => new Map(localData.groups.map((g) => [g.id, g.name])), [localData.groups]);
  const linkChoices = useMemo(
    () =>
      localData.jobs
        .filter((j) => j.status === "active" && j.id !== job?.id && !links.some((l) => l.jobId === j.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [localData.jobs, job?.id, links],
  );
  // E5: every icon key in use is offered, and the job's own icon is always one of the choices.
  const iconChoices = useMemo(() => {
    const keys: string[] = [...JOB_ICON_KEYS];
    if (iconKey && !keys.includes(iconKey)) keys.push(iconKey);
    return keys;
  }, [iconKey]);

  const canSave = Boolean(canWrite && name.trim() && homeGroupId && description.trim() && !busy && !fitsInvalid);
  const homeGroup = localData.groups.find((g) => g.id === homeGroupId);
  const mayNeedCount = (job?.items ?? []).length;

  const save = async () => {
    if (!canSave) {
      if (!description.trim()) setTab("details");
      return;
    }
    setBusy(true);
    try {
      const input = {
        name: name.trim(),
        homeGroupId,
        isPart,
        defaultAction,
        description: description.trim(),
        iconKey,
        plainName: plainName.trim(),
        quickJobEligible: quick,
        recordsFindings: findings,
      };
      let id = job?.id;
      if (mode === "add") {
        id = (await createJob(token, input)).item.id;
        const fits = fitPatch();
        if (Object.keys(fits).length) await updateJob(token, id, fits);
      } else if (id) {
        // Home group and form type are never sent once the job has been used.
        const { homeGroupId: _g, isPart: _p, ...always } = input;
        void _g;
        void _p;
        const patch = {
          ...(locked ? always : input),
          // Fits can change on a used job too: history keeps its own fit_at_log.
          ...fitPatch(),
        };
        await updateJob(token, id, patch);
      }
      if (id) {
        for (const relationId of removed) await removeAlsoDo(token, relationId);
        for (const l of links.filter((x) => !x.relationId)) await addAlsoDo(token, id, l.jobId, l.note);
      }
      toast.success(mode === "add" ? `${input.name} added` : `${input.name} saved`);
      onSaved();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the job");
    } finally {
      setBusy(false);
    }
  };

  const addLink = () => {
    const target = jobsById.get(newLinkJobId);
    if (!target || !newLinkNote.trim()) return;
    setLinks((prev) => [...prev, { jobId: target.id, jobName: target.name, note: newLinkNote.trim() }]);
    setNewLinkJobId("");
    setNewLinkNote("");
    setAdding(false);
  };

  const removeLink = (l: Link) => {
    if (l.relationId) setRemoved((prev) => [...prev, l.relationId!]);
    setLinks((prev) => prev.filter((x) => x !== l));
  };

  const onSupplyCreated = (s: Supply) => setLocalData((d) => ({ ...d, supplies: [...d.supplies, s] }));

  const label = "mb-2 block text-[14px] font-semibold text-[#1a1837]";
  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: "details", label: "Details" },
    { id: "fits", label: "Fits" },
    { id: "also", label: "Also do", count: links.length },
    { id: "mayneed", label: "May need", count: mayNeedCount },
  ];

  return (
    <>
      <div className="fixed inset-0 z-40 bg-[#2f2d4d]/35 backdrop-blur-md" />
      <div className="fixed inset-0 z-50 flex justify-end" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby="mm-job-drawer-title"
          className={`flex h-full w-full max-w-[600px] flex-col overflow-hidden rounded-l-[32px] bg-[#ffffff] [color-scheme:light] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] ${INK}`}
        >
          <div className="shrink-0 px-8 pb-4 pt-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-3">
                <span className={`text-[13px] font-semibold ${SOFT}`}>{mode === "add" ? "New job" : "Edit job"}</span>
                <div className="flex items-center gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#e5deff] text-[#5427e6]">
                    <span className="material-symbols-outlined" style={{ fontSize: 24 }}>{partIconKey(iconKey)}</span>
                  </span>
                  <h2 id="mm-job-drawer-title" className={`${HEAD} text-[28px] font-extrabold leading-[34px] tracking-[-0.02em]`}>
                    {mode === "add" ? name.trim() || "New job" : job?.name}
                  </h2>
                  {hv ? <HvChip /> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold text-[#ffffff]"
                    style={{ background: worldOf(homeGroup).from }}
                  >
                    <LIcon name="folder" className="text-[16px]" />
                    {homeGroup?.name ?? "—"}
                  </span>
                  <Pill tone={isPart ? "violet" : "aqua"}>{isPart ? "Part" : "Service"}</Pill>
                  <Pill tone="plain">{JOB_ACTION_LABEL[defaultAction]}</Pill>
                  {job?.opCode ? <span className={`text-[12px] font-semibold ${SOFT}`}>{job.opCode}</span> : null}
                </div>
              </div>
              <CloseX onClick={onClose} disabled={busy} />
            </div>
            <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Job parts">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`min-h-[44px] rounded-full px-5 text-[14px] font-semibold transition ${
                    tab === t.id ? "bg-[#6d4aff] text-[#ffffff] shadow-md shadow-[#5427e6]/25" : "bg-[#f6f2ff] text-[#484556] hover:text-[#1a1837]"
                  }`}
                >
                  {t.label}
                  {t.count !== undefined ? <span className="ml-1.5 opacity-80">{t.count}</span> : null}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto px-8 pb-8 pt-2">
            {tab === "details" ? (
              <div className="space-y-6">
                <div>
                  <label htmlFor="mm-job-name" className={label}>
                    Name <span className="text-[#ba1a1a]">*</span>
                  </label>
                  <input id="mm-job-name" className={FIELD} value={name} disabled={!canWrite} onChange={(e) => setName(e.target.value)} />
                  <p className={`mt-2 text-[13px] ${SOFT}`}>Name it the way a mechanic says it.</p>
                </div>

                <div>
                  <label htmlFor="mm-job-plain" className={label}>
                    Short name in the apps
                  </label>
                  <input
                    id="mm-job-plain"
                    className={FIELD}
                    value={plainName}
                    disabled={!canWrite}
                    placeholder={name.trim() || "Same as the name"}
                    onChange={(e) => setPlainName(e.target.value)}
                  />
                  <p className={`mt-2 text-[13px] ${SOFT}`}>Shown on phones where space is tight. Leave empty to use the name.</p>
                </div>

                {mode === "edit" && job ? (
                  <AlsoCalledField token={token} jobId={job.id} initial={job.alsoCalled ?? []} builtIn={job.alsoCalledBuiltIn ?? []} canWrite={canWrite} onChanged={onItemsChanged} />
                ) : null}

                <div>
                  <label htmlFor="mm-job-desc" className={label}>
                    Description <span className="text-[#ba1a1a]">*</span>
                  </label>
                  <textarea
                    id="mm-job-desc"
                    rows={3}
                    className={`${FIELD} resize-none`}
                    value={description}
                    disabled={!canWrite}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="One plain sentence: what this job is and why it's done."
                  />
                  <p className={`mt-2 text-[13px] ${!description.trim() ? "font-semibold text-[#a7391e]" : SOFT}`}>
                    {!description.trim() ? "Needed before the job can be saved. " : ""}Shown when someone taps ⓘ while logging.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="mb-2 flex items-center gap-2">
                      <label htmlFor="mm-job-group" className="text-[14px] font-semibold">
                        Home group
                      </label>
                      {locked ? <LockedTag /> : null}
                    </div>
                    <select
                      id="mm-job-group"
                      className={`${FIELD} cursor-pointer`}
                      value={homeGroupId}
                      disabled={locked || !canWrite}
                      onChange={(e) => setHomeGroupId(e.target.value)}
                    >
                      {localData.groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mm-job-action" className={label}>
                      Default action
                    </label>
                    <select
                      id="mm-job-action"
                      className={`${FIELD} cursor-pointer`}
                      value={defaultAction}
                      disabled={!canWrite}
                      onChange={(e) => setDefaultAction(e.target.value as JobAction)}
                    >
                      {JOB_ACTIONS.map((a) => (
                        <option key={a} value={a}>
                          {JOB_ACTION_LABEL[a]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {locked ? (
                  <p className={`-mt-3 flex items-start gap-1.5 text-[13px] ${SOFT}`}>
                    <LIcon name="lock" className="mt-px text-[16px]" />
                    {LOCK_REASON}
                  </p>
                ) : null}
                <p className={`-mt-3 text-[13px] ${SOFT}`}>What a mechanic usually does with this job. Saved on every log line.</p>

                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <span className="text-[14px] font-semibold">Form type</span>
                    {locked ? <LockedTag /> : null}
                  </div>
                  <div className="inline-flex rounded-full bg-[#f6f2ff] p-1" role="group" aria-label="Form type">
                    {[
                      { v: false, t: "Service" },
                      { v: true, t: "Part" },
                    ].map((o) => (
                      <button
                        key={o.t}
                        type="button"
                        aria-pressed={isPart === o.v}
                        disabled={locked || !canWrite}
                        onClick={() => setIsPart(o.v)}
                        className={`min-h-[40px] rounded-full px-6 text-[14px] font-semibold transition disabled:cursor-not-allowed ${
                          isPart === o.v ? "bg-[#e5deff] text-[#5427e6] shadow-sm" : "text-[#484556] hover:text-[#1a1837]"
                        }`}
                      >
                        {o.t}
                      </button>
                    ))}
                  </div>
                  {!locked ? (
                    <p className={`mt-2 text-[13px] ${SOFT}`}>
                      {isPart ? "Logged with quantity, price, brand and part number. Also shows in Find parts." : "Logged with a cost only."}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-3">
                  <span className="block text-[14px] font-semibold">In the apps</span>
                  <SwitchRow
                    icon="bolt"
                    title="Quick pick when logging"
                    hint="Shows in the short list mechanics see first."
                    on={quick}
                    disabled={!canWrite}
                    onChange={setQuick}
                  />
                  <SwitchRow
                    icon="fact_check"
                    title="Asks what was found"
                    hint="For checks and inspections: the mechanic notes what they found."
                    on={findings}
                    disabled={!canWrite}
                    onChange={setFindings}
                  />
                </div>

                <div>
                  <span className="mb-3 block text-[14px] font-semibold">Icon</span>
                  <div className="flex flex-wrap gap-3">
                    {iconChoices.map((k) => {
                      const on = iconKey === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          aria-label={`Icon ${k}`}
                          aria-pressed={on}
                          title={k}
                          disabled={!canWrite}
                          onClick={() => setIconKey(k)}
                          className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
                            on
                              ? "bg-[#e5deff] text-[#5427e6] ring-2 ring-[#6d4aff] ring-offset-2 ring-offset-[#ffffff]"
                              : "bg-[#f6f2ff] text-[#484556] hover:bg-[#e9e5ff] hover:text-[#1a1837]"
                          }`}
                        >
                          <span className="material-symbols-outlined" style={{ fontSize: 20, ...(on ? { fontVariationSettings: "'FILL' 1" } : {}) }}>
                            {partIconKey(k)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {tab === "fits" ? (
              <div className="space-y-5">
                {fitPt.inherit || fitFu.inherit ? (
                  <div className="flex items-start gap-3 rounded-[16px] bg-[#a2eeff]/40 p-4" data-testid="fits-inherit-banner">
                    <LIcon name="info" className="text-[20px] text-[#005e6c]" />
                    <p className="text-[14px] text-[#004e5a]">
                      {fitPt.inherit && fitFu.inherit ? (
                        <>Which cars get this job comes from the {homeGroup?.name ?? "group"} group.</>
                      ) : fitPt.inherit ? (
                        <>Powertrain follows the {homeGroup?.name ?? "group"} group; fuel is set for this job.</>
                      ) : (
                        <>Fuel follows the {homeGroup?.name ?? "group"} group; powertrain is set for this job.</>
                      )}
                    </p>
                  </div>
                ) : null}
                <FitsSection
                  kind="job"
                  token={token}
                  canWrite={canWrite}
                  jobId={mode === "edit" ? job?.id ?? null : null}
                  groupPt={homeGroup?.fitsPowertrains ?? null}
                  groupFu={homeGroup?.fitsFuels ?? null}
                  groupName={homeGroup?.name ?? ""}
                  pt={fitPt}
                  fu={fitFu}
                  onPt={setFitPt}
                  onFu={setFitFu}
                  hv={hv}
                  onHv={setHv}
                />
              </div>
            ) : null}

            {tab === "also" ? (
              <div className="space-y-4" data-testid="also-do-card">
                <div>
                  <h3 className={`${HEAD} text-[22px] font-bold`}>Also do</h3>
                  <p className={`mt-1 text-[15px] ${SOFT}`}>Other jobs a mechanic should do at the same time.</p>
                </div>
                {links.length === 0 && !adding ? (
                  <p className={`rounded-[20px] border border-dashed border-[#c9c4d9] p-4 text-[14px] ${SOFT}`}>No other jobs suggested yet.</p>
                ) : null}
                {links.map((l) => {
                  const target = jobsById.get(l.jobId);
                  return (
                    <div
                      key={l.relationId ?? `new-${l.jobId}`}
                      className="flex items-center justify-between gap-3 rounded-[20px] border border-[#c9c4d9]/40 bg-[#ffffff] p-4 shadow-sm"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <JobDot iconKey={target?.iconKey} />
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-semibold">
                            {l.jobName}
                            {target ? <span className={`ml-1 font-normal ${SOFT}`}>· {groupName.get(target.homeGroupId)}</span> : null}
                          </p>
                          <p className={`truncate text-[14px] ${SOFT}`}>{l.note}</p>
                        </div>
                      </div>
                      {canWrite ? (
                        <button type="button" className={BTN_STOP} aria-label={`Remove ${l.jobName} from Also do`} onClick={() => removeLink(l)}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  );
                })}
                {canWrite && !adding ? (
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-[20px] border border-[#c9bfff] bg-[#ffffff] text-[14px] font-semibold text-[#5427e6] transition hover:bg-[#f6f2ff]"
                  >
                    <LIcon name="add" className="text-[18px]" />
                    Add &lsquo;also do&rsquo;
                  </button>
                ) : null}
                {adding ? (
                  <div className="space-y-3 rounded-[20px] border border-[#c9c4d9]/50 bg-[#f6f2ff] p-5">
                    <label className="block text-[13px] font-semibold" htmlFor="mm-also-job">
                      Choose a job…
                    </label>
                    <select
                      id="mm-also-job"
                      className={`${FIELD} cursor-pointer bg-[#ffffff]`}
                      value={newLinkJobId}
                      onChange={(e) => setNewLinkJobId(e.target.value)}
                      aria-label="Job to suggest"
                    >
                      <option value="">Choose a job…</option>
                      {linkChoices.map((j) => {
                        const clash = inMayNeed(job, j.id);
                        return (
                          <option key={j.id} value={j.id} disabled={clash}>
                            {j.name} · {groupName.get(j.homeGroupId)}
                            {clash ? " — Already in May need" : ""}
                          </option>
                        );
                      })}
                    </select>
                    <label className="block text-[13px] font-semibold" htmlFor="mm-also-note">
                      Why do them together? e.g. The head is already off.
                    </label>
                    <input
                      id="mm-also-note"
                      className={`${FIELD} bg-[#ffffff]`}
                      value={newLinkNote}
                      onChange={(e) => setNewLinkNote(e.target.value)}
                      aria-label="Note"
                    />
                    <div className="flex justify-end gap-3">
                      <button type="button" className={BTN_CANCEL} onClick={() => setAdding(false)}>
                        Cancel
                      </button>
                      <button type="button" className={BTN_MAIN} disabled={!newLinkJobId || !newLinkNote.trim()} onClick={addLink}>
                        <LIcon name="add" className="text-[18px]" />
                        Add
                      </button>
                    </div>
                  </div>
                ) : null}
                {job?.suggestedBy.length ? (
                  <div className="space-y-2 pt-2">
                    <p className={`text-[14px] ${SOFT}`}>Other jobs that suggest this one:</p>
                    <div className="flex flex-wrap gap-2">
                      {job.suggestedBy.map((s) => (
                        <button
                          key={s.relationId}
                          type="button"
                          className="min-h-[44px] rounded-full border border-[#c9c4d9] bg-[#ffffff] px-4 text-[14px] font-semibold transition hover:bg-[#f6f2ff]"
                          onClick={() => {
                            const target = jobsById.get(s.jobId);
                            if (target) onOpenJob(target);
                          }}
                        >
                          {s.jobName}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === "mayneed" ? (
              <MayNeedSection
                token={token}
                data={localData}
                job={mode === "edit" ? job : null}
                canWrite={canWrite}
                onViewAlsoDo={() => setTab("also")}
                onChanged={() => onItemsChanged?.()}
                onSupplyCreated={onSupplyCreated}
              />
            ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-4 border-t border-[#e9e5ff] bg-[#ffffff] px-8 py-6">
            <div>
              {mode === "edit" && job && canWrite && onRetire ? (
                <button type="button" className={BTN_STOP} onClick={() => onRetire(job)} disabled={busy}>
                  <LIcon name="archive" className="text-[18px]" />
                  Retire job
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={onClose} disabled={busy} className={BTN_CANCEL}>
                Cancel
              </button>
              {canWrite ? (
                <button type="button" className={BTN_MAIN} disabled={!canSave} onClick={() => void save()}>
                  <LIcon name="check" className="text-[18px]" />
                  {busy ? "Saving…" : mode === "add" ? "Add job" : "Save job"}
                </button>
              ) : null}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}

function LockedTag() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#f0ebff] px-2.5 py-0.5 text-[12px] font-semibold text-[#484556]">
      <LIcon name="lock" className="text-[14px]" />
      Locked
    </span>
  );
}

/** "Also called": other names for the same job (saved at once, shared with parts and manual matching). */
function AlsoCalledField({
  token,
  jobId,
  initial,
  builtIn: builtInStart,
  canWrite,
  onChanged,
}: {
  token: string;
  jobId: string;
  initial: string[];
  builtIn: string[];
  canWrite: boolean;
  onChanged?: () => void;
}) {
  const [names, setNames] = useState(initial);
  const [builtIn, setBuiltIn] = useState(() => new Set(builtInStart));
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<JobNames>, done: string) => {
    setBusy(true);
    try {
      const res = await fn();
      setNames(res.alsoCalled);
      setBuiltIn(new Set(res.alsoCalledBuiltIn ?? []));
      toast.success(done);
      onChanged?.();
      return true;
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save that");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const term = draft.trim();
    if (!term) return;
    if (await run(() => addAlsoCalled(token, jobId, term), "Name added")) setDraft("");
  };

  return (
    <div>
      <span className={`mb-2 block text-[14px] font-semibold ${INK}`}>Also called</span>
      <div className="flex flex-wrap items-center gap-2">
        {names.length === 0 ? <span className={`text-[14px] ${SOFT}`}>No other names yet.</span> : null}
        {names.map((n) => builtIn.has(n) ? (
          <span
            key={n}
            title="Roam uses this name to find parts and manual pages, so it can't be removed here."
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#eef0f6] px-3 text-[14px] font-medium text-[#434655]"
          >
            <LIcon name="lock" className="text-[14px]" />
            {n}
          </span>
        ) : (
          <span key={n} className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#e5deff] pl-3 pr-1 text-[14px] font-medium text-[#5427e6]">
            {n}
            {canWrite ? (
              <button
                type="button"
                aria-label={`Remove ${n}`}
                disabled={busy}
                onClick={() => void run(() => removeAlsoCalled(token, jobId, n), "Name removed")}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[#d4c9ff]"
              >
                <LIcon name="close" className="text-[16px]" />
              </button>
            ) : null}
          </span>
        ))}
      </div>
      {canWrite ? (
        <div className="mt-3 flex gap-2">
          <input
            aria-label="Another name for this job"
            className={FIELD}
            value={draft}
            disabled={busy}
            placeholder="e.g. air cleaner element"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void add();
              }
            }}
          />
          <button type="button" className={`${BTN_MAIN} shrink-0`} disabled={busy || !draft.trim()} onClick={() => void add()}>
            <LIcon name="add" className="text-[18px]" />
            Add
          </button>
        </div>
      ) : null}
      <p className={`mt-2 text-[13px] ${SOFT}`}>
        Other words people use for this job. Searching any of them finds it, and parts and manuals that use them match to it.
      </p>
    </div>
  );
}
