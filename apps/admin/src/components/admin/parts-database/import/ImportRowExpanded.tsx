// Stitch: Add parts screen 20 (Bulk upload: row details). F-20: dead buttons and the fake override box removed.
import { PartsButton } from "../PartsButton";

export function ImportRowExpanded({
  issues,
  onCheckRow,
}: {
  issues: Array<{ code?: string; message?: string }>;
  onCheckRow?: () => void;
}) {
  const code = issues[0]?.code;
  const message =
    code === "DIFFERS_FROM_CONFIRMED"
      ? "This differs from a confirmed part, so only the car match is added."
      : code === "DISAMBIGUATION_REQ"
        ? `More than one car matches this row. ${issues[0]?.message ?? ""}`.trim()
        : issues[0]?.message ?? "No extra detail.";
  return (
    <div className="flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4 text-[14px] text-[var(--pdb-text)]">
      <p>{message}</p>
      {issues.length > 1 ? (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] text-[var(--pdb-muted)]">
          {issues.slice(1).map((it, i) => <li key={i}>{it.message ?? it.code}</li>)}
        </ul>
      ) : null}
      {onCheckRow ? (
        <div><PartsButton variant="secondary" onClick={onCheckRow}>Check row again</PartsButton></div>
      ) : null}
    </div>
  );
}
