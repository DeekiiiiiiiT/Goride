/**
 * Add a supply to one or more jobs' May need (Stitch docs/stitch/supplies-library-dominion Screen 5; S6, S16).
 * Saves one May-need link per ticked job through the existing addMayNeed route.
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { addMayNeed, type ItemNeed, type JobsPayload, type Supply, type Unit } from "../jobs/jobsApi";
import { parseQtyHint } from "../jobs/mayNeedModel";
import { BTN_GLASS, BTN_MAIN, CloseX, FIELD, HEAD, INK, LIcon, SOFT, gradient, worldOf } from "../jobs/jobsLook";
import { familyOf, supplySymbol } from "./supplyModel";

type Props = {
  token: string;
  data: JobsPayload;
  supply: Supply;
  unitLabel?: Pick<Unit, "labelOne" | "labelMany">;
  onClose: () => void;
  onAdded: () => void;
};

/** Rows shown before "type to find more" (the list scrolls inside the dialog). */
const LIST_MAX = 40;

export function AddToJobDialog({ token, data, supply, unitLabel, onClose, onAdded }: Props) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** Jobs added in this dialog when another one failed: shown as already on it. */
  const [justAdded, setJustAdded] = useState<Set<string>>(new Set());
  const [need, setNeed] = useState<ItemNeed>("usually");
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fam = familyOf(supply);
  const groupName = useMemo(() => new Map(data.groups.map((g) => [g.id, g])), [data]);
  const holding = useMemo(
    () =>
      new Set([
        ...data.jobs.filter((j) => j.items.some((i) => i.kind === "supply" && i.itemId === supply.id)).map((j) => j.id),
        ...justAdded,
      ]),
    [data, supply.id, justAdded],
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.jobs
      .filter((j) => j.status === "active")
      .filter((j) => !q || [j.name, j.code, j.opCode].some((f) => String(f ?? "").toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data, query]);
  const shown = matches.slice(0, LIST_MAX);
  const qtyOk = parseQtyHint(qty);
  const canAdd = picked.size > 0 && qtyOk.ok && !busy;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Closing after a partial add still reloads the list (the ones that worked are saved). */
  const close = () => (justAdded.size ? onAdded() : onClose());

  const add = async () => {
    if (!canAdd || !qtyOk.ok) return;
    setBusy(true);
    setError("");
    const ids = [...picked];
    const failed: string[] = [];
    const added: string[] = [];
    const addedIds: string[] = [];
    for (const jobId of ids) {
      const name = data.jobs.find((j) => j.id === jobId)?.name ?? "a job";
      try {
        await addMayNeed(token, {
          jobId,
          kind: "supply",
          itemId: supply.id,
          need,
          qtyHint: qtyOk.value,
          note: note.trim() || null,
        });
        added.push(name);
        addedIds.push(jobId);
      } catch (e: unknown) {
        failed.push(`${name}: ${e instanceof Error ? e.message : "couldn't add"}`);
      }
    }
    setBusy(false);
    if (added.length) {
      toast.success(added.length === 1 ? `${supply.name} added to ${added[0]}` : `${supply.name} added to ${added.length} jobs`);
    }
    if (failed.length) {
      // Keep the dialog open to show what failed; the ones that worked are already saved.
      setError(failed.join(" · "));
      setJustAdded((prev) => new Set([...prev, ...addedIds]));
      setPicked(new Set(ids.filter((id) => !addedIds.includes(id))));
      return;
    }
    onAdded();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#2f2d4d]/40 p-4 backdrop-blur-md"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (!busy) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mm-add-to-job-title"
        className={`my-auto w-full max-w-[640px] rounded-[32px] bg-[#ffffff] p-8 [color-scheme:light] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] ${INK}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-[#ffffff] shadow-md"
              style={{ background: gradient({ from: fam.from, to: fam.to, icon: "" }) }}
            >
              <LIcon name={supplySymbol(supply.iconKey)} fill className="text-[26px]" />
            </span>
            <div>
              <h2 id="mm-add-to-job-title" className={`${HEAD} text-[26px] font-bold leading-8`}>
                Add {supply.name} to a job
              </h2>
              <p className={`mt-1 text-[15px] ${SOFT}`}>It will show on that job's May need list while a mechanic logs it.</p>
            </div>
          </div>
          <CloseX onClick={close} disabled={busy} />
        </div>

        <div className="relative mt-6">
          <LIcon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 text-[22px] text-[#484556]" />
          <input
            type="search"
            aria-label="Find a job"
            placeholder="Find a job…"
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
            className={`${FIELD} pl-12`}
          />
        </div>

        <ul className="mt-4 max-h-[340px] space-y-2.5 overflow-y-auto pr-1" role="listbox" aria-label="Jobs" aria-multiselectable="true">
          {shown.length === 0 ? (
            <li className={`rounded-[16px] bg-[#f6f2ff] px-4 py-4 text-[14px] ${SOFT}`}>No job matches “{query.trim()}”.</li>
          ) : (
            shown.map((j) => {
              const already = holding.has(j.id);
              const on = picked.has(j.id);
              const g = groupName.get(j.homeGroupId ?? "");
              const w = worldOf(g);
              return (
                <li key={j.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    disabled={already || busy}
                    onClick={() => toggle(j.id)}
                    className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[16px] border px-4 text-left transition ${
                      on
                        ? "border-2 border-[#6d4aff] bg-[#f6f2ff]"
                        : already
                          ? "cursor-not-allowed border-[#c9c4d9]/40 bg-[#f6f2ff]/50 opacity-60"
                          : "border-[#c9c4d9]/50 bg-[#f6f2ff]/60 hover:border-[#6d4aff]/50"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      {on ? <LIcon name="check_circle" fill className="text-[22px] text-[#6d4aff]" /> : null}
                      <span className="truncate text-[16px] font-semibold">{j.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {already ? (
                        <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[12px] font-semibold text-[#475569]">Already on it</span>
                      ) : null}
                      <span
                        className="rounded-full px-3 py-1 text-[13px] font-semibold"
                        style={{ background: `${w.from}1f`, color: w.from }}
                      >
                        {g?.name ?? "—"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })
          )}
          {matches.length > LIST_MAX ? (
            <li className={`px-2 text-[13px] ${SOFT}`}>
              {matches.length - LIST_MAX} more — type to narrow the list.
            </li>
          ) : null}
        </ul>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[15px] font-semibold">How often is it needed?</span>
          <div className="inline-flex rounded-full border border-[#c9c4d9]/60 bg-[#f6f2ff] p-1" role="radiogroup" aria-label="How often is it needed?">
            {(["usually", "sometimes"] as const).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={need === n}
                onClick={() => setNeed(n)}
                className={`min-h-[40px] rounded-full px-5 text-[14px] font-semibold transition ${
                  need === n
                    ? n === "usually"
                      ? "bg-[#e5deff] text-[#5427e6] shadow-sm"
                      : "border border-[#22d3ee] bg-[#cffafe] text-[#0e7490] shadow-sm"
                    : "text-[#484556]"
                }`}
              >
                {n === "usually" ? "Usually" : "Sometimes"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-[180px_1fr]">
          <div>
            <label htmlFor="mm-add-job-qty" className="mb-2 block text-[14px] font-semibold">
              Usual quantity
            </label>
            <div className="relative">
              <input id="mm-add-job-qty" inputMode="decimal" className={`${FIELD} pr-16`} value={qty} onChange={(e) => setQty(e.target.value)} />
              <span className={`pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[14px] ${SOFT}`}>
                {unitLabel ? (qtyOk.ok && qtyOk.value === 1 ? unitLabel.labelOne : unitLabel.labelMany) : supply.unitCode}
              </span>
            </div>
            {!qtyOk.ok ? <p className="mt-1 text-[13px] text-[#ba1a1a]">{qtyOk.error}</p> : null}
          </div>
          <div>
            <label htmlFor="mm-add-job-note" className="mb-2 block text-[14px] font-semibold">
              Note
            </label>
            <input
              id="mm-add-job-note"
              className={FIELD}
              value={note}
              maxLength={200}
              placeholder="Optional"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        {error ? (
          <p role="alert" className="mt-4 rounded-[16px] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#9f1239]">
            {error}
          </p>
        ) : null}

        <div className="mt-8 flex items-center justify-end gap-3">
          <button type="button" className={BTN_GLASS} onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={`${BTN_MAIN} px-6`} disabled={!canAdd} onClick={() => void add()}>
            <LIcon name="add" className="text-[20px]" />
            {busy ? "Adding…" : picked.size > 1 ? `Add to ${picked.size} jobs` : "Add to job"}
          </button>
        </div>
      </div>
    </div>
  );
}
