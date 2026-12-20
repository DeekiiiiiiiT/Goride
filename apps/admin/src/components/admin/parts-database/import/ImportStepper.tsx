// Stitch: Add parts bulk upload step rail (A16–A21). One rail for every step; plain words only.
import { PIcon } from "../kit/pdbKit";

const STEPS = [
  { n: 1 as const, title: "Choose an area" },
  { n: 2 as const, title: "Upload" },
  { n: 3 as const, title: "Check rows" },
  { n: 4 as const, title: "Done" },
];

function stepDetail(step: 1 | 2 | 3 | 4, itemN: number, areaName?: string, fileName?: string) {
  if (itemN === 1 && step > 1 && areaName) return areaName;
  if (itemN === 2 && step > 2 && fileName) return fileName;
  return null;
}

export function ImportStepper({
  step,
  areaName,
  fileName,
}: {
  step: 1 | 2 | 3 | 4;
  areaName?: string;
  fileName?: string;
}) {
  const current = STEPS.find((s) => s.n === step) ?? STEPS[0];
  return (
    <nav
      aria-label="Bulk upload steps"
      className="w-full rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)] md:p-5"
    >
      {/* Phone: the current step and a progress bar. */}
      <div className="flex flex-col gap-2 md:hidden">
        <p className="text-[14px] text-[var(--pdb-muted)]">
          Step {step} of {STEPS.length}
        </p>
        <p className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">{current.title}</p>
        <div className="flex gap-1.5" aria-hidden>
          {STEPS.map((s) => (
            <span key={s.n} className={`h-1.5 flex-1 rounded-full ${s.n <= step ? "bg-[var(--pdb-primary)]" : "bg-[var(--pdb-raised)]"}`} />
          ))}
        </div>
      </div>

      {/* Tablet and desktop: all four steps in a row. */}
      <ol className="hidden items-stretch gap-2 md:flex">
        {STEPS.map((item, idx) => {
          const active = step === item.n;
          const done = step > item.n;
          const detail = stepDetail(step, item.n, areaName, fileName);
          return (
            <li key={item.n} className="flex min-w-0 flex-1 items-center gap-2" aria-current={active ? "step" : undefined}>
              <div className={`flex min-w-0 flex-1 items-center gap-3 rounded-[16px] px-3 py-2.5 ${active ? "bg-[var(--pdb-tint)]" : ""}`}>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[14px] font-bold ${
                    active
                      ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]"
                      : done
                        ? "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"
                        : "bg-[var(--pdb-raised)] text-[var(--pdb-faint)]"
                  }`}
                >
                  {done ? <PIcon name="check" className="text-[18px]" /> : item.n}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span
                    className={`truncate text-[15px] font-semibold ${
                      active ? "text-[var(--pdb-accent)]" : done ? "text-[var(--pdb-text)]" : "text-[var(--pdb-muted)]"
                    }`}
                  >
                    {item.title}
                  </span>
                  {detail ? <span className="truncate text-[14px] text-[var(--pdb-muted)]">{detail}</span> : null}
                </span>
              </div>
              {idx < STEPS.length - 1 ? <span className="h-0.5 w-4 shrink-0 bg-[var(--pdb-border)]" aria-hidden /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
