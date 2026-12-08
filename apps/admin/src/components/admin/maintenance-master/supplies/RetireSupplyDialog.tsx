/**
 * Retire a supply (Stitch docs/stitch/supplies-library-dominion Screen 6). Behaviour unchanged:
 * retire hides it from May need and logging; the job links stay, so Restore puts it back.
 */
import { useState, type ReactNode } from "react";
import { retireSupply, type Job, type Supply } from "../jobs/jobsApi";
import { BTN_GLASS, HEAD, INK, LIcon, SOFT } from "../jobs/jobsLook";

type Props = {
  token: string;
  supply: Supply;
  /** Active jobs listing this supply in May need. */
  jobs: Job[];
  onClose: () => void;
  onRetired: (s: Supply, hiddenFromJobs: number) => void;
};

export function RetireSupplyDialog({ token, supply, jobs, onClose, onRetired }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await retireSupply(token, supply.id);
      onRetired(res.item, res.hiddenFromJobs);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't retire this supply.");
      setBusy(false);
    }
  };

  const active = jobs.filter((j) => j.status === "active");
  const names =
    active.length <= 3
      ? active.map((j) => j.name).join(", ")
      : `${active
          .slice(0, 3)
          .map((j) => j.name)
          .join(", ")} and ${active.length - 3} more`;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#2f2d4d]/40 p-4 backdrop-blur-md"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (!busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mm-retire-supply-title"
        className={`w-full max-w-[520px] rounded-[32px] bg-[#ffffff] p-8 [color-scheme:light] shadow-[0_32px_64px_-16px_rgba(225,29,72,0.35)] ${INK}`}
      >
        <span
          className="flex h-12 w-12 items-center justify-center rounded-full text-[#ffffff] shadow-md"
          style={{ background: "linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)" }}
        >
          <LIcon name="archive" fill className="text-[24px]" />
        </span>
        <h2 id="mm-retire-supply-title" className={`${HEAD} mt-5 text-[24px] font-bold leading-8`}>
          Retire {supply.name}?
        </h2>
        <p className={`mt-1 text-[15px] ${SOFT}`}>You can restore it at any time.</p>

        <div className="mt-6 space-y-3">
          <Impact icon="visibility_off" tone="bg-[#fff3d6] text-[#b45309]">
            {active.length === 0
              ? "Not on the May need list of any job."
              : `Hidden from the May need list of ${active.length} job${active.length === 1 ? "" : "s"} (${names}) until restored.`}
          </Impact>
          <Impact icon="smartphone" tone="bg-[#f1f5f9] text-[#475569]">
            Hidden from logging in Roam Fleet.
          </Impact>
          <Impact icon="shield" tone="bg-[#e5deff] text-[#5427e6]">
            Past service logs keep the name — nothing is erased.
          </Impact>
        </div>

        {error ? (
          <p role="alert" className="mt-4 rounded-[16px] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#9f1239]">
            {error}
          </p>
        ) : null}

        <div className="mt-8 flex items-center justify-end gap-3">
          <button type="button" className={BTN_GLASS} onClick={onClose} disabled={busy}>
            Keep it
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#f43f5e] to-[#e11d48] px-6 text-[14px] font-semibold text-[#ffffff] shadow-[0_12px_28px_-6px_rgba(225,29,72,0.45)] transition hover:brightness-105 disabled:opacity-50"
          >
            <LIcon name="archive" className="text-[18px]" />
            {busy ? "Retiring…" : "Retire supply"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Impact({ icon, tone, children }: { icon: string; tone: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 rounded-[20px] bg-[#f6f2ff]/80 p-4">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${tone}`}>
        <LIcon name={icon} fill className="text-[18px]" />
      </span>
      <p className="min-w-0 flex-1 pt-1.5 text-[14px] leading-snug">{children}</p>
    </div>
  );
}
