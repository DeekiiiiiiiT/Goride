// Stitch web 2 and 7, phone 2 and 7: the manual, the service schedule, and what an upload did for this car.
import { useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { listVehicleCatalogPicker } from "../../../services/vehicleCatalogService";
import { AddManualsDialog } from "../maintenance-master/manuals/batch/AddManualsDialog";
import "../maintenance-master/maintenanceMasterTheme.css";
import { Btn, Chip, CouldNotLoad, Dialog, PIcon, btnClass, makerGradient } from "../parts-database/kit/pdbKit";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { Strip, count } from "./bits";
import { JOBS_KEY, bookDates, carJobsApi, findUrl, roadOf, spanWords, spansWords, stopOf, type Book, type CarJob, type Span, type StepState } from "./carJobsApi";
import { Road, StopDot } from "./carJobsKit";

export type BookKind = "manual" | "schedule";
const openBook = (id: string) => goDominionPage("maintenance-templates", { tab: "manuals", book: id });

function Cover({ make, missing }: { make: string; missing?: boolean }) {
  return missing ? (
    <span aria-hidden className="flex h-[112px] w-20 shrink-0 items-center justify-center rounded-[14px] border-2 border-dashed border-[var(--pdb-control)] bg-[var(--pdb-raised)] text-[var(--pdb-muted)]"><PIcon name="menu_book" size={28} /></span>
  ) : (
    <span aria-hidden className="relative flex h-[112px] w-20 shrink-0 items-center justify-center rounded-[14px] text-[#ffffff] shadow-[0_10px_20px_-10px_rgba(15,23,42,0.5)]" style={{ background: makerGradient(make) }}>
      <span className="absolute left-2.5 right-7 top-3 h-1.5 rounded-full bg-[rgba(255,255,255,0.55)]" /><PIcon name="menu_book" size={28} /><span className="absolute bottom-3 left-2.5 right-2.5 h-1.5 rounded-full bg-[rgba(255,255,255,0.35)]" />
    </span>
  );
}

function BookLine({ b, make }: { b: Book; make: string }) {
  return (
    <div className="flex items-center gap-4" data-testid="job-book">
      <Cover make={make} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className="pdb-head line-clamp-3 break-words text-[16px] font-bold leading-5">{b.title}</p>
        <p className="text-[14px] text-[var(--pdb-muted)]">{bookDates(b)}</p>
        {b.status === "reading" ? <Chip tone="violet" icon="hourglass_top">Roam is reading it</Chip> : b.status === "waiting_check" || b.toCheck ? <Chip tone="warn">{b.toCheck ? `${b.toCheck} to check` : "To check"}</Chip> : null}
        <Btn className="mt-2" onClick={() => openBook(b.id)} aria-label={`${b.status === "waiting_check" || b.toCheck ? "Check" : "Open"} ${b.title}`}>{b.status === "waiting_check" || b.toCheck ? "Check it" : "Open"}</Btn>
      </div>
    </div>
  );
}

function Box({ d, kind, state, missing, books, canWrite, onAdd, onCantFind, onLook, busy }: {
  d: CarJob; kind: BookKind; state: StepState; missing: Span[]; books: Book[]; canWrite: boolean; onAdd: () => void; onCantFind: () => void; onLook: () => void; busy: boolean;
}) {
  const open = state === "open";
  const now = open && (kind === "manual" || d.steps.manual !== "open");
  const word = kind === "manual" ? "manual" : "schedule";
  const wanted = missing.length ? missing : d.build ? [d.build] : [];
  return (
    <section aria-label={kind === "manual" ? "Manual" : "Service schedule"} data-testid={`job-${kind}`} data-state={state} className={`flex min-w-0 flex-col gap-4 rounded-[24px] p-4 md:p-6 ${open ? "border-2 border-[var(--pdb-primary)] bg-[var(--pdb-solid)]" : "border border-[var(--pdb-border)] bg-[var(--pdb-raised)]"}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="pdb-head text-[18px] font-bold">{kind === "manual" ? "Manual" : "Service schedule"}</h3>
        <StopDot state={state} icon="radio_button_checked" now={open} size={28} />
      </div>
      {books.map((b) => <BookLine key={b.id} b={b} make={d.make} />)}
      {open ? (
        <>
          <div className="flex items-start gap-4">
            {books.length ? null : <Cover make={d.make} missing />}
            <div className="flex min-w-0 flex-col gap-2">
              <p className="text-[16px] font-semibold">{books.length ? "Still needs" : "Look for this one"}</p>
              <span className="flex flex-wrap gap-2">
                {[d.model, d.frame, d.engine, ...wanted.map(spanWords)].filter(Boolean).map((t) => <span key={t} className="pdb-num rounded-[12px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] px-3 py-1.5 text-[14px] font-medium">{t}</span>)}
              </span>
            </div>
          </div>
          <div className="mt-auto flex flex-wrap gap-3">
            <a href={findUrl(d, kind)} target="_blank" rel="noreferrer noopener" data-testid={`job-find-${kind}`} className={btnClass(now ? "primary" : "secondary", "max-md:w-full")}><PIcon name="search" className="text-[18px]" />Find it</a>
            {canWrite ? <Btn icon="add" className="!whitespace-nowrap max-md:flex-1 max-md:!gap-1 max-md:!px-1" onClick={onAdd} data-testid={`job-add-${kind}`}>Add {word}</Btn> : null}
            {canWrite ? <Btn kind="quiet" className="max-md:flex-1 max-md:!px-2" onClick={onCantFind} data-testid={`job-cant-${kind}`}>I can't find it</Btn> : null}
          </div>
        </>
      ) : state === "closed" ? (
        <>
          <div className="flex items-center gap-4">{books.length ? null : <Cover make={d.make} missing />}<p className="text-[15px] text-[var(--pdb-muted)]">Not found yet{wanted.length ? <span className="block">{spansWords(wanted)}</span> : null}</p></div>
          {canWrite ? <div className="mt-auto flex flex-wrap gap-3"><Btn icon="search" busy={busy} onClick={onLook} data-testid={`job-look-${kind}`}>Look again</Btn><Btn icon="add" onClick={onAdd}>Add {word}</Btn></div> : null}
        </>
      ) : null}
    </section>
  );
}

export function BookStop({ d, token, canWrite, busy, onStay, onNext, onCantFind, onLook }: { onStay: () => void; onNext: () => void; d: CarJob; token: string; canWrite: boolean; busy: string; onCantFind: (what: BookKind) => void; onLook: (what: BookKind) => void }) {
  const client = useQueryClient();
  const [adding, setAdding] = useState<BookKind | null>(null);
  const [added, setAdded] = useState<{ kind: BookKind; ids: string[] } | null>(null);
  const cars = useQuery({ queryKey: ["vehicle-catalog-picker"], queryFn: () => listVehicleCatalogPicker(token), enabled: Boolean(adding && token), staleTime: 600_000 });
  const platform = useMemo(() => (cars.data?.items.find((c) => c.id === d.id) as { platform_id?: string | null } | undefined)?.platform_id ?? null, [cars.data, d.id]);
  // The window starts again whenever this changes, so it must stay the same thing while files are in it.
  const preset = useMemo(() => (platform ? { platformId: platform, name: `${d.make} ${d.model}` } : null), [platform, d.make, d.model]);
  const fresh = () => { void client.invalidateQueries({ queryKey: JOBS_KEY }); void client.invalidateQueries({ queryKey: ["service-schedules"] }); };
  const manuals = d.books.filter((b) => b.type === "owners_manual");
  // A manual with the schedule printed in it counts for both.
  const schedules = d.books.filter((b) => b.type !== "owners_manual" || b.rules > 0);
  const box = (kind: BookKind) => ({ d, kind, canWrite, state: d.steps[kind], missing: d[kind].missing, busy: busy === kind, onAdd: () => { onStay(); setAdding(kind); }, onCantFind: () => onCantFind(kind), onLook: () => onLook(kind) });
  const close = () => { setAdding(null); fresh(); };
  return (
    <>
      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Box {...box("manual")} books={manuals} />
        <Box {...box("schedule")} books={schedules} />
      </div>
      {d.steps.schedule === "done" ? null : <Strip tone="plain" icon="schedule">Using Roam's general schedule for now</Strip>}
      {adding && !cars.data ? (
        <Dialog title={adding === "manual" ? "Add manual" : "Add schedule"} onClose={() => setAdding(null)} width={480}>
          {cars.isError ? <CouldNotLoad onRetry={() => void cars.refetch()} /> : <div className="pdb-skel mb-4 h-40 rounded-[20px]" aria-busy="true" aria-label="Loading" />}
        </Dialog>
      ) : null}
      {adding && cars.data ? (
        <div className="maintenance-master-stitch">
          <AddManualsDialog open token={token} catalog={cars.data.items} preset={preset} onClose={close} onDone={(_n, ids) => { const kind = adding; close(); if (ids?.length) setAdded({ kind, ids }); }} onCatalogChanged={() => void client.invalidateQueries({ queryKey: ["vehicle-catalog-picker"] })} />
        </div>
      ) : null}
      {added ? <AfterUpload d={d} ids={added.ids} onClose={() => { setAdded(null); fresh(); onNext(); }} onAnother={() => { const kind = added.kind; setAdded(null); fresh(); setAdding(kind); }} /> : null}
    </>
  );
}

/** The car's build dates and the book's, one over the other. */
function Bars({ car, book, name }: { car: Span; book: Span; name: string }) {
  const last = Math.min(book[1], Math.max(car[1], book[0]) + 12), first = Math.max(book[0], Math.min(car[0], book[1]) - 12);
  const from = Math.min(car[0], first), whole = Math.max(car[1], last) - from + 1;
  const bar = (label: string, a: number, b: number, words: string, look: string) => (
    <div className="flex flex-col gap-1.5">
      <span className="flex justify-between gap-3 text-[14px]"><b className="font-semibold">{label}</b><span className="pdb-num text-[var(--pdb-muted)]">{words}</span></span>
      <span aria-hidden className="relative block h-3 rounded-full bg-[var(--pdb-raised)]"><span className={`absolute inset-y-0 rounded-full ${look}`} style={{ left: `${((a - from) / whole) * 100}%`, width: `${Math.max(3, ((b - a + 1) / whole) * 100)}%` }} /></span>
    </div>
  );
  return <div className="flex flex-col gap-3 rounded-[20px] border border-[var(--pdb-border)] p-4">{bar(name, car[0], car[1], spanWords(car), "bg-[var(--pdb-control)]")}{bar("This book", first, last, spanWords(book), "bg-gradient-to-r from-[#6d4aff] to-[#ff7a59]")}</div>;
}

/** C4: what the book covers, how many other cars it helped, or why this car still needs one. */
export function AfterUpload({ d, ids, onClose, onAnother }: { d: CarJob; ids: string[]; onClose: () => void; onAnother: () => void }) {
  const client = useQueryClient();
  const books = useQueries({
    queries: ids.map((id) => ({
      queryKey: [...JOBS_KEY, "book", d.id, id],
      queryFn: async () => { const b = await carJobsApi.book(d.id, id); if (b.status !== "reading") void client.invalidateQueries({ queryKey: [...JOBS_KEY, "one", d.id] }); return b; },
      refetchInterval: (q: { state: { data?: { status: string } } }) => (q.state.data && q.state.data.status !== "reading" ? false as const : 5_000),
    })),
  });
  const ready = books.flatMap((b) => (b.data ? [b.data] : []));
  const first = ready[0];
  const failed = books.some((b) => b.isError) && !first;
  const reading = ready.some((b) => b.status === "reading");
  const both = ready.length > 1;
  const stopped = ready.find((b) => b.status === "stopped");
  const kind: BookKind = first?.type === "owners_manual" ? "manual" : "schedule";
  const open = !reading && !stopped && first && !first.why ? (["manual", "schedule"] as const).filter((k) => d.steps[k] === "open" && (kind === k || (kind === "manual" && k === "schedule"))) : [];
  const waiting = first?.status === "waiting_check" || d.books.some((b) => ids.includes(b.id) && b.toCheck > 0);
  const helped = Math.max(0, ...ready.filter((b) => !b.why && b.status !== "stopped").map((b) => b.cars));
  return (
    <Dialog testId="after-upload" width={600} title={!first ? "Adding it" : stopped ? "Reading stopped" : both ? `${ready.length} books added` : kind === "manual" ? "Manual added" : "Schedule added"} onClose={onClose} footer={<><Btn onClick={onAnother}>Add another</Btn><Btn kind="primary" onClick={onClose} data-testid="after-done">Done</Btn></>}>
      {failed ? <CouldNotLoad onRetry={() => books.forEach((b) => void b.refetch())} /> : !first ? <div className="pdb-skel h-48 rounded-[20px]" aria-busy="true" aria-label="Loading" /> : (
        <div className="flex flex-col gap-5 pb-2">
          {ready.map((b) => (
            <div key={b.id} className="flex flex-col gap-4">
              <div className="flex items-center gap-4"><Cover make={d.make} /><div className="min-w-0"><p className="pdb-head break-words text-[17px] font-bold leading-6">{b.title}</p><p className="text-[14px] text-[var(--pdb-muted)]">{bookDates(b)}</p></div></div>
              {b.status === "stopped" ? <Strip tone="warn" icon="error"><span data-testid="after-stopped">Roam couldn't finish reading it, so it doesn't count yet</span><Btn className="mt-2 self-start" onClick={() => openBook(b.id)}>Open it</Btn></Strip> : b.why ? <Strip tone="warn" icon="error"><span data-testid="after-why">It doesn't cover this {d.model}: {b.why}</span></Strip> : d.build && b.from != null && b.to != null ? <Bars car={d.build} book={[b.from, b.to]} name={`This ${d.model}`} /> : null}
            </div>
          ))}
          <Road steps={d.steps} now={stopOf(d.next)} />
          {reading ? <Strip tone="plain" icon="hourglass_top"><span role="status">Roam is reading it. You can close this.</span></Strip> : null}
          {!reading && waiting && !first.why ? <Strip tone="warn" icon="fact_check"><span>It counts once you've checked it</span><Btn className="mt-2 self-start" onClick={() => openBook(first.id)}>Check it</Btn></Strip> : null}
          {open.map((k) => <Strip key={k} tone="warn" icon="event_busy"><span data-testid={`after-still-${k}`}>This {d.model} still needs {k === "manual" ? "a manual" : "a schedule"}{d[k].missing.length ? ` for ${spansWords(d[k].missing)}` : ""}</span></Strip>)}
          {!reading && !first.why && roadOf(d.steps).book === "done" ? <Strip tone="ok" icon="check_circle">Manual and schedule are done</Strip> : null}
          {helped ? <Strip tone="ok" icon="group">Fits {count(helped, "other car")} on the list too</Strip> : null}
        </div>
      )}
    </Dialog>
  );
}
