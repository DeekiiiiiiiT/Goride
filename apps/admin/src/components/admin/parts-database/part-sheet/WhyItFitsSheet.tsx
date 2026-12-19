// Stitch: desktop screen 11 (Why it fits); phone same number. Plan F7.
// Evidence rows are two lines (label on top, value under) so long values never squash.
import { useState } from "react";
import { toast } from "sonner";
import { formatMatchWhyLine } from "@roam/types/partMatchReason";
import { useAuth } from "../../../auth/AuthContext";
import { keepDerivedBatch, removeDerivedBatch } from "../../../../services/partsAutoMatchApi";
import type { FoundPartRow } from "../partsDatabaseApi";
import { Btn, FIELD, GroupTitle, Sheet } from "../kit/pdbKit";

const LABELS: Record<string, string> = {
  engine: "Engine",
  engineCode: "Engine code",
  engine_code: "Engine code",
  chassis: "Frame code",
  chassisCode: "Frame code",
  platform: "Shared body",
  platformCode: "Shared body",
  sister: "Same car sold as",
  sisterNames: "Same car sold as",
  spec: "Size checked",
  specKey: "Size checked",
  value: "Size",
  years: "Years",
  yearFrom: "From year",
  yearTo: "To year",
  source: "Source",
  rule: "Rule used",
};
function labelFor(key: string) {
  return LABELS[key] ?? key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^\w/, (c) => c.toUpperCase());
}

export function WhyItFitsSheet({ part, owner, onClose, onDone }: { part: FoundPartRow; owner: boolean; onClose: () => void; onDone?: () => void }) {
  const { session } = useAuth();
  const params = (part.matchReasonParams ?? {}) as Record<string, unknown>;
  const why = part.reason || formatMatchWhyLine(part.matchReasonCode ?? null, params, part.fitSource ?? null);
  const rows = Object.entries(params).filter(([, v]) => v != null && String(v).trim() !== "");
  const derivedId = part.derivedId ?? "";
  const canAct = owner && part.fitSource === "derived" && Boolean(derivedId);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "keep" | "remove">("");

  async function act(kind: "keep" | "remove") {
    const token = session?.access_token ?? "";
    if (!token || !note.trim()) return;
    setBusy(kind);
    try {
      if (kind === "keep") await keepDerivedBatch(token, [derivedId], note.trim());
      else await removeDerivedBatch(token, [derivedId], note.trim());
      toast.success(kind === "keep" ? "Fit kept" : "Fit removed");
      onDone?.();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setBusy("");
    }
  }

  return (
    <Sheet
      label="Why it fits"
      onClose={onClose}
      width={520}
      testId="why-it-fits"
      footer={canAct ? (
        <>
          <Btn kind="danger" busy={busy === "remove"} disabled={!note.trim() || Boolean(busy)} onClick={() => { void act("remove"); }}>Remove this fit</Btn>
          <Btn kind="primary" className="md:ml-auto" busy={busy === "keep"} disabled={!note.trim() || Boolean(busy)} onClick={() => { void act("keep"); }}>Keep this fit</Btn>
        </>
      ) : undefined}
    >
      <div className="flex flex-col gap-6 pr-12">
        <header className="flex flex-col gap-1">
          <p className="text-[14px] font-semibold text-[var(--pdb-muted)]">{part.brand} <span className="pdb-num">{part.number}</span></p>
          <h2 className="pdb-head text-[24px] font-bold">{part.name}</h2>
        </header>
        <section className="flex flex-col gap-3 rounded-[24px] bg-[var(--pdb-raised)] p-5">
          <GroupTitle>Why Roam matched it</GroupTitle>
          <p className="text-[15px] leading-6">{why}</p>
        </section>
        {rows.length ? (
          <section className="flex flex-col gap-2">
            <GroupTitle>What it checked</GroupTitle>
            {rows.map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3">
                <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{labelFor(k)}</span>
                <span className="break-words text-[15px]">{Array.isArray(v) ? v.join(", ") : String(v)}</span>
              </div>
            ))}
          </section>
        ) : null}
        {canAct ? (
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Note (needed to keep or remove)</span>
            <input className={FIELD} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you're keeping or removing it" />
          </label>
        ) : null}
      </div>
    </Sheet>
  );
}
