// Stitch: desktop screen 14 (Edit a part); phone screen 14. Plan P2, finding F-09 (loads by part alone).
// One dialog, four short sections in one scroll. Same server as before (save_guided_part).
import { ManualBadge } from "../vehicle-catalog/ManualBadge";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { driveName } from "./find/findShared";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchPartCategories, fetchPartGroup, fetchPartJobs, fetchSameModel, previewPartReach, saveGuidedPart } from "./partsDatabaseApi";
import { Btn, CouldNotLoad, Dialog, FIELD, GroupTitle, LoadingTiles, PIcon } from "./kit/pdbKit";

type BrandRow = { manufacturer: string; partNumber: string; name: string; kind: string };
const WHO: Array<[string, string]> = [["factory", "The car maker"], ["supplier", "Original supplier"], ["other", "Another brand"]];

function Label({ children }: { children: React.ReactNode }) {
  return <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{children}</span>;
}

export function AddPartDialog({
  variantId: givenVariant,
  onClose,
  jobOpCode,
  categoryMode = false,
  groupId,
  initialParts,
}: {
  variantId: string;
  onClose: () => void;
  jobOpCode?: string;
  categoryMode?: boolean;
  groupId?: string | null;
  initialParts?: BrandRow[];
}) {
  const client = useQueryClient();
  const [rows, setRows] = useState<BrandRow[]>(initialParts?.length ? initialParts : [{ manufacturer: "", partNumber: "", name: "", kind: "factory" }]);
  const [job, setJob] = useState(jobOpCode ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [position, setPosition] = useState("");
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [note, setNote] = useState("");
  const [reach, setReach] = useState<{ sister: string[]; engine: string[] } | null>(null);
  const [reachBusy, setReachBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [yearsReady, setYearsReady] = useState(Boolean(groupId));

  const group = useQuery({
    queryKey: ["part-group", groupId, givenVariant],
    queryFn: () => fetchPartGroup(String(groupId), givenVariant),
    enabled: Boolean(groupId),
  });
  const variantId = givenVariant || group.data?.variantId || "";
  const useJob = !categoryMode || Boolean(group.data?.componentOpCode);
  const jobs = useQuery({ queryKey: ["part-jobs"], queryFn: fetchPartJobs });
  const categories = useQuery({ queryKey: ["part-categories"], queryFn: fetchPartCategories, enabled: !useJob });
  const same = useQuery({ queryKey: ["same-model", variantId], queryFn: () => fetchSameModel(variantId), enabled: Boolean(variantId) });
  const chosen = (jobs.data?.items ?? []).find((item) => item.op_code === job && (item.position ?? "") === position);

  useEffect(() => {
    const loaded = group.data;
    if (!loaded) return;
    const brands = (loaded.brands ?? []).filter((r) => r.manufacturer && r.partNumber).map((r) => ({
      manufacturer: String(r.manufacturer),
      partNumber: String(r.partNumber),
      name: String(r.name ?? ""),
      kind: String(r.kind ?? "factory"),
    }));
    if (brands.length) setRows(brands);
    if (loaded.componentOpCode) setJob(loaded.componentOpCode);
    if (loaded.categoryId) setCategoryId(loaded.categoryId);
    setPosition(loaded.position ?? "");
    setYearFrom(loaded.yearFrom != null ? String(loaded.yearFrom) : loaded.productionStartYear != null ? String(loaded.productionStartYear) : "");
    setYearTo(loaded.yearTo != null ? String(loaded.yearTo) : loaded.productionEndYear != null ? String(loaded.productionEndYear) : "");
    setEvidenceUrl(loaded.evidenceUrl ?? "");
    setNote(loaded.note ?? "");
    const me = loaded.variantId || givenVariant;
    setTicked((loaded.listedVariantIds ?? []).filter((id) => id !== me));
    setYearsReady(true);
  }, [group.data, givenVariant]);

  useEffect(() => {
    if (groupId || yearsReady) return;
    const mine = (same.data?.items ?? []).find((car) => car.id === variantId);
    if (!mine) return;
    if (mine.production_start_year) setYearFrom(String(mine.production_start_year));
    if (mine.production_end_year) setYearTo(String(mine.production_end_year));
    setYearsReady(true);
  }, [groupId, same.data, variantId, yearsReady]);

  const filled = rows.filter((r) => r.manufacturer.trim() && r.partNumber.trim());
  const sourceOk = /^https?:\/\/\S+$/i.test(evidenceUrl.trim());
  const kindOk = useJob ? Boolean(job) : Boolean(categoryId);
  const canSave = Boolean(variantId) && filled.length > 0 && sourceOk && kindOk && !saving;
  const versions = 1 + ticked.length;

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      await saveGuidedPart({
        variantId,
        groupId: groupId ?? undefined,
        componentOpCode: useJob ? job : undefined,
        categoryId: useJob ? undefined : categoryId,
        position: position || chosen?.position || undefined,
        yearFrom: yearFrom || undefined,
        yearTo: yearTo || undefined,
        tickedVariantIds: ticked,
        evidenceUrl: evidenceUrl.trim(),
        note,
        parts: filled.map((r) => ({ manufacturer: r.manufacturer.trim(), partNumber: r.partNumber.trim(), name: r.name.trim() || r.partNumber.trim(), kind: r.kind })),
      });
      toast.success(groupId ? "Part saved" : "Part added");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["find-parts"] }),
        client.invalidateQueries({ queryKey: ["fp-part"] }),
        client.invalidateQueries({ queryKey: ["fp-car"] }),
        client.invalidateQueries({ queryKey: ["car-catalogue"] }),
        client.invalidateQueries({ queryKey: ["catalog-master"] }),
        client.invalidateQueries({ queryKey: ["master-part"] }),
        client.invalidateQueries({ queryKey: ["variant-checklist"] }),
        client.invalidateQueries({ queryKey: ["parts-overview"] }),
      ]);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setSaving(false);
    }
  }

  async function showReach() {
    setReachBusy(true);
    try {
      const r = await previewPartReach({ variantId, componentOpCode: job || undefined, groupId: groupId ?? undefined, yearFrom: yearFrom || undefined, yearTo: yearTo || undefined, tickedVariantIds: ticked });
      setReach({ sister: r.sister ?? [], engine: r.engine ?? [] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't show the cars. Try again.");
    } finally {
      setReachBusy(false);
    }
  }

  const update = (i: number, patch: Partial<BrandRow>) => setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const loading = Boolean(groupId) && group.isLoading;

  return (
    <Dialog
      title={groupId ? "Edit a part" : "Add a part"}
      onClose={onClose}
      busy={saving}
      width={720}
      testId="edit-part-dialog"
      footer={<>
        <Btn onClick={onClose} disabled={saving}>Cancel</Btn>
        <Btn kind="primary" className="md:ml-auto" busy={saving} disabled={!canSave} onClick={() => { void save(); }} data-testid="edit-part-save">{saving ? "Saving…" : "Save"}</Btn>
      </>}
    >
      {loading ? <LoadingTiles count={3} /> : null}
      {group.isError ? <CouldNotLoad onRetry={() => { void group.refetch(); }} /> : null}
      {!loading && !group.isError ? (
        <div className="flex flex-col gap-8">
          <section className="flex flex-col gap-4">
            <GroupTitle>The part</GroupTitle>
            {useJob ? (
              <label className="flex flex-col gap-2">
                <Label>Job</Label>
                <select className={FIELD} value={`${job}|${position}`} onChange={(e) => { const [op, pos] = e.target.value.split("|"); setJob(op ?? ""); setPosition(pos ?? ""); setReach(null); }}>
                  <option value="|">Choose a job</option>
                  {(jobs.data?.items ?? []).map((it) => <option key={`${it.op_code}-${it.position ?? ""}-${it.label}`} value={`${it.op_code}|${it.position ?? ""}`}>{it.label}</option>)}
                </select>
              </label>
            ) : (
              <label className="flex flex-col gap-2">
                <Label>Category</Label>
                <select className={FIELD} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Choose a category</option>
                  {(categories.data?.items ?? []).map((it) => <option key={it.id} value={it.id}>{it.label}</option>)}
                </select>
              </label>
            )}
            {position ? <p className="text-[14px] text-[var(--pdb-muted)]">Place: <span className="font-semibold text-[var(--pdb-text)]">{position}</span></p> : null}
            {rows.map((r, i) => (
              <div key={i} className="grid gap-3 rounded-[16px] border border-[var(--pdb-border)] p-4 sm:grid-cols-2">
                <label className="flex flex-col gap-2"><Label>Brand</Label><input className={FIELD} value={r.manufacturer} onChange={(e) => update(i, { manufacturer: e.target.value })} /></label>
                <label className="flex flex-col gap-2"><Label>Number</Label><input className={`${FIELD} pdb-num`} value={r.partNumber} onChange={(e) => update(i, { partNumber: e.target.value })} /></label>
                <label className="flex flex-col gap-2"><Label>Name (optional)</Label><input className={FIELD} value={r.name} onChange={(e) => update(i, { name: e.target.value })} /></label>
                <label className="flex flex-col gap-2">
                  <Label>Who made it</Label>
                  <select className={FIELD} value={r.kind} onChange={(e) => update(i, { kind: e.target.value })}>
                    {WHO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                {rows.length > 1 ? <div className="sm:col-span-2"><Btn kind="danger" icon="delete" onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))}>Remove this brand</Btn></div> : null}
              </div>
            ))}
            <div><Btn icon="add" onClick={() => setRows((cur) => [...cur, { manufacturer: "", partNumber: "", name: "", kind: "other" }])}>Add another brand</Btn></div>
          </section>

          <section className="flex flex-col gap-4">
            <GroupTitle>Years</GroupTitle>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-2"><Label>From</Label><input className={FIELD} inputMode="numeric" value={yearFrom} onChange={(e) => { setYearFrom(e.target.value.replace(/\D/g, "").slice(0, 4)); setReach(null); }} /></label>
              <label className="flex flex-col gap-2"><Label>To</Label><input className={FIELD} inputMode="numeric" value={yearTo} onChange={(e) => { setYearTo(e.target.value.replace(/\D/g, "").slice(0, 4)); setReach(null); }} /></label>
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <GroupTitle>Other versions in the same catalogue</GroupTitle>
            {!variantId ? <p className="text-[14px] text-[var(--pdb-muted)]">This part is not on any car yet.</p> : null}
            {(same.data?.items ?? []).map((car) => {
              const me = car.id === variantId;
              return (
                <label key={car.id} className={`flex min-h-[48px] items-center gap-3 rounded-[16px] border px-4 ${me ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)]"} ${me ? "" : "cursor-pointer"}`}>
                  <input type="checkbox" className="h-5 w-5 accent-[#6d4aff]" checked={me || ticked.includes(car.id)} disabled={me} onChange={() => { setTicked((cur) => cur.includes(car.id) ? cur.filter((x) => x !== car.id) : [...cur, car.id]); setReach(null); }} />
                  <span className="text-[14px]">{[car.chassis_code, driveName(car.drivetrain), `${car.production_start_year ?? ""}–${car.production_end_year ?? ""}`].filter(Boolean).join(" · ")}{me ? " · this car" : ""}</span>
                  <span className="ml-auto"><ManualBadge carId={car.id} /></span>
                </label>
              );
            })}
          </section>

          <section className="flex flex-col gap-4">
            <GroupTitle>Source</GroupTitle>
            <label className="flex flex-col gap-2">
              <Label>Source link</Label>
              <input className={FIELD} type="url" value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} placeholder="https://…" />
              {evidenceUrl.trim() && !sourceOk ? <span className="text-[13px] text-[var(--pdb-danger)]">Paste a full link starting with https://</span> : null}
            </label>
            <label className="flex flex-col gap-2"><Label>Note (optional)</Label><input className={FIELD} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          </section>

          <section className="flex flex-col gap-3 rounded-[24px] bg-[var(--pdb-raised)] p-5" data-testid="edit-part-review">
            <p className="text-[15px] font-semibold">Saves {filled.length} number{filled.length === 1 ? "" : "s"} to {versions} version{versions === 1 ? "" : "s"}.</p>
            <div><Btn icon="directions_car" busy={reachBusy} disabled={!variantId} onClick={() => { void showReach(); }}>Show which cars it reaches</Btn></div>
            {reach ? (
              <div className="flex flex-col gap-1 text-[14px]">
                <p><span className="font-semibold">Same car, other badge:</span> {reach.sister.join(", ") || "none"}</p>
                <p><span className="font-semibold">Same engine:</span> {reach.engine.join(", ") || "none"}</p>
              </div>
            ) : null}
            {!kindOk ? <p className="flex items-center gap-2 text-[13px] text-[var(--pdb-muted)]"><PIcon name="info" className="text-[16px]" />Pick a {useJob ? "job" : "category"} first.</p> : null}
          </section>
        </div>
      ) : null}
    </Dialog>
  );
}
