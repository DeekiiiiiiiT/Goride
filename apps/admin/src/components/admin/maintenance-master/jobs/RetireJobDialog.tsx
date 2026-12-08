/** Retire job dialog. Look: docs/stitch/jobs-library-dominion screen 10. Content kept: the four lines, Keep it / Retire job. */
import { useState } from "react";
import { toast } from "sonner";
import { retireJob, type Job, type JobsPayload } from "./jobsApi";
import { sectionsOfJob } from "./jobsModel";
import { BTN_GLASS, GlassDialog, HEAD, LIcon, SOFT } from "./jobsLook";

export function RetireJobDialog({
  token,
  data,
  job,
  onClose,
  onRetired,
}: {
  token: string;
  data: JobsPayload;
  job: Job;
  onClose: () => void;
  onRetired: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const sections = sectionsOfJob(data, job.id);
  const links = job.alsoDo.length + job.suggestedBy.length;

  const confirm = async () => {
    setBusy(true);
    try {
      await retireJob(token, job.id);
      toast.success(`${job.name} retired`);
      onRetired();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't retire");
    } finally {
      setBusy(false);
    }
  };

  const lines: Array<{ icon: string; title: string; text: string }> = [
    { icon: "visibility_off", title: "Hidden from logging in the apps", text: "No one can pick it when logging." },
    {
      icon: "content_cut",
      title: `Removed from ${sections.length} section${sections.length === 1 ? "" : "s"}`,
      text: sections.length ? `It's taken out of ${sections.map((s) => s.name).join(", ")}.` : "It isn't in any section.",
    },
    {
      icon: "link_off",
      title: `Removed from ${links} 'also do' link${links === 1 ? "" : "s"}`,
      text: `It's taken out of ${links} link${links === 1 ? "" : "s"}, both ways.`,
    },
    { icon: "history", title: "Old service logs keep it", text: "Past service logs still show it." },
  ];

  return (
    <GlassDialog labelledBy="mm-retire-job-title" onClose={onClose} busy={busy} width={600}>
      <div className="flex flex-col items-center text-center">
        <span
          className="flex h-[72px] w-[72px] items-center justify-center rounded-full text-[#ffffff] shadow-[0_12px_28px_-6px_rgba(249,115,22,0.55)]"
          style={{ background: "linear-gradient(135deg,#f97316 0%,#c2410c 100%)" }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 34 }}>inventory_2</span>
        </span>
        <h2 id="mm-retire-job-title" className={`${HEAD} mt-5 text-[28px] font-extrabold leading-9 tracking-[-0.02em]`}>
          Retire {job.name}?
        </h2>
      </div>
      <ul className="mt-6 space-y-5 rounded-[24px] bg-[#f6f2ff] p-6">
        {lines.map((l) => (
          <li key={l.title} className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#ffffff] text-[#5427e6] shadow-sm">
              <LIcon name={l.icon} className="text-[22px]" />
            </span>
            <span>
              <span className="block text-[17px] font-semibold">{l.title}</span>
              <span className={`block text-[15px] ${SOFT}`}>{l.text}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex items-center justify-between gap-3">
        <button type="button" className={BTN_GLASS} onClick={onClose} disabled={busy}>
          Keep it
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void confirm()}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-[16px] px-6 text-[16px] font-semibold text-[#ffffff] shadow-[0_12px_28px_-6px_rgba(249,115,22,0.5)] transition hover:brightness-105 disabled:opacity-50"
          style={{ background: "linear-gradient(90deg,#fb7c55 0%,#c2410c 100%)" }}
        >
          <LIcon name="archive" className="text-[20px]" />
          {busy ? "Retiring…" : "Retire job"}
        </button>
      </div>
    </GlassDialog>
  );
}
