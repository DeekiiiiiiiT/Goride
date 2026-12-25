// Stitch: "Swaps to check" (desktop + phone, Screen 56). docs/plans/plug-partners-auto-parts.md §16.26, S3.
// Parts in one group fit the same cars. Only a person can say they go in place of each other; shops see it once they do.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { useAuth } from "../../../auth/AuthContext";
import { Btn, Chip, CouldNotLoad, Dialog, Empty, FIELD, PIcon, Pill, RowMenu } from "../kit/pdbKit";
import { openPart } from "../partsCatalogUrl";
import { checkSwapGroup, fetchSwapGroups, type SwapGroup, type SwapPart, type SwapState } from "./addPartsApi";

const TABS: Array<[SwapState, string]> = [["check", "To check"], ["checked", "Checked"], ["changed", "Changed since"]];
const NOTHING: Record<SwapState, string> = { check: "Nothing to check.", checked: "Nothing checked yet.", changed: "Nothing changed." };
const label = (p: SwapPart) => [p.maker, p.partNumber].filter(Boolean).join(" ");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Jamaica" });

export function SwapsToCheck({ onBack }: { onBack: () => void }) {
  const canWrite = dominionCan(useAuth().role, "catalog.write"); // analysts can look only
  const qc = useQueryClient();
  const [state, setState] = useState<SwapState>("check");
  const [checking, setChecking] = useState<SwapGroup | null>(null);
  const q = useQuery({ queryKey: ["swap-groups", state], queryFn: () => fetchSwapGroups(state) });
  const save = useMutation({
    mutationFn: ({ g, partIds, how }: { g: SwapGroup; partIds: string[] | null; how?: string }) => checkSwapGroup(g.id, { partIds, how, version: g.version }),
    onSuccess: (_d, a) => { toast.success(a.partIds === null ? "Back to To check" : a.partIds.length ? "Checked. Shops can see it now" : "Checked. None swap"); setChecking(null); },
    onError: (e, a) => { if (a.partIds === null) toast.error(e instanceof Error ? e.message : "Couldn't save. Try again."); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["swap-groups"] }),
  });

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5" data-testid="swaps-to-check">
      <div><Btn icon="arrow_back" onClick={onBack}>Back to Add parts</Btn></div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="pdb-head text-[24px] font-bold tracking-tight md:text-[28px]">Swaps to check</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which ones">
          {TABS.map(([s, text]) => <Pill key={s} on={state === s} onClick={() => setState(s)} testId={`swaps-${s}`}>{text}{q.data ? ` ${q.data.totals[s]}` : ""}</Pill>)}
        </div>
      </div>
      {q.isLoading ? <div data-testid="pdb-loading" aria-busy="true" aria-label="Loading" className="flex flex-col gap-4">{[0, 1, 2].map((i) => <div key={i} className="pdb-skel h-24 rounded-[24px]" />)}</div> : null}
      {q.isError && !q.data ? <CouldNotLoad onRetry={() => { void q.refetch(); }} /> : null}
      {q.data && !q.data.items.length ? <Empty title={NOTHING[state]} /> : null}
      {q.data?.items.length ? (
        <ul className="pdb-rows">
          {q.data.items.map((g) => (
            <li key={g.id} data-testid="swap-group" className="flex flex-col gap-4 md:flex-row md:items-center">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-4 md:flex-nowrap md:items-start">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name="swap_horiz" className="text-[22px]" /></span>
                <p className="min-w-0 flex-1 break-words text-[16px] font-semibold md:hidden">{g.name}</p>
                <span className="shrink-0 md:hidden"><Cars n={g.cars} /></span>
                <div className="min-w-0 basis-full md:flex-1 md:basis-auto">
                  <p className="hidden break-words text-[16px] font-semibold md:block">{g.name}</p>
                  <div className="flex flex-wrap gap-2 md:mt-2">{g.parts.map((p) => <PartChip key={p.id} p={p} state={state} />)}</div>
                  {state !== "check" && g.checkedAt ? <p className="mt-2 break-words text-[14px] text-[var(--pdb-muted)]">{[g.checkedBy, day(g.checkedAt), g.how].filter(Boolean).join(" · ")}</p> : null}
                </div>
              </div>
              <span className="hidden shrink-0 md:block"><Cars n={g.cars} /></span>
              {canWrite ? (
                <div className="flex shrink-0 items-center gap-3">
                  <Btn kind={state === "checked" ? "secondary" : "primary"} className="flex-1" disabled={save.isPending} onClick={() => { save.reset(); setChecking(g); }}>{state === "check" ? "Check" : "Check again"}</Btn>
                  {state !== "check" ? <RowMenu items={[{ label: "Take it back", onClick: () => save.mutate({ g, partIds: null }) }]} /> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {q.data && q.data.items.length < q.data.totals[state] ? <p className="text-center text-[14px] text-[var(--pdb-muted)]">The first {q.data.items.length} of {q.data.totals[state]}.</p> : null}
      {checking ? <CheckGroup key={checking.id} g={checking} busy={save.isPending} error={save.error} onClose={() => { if (!save.isPending) setChecking(null); }} onSave={(partIds, how) => save.mutate({ g: checking, partIds, how })} /> : null}
    </div>
  );
}

const Cars = ({ n }: { n: number }) => <Chip tone="violet">{n.toLocaleString("en-US")} {n === 1 ? "car" : "cars"}</Chip>;
/** Once checked, the chip says whether that part swaps. */
function PartChip({ p, state }: { p: SwapPart; state: SwapState }) {
  const said = state === "check" ? null : p.fits === null ? (["help", "text-[var(--pdb-warn)]", "Not checked"] as const) : p.fits ? (["check_circle", "text-[var(--pdb-ok)]", "Swaps"] as const) : (["block", "text-[var(--pdb-muted)]", "Doesn't swap"] as const);
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--pdb-raised)] px-3 py-1 text-[13px] font-semibold text-[var(--pdb-muted)] [overflow-wrap:anywhere]">{said ? <span role="img" aria-label={said[2]} title={said[2]} className={`flex ${said[1]}`}><PIcon name={said[0]} className="text-[16px]" /></span> : null}{label(p)}</span>;
}

function CheckGroup({ g, busy, error, onSave, onClose }: { g: SwapGroup; busy: boolean; error: unknown; onSave: (partIds: string[], how: string) => void; onClose: () => void }) {
  // What was ticked last time comes back. A part nobody has looked at starts empty.
  const [on, setOn] = useState<string[]>(g.parts.filter((p) => p.fits).map((p) => p.id));
  const [how, setHow] = useState(g.how ?? "");
  const why = how.trim().length >= 3; const none = !on.length;
  return (
    <Dialog title={g.name} width={600} busy={busy} onClose={onClose} testId="check-swap" footer={<>
      <Btn disabled={busy || !why || !none} onClick={() => onSave([], how.trim())}>None of them swap</Btn>
      <Btn kind="primary" busy={busy} disabled={!why || on.length < 2} onClick={() => onSave(on, how.trim())}>They fit in place of each other</Btn>
    </>}>
      <div className="flex flex-wrap items-center gap-3"><Cars n={g.cars} /><p className="text-[15px] text-[var(--pdb-muted)]">Tick the ones that swap.</p></div>
      <ul className="mt-4 flex flex-col gap-2">
        {g.parts.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-[16px] border border-[var(--pdb-border)] pr-2">
            <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--pdb-primary)]" checked={on.includes(p.id)} disabled={busy} onChange={(e) => setOn((v) => (e.target.checked ? [...v, p.id] : v.filter((x) => x !== p.id)))} />
              <span className="min-w-0"><span className="block break-words text-[15px] font-semibold">{label(p)}</span><span className="block text-[13px] text-[var(--pdb-muted)]">{p.kind === "oem" ? "Genuine" : p.kind === "oe_supplier" ? "Original supplier" : "Aftermarket"}</span></span>
            </label>
            <Btn icon="visibility" aria-label={`Open ${label(p)}`} disabled={busy} onClick={() => openPart(p.partNumber || p.name)}>Open</Btn>
          </li>
        ))}
      </ul>
      <label className="mt-4 block text-[14px] font-semibold">How do you know?
        <textarea className={`${FIELD} mt-1.5 min-h-[88px] w-full py-3 font-normal`} maxLength={300} disabled={busy} value={how} onChange={(e) => setHow(e.target.value)} />
      </label>
      {error ? <p role="alert" className="mt-3 text-[14px] font-semibold text-[var(--pdb-danger)]">{error instanceof Error ? error.message : "Couldn't save. Try again."}</p> : null}
    </Dialog>
  );
}
