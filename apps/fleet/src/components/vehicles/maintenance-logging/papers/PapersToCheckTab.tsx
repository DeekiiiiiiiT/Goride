/**
 * Papers to check (docs/service-papers-scan-plan.md F2) — the tab body on the Maintenance hub.
 * Look from Stitch "papers_to_check_*"; words from docs/stitch/service-papers-fleet-prompt.txt. No search, filter,
 * sort or bulk select on purpose (the prompt's DO NOT ADD list).
 */
import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, AlertTriangle, BadgeCheck, CloudUpload, FileText } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import {
  asPaperRow,
  dayLabel,
  pagesLabel,
  paperMoney,
  paperTiles,
  reasonChip,
  paybackPending,
  paybackWords,
  sourceChip,
  whoPaidChip,
  type PaperRow,
  type Tone,
} from "./paperRows";
import { PaperRejectBox } from "./PaperCheckParts";

const CHIP: Record<Tone, string> = {
  red: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200",
  pink: "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200",
  blue: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200",
  grey: "bg-surface-container text-on-surface-variant",
};

function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium leading-none ${CHIP[tone]}`}>{children}</span>;
}

function Tile({
  label,
  count,
  line,
  icon,
  alert,
}: {
  label: string;
  count: number;
  line: string;
  icon: React.ReactNode;
  alert?: boolean;
}) {
  const red = alert && count > 0;
  return (
    <div className={`flex items-start justify-between rounded-xl p-5 ${red ? "bg-red-50 dark:bg-red-950/30" : "bg-indigo-50/60 dark:bg-indigo-950/20"}`}>
      <div>
        <div className={`text-xs font-semibold uppercase tracking-wider ${red ? "text-red-800 dark:text-red-200" : "text-on-surface-variant"}`}>{label}</div>
        <div className={`mt-2 text-3xl font-semibold tabular-nums ${red ? "text-red-700 dark:text-red-300" : "text-on-surface"}`}>{count}</div>
        <div className={`mt-1 text-sm ${red ? "text-red-800 dark:text-red-200" : "text-on-surface-variant"}`}>{line}</div>
      </div>
      <span className={red ? "text-red-700 dark:text-red-300" : "text-on-surface-variant"}>{icon}</span>
    </div>
  );
}

export function PapersToCheckTab({
  onOpen,
  onLogInstead,
  onCountChange,
  reloadKey,
}: {
  onOpen: (paperId: string) => void;
  onLogInstead: () => void;
  onCountChange?: (n: number) => void;
  /** Bumped by the hub after a paper is logged, rejected or joined. */
  reloadKey?: number;
}) {
  const [rows, setRows] = useState<PaperRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    setRows(null);
    try {
      const res = await api.listServicePapers("open");
      const list = (res.papers || []).map(asPaperRow);
      setRows(list);
      onCountChange?.(list.filter((p) => p.status !== "needs_page" && p.status !== "logged").length);
    } catch {
      setFailed(true);
    }
  }, [onCountChange]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const payback = async (id: string, action: "payback-retry" | "payback-paid") => {
    setBusy(true);
    try {
      const res = await api.servicePaperAction(id, action);
      toast.success(
        action === "payback-paid"
          ? "Marked as paid to the driver."
          : res.paybackState === "manual_task"
            ? "The driver has no open settlement week. Pay them directly."
            : "Paid back in the driver's settlement.",
      );
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Not paid back yet — try again.");
    } finally {
      setBusy(false);
    }
  };

  const reject = async (id: string, reason: string) => {
    setBusy(true);
    try {
      await api.servicePaperAction(id, "reject", { reason });
      toast.success("Papers rejected. The driver sees why.");
      setRejecting(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (failed) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950/30" data-testid="papers-error">
        <AlertCircle className="mx-auto h-6 w-6 text-red-700 dark:text-red-300" aria-hidden />
        <p className="mt-2 font-medium text-red-900 dark:text-red-100">Couldn't load the papers.</p>
        <button type="button" onClick={() => void load()} className="mt-4 min-h-[44px] rounded-lg bg-[#1a1b22] px-5 text-sm font-medium text-white dark:bg-white dark:text-[#1a1b22]">
          Try again
        </button>
      </div>
    );
  }

  if (!rows) {
    return (
      <div className="space-y-4" aria-busy="true" data-testid="papers-loading">
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-surface-container" />
          ))}
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-surface-container-low" />
        ))}
      </div>
    );
  }

  const tiles = paperTiles(rows);

  return (
    <div className="space-y-4" data-testid="papers-to-check">
      <section className="grid gap-4 md:grid-cols-3">
        <Tile label="Waiting to be read" count={tiles.waiting} line="The app is reading the papers" icon={<CloudUpload className="h-6 w-6" aria-hidden />} />
        <Tile label="Needs a look" count={tiles.needsLook} line="Photos it couldn't read" icon={<AlertTriangle className="h-6 w-6" aria-hidden />} alert />
        <Tile label="Ready to check" count={tiles.ready} line="Open one, fix it, save" icon={<BadgeCheck className="h-6 w-6" aria-hidden />} />
      </section>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-8 text-center" data-testid="papers-empty">
          <FileText className="mx-auto h-8 w-8 text-on-surface-variant" aria-hidden />
          <p className="mt-3 font-medium text-on-surface">No papers to check.</p>
          <p className="mt-1 text-sm text-on-surface-variant">When a driver sends a bill it shows up here.</p>
          <button type="button" onClick={onLogInstead} className="mt-4 min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-lowest px-5 text-sm font-medium">
            Log a service instead
          </button>
        </div>
      ) : (
        <>
          <p className="text-sm text-on-surface-variant">Showing the newest papers only. Older ones are not in this list.</p>
          <ul className="space-y-4">
            {rows.map((r) => {
              const total = paperMoney(r.total, r.currency);
              const paid = whoPaidChip(r);
              const reason = reasonChip(r, rows);
              const waitingPage = r.status === "needs_page";
              const owed = paybackPending(r);
              if (owed) {
                return (
                  <li key={r.id} className="rounded-xl border border-amber-300 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-950/30" data-testid="paper-payback-row">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <p className="font-medium text-amber-950 dark:text-amber-100">{paybackWords(r)}</p>
                        <p className="text-sm text-amber-900/80 dark:text-amber-200/80">
                          {[dayLabel(r.service_date ?? r.created_at), r.driverName, r.plate, r.shop_name].filter(Boolean).join(" · ")} · Service logged
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void payback(r.id, owed === "retry" ? "payback-retry" : "payback-paid")}
                        className="min-h-[44px] shrink-0 rounded-xl bg-[#1a1b22] px-5 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]"
                      >
                        {owed === "retry" ? "Retry pay-back" : "I paid them directly"}
                      </button>
                    </div>
                  </li>
                );
              }
              return (
                <li key={r.id} className="rounded-xl border border-outline-variant/60 bg-surface-container-lowest p-5" data-testid="paper-row">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-5">
                      {r.firstPageUrl ? (
                        <img src={r.firstPageUrl} alt="" loading="lazy" className="h-20 w-16 shrink-0 rounded-lg border border-outline-variant bg-surface-container object-cover" />
                      ) : (
                        <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg border border-outline-variant bg-surface-container">
                          <FileText className="h-5 w-5 text-on-surface-variant" aria-hidden />
                        </div>
                      )}
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-medium text-on-surface">{dayLabel(r.created_at)}</span>
                          {r.driverName ? (
                            <>
                              <span className="text-outline-variant">·</span>
                              <span className="font-medium text-on-surface">{r.driverName}</span>
                            </>
                          ) : null}
                          {r.plate ? (
                            <span className="rounded border border-outline-variant bg-surface-container px-2 py-0.5 font-mono text-sm text-on-surface">{r.plate}</span>
                          ) : null}
                          {r.carName ? <span className="text-sm text-on-surface-variant">{r.carName}</span> : null}
                        </div>
                        <div className="flex flex-wrap items-baseline gap-4">
                          <span className="text-sm text-on-surface-variant">{pagesLabel(r.pageCount)}</span>
                          {total ? (
                            <span className="font-mono text-lg font-semibold tabular-nums text-on-surface">{total}</span>
                          ) : (
                            <span className="italic text-on-surface-variant">Total not read</span>
                          )}
                          {r.shop_name ? (
                            <span className="font-medium text-on-surface">{r.shop_name}</span>
                          ) : (
                            <span className="italic text-on-surface-variant">Shop not read</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip tone={paid.tone}>{paid.text}</Chip>
                          <Chip tone="grey">{sourceChip(r)}</Chip>
                          {waitingPage ? <Chip tone="grey">Waiting for another page</Chip> : null}
                          {reason ? (
                            <Chip tone="red">
                              <AlertCircle className="h-3.5 w-3.5" aria-hidden />
                              {reason}
                            </Chip>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setRejecting(rejecting === r.id ? null : r.id)}
                        className="min-h-[44px] rounded-xl border border-red-600 px-4 font-medium text-red-700 hover:bg-red-50 dark:border-red-400 dark:text-red-300 dark:hover:bg-red-950/40"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpen(r.id)}
                        disabled={waitingPage}
                        className="min-h-[44px] rounded-xl bg-[#1a1b22] px-5 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]"
                      >
                        Open
                      </button>
                    </div>
                  </div>
                  {rejecting === r.id ? (
                    <div className="mt-4">
                      <PaperRejectBox busy={busy} onKeep={() => setRejecting(null)} onReject={(reason) => void reject(r.id, reason)} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
