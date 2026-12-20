// Stitch: size-based part dialog; plan P4, finding F-10 (hooks before early returns; closes on save).
// Shown inside a Dialog from All parts.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchSpecKeys, fetchUniversalParts, saveUniversalPart } from "../partsDatabaseApi";
import { Btn, CouldNotLoad, FIELD, LoadingTiles, NotAllowed } from "../kit/pdbKit";

const EMPTY = { specKey: "", specValue: "", manufacturer: "", partNumber: "", name: "", connector: "", evidenceUrl: "" };

export function UniversalPartsSection({ owner, startId = "", onDismiss }: { owner: boolean; editorOnly?: boolean; startId?: string; onDismiss?: () => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["universal-parts"], queryFn: fetchUniversalParts });
  const specs = useQuery({ queryKey: ["spec-keys"], queryFn: fetchSpecKeys });
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const items = query.data?.items ?? [];

  useEffect(() => {
    if (!startId) return;
    const item = items.find((row) => String(row.id) === startId);
    if (!item) return;
    const extra = (item.extra ?? {}) as Record<string, unknown>;
    setForm({
      specKey: String(item.spec_key ?? ""),
      specValue: String(item.spec_value ?? ""),
      manufacturer: String(item.manufacturer ?? ""),
      partNumber: String(item.part_number ?? ""),
      name: String(item.name ?? ""),
      connector: String(extra.connector ?? ""),
      evidenceUrl: String(item.evidence_url ?? ""),
    });
  }, [startId, query.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!owner) return <NotAllowed onBack={onDismiss} />;
  if (query.isLoading || specs.isLoading) return <LoadingTiles count={3} />;
  if (query.isError || specs.isError) return <CouldNotLoad onRetry={() => { void query.refetch(); void specs.refetch(); }} />;

  const wiper = /wiper/i.test(form.specKey);
  const ready = form.specKey && form.specValue.trim() && form.manufacturer.trim() && form.partNumber.trim() && /^https?:\/\/\S+$/i.test(form.evidenceUrl.trim());
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    if (!ready) return;
    setBusy(true);
    try {
      await saveUniversalPart({
        id: startId || undefined,
        specKey: form.specKey,
        specValue: form.specValue.trim(),
        manufacturer: form.manufacturer.trim(),
        partNumber: form.partNumber.trim(),
        name: form.name.trim(),
        evidenceUrl: form.evidenceUrl.trim(),
        extra: form.connector.trim() ? { connector: form.connector.trim() } : undefined,
      });
      toast.success("Size-based part saved");
      await client.invalidateQueries({ queryKey: ["universal-parts"] });
      onDismiss?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="size-part-editor">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Size type</span>
          <select className={FIELD} value={form.specKey} onChange={set("specKey")}>
            <option value="">Choose one</option>
            {(specs.data?.items ?? []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Size</span><input className={FIELD} value={form.specValue} onChange={set("specValue")} placeholder="e.g. 600 mm" /></label>
        <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Brand</span><input className={FIELD} value={form.manufacturer} onChange={set("manufacturer")} /></label>
        <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Number</span><input className={FIELD} value={form.partNumber} onChange={set("partNumber")} /></label>
        <label className="flex flex-col gap-2 sm:col-span-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Name (optional)</span><input className={FIELD} value={form.name} onChange={set("name")} /></label>
        {wiper || form.connector ? (
          <label className="flex flex-col gap-2 sm:col-span-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Connector (wipers)</span><input className={FIELD} value={form.connector} onChange={set("connector")} placeholder="e.g. Hook" /></label>
        ) : null}
        <label className="flex flex-col gap-2 sm:col-span-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Source link</span><input className={FIELD} type="url" value={form.evidenceUrl} onChange={set("evidenceUrl")} placeholder="https://…" /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => onDismiss?.()} disabled={busy}>Cancel</Btn>
        <Btn kind="primary" className="md:ml-auto" busy={busy} disabled={!ready} onClick={() => { void save(); }}>Save</Btn>
      </div>
    </div>
  );
}
