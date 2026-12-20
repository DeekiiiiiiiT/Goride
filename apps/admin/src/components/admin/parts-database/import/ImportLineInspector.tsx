// Stitch: Add parts screen 20 (Bulk upload: row details sheet).
import { Btn, Chip, CloseX, CouldNotLoad, Sheet } from "../kit/pdbKit";

export type ImportRowInspectPayload = {
  lineNo?: number;
  status?: string;
  action?: string;
  issues?: Array<{ code?: string; message?: string }>;
  raw?: Record<string, unknown>;
  normalized?: Record<string, unknown>;
  schemaValidation?: { passed?: boolean; issues?: unknown[] };
  fitmentAttributes?: Record<string, unknown>;
  crossReferences?: unknown[];
  error?: string;
};

function plainKey(key: string) {
  const t = key.replace(/_/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function plainValue(v: unknown): string {
  if (v == null || v === "") return "—";
  if (Array.isArray(v)) return v.map(plainValue).join(", ");
  if (typeof v === "object") {
    return Object.entries(v as Record<string, unknown>)
      .map(([k, val]) => `${plainKey(k)}: ${plainValue(val)}`)
      .join(" · ");
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export function ImportLineInspector({
  lineNo,
  payload,
  loading,
  onDismiss,
  onRetry,
  onCheckRow,
}: {
  lineNo: number;
  payload: ImportRowInspectPayload | null;
  loading?: boolean;
  onDismiss: () => void;
  onRetry?: () => void;
  onCheckRow?: () => void;
}) {
  const schema = payload?.schemaValidation;
  const refs = Array.isArray(payload?.crossReferences) ? payload.crossReferences : [];
  const facts = Object.entries(payload?.fitmentAttributes ?? {});
  const schemaIssues = (schema?.issues as Array<{ code?: string; message?: string }> | undefined) ?? [];

  return (
    <Sheet
      label={`Row ${lineNo} details`}
      onClose={onDismiss}
      width={520}
      footer={
        <>
          <Btn onClick={onDismiss}>Close</Btn>
          {onCheckRow ? (
            <Btn kind="primary" icon="sync" onClick={onCheckRow}>
              Check row again
            </Btn>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[14px]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="pdb-head text-[20px] font-bold text-[var(--pdb-text)]">Row {lineNo} details</h2>
          <CloseX onClick={onDismiss} />
        </div>
          {loading ? (
            <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-3">
              <div className="pdb-skel h-20 rounded-[16px]" />
              <div className="pdb-skel h-32 rounded-[16px]" />
            </div>
          ) : payload?.error ? (
            onRetry ? (
              <CouldNotLoad onRetry={onRetry} />
            ) : (
              <p role="alert" className="text-[var(--pdb-danger)]">{payload.error}</p>
            )
          ) : payload ? (
            <>
              <section className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4">
                <h3 className="pdb-head text-[15px] font-bold text-[var(--pdb-text)]">Checks</h3>
                <div>{schema?.passed ? <Chip tone="ok" icon="check">All checks passed</Chip> : <Chip tone="warn" icon="error">Some checks failed</Chip>}</div>
                {schemaIssues.map((issue, i) => (
                  <p key={i} className="text-[var(--pdb-muted)]">{issue.message ?? issue.code}</p>
                ))}
              </section>
              <section className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4">
                <h3 className="pdb-head text-[15px] font-bold text-[var(--pdb-text)]">Car match</h3>
                {facts.length === 0 ? (
                  <p className="text-[var(--pdb-muted)]">Nothing found for this row.</p>
                ) : (
                  <dl className="flex flex-col gap-2">
                    {facts.map(([k, v]) => (
                      <div key={k} className="flex flex-wrap justify-between gap-2">
                        <dt className="text-[var(--pdb-muted)]">{plainKey(k)}</dt>
                        <dd className="text-right font-semibold text-[var(--pdb-text)]">{plainValue(v)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
              <section className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4">
                <h3 className="pdb-head text-[15px] font-bold text-[var(--pdb-text)]">Other numbers for this part</h3>
                {refs.length === 0 ? (
                  <p className="text-[var(--pdb-muted)]">None</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {refs.slice(0, 8).map((ref, i) => (
                      <li key={i} className="rounded-[12px] bg-[var(--pdb-raised)] px-3 py-2 text-[var(--pdb-text)]">
                        {plainValue(ref)}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : null}
      </div>
    </Sheet>
  );
}
