import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { fetchChecklist, fetchSpecKeys, saveSpec } from "../parts-database/partsDatabaseApi";
import { Btn, Card, FIELD, InfoTip } from "../parts-database/kit/pdbKit";

type SpecRow = {
  specKey?: string;
  label?: string;
  unit?: string | null;
  value?: string | null;
  source?: string | null;
};

/** Quick look → part-search specs for one car version (powers "By size or spec" when adding parts). */
export function VehicleCarSpecsSection({ variantId }: { variantId: string }) {
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ["spec-keys"], queryFn: fetchSpecKeys });
  const checklist = useQuery({
    queryKey: ["variant-checklist-specs", variantId],
    queryFn: () => fetchChecklist(variantId),
  });

  const [specKey, setSpecKey] = useState("");
  const [value, setValue] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");

  const existing = ((checklist.data?.specs as SpecRow[] | undefined) ?? []).filter((s) => s.value);

  const save = useMutation({
    mutationFn: () =>
      saveSpec({
        variantId,
        specKey,
        value: value.trim(),
        scope: "variant",
        evidenceUrl: evidenceUrl.trim(),
      }),
    onSuccess: () => {
      toast.success("Spec saved");
      setValue("");
      setEvidenceUrl("");
      void qc.invalidateQueries({ queryKey: ["variant-checklist-specs", variantId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save the spec"),
  });

  const selected = keys.data?.items?.find((k) => k.key === specKey);
  const label = "text-[13px] font-semibold text-[var(--pdb-muted)]";

  return (
    <Card testId="quick-look-part-specs">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-[17px] font-bold text-[var(--pdb-text)]">Specs for finding parts</h3>
        <InfoTip text='These values power "By size or spec" when adding parts. Each value needs a https source link.' />
      </div>
      {checklist.isLoading ? (
        <div className="pdb-skel mb-4 h-12 rounded-[12px]" />
      ) : existing.length > 0 ? (
        <ul className="mb-4 flex flex-col divide-y divide-[var(--pdb-border)]">
          {existing.map((row) => (
            <li key={String(row.specKey)} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[14px]">
              <span className="font-semibold text-[var(--pdb-text)]">{row.label ?? row.specKey}</span>
              <span className="pdb-num text-[var(--pdb-text)]">
                {row.value}
                {row.unit ? ` ${row.unit}` : ""}
              </span>
              {row.source ? (
                <Btn kind="quiet" icon="open_in_new" onClick={() => window.open(row.source ?? "", "_blank", "noopener,noreferrer")}>
                  Source
                </Btn>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-[14px] text-[var(--pdb-muted)]">No spec values on file yet.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className={label}>Spec</span>
          <select className={FIELD} value={specKey} onChange={(e) => setSpecKey(e.target.value)}>
            <option value="">Choose…</option>
            {(keys.data?.items ?? []).map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
                {k.unit ? ` (${k.unit})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={label}>Value{selected?.unit ? ` (${selected.unit})` : ""}</span>
          <input className={FIELD} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Value" />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2 lg:col-span-1">
          <span className={label}>Source link</span>
          <input className={FIELD} value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://…" />
        </label>
        <div className="flex items-end">
          <Btn
            kind="primary"
            className="w-full"
            busy={save.isPending}
            disabled={!specKey || !value.trim() || !evidenceUrl.trim().startsWith("https://") || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : "Save spec"}
          </Btn>
        </div>
      </div>
    </Card>
  );
}
