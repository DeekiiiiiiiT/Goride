// Stitch: "Parts shops asked for" (desktop + phone). docs/plans/plug-partners-auto-parts.md §16.18, K3.
// Dominion sees the part and how many shops asked. Never which shops.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Btn, Chip, CouldNotLoad, Dialog, Empty, PIcon, Pill } from "../kit/pdbKit";
import { writeCatalogSearch } from "../partsCatalogUrl";
import { answerShopPartRequest, fetchShopPartRequests, type ShopPartRequest, type ShopRequestReason, type ShopRequestState } from "./addPartsApi";

const REASONS: Array<[ShopRequestReason, string]> = [["number_not_found", "Number not found"], ["not_a_car_part", "Not a car part"], ["wrong_maker", "Wrong maker"]];
const TABS: Array<[ShopRequestState, string]> = [["waiting", "Waiting"], ["added", "Added"], ["no", "Can't be added"]];
const NOTHING: Record<ShopRequestState, string> = { waiting: "Nothing is waiting.", added: "Nothing added yet.", no: "Nothing here." };

function openPart(number: string) {
  writeCatalogSearch({ tab: "All parts", fp: null, q: number, make: null, model: null, car: null, part: null }, "push");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function ShopRequests({ onBack, onAdd }: { onBack: () => void; onAdd: (r: ShopPartRequest) => void }) {
  const qc = useQueryClient();
  const [state, setState] = useState<ShopRequestState>("waiting");
  const [refusing, setRefusing] = useState<ShopPartRequest | null>(null);
  const q = useQuery({ queryKey: ["shop-part-requests", state], queryFn: () => fetchShopPartRequests(state) });
  const answer = useMutation({
    mutationFn: ({ r, ...a }: { r: ShopPartRequest; partId?: string; reason?: ShopRequestReason; done: string }) => answerShopPartRequest(r.id, { partId: a.partId, reason: a.reason }),
    onSuccess: (_d, a) => { toast.success(a.done); setRefusing(null); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save. Try again."),
    onSettled: () => qc.invalidateQueries({ queryKey: ["shop-part-requests"] }),
  });
  const busy = (r: ShopPartRequest) => answer.isPending && answer.variables?.r.id === r.id;

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5" data-testid="shop-requests">
      <div><Btn icon="arrow_back" onClick={onBack}>Back to Add parts</Btn></div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="pdb-head text-[24px] font-bold tracking-tight md:text-[28px]">Parts shops asked for</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which ones">
          {TABS.map(([s, label]) => <Pill key={s} on={state === s} onClick={() => setState(s)} testId={`shop-requests-${s}`}>{label}{q.data ? ` ${q.data.totals[s]}` : ""}</Pill>)}
        </div>
      </div>
      {q.isLoading ? <div data-testid="pdb-loading" aria-busy="true" aria-label="Loading" className="flex flex-col gap-4">{[0, 1, 2].map((i) => <div key={i} className="pdb-skel h-24 rounded-[24px]" />)}</div> : null}
      {q.isError ? <CouldNotLoad onRetry={() => { void q.refetch(); }} /> : null}
      {q.data && !q.data.items.length ? <Empty title={NOTHING[state]} /> : null}
      {q.data?.items.length ? (
        <ul className="pdb-rows">
          {q.data.items.map((r) => (
            <li key={r.id} data-testid="shop-request" className="flex flex-col gap-4 md:flex-row md:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name="inventory_2" className="text-[22px]" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[16px] font-semibold">{r.name}</p>
                      <p className="break-words text-[14px] text-[var(--pdb-muted)]">{r.maker} · {r.partNumber}</p>
                    </div>
                    <span className="shrink-0 md:hidden"><Shops n={r.shops} /></span>
                  </div>
                  {r.cars.length ? <div className="mt-2 flex flex-wrap gap-2">{r.cars.map((c) => <span key={c} className="rounded-full bg-[var(--pdb-raised)] px-3 py-1 text-[13px] font-semibold text-[var(--pdb-muted)] [overflow-wrap:anywhere]">{c}</span>)}</div> : null}
                  <Note r={r} state={state} />
                </div>
              </div>
              <span className="hidden shrink-0 md:block"><Shops n={r.shops} /></span>
              <div className="flex shrink-0 gap-3 *:flex-1 md:*:flex-none">
                {state === "waiting" ? (
                  <>
                    {!r.onFile ? <Btn kind="primary" disabled={answer.isPending} onClick={() => onAdd(r)}>Add this part</Btn>
                      : r.onFile.confirmed ? <Btn kind="primary" busy={busy(r)} disabled={answer.isPending} onClick={() => answer.mutate({ r, partId: r.onFile!.id, done: "Shops can link it now" })}>Use this one</Btn>
                        : <Btn kind="primary" onClick={() => openPart(r.onFile!.partNumber ?? r.partNumber)}>Check it</Btn>}
                    <Btn disabled={answer.isPending} onClick={() => setRefusing(r)}>Can't add</Btn>
                  </>
                ) : (
                  <>
                    {state === "added" ? <Btn icon="visibility" onClick={() => openPart(r.part?.partNumber ?? r.partNumber)}>Open</Btn> : null}
                    {state === "no" || r.picked ? <Btn icon="undo" busy={busy(r)} disabled={answer.isPending} onClick={() => answer.mutate({ r, done: "Back to waiting" })}>Put back</Btn> : null}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {q.data && q.data.items.length < q.data.totals[state] ? <p className="text-center text-[14px] text-[var(--pdb-muted)]">The first {q.data.items.length} of {q.data.totals[state]}.</p> : null}
      {refusing ? <CantAdd r={refusing} busy={answer.isPending} onClose={() => { if (!answer.isPending) setRefusing(null); }} onPick={(reason) => answer.mutate({ r: refusing, reason, done: "Moved to Can't be added" })} /> : null}
    </div>
  );
}

const Shops = ({ n }: { n: number }) => <Chip tone="violet">{n} {n === 1 ? "shop" : "shops"}</Chip>;

function Note({ r, state }: { r: ShopPartRequest; state: ShopRequestState }) {
  const name = (p: { maker: string | null; partNumber: string | null }) => `${p.maker ?? ""} ${p.partNumber ?? ""}`.trim();
  const line = (icon: string, colour: string, text: string) => <p className={`mt-2 flex items-center gap-1.5 text-[14px] font-semibold ${colour}`}><PIcon name={icon} className="text-[18px]" /><span className="min-w-0 break-words">{text}</span></p>;
  if (state === "added") return r.part ? line("check_circle", "text-[var(--pdb-ok)]", `${r.part.name} · ${name(r.part)}`) : null;
  if (state === "no") return line("block", "text-[var(--pdb-warn)]", REASONS.find(([k]) => k === r.reason)?.[1] ?? "");
  if (!r.onFile) return null;
  return r.onFile.confirmed ? line("check_circle", "text-[var(--pdb-ok)]", `On file as ${name(r.onFile)}`) : line("schedule", "text-[var(--pdb-warn)]", `On file as ${name(r.onFile)}, needs checking`);
}

function CantAdd({ r, busy, onPick, onClose }: { r: ShopPartRequest; busy: boolean; onPick: (reason: ShopRequestReason) => void; onClose: () => void }) {
  const [reason, setReason] = useState<ShopRequestReason | null>(null);
  return (
    <Dialog title="Why can't it be added?" width={480} busy={busy} onClose={onClose} testId="cant-add" footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn kind="primary" busy={busy} disabled={!reason} onClick={() => reason && onPick(reason)}>Can't add</Btn></>}>
      <p className="text-[15px] text-[var(--pdb-muted)]">{r.name} · {r.maker} {r.partNumber}</p>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Reason">{REASONS.map(([k, label]) => <Pill key={k} on={reason === k} onClick={() => setReason(k)}>{label}</Pill>)}</div>
    </Dialog>
  );
}
