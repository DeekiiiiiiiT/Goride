/**
 * Add a job to a section. Look: docs/stitch/jobs-library-dominion screen 9. Content: review §3 Screen 9 — this
 * group's sections by section group with job counts; a job sits in one section per group, so a section that already
 * holds it is not offered. Saves with setSectionJobs(section, [...jobIds, jobId]).
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { setSectionJobs, type Job, type JobsPayload } from "./jobsApi";
import { BTN_CANCEL, BTN_MAIN, CloseX, GlassDialog, HEAD, LIcon, SOFT } from "./jobsLook";
import { sectionIcon } from "./JobsTab";

export function AddToSectionDialog({
  token,
  data,
  job,
  onClose,
  onAdded,
}: {
  token: string;
  data: JobsPayload;
  job: Job;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const groupName = data.groups.find((g) => g.id === job.homeGroupId)?.name ?? "this group";
  const sgs = useMemo(
    () =>
      data.sectionGroups
        .filter((sg) => sg.groupId === job.homeGroupId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((sg) => ({ ...sg, sections: [...sg.sections].sort((a, b) => a.sortOrder - b.sortOrder).filter((s) => !s.jobIds.includes(job.id)) }))
        .filter((sg) => sg.sections.length > 0),
    [data.sectionGroups, job.homeGroupId, job.id],
  );
  const [picked, setPicked] = useState<string>(sgs[0]?.sections[0]?.id ?? "");

  const add = async () => {
    const section = sgs.flatMap((sg) => sg.sections).find((s) => s.id === picked);
    if (!section) return;
    setBusy(true);
    try {
      await setSectionJobs(token, section.id, [...section.jobIds, job.id]);
      toast.success(`${job.name} added to ${section.name}`);
      onAdded();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't add it to the section");
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassDialog labelledBy="mm-add-to-section-title" onClose={onClose} busy={busy} width={700}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="mm-add-to-section-title" className={`${HEAD} text-[28px] font-extrabold leading-9 tracking-[-0.02em]`}>
            Add {job.name} to a section
          </h2>
          <p className={`mt-2 text-[15px] ${SOFT}`}>
            Pick where a mechanic would look for it. A job sits in one {groupName} section only.
          </p>
        </div>
        <CloseX onClick={onClose} disabled={busy} />
      </div>

      {sgs.length === 0 ? (
        <p className={`mt-6 rounded-[20px] border border-dashed border-[#c9c4d9] p-5 text-[15px] ${SOFT}`}>
          {groupName} has no sections to put it in yet. Add one in Manage sections.
        </p>
      ) : (
        <div className="mt-6 max-h-[60vh] space-y-5 overflow-y-auto pr-1" role="radiogroup" aria-label="Section">
          {sgs.map((sg) => (
            <div key={sg.id} className="space-y-3">
              <p className={`px-1 text-[13px] font-semibold uppercase tracking-[0.08em] ${SOFT}`}>{sg.name}</p>
              {sg.sections.map((s) => {
                const on = picked === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setPicked(s.id)}
                    className={`flex min-h-[64px] w-full items-center gap-4 rounded-[20px] border px-4 text-left transition ${
                      on ? "border-[#6d4aff] bg-[#f6f2ff]" : "border-[#c9c4d9]/60 bg-[#ffffff] hover:bg-[#f6f2ff]/60"
                    }`}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e5deff] text-[#5427e6]">
                      <LIcon name={sectionIcon(s.iconKey)} className="text-[20px]" />
                    </span>
                    <span className="flex-1 text-[17px]">
                      <span className="font-semibold">{s.name}</span>
                      <span className={SOFT}>
                        {" "}
                        · {s.jobIds.length} job{s.jobIds.length === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${on ? "border-[#6d4aff]" : "border-[#797588]"}`}
                      aria-hidden
                    >
                      {on ? <span className="h-3 w-3 rounded-full bg-[#6d4aff]" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div className="mt-8 flex items-center justify-between gap-3">
        <button type="button" className={BTN_CANCEL} onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className={BTN_MAIN} onClick={() => void add()} disabled={busy || !picked}>
          <LIcon name="check" className="text-[18px]" />
          {busy ? "Adding…" : "Add to section"}
        </button>
      </div>
    </GlassDialog>
  );
}
