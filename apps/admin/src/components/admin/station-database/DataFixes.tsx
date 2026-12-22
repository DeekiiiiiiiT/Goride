// Data fixes, a tab on Stations (plan §5.4). Look: the owner's Stitch "Data fixes" (desktop screen 16, phone screen 19).
import { useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BadgeCheck, ChevronRight, Copy, IdCard, MapPin, MapPinned, Tag } from "lucide-react";
import { ListSkeleton, LoadError, StateCard } from "../fuel-kit/FuelKit";
import { FIX_QUEUES, fetchFixes, type FixQueue } from "./dataFixesApi";
import { FixRunner, QUEUE_TITLE } from "./FixRunner";
import "./dataFixes.css";

export type { FixQueue } from "./dataFixesApi";

const CARD: Record<FixQueue, { icon: ReactNode; tint: string; ink: string; hint?: string }> = {
  pins: { icon: <MapPin size={22} />, tint: "#ffe4dc", ink: "#c2410c", hint: "Verified stations first" },
  names: { icon: <IdCard size={22} />, tint: "#99f6e4", ink: "#0f766e", hint: "Company names, not station names" },
  brand: { icon: <Tag size={22} />, tint: "#dbeafe", ink: "#1d4ed8" },
  duplicates: { icon: <Copy size={22} />, tint: "#ffe4e6", ink: "#be123c" },
  parish: { icon: <MapPinned size={22} />, tint: "#99f6e4", ink: "#0f766e" },
};

function rowLine(queue: FixQueue, r: { brand_name: string | null; parish_name: string | null; address: string | null; suggested_name?: string | null; candidate?: { name: string; distance_m: number | null } | null; parish_text: string | null; map_parish?: string | null; fill_count: number; status: string }) {
  if (queue === "duplicates" && r.candidate) return `Near ${r.candidate.name}${r.candidate.distance_m != null ? ` · ${Math.round(r.candidate.distance_m)} m` : ""}`;
  if (queue === "names" && r.suggested_name) return `Suggested: ${r.suggested_name}`;
  if (queue === "parish") return `Typed ${r.parish_text || "—"} · map says ${r.map_parish || r.parish_name || "—"}`;
  return [r.brand_name || "No brand", r.address, r.parish_name].filter(Boolean).join(" · ");
}

export function DataFixes({
  queue,
  onQueue,
  canEdit,
  brands,
  onOpenStation,
  onDone,
}: {
  queue: FixQueue;
  onQueue: (q: FixQueue) => void;
  canEdit: boolean;
  brands: { id: string; name: string }[];
  onOpenStation: (id: string) => void;
  onDone: (message: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [running, setRunning] = useState(false);
  const query = useQuery({
    queryKey: ["fuel-fixes", queue, page],
    queryFn: () => fetchFixes(queue, page),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const d = query.data;
  const counts = d?.counts;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;

  const pick = (q: FixQueue) => {
    setPage(1);
    onQueue(q);
  };

  if (running) {
    return (
      <FixRunner
        queue={queue}
        total={counts?.[queue] ?? d?.total ?? 0}
        canEdit={canEdit}
        brands={brands}
        onOpenStation={onOpenStation}
        onStop={(fixed) => {
          setRunning(false);
          void query.refetch();
          if (fixed) onDone(fixed === 1 ? "1 station fixed." : `${fixed} stations fixed.`);
        }}
      />
    );
  }

  if (!d && query.isError) return <LoadError what="data fixes" onRetry={() => void query.refetch()} busy={query.isFetching} />;

  return (
    <div className="space-y-5">
      <div className="fx-cards">
        {FIX_QUEUES.map((q) => {
          const n = counts?.[q];
          const c = CARD[q];
          const on = q === queue;
          return (
            <section key={q} className="fd-card fx-card" data-on={on || undefined} aria-labelledby={`fx-${q}`}>
              <div className="flex items-start justify-between gap-3">
                <span className="fx-card-icon" style={{ background: c.tint, color: c.ink }} aria-hidden>
                  {c.icon}
                </span>
                <span className="fx-card-n fd-num">{n ?? "—"}</span>
              </div>
              <h3 id={`fx-${q}`} className="mt-3 text-2xl font-bold">
                {QUEUE_TITLE[q]}
              </h3>
              {c.hint ? <p className="fd-muted">{c.hint}</p> : <p className="fd-muted max-md:hidden">&nbsp;</p>}
              <div className="mt-auto pt-4 flex gap-2 max-md:flex-row md:flex-col">
                <button
                  type="button"
                  className={`fd-btn ${on ? "fd-btn-primary" : "fd-btn-secondary"} w-full`}
                  onClick={() => {
                    pick(q);
                    if (n) setRunning(true);
                  }}
                  disabled={!n}
                >
                  {n ? "Start" : "Nothing to fix"}
                </button>
                {n ? (
                  <button type="button" className="fd-btn fd-btn-ghost w-full" aria-pressed={on} onClick={() => pick(q)}>
                    {on ? "Showing list" : "See list"}
                  </button>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>

      <section className="fd-card fd-panel" aria-labelledby="fx-list">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 id="fx-list" className="text-2xl font-bold">
            {QUEUE_TITLE[queue]}
          </h2>
          {counts ? <span className="fd-count">{counts[queue]}</span> : null}
          <span className="flex-1" />
          {counts?.[queue] ? (
            <button type="button" className="fd-btn fd-btn-primary max-md:w-full" onClick={() => setRunning(true)}>
              Start fixing
            </button>
          ) : null}
        </div>
        {!d ? (
          <ListSkeleton label="Loading the queue" rows={5} />
        ) : d.rows.length === 0 ? (
          <StateCard tone="success" icon={<BadgeCheck size={28} />} title="All clear" text={`No stations in ${QUEUE_TITLE[queue].toLowerCase()}.`} />
        ) : (
          <>
            <ul className="space-y-2" aria-busy={query.isFetching}>
              {d.rows.map((r) => (
                <li key={r.id}>
                  <button type="button" className="fx-row" onClick={() => onOpenStation(r.id)}>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{r.name}</span>
                      <span className="block text-sm fd-muted truncate">{rowLine(queue, r)}</span>
                    </span>
                    <span className={`fd-pill ${r.status === "verified" ? "fd-pill-verified" : "fd-pill-pending"} max-md:hidden`}>{r.status === "verified" ? "Verified" : "Pending"}</span>
                    <span className="text-sm fd-muted tabular-nums whitespace-nowrap max-md:hidden">
                      {r.fill_count} {r.fill_count === 1 ? "fill" : "fills"}
                    </span>
                    <ChevronRight size={20} className="fd-muted" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            {pages > 1 ? (
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-sm fd-muted">
                  Page {page} of {pages}
                </span>
                <div className="flex gap-2">
                  <button type="button" className="fd-btn fd-btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <button type="button" className="fd-btn fd-btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
