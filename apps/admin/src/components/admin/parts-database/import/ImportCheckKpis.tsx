// Stitch: Add parts screen 19 (Bulk upload: check rows summary tiles).
export function ImportCheckKpis({ valid, total, errors }: { valid: number; total: number; errors: number }) {
  const pct = total ? Math.round((100 * valid) / total) : 0;
  const tile = "flex flex-col gap-1 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 shadow-[var(--pdb-shadow)]";
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className={tile}>
        <span className="text-[14px] text-[var(--pdb-muted)]">Ready to import</span>
        <span className="pdb-num text-[24px] text-[var(--pdb-text)]">{pct}%</span>
        <span className="text-[14px] text-[var(--pdb-muted)]">
          {valid} of {total} rows are ready
        </span>
      </div>
      <div className={tile}>
        <span className="text-[14px] text-[var(--pdb-muted)]">Problems</span>
        <span className={`pdb-num text-[24px] ${errors ? "text-[var(--pdb-warn)]" : "text-[var(--pdb-text)]"}`}>{errors}</span>
        <span className="text-[14px] text-[var(--pdb-muted)]">{errors ? "These rows are left out" : "Nothing to fix"}</span>
      </div>
    </div>
  );
}
