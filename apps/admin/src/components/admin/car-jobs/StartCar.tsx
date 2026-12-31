// Stitch web 6, phone 6: start a car nobody has yet.
import { useDeferredValue, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, Chip, CouldNotLoad, Dialog, PIcon, SearchBox } from "../parts-database/kit/pdbKit";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { CarDot, Tick } from "../platforms/platformsKit";
import { useCars } from "../maintenance-master/schedules/desk";
import { JOBS_KEY, carJobsApi, factsLine, isWaiting, type JobList } from "./carJobsApi";

const MAX = 40;
export function StartCar({ token, onClose, onStarted }: { token: string; onClose: () => void; onStarted: (id: string) => void }) {
  const client = useQueryClient();
  const { query, cars } = useCars(token);
  const [q, setQ] = useState("");
  const late = useDeferredValue(q).trim().toLowerCase();
  const [picked, setPicked] = useState("");
  const needs = useQuery({ queryKey: [...JOBS_KEY, "needs"], queryFn: () => carJobsApi.list("needs"), staleTime: 30_000 });
  const past = useQuery({ queryKey: [...JOBS_KEY, "history"], queryFn: () => carJobsApi.list("history"), staleTime: 30_000 });
  const has = useMemo(() => {
    const ids = (d?: JobList) => new Set((d?.items ?? []).flatMap((i) => (isWaiting(i) ? [] : [i.id])));
    return { needs: ids(needs.data), past: ids(past.data) };
  }, [needs.data, past.data]);
  const hits = useMemo(() => {
    if (late.length < 2) return [];
    const words = late.split(/\s+/);
    return cars.filter((c) => { const hay = `${c.make} ${c.model} ${c.chassis_code ?? ""} ${c.catalog_trim ?? ""}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
  }, [cars, late]);
  const start = useMutation({
    mutationFn: () => carJobsApi.start(picked),
    onSuccess: ({ id }) => { void client.invalidateQueries({ queryKey: JOBS_KEY }); onStarted(id); },
  });
  return (
    <Dialog
      title="Start a car"
      testId="start-car"
      width={640}
      busy={start.isPending}
      onClose={onClose}
      footer={<><Btn onClick={onClose} disabled={start.isPending}>Cancel</Btn><Btn kind="primary" disabled={!picked} busy={start.isPending} onClick={() => start.mutate()} data-testid="start-car-go">Start</Btn></>}
    >
      <div className="flex min-h-[320px] flex-col gap-4">
        <SearchBox value={q} onChange={(v) => { setQ(v); setPicked(""); }} placeholder="Make, model or frame code" label="Make, model or frame code" autoFocus testId="start-car-search" />
        {query.isError && !query.data ? <CouldNotLoad onRetry={() => void query.refetch()} />
          : !query.data ? <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">{[0, 1, 2].map((n) => <div key={n} className="pdb-skel h-[72px] rounded-[20px]" />)}</div>
          : late.length < 2 ? null
          : hits.length ? (
            <div role="radiogroup" aria-label="Cars" className="flex flex-col gap-3">
              {hits.slice(0, MAX).map((c) => {
                const on = picked === c.id;
                return (
                  <button key={c.id} type="button" role="radio" aria-checked={on} data-testid="start-car-pick" onClick={() => setPicked(c.id)} className={`flex min-h-[72px] w-full items-center gap-3 rounded-[20px] border-[1.5px] px-4 py-3 text-left ${on ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] hover:bg-[var(--pdb-raised)]"}`}>
                    <CarDot make={c.make} />
                    <span className="min-w-0 flex-1">
                      <span className="pdb-head block break-words text-[16px] font-bold leading-5">{c.make} {c.model}</span>
                      <span className="block break-words text-[14px] leading-5 text-[var(--pdb-muted)]">{[factsLine({ from: c.production_start_year ?? null, to: c.production_end_year ?? null, cc: c.engine_displacement_cc ?? null, fuel: c.fuel ?? null, powertrain: c.powertrain ?? null, frame: c.chassis_code ?? null }), c.catalog_trim].filter(Boolean).join(" · ")}</span>
                    </span>
                    {has.past.has(c.id) ? <Chip tone="ok">Ready</Chip> : has.needs.has(c.id) ? <Chip tone="violet">Started</Chip> : null}
                    <Tick on={on} />
                  </button>
                );
              })}
              {hits.length > MAX ? <p className="text-center text-[14px] text-[var(--pdb-muted)]">Type more to see the other {hits.length - MAX}</p> : null}
            </div>
          ) : <p className="py-6 text-center text-[15px] text-[var(--pdb-muted)]" data-testid="start-car-none">No car matches "{q.trim()}"</p>}
        {query.data ? <Btn icon="add" className="!justify-start" onClick={() => goDominionPage("motor-vehicles", { v: "add", then: "job" })} data-testid="start-car-new">It isn't here</Btn> : null}
        {start.isError ? <p role="alert" className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{start.error.message}</p> : null}
      </div>
    </Dialog>
  );
}
