/**
 * Compare look-alike jobs. Look: docs/stitch/jobs-library-dominion screen 11. Content: review §3 Screen 11 (E2) —
 * side-by-side cards, Retire either one (Retire dialog), "They're different — don't show this pair again" (saved on
 * the server), Next pair, pair counter. Pairs come from the server (jobs payload lookAlikes).
 * "Same job — keep this one": the other job's name becomes another name for this one ("Also called"), its links move
 * over and it retires; a toast offers Undo.
 */
import { useState } from "react";
import { toast } from "sonner";
import { dismissLookAlike, JOB_ACTION_LABEL, mergeJobInto, undoJobMerge, type Job, type JobAction, type JobsPayload } from "./jobsApi";
import { whereItSits } from "./jobsModel";
import { BTN_CANCEL, BTN_GLASS, BTN_MAIN, BTN_STOP, CloseX, GlassDialog, HEAD, LIcon, Pill, SOFT } from "./jobsLook";
import { partIconKey } from "../MmChips";

export function CompareDialog({
  token,
  data,
  canWrite,
  onClose,
  onRetire,
  onChanged,
}: {
  token: string;
  data: JobsPayload;
  canWrite: boolean;
  onClose: () => void;
  onRetire: (job: Job) => void;
  onChanged: () => void;
}) {
  const byId = new Map(data.jobs.map((j) => [j.id, j]));
  const pairs = data.lookAlikes.filter((p) => byId.get(p.aId)?.status === "active" && byId.get(p.bId)?.status === "active");
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [keeping, setKeeping] = useState<Job | null>(null);
  const at = Math.min(i, Math.max(0, pairs.length - 1));
  const pair = pairs[at];
  const a = pair ? byId.get(pair.aId) : undefined;
  const b = pair ? byId.get(pair.bId) : undefined;

  const dismiss = async () => {
    if (!a || !b) return;
    setBusy(true);
    try {
      await dismissLookAlike(token, a.id, b.id);
      toast.success("Marked as different");
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save that");
    } finally {
      setBusy(false);
    }
  };

  const other = keeping && a && b ? (keeping.id === a.id ? b : a) : null;

  const merge = async () => {
    if (!keeping || !other) return;
    setBusy(true);
    try {
      const res = await mergeJobInto(token, other.id, keeping.id);
      const kept = keeping.name;
      const gone = other.name;
      setKeeping(null);
      toast.success(res.aliasAdded === false ? `${gone} is merged into ${kept}` : `${gone} is now another name for ${kept}`, {
        description: [
          res.aliasAdded === false ? `The name "${gone}" is already used by another job, so it wasn't added as another name.` : "",
          res.skipped
            ? `${res.moved} links moved. ${res.skipped} were already on ${kept} and stay on the retired job.`
            : `${res.moved} link${res.moved === 1 ? "" : "s"} moved. ${gone} is retired; old service logs keep it.`,
        ].filter(Boolean).join(" "),
        duration: 12000,
        action: {
          label: "Undo",
          onClick: () => {
            void undoJobMerge(token, res.mergeId)
              .then(() => {
                toast.success(`${gone} is back as its own job`);
                onChanged();
              })
              .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Couldn't undo"));
          },
        },
      });
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't merge them");
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassDialog labelledBy="mm-compare-title" onClose={onClose} busy={busy} width={1100}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[720px]">
          <h2 id="mm-compare-title" className={`${HEAD} text-[34px] font-extrabold leading-[42px] tracking-[-0.02em]`}>
            {pair ? "These two look alike" : "No look-alike jobs left"}
          </h2>
          <p className={`mt-2 text-[17px] leading-7 ${SOFT}`}>
            If they are the same job, keep one. The other name is saved as another name for it, so searches and parts
            lists still find it. Old service logs keep both.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {pairs.length > 1 ? (
            <div className="flex items-center gap-2 rounded-full bg-[#f6f2ff] p-1.5">
              <button
                type="button"
                aria-label="Previous pair"
                disabled={at === 0}
                onClick={() => setI(at - 1)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#ffffff] shadow-sm disabled:opacity-40"
              >
                <LIcon name="chevron_left" className="text-[18px]" />
              </button>
              <span className="px-2 text-[15px] font-semibold">
                Pair {at + 1} of {pairs.length}
              </span>
              <button
                type="button"
                aria-label="Next pair"
                disabled={at >= pairs.length - 1}
                onClick={() => setI(at + 1)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#ffffff] shadow-sm disabled:opacity-40"
              >
                <LIcon name="chevron_right" className="text-[18px]" />
              </button>
            </div>
          ) : null}
          <CloseX onClick={onClose} disabled={busy} />
        </div>
      </div>

      {a && b ? (
        <>
          <div className="relative mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
            <JobCard job={a} other={b} data={data} canWrite={canWrite && !busy} onRetire={onRetire} onKeep={setKeeping} />
            <JobCard job={b} other={a} data={data} canWrite={canWrite && !busy} onRetire={onRetire} onKeep={setKeeping} />
            <span
              className="absolute left-1/2 top-1/2 hidden h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-[#ffffff] text-[24px] font-bold text-[#ffffff] shadow-lg md:flex"
              style={{ background: "#fb7c55" }}
              aria-hidden
            >
              ≈
            </span>
          </div>
          {keeping && other ? (
            <div
              role="alertdialog"
              aria-labelledby="mm-merge-confirm-title"
              className="mt-8 flex flex-col gap-4 rounded-[24px] border border-[#c9bfff] bg-[#f6f2ff] p-6"
            >
              <h3 id="mm-merge-confirm-title" className={`${HEAD} text-[20px] font-bold`}>
                Keep {keeping.name}?
              </h3>
              <ul className={`list-disc space-y-1 pl-5 text-[15px] ${SOFT}`}>
                <li>
                  &ldquo;{other.name}&rdquo; becomes another name for {keeping.name}. Searching either name finds it.
                </li>
                <li>Its car schedules, parts, May need items and section spots move to {keeping.name}.</li>
                <li>{other.name} is retired. Old service logs keep it, and you can undo this.</li>
              </ul>
              <div className="flex flex-wrap justify-end gap-3">
                <button type="button" className={BTN_CANCEL} onClick={() => setKeeping(null)} disabled={busy}>
                  Cancel
                </button>
                <button type="button" className={BTN_MAIN} onClick={() => void merge()} disabled={busy}>
                  <LIcon name="merge" className="text-[18px]" />
                  {busy ? "Merging…" : `Merge into ${keeping.name}`}
                </button>
              </div>
            </div>
          ) : null}
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
            {canWrite ? (
              <button type="button" className={BTN_GLASS} onClick={() => void dismiss()} disabled={busy}>
                They&apos;re different — don&apos;t show this pair again
              </button>
            ) : (
              <span />
            )}
            {at < pairs.length - 1 ? (
              <button type="button" className={BTN_GLASS} onClick={() => setI(at + 1)}>
                Next pair ›
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p className={`mt-6 text-[15px] ${SOFT}`}>Every pair has been sorted.</p>
      )}
    </GlassDialog>
  );
}

function JobCard({
  job,
  other,
  data,
  canWrite,
  onRetire,
  onKeep,
}: {
  job: Job;
  other: Job;
  data: JobsPayload;
  canWrite: boolean;
  onRetire: (job: Job) => void;
  onKeep: (job: Job) => void;
}) {
  const sameKind = job.isPart === other.isPart;
  const group = data.groups.find((g) => g.id === job.homeGroupId)?.name ?? "—";
  const desc = String(job.description ?? "").trim();
  const mayNeed = (job.items ?? []).length;
  const rows: Array<[string, React.ReactNode]> = [
    ["Group", group],
    ["Type", `${job.isPart ? "Part" : "Service"} · ${JOB_ACTION_LABEL[job.defaultAction as JobAction] ?? job.defaultAction}`],
    ["Description", desc ? desc : <Pill tone="coral">None yet</Pill>],
    ["Short name in the apps", job.plainName || job.name],
    ["Icon", job.iconKey ?? "—"],
    ["In a section", whereItSits(data, job) ?? "No"],
    ["May need", mayNeed ? `${mayNeed} item${mayNeed === 1 ? "" : "s"}` : "None"],
    ["Used in the apps", job.used ? "Yes" : "No"],
  ];
  if (job.alsoCalled?.length) rows.splice(4, 0, ["Also called", job.alsoCalled.join(", ")]);
  return (
    <div className="flex flex-col rounded-[28px] border border-[#e9e5ff] bg-[#f6f2ff]/70 p-7">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#a2eeff] text-[#005e6c]">
          <span className="material-symbols-outlined" style={{ fontSize: 26 }}>{partIconKey(job.iconKey)}</span>
        </span>
        <h3 className={`${HEAD} text-[26px] font-bold leading-8`}>{job.name}</h3>
      </div>
      <dl className="mt-6 flex-1 space-y-4">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-6">
            <dt className={`shrink-0 text-[15px] ${SOFT}`}>{k}</dt>
            <dd className="text-right text-[15px] font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      {canWrite ? (
        <div className="mt-8 flex flex-col gap-3">
          <button
            type="button"
            className={`${BTN_MAIN} w-full justify-center`}
            onClick={() => onKeep(job)}
            disabled={!sameKind}
            title={sameKind ? undefined : "One is a part and one is a service, so they can't be merged."}
          >
            <LIcon name="merge" className="text-[18px]" />
            Same job — keep this one
          </button>
          {!sameKind ? <p className={`text-center text-[13px] ${SOFT}`}>One is a part and one is a service, so they can&apos;t be merged.</p> : null}
          <button type="button" className={`${BTN_STOP} w-full`} onClick={() => onRetire(job)}>
            Retire {job.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}
