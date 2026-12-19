// Stitch: Problems screens R1 (list) and R2 (problem sheet), desktop + phone. Plan §5.4, finding F-22:
// loading/error states, the "Show this problem" switch lives in the sheet and saves, parts move up and down.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchPartsBrowse, fetchSymptoms, fetchSymptomSummary, saveSymptom } from "./findPartsApi";
import { Btn, Card, Chip, CouldNotLoad, Empty, FIELD, IconBtn, LoadingTiles, NoMatch, Pill, SearchBox, Sheet } from "../kit/pdbKit";

type SymptomRow = {
  id: string;
  label: string;
  hint: string | null;
  active?: boolean;
  components: Array<{ componentId: string; rank: number }>;
};

type Draft = {
  id?: string;
  label: string;
  hint: string;
  active: boolean;
  components: Array<{ componentId: string; rank: number }>;
  reason: string;
};

type Show = "all" | "showing" | "hidden";

function emptyDraft(): Draft {
  return { label: "", hint: "", active: true, components: [], reason: "" };
}

function draftFromRow(row: SymptomRow): Draft {
  return { id: row.id, label: row.label, hint: row.hint ?? "", active: row.active !== false, components: row.components.map((c) => ({ ...c })), reason: "" };
}

function sameDraft(a: Draft, b: Draft) {
  return a.label === b.label && a.hint === b.hint && a.active === b.active && a.components.map((c) => c.componentId).join() === b.components.map((c) => c.componentId).join();
}

export function ProblemsEditor({ owner, onEditingChange }: { owner: boolean; onEditingChange?: (open: boolean) => void }) {
  const list = useQuery({ queryKey: ["symptoms-editor"], queryFn: fetchSymptoms });
  const summary = useQuery({ queryKey: ["symptoms-summary"], queryFn: fetchSymptomSummary });
  const browse = useQuery({ queryKey: ["parts-browse-problems"], queryFn: fetchPartsBrowse });

  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [baseline, setBaseline] = useState<Draft>(emptyDraft);
  const [addPartId, setAddPartId] = useState("");
  const [saving, setSaving] = useState(false);

  const rows = list.data?.symptoms ?? [];

  const parts = useMemo(() => {
    const map = new Map<string, { name: string; area: string }>();
    for (const system of browse.data?.systems ?? []) {
      for (const c of system.components) map.set(c.id, { name: c.plainName, area: system.plainName });
    }
    return map;
  }, [browse.data?.systems]);

  const counts = {
    all: summary.data?.problems ?? rows.length,
    showing: rows.filter((r) => r.active !== false).length,
    hidden: rows.filter((r) => r.active === false).length,
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (show === "showing" && row.active === false) return false;
      if (show === "hidden" && row.active !== false) return false;
      if (!q) return true;
      return [row.label, row.hint ?? "", ...row.components.map((c) => parts.get(c.componentId)?.name ?? "")].join(" ").toLowerCase().includes(q);
    });
  }, [rows, search, show, parts]);

  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  function open(row?: SymptomRow) {
    if (!row && !owner) return;
    const next = row ? draftFromRow(row) : emptyDraft();
    setDraft(next);
    setBaseline(next);
    setAddPartId("");
    setEditing(true);
  }

  function close() {
    if (saving) return;
    setEditing(false);
    setDraft(emptyDraft());
    setAddPartId("");
  }

  function move(index: number, dir: -1 | 1) {
    const next = [...draft.components];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setDraft({ ...draft, components: next });
  }

  function addPart() {
    if (!addPartId || draft.components.some((c) => c.componentId === addPartId)) return;
    setDraft({ ...draft, components: [...draft.components, { componentId: addPartId, rank: draft.components.length + 1 }] });
    setAddPartId("");
  }

  async function save() {
    if (!owner || !draft.label.trim() || !draft.reason.trim() || saving) return;
    setSaving(true);
    try {
      await saveSymptom({
        id: draft.id,
        label: draft.label.trim(),
        hint: draft.hint.trim() || null,
        active: draft.active,
        reason: draft.reason.trim(),
        components: draft.components.map((c, i) => ({ componentId: c.componentId, rank: i + 1 })),
      });
      toast.success(draft.id ? "Problem saved" : "Problem added");
      await Promise.all([list.refetch(), summary.refetch()]);
      setSaving(false);
      setEditing(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setSaving(false);
    }
  }

  const changed = !sameDraft(draft, baseline);
  const partOptions = [...parts.entries()].filter(([id]) => !draft.components.some((c) => c.componentId === id)).sort((a, b) => a[1].name.localeCompare(b[1].name));

  return (
    <div className="flex flex-col gap-6" data-testid="problems-tab">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="pdb-head text-[28px] font-bold tracking-tight">Problems</h2>
          <p className="mt-1 text-[15px] text-[var(--pdb-muted)]">What people pick when they don&apos;t know the part&apos;s name, and the parts it points to.</p>
        </div>
        {owner ? <Btn kind="primary" icon="add" onClick={() => open()} data-testid="problems-add">Add a problem</Btn> : null}
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="md:w-[360px]"><SearchBox value={search} onChange={setSearch} label="Search problems" placeholder="Search problems or parts" testId="problems-search" /></div>
        <div className="flex flex-wrap gap-2">
          <Pill on={show === "all"} onClick={() => setShow("all")}>All {counts.all}</Pill>
          <Pill on={show === "showing"} onClick={() => setShow("showing")}>Showing {counts.showing}</Pill>
          <Pill on={show === "hidden"} onClick={() => setShow("hidden")}>Hidden {counts.hidden}</Pill>
        </div>
      </div>

      {list.isLoading ? <LoadingTiles count={4} /> : null}
      {list.isError ? <CouldNotLoad onRetry={() => { void list.refetch(); }} /> : null}
      {!list.isLoading && !list.isError && rows.length === 0 ? (
        <Empty title="No problems yet." action={owner ? <Btn kind="primary" icon="add" onClick={() => open()}>Add a problem</Btn> : undefined} />
      ) : null}
      {!list.isLoading && !list.isError && rows.length > 0 && filtered.length === 0 ? (
        <NoMatch text="No problems match." onClear={() => { setSearch(""); setShow("all"); }} />
      ) : null}

      {filtered.length ? (
        <div className="flex flex-col gap-3">
          {filtered.map((row) => {
            const area = row.components[0] ? parts.get(row.components[0].componentId)?.area : undefined;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => open(row)}
                data-testid="problem-row"
                className="flex w-full flex-col gap-3 rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-5 text-left shadow-[var(--pdb-shadow)] hover:border-[var(--pdb-primary)] md:flex-row md:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-semibold">{row.label}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {area ? <Chip tone="slate">{area}</Chip> : null}
                    {row.components.slice(0, 4).map((c, i) => (
                      <Chip key={c.componentId} tone={i === 0 ? "violet" : "plain"}>{i + 1}. {parts.get(c.componentId)?.name ?? "Part"}</Chip>
                    ))}
                    {row.components.length > 4 ? <span className="text-[13px] text-[var(--pdb-muted)]">+{row.components.length - 4} more</span> : null}
                    {row.components.length === 0 ? <span className="text-[13px] text-[var(--pdb-muted)]">No parts yet</span> : null}
                  </div>
                </div>
                {row.active === false ? <Chip tone="warn">Hidden</Chip> : <Chip tone="ok">Showing</Chip>}
              </button>
            );
          })}
        </div>
      ) : null}

      {editing ? (
        <Sheet
          label={draft.id ? "Problem" : "New problem"}
          onClose={close}
          width={600}
          testId="problem-sheet"
          footer={owner ? (
            <>
              <Btn onClick={close} disabled={saving}>Cancel</Btn>
              <Btn icon="undo" disabled={!changed || saving} onClick={() => setDraft({ ...baseline, reason: draft.reason })}>Undo my changes</Btn>
              <Btn kind="primary" className="md:ml-auto" busy={saving} disabled={!draft.label.trim() || !draft.reason.trim() || !changed} onClick={() => { void save(); }} data-testid="problem-save">Save</Btn>
            </>
          ) : <Btn onClick={close}>Close</Btn>}
        >
          <div className="flex flex-col gap-6">
            <h2 className="pdb-head text-[22px] font-bold">{draft.id ? "Problem" : "New problem"}</h2>
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">The problem, in the customer&apos;s words</span>
              <input className={FIELD} value={draft.label} disabled={!owner} placeholder="e.g. Squeal when braking" onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Hint (optional)</span>
              <input className={FIELD} value={draft.hint} disabled={!owner} placeholder="e.g. Worse in the morning" onChange={(e) => setDraft({ ...draft, hint: e.target.value })} />
            </label>

            <div className="flex flex-col gap-3">
              <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Likely parts, most likely first</p>
              {browse.isError ? <CouldNotLoad onRetry={() => { void browse.refetch(); }} /> : null}
              {draft.components.length === 0 ? <p className="text-[14px] text-[var(--pdb-muted)]">No parts yet.</p> : null}
              <ol className="flex flex-col gap-2">
                {draft.components.map((c, i) => (
                  <li key={c.componentId} className="flex items-center gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 pl-4">
                    <span className="w-6 text-[14px] font-bold text-[var(--pdb-accent)]">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{parts.get(c.componentId)?.name ?? "Part"}</span>
                      <span className="block truncate text-[13px] text-[var(--pdb-muted)]">{parts.get(c.componentId)?.area ?? ""}</span>
                    </span>
                    {owner ? (
                      <>
                        <IconBtn icon="arrow_upward" label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                        <IconBtn icon="arrow_downward" label="Move down" disabled={i === draft.components.length - 1} onClick={() => move(i, 1)} />
                        <IconBtn icon="close" label="Remove" onClick={() => setDraft({ ...draft, components: draft.components.filter((_, j) => j !== i) })} />
                      </>
                    ) : null}
                  </li>
                ))}
              </ol>
              {owner ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select className={`${FIELD} sm:flex-1`} aria-label="Part to add" value={addPartId} onChange={(e) => setAddPartId(e.target.value)} disabled={browse.isLoading}>
                    <option value="">{browse.isLoading ? "Loading parts…" : "Choose a part"}</option>
                    {partOptions.map(([id, p]) => <option key={id} value={id}>{p.name} · {p.area}</option>)}
                  </select>
                  <Btn icon="add" disabled={!addPartId} onClick={addPart}>Add a part</Btn>
                </div>
              ) : null}
            </div>

            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4 rounded-[16px] bg-[var(--pdb-raised)] px-4 py-3">
              <span>
                <span className="block text-[15px] font-semibold">Show this problem</span>
                <span className="block text-[13px] text-[var(--pdb-muted)]">Hidden problems stay saved but nobody sees them.</span>
              </span>
              <input type="checkbox" role="switch" className="h-6 w-11 accent-[#6d4aff]" checked={draft.active} disabled={!owner} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} data-testid="problem-show" />
            </label>

            {owner ? (
              <label className="flex flex-col gap-2">
                <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Reason for the change</span>
                <input className={FIELD} value={draft.reason} placeholder="e.g. Added from the workshop's notes" onChange={(e) => setDraft({ ...draft, reason: e.target.value })} data-testid="problem-reason" />
              </label>
            ) : <p className="text-[14px] text-[var(--pdb-muted)]">Only the owner can change problems.</p>}
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
