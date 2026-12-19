// Stitch: desktop screen 15 (Car family); phone screen 15. Plan P3, finding F-11 (the family is passed in).
// Shown inside a Dialog from All parts. Preview first, then apply.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchBodyFamilies, saveBodyFamily } from "../partsDatabaseApi";
import { Btn, CouldNotLoad, FIELD, LoadingTiles, NotAllowed, Pill } from "../kit/pdbKit";

type Body = { id: string; label: string; inFamily: boolean };

function carsText(list?: Array<Record<string, string>>) {
  return (list ?? []).map((c) => [c.make, c.model, c.chassis].filter(Boolean).join(" ")).join(", ") || "none";
}

export function SisterFamiliesSection({ owner, familyId: startFamily = "", onDismiss }: { owner: boolean; familyId?: string; editorOnly?: boolean; onDismiss?: () => void }) {
  const query = useQuery({ queryKey: ["body-families"], queryFn: fetchBodyFamilies });
  const [familyId, setFamilyId] = useState(startFamily);
  const [label, setLabel] = useState("");
  const [action, setAction] = useState<"add" | "remove">("add");
  const [picked, setPicked] = useState<string[]>([]);
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<{ before: string; after: string } | null>(null);
  const [leaveFamily, setLeaveFamily] = useState("");
  const [busy, setBusy] = useState(false);
  const families = query.data?.families ?? [];
  const unassigned = query.data?.unassigned ?? [];
  const family = families.find((f) => String(f.id) === familyId);

  useEffect(() => {
    if (family) setLabel(String(family.label ?? family.code ?? ""));
  }, [familyId, query.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!owner) return <NotAllowed onBack={onDismiss} />;
  if (query.isLoading) return <LoadingTiles count={3} />;
  if (query.isError) return <CouldNotLoad onRetry={() => { void query.refetch(); }} />;

  const members = (Array.isArray(family?.members) ? family!.members : []) as Array<Record<string, unknown>>;
  const bodies: Body[] = [
    ...members.map((m) => ({ id: String(m.id ?? ""), label: [m.maker, m.code].filter(Boolean).join(" "), inFamily: true })),
    ...unassigned.map((u) => ({ id: String(u.id ?? ""), label: [u.maker, u.code].filter(Boolean).join(" "), inFamily: false })),
  ].filter((b) => b.id);
  const choices = action === "remove" ? bodies.filter((b) => b.inFamily) : bodies.filter((b) => !b.inFamily);
  const ready = picked.length > 0 && /^https?:\/\/\S+$/i.test(evidenceUrl.trim()) && reason.trim() && (familyId || label.trim());

  function reset() {
    setPreview(null);
    setLeaveFamily("");
  }

  async function run(dryRun: boolean, move = false) {
    if (!ready) return;
    setBusy(true);
    try {
      const res = await saveBodyFamily({ label: label.trim() || undefined, familyId: familyId || undefined, platformIds: picked, evidenceUrl: evidenceUrl.trim(), reason: reason.trim(), action, dryRun, move });
      if (dryRun) {
        setPreview({ before: carsText(res.beforeCars), after: carsText(res.afterCars) });
      } else {
        toast.success("Car family changed");
        await query.refetch();
        onDismiss?.();
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : "Couldn't save. Nothing was changed.";
      const leaves = text.match(/That body leaves (.+)/);
      if (leaves && !move) {
        setLeaveFamily(leaves[1]);
      } else {
        toast.error(text);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="car-family-editor">
      <label className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Family</span>
        <select className={FIELD} value={familyId} onChange={(e) => { setFamilyId(e.target.value); setPicked([]); setLabel(""); reset(); }}>
          <option value="">New family</option>
          {families.map((f) => <option key={String(f.id)} value={String(f.id)}>{String(f.label ?? f.code ?? "Family")}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Family name</span>
        <input className={FIELD} value={label} onChange={(e) => { setLabel(e.target.value); reset(); }} placeholder="e.g. Roomy / Tank / Justy" />
      </label>
      {familyId ? (
        <div className="flex flex-wrap gap-2">
          <Pill on={action === "add"} onClick={() => { setAction("add"); setPicked([]); reset(); }}>Add bodies</Pill>
          <Pill on={action === "remove"} onClick={() => { setAction("remove"); setPicked([]); reset(); }}>Take bodies out</Pill>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">{action === "remove" ? "Bodies in this family" : "Bodies with no family yet"}</p>
        {choices.length ? (
          <div className="flex max-h-60 flex-col gap-1 overflow-y-auto rounded-[16px] border border-[var(--pdb-border)] p-2">
            {choices.map((b) => (
              <label key={b.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[12px] px-2 hover:bg-[var(--pdb-raised)]">
                <input type="checkbox" className="h-5 w-5 accent-[#6d4aff]" checked={picked.includes(b.id)} onChange={() => { setPicked((p) => p.includes(b.id) ? p.filter((x) => x !== b.id) : [...p, b.id]); reset(); }} />
                <span className="text-[14px]">{b.label}</span>
              </label>
            ))}
          </div>
        ) : <p className="text-[14px] text-[var(--pdb-muted)]">None to pick.</p>}
      </div>
      <label className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Source link</span>
        <input className={FIELD} type="url" value={evidenceUrl} onChange={(e) => { setEvidenceUrl(e.target.value); reset(); }} placeholder="https://…" />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Reason</span>
        <input className={FIELD} value={reason} onChange={(e) => { setReason(e.target.value); reset(); }} placeholder="Why these bodies are the same car" />
      </label>
      {preview ? (
        <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-4 text-[14px]">
          <p><span className="font-semibold">Before:</span> {preview.before}</p>
          <p><span className="font-semibold">After:</span> {preview.after}</p>
        </div>
      ) : null}
      {leaveFamily ? <p className="rounded-[16px] bg-[var(--pdb-warn-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--pdb-warn)]">This body is in {leaveFamily}. Move it here?</p> : null}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => onDismiss?.()} disabled={busy}>Cancel</Btn>
        {!preview ? <Btn className="md:ml-auto" busy={busy} disabled={!ready} onClick={() => { void run(true); }}>Preview change</Btn> : null}
        {preview && !leaveFamily ? <Btn kind="primary" className="md:ml-auto" busy={busy} onClick={() => { void run(false); }}>Apply change</Btn> : null}
        {leaveFamily ? <Btn kind="primary" className="md:ml-auto" busy={busy} onClick={() => { void run(false, true); }}>Move from {leaveFamily}</Btn> : null}
      </div>
    </div>
  );
}
