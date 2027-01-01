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
import { StatCard, StateEmpty, StateError, btn } from "../maintLook";
import { useIsMobile } from "../../../ui/use-mobile";
import { PhoneActionSheet } from "../../../drivers/look/PhoneActionSheet";
import { NotOnPhone, PhoneAlert } from "../../../phone/PhoneFrame";
import { PhoneStats } from "../../../phone/PhoneStats";
import { PhoneRow } from "../../../settings/PhoneRow";
import { Changes, useCanChange } from '../../../../plan/PlanContext';

const CHIP: Record<Tone, string> = {
  red: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200",
  pink: "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200",
  blue: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200",
  grey: "bg-[#eef0f6] text-[#475569]",
};

function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium leading-none ${CHIP[tone]}`}>{children}</span>;
}

function Tile({
  label,
  count,
  icon,
  alert,
}: {
  label: string;
  count: number;
  icon: React.ReactNode;
  alert?: boolean;
}) {
  const phone = useIsMobile();
  const red = alert && count > 0;
  return (
    <StatCard
      tone={red ? "rose" : alert ? "amber" : label.startsWith("Ready") ? "sky" : "indigo"}
      icon={icon}
      value={count}
      label={label}
      compact={phone}
    />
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
  const phone = useIsMobile();
  const canChange = useCanChange();
  const [menuFor, setMenuFor] = useState<PaperRow | null>(null);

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
      <div data-testid="papers-error">
        <StateError title="Couldn't load the papers." message="Check your connection and try again." onRetry={() => void load()} />
      </div>
    );
  }

  if (!rows) {
    return (
      <div className="space-y-4" aria-busy="true" data-testid="papers-loading">
        <div className="grid grid-cols-3 gap-3 md:gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-[20px] bg-[#eef0f6]" />
          ))}
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-[20px] bg-[#f5f6fe]" />
        ))}
      </div>
    );
  }

  const tiles = paperTiles(rows);

  return (
    <div className="space-y-4 max-md:space-y-0" data-testid="papers-to-check">
      <PhoneStats
        items={[
          { label: "Being read", value: tiles.waiting },
          { label: "Needs a look", value: tiles.needsLook, tone: tiles.needsLook ? "warn" : undefined },
          { label: "Ready to check", value: tiles.ready, tone: tiles.ready ? "brand" : undefined },
        ]}
      >
      <section className="grid grid-cols-3 gap-3 md:gap-4">
        <Tile label="Waiting to be read" count={tiles.waiting} icon={<CloudUpload className="h-6 w-6" aria-hidden />} />
        <Tile label="Needs a look" count={tiles.needsLook} icon={<AlertTriangle className="h-6 w-6" aria-hidden />} alert />
        <Tile label="Ready to check" count={tiles.ready} icon={<BadgeCheck className="h-6 w-6" aria-hidden />} />
      </section>
      </PhoneStats>

      {rows.length === 0 ? (
        <div data-testid="papers-empty">
          <StateEmpty
            icon="description"
            title="No papers to check."
            message="When a driver sends a bill it shows up here."
            action={
              <Changes><button type="button" onClick={onLogInstead} className={btn.secondary}>
                Log a service instead
              </button></Changes>
            }
          />
        </div>
      ) : (
        <>
          <NotOnPhone><PhoneAlert id="papers-newest-only" title="Showing the newest papers only" body="Older ones are not in this list." count={false} wide="bell" /></NotOnPhone>
          <ul className="space-y-4 max-md:space-y-2.5">
            {rows.map((r) => {
              const total = paperMoney(r.total, r.currency);
              const paid = whoPaidChip(r);
              const reason = reasonChip(r, rows);
              const waitingPage = r.status === "needs_page";
              const owed = paybackPending(r);
              if (owed) {
                return (
                  <li key={r.id} className="rounded-[20px] border border-amber-300 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-950/30" data-testid="paper-payback-row">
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
                        className="min-h-[44px] shrink-0 rounded-[14px] px-5 text-[15px] font-semibold disabled:opacity-50 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105"
                      >
                        {owed === "retry" ? "Retry pay-back" : "I paid them directly"}
                      </button>
                    </div>
                  </li>
                );
              }
              if (phone) {
                return (
                  <li key={r.id}>
                    <PhoneRow
                      testId="paper-row"
                      title={r.shop_name || "Shop not read"}
                      value={total || undefined}
                      sub={
                        <>
                          <span className="block">{[dayLabel(r.created_at), r.driverName, r.plate].filter(Boolean).join(" · ")}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            {reason ? <Chip tone="red">{reason}</Chip> : null}
                            {waitingPage ? <Chip tone="grey">Waiting for another page</Chip> : null}
                            <Chip tone={paid.tone}>{paid.text}</Chip>
                          </span>
                        </>
                      }
                      label={`Open the paper from ${r.shop_name || r.driverName || dayLabel(r.created_at)}`}
                      onClick={waitingPage ? undefined : () => onOpen(r.id)}
                      onMore={() => setMenuFor(r)}
                      moreLabel={`More for the paper from ${r.shop_name || r.driverName || dayLabel(r.created_at)}`}
                    >
                      {rejecting === r.id ? (
                        <div className="px-4 pb-4">
                          <PaperRejectBox busy={busy} onKeep={() => setRejecting(null)} onReject={(why) => void reject(r.id, why)} />
                        </div>
                      ) : null}
                    </PhoneRow>
                  </li>
                );
              }
              return (
                <li key={r.id} className="rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5" data-testid="paper-row">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-5">
                      {r.firstPageUrl ? (
                        <img src={r.firstPageUrl} alt="" loading="lazy" className="h-20 w-16 shrink-0 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-[#eef0f6] object-cover" />
                      ) : (
                        <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-[#eef0f6]">
                          <FileText className="h-5 w-5 text-[#475569]" aria-hidden />
                        </div>
                      )}
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-medium text-[#0b1026]">{dayLabel(r.created_at)}</span>
                          {r.driverName ? (
                            <>
                              <span className="text-outline-variant">·</span>
                              <span className="font-medium text-[#0b1026]">{r.driverName}</span>
                            </>
                          ) : null}
                          {r.plate ? (
                            <span className="rounded border border-[#d7dbe8] bg-[#eef0f6] px-2 py-0.5 font-bold text-sm text-[#0b1026]">{r.plate}</span>
                          ) : null}
                          {r.carName ? <span className="text-sm text-[#475569]">{r.carName}</span> : null}
                        </div>
                        <div className="flex flex-wrap items-baseline gap-4">
                          <span className="text-sm text-[#475569]">{pagesLabel(r.pageCount)}</span>
                          {total ? (
                            <span className="text-lg font-bold tabular-nums text-[#0b1026]">{total}</span>
                          ) : (
                            <span className="italic text-[#475569]">Total not read</span>
                          )}
                          {r.shop_name ? (
                            <span className="font-medium text-[#0b1026]">{r.shop_name}</span>
                          ) : (
                            <span className="italic text-[#475569]">Shop not read</span>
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
                      <Changes><button
                        type="button"
                        onClick={() => setRejecting(rejecting === r.id ? null : r.id)}
                        className="min-h-[48px] rounded-[14px] border border-red-600 px-4 font-medium text-red-700 hover:bg-red-50 dark:border-red-400 dark:text-red-300 dark:hover:bg-red-950/40"
                      >
                        Reject
                      </button></Changes>
                      <button
                        type="button"
                        onClick={() => onOpen(r.id)}
                        disabled={waitingPage}
                        className="min-h-[44px] rounded-[14px] px-5 text-[15px] font-semibold disabled:opacity-50 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105"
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
          <PhoneActionSheet
            open={menuFor !== null}
            onOpenChange={(o) => { if (!o) setMenuFor(null); }}
            title={menuFor?.shop_name || "Paper"}
            description={menuFor ? [dayLabel(menuFor.created_at), pagesLabel(menuFor.pageCount), sourceChip(menuFor)].filter(Boolean).join(" · ") : undefined}
            actions={menuFor ? [
              ...(menuFor.status === "needs_page" ? [] : [{ key: "open", label: "Open", icon: <FileText className="h-5 w-5" />, tint: "bg-indigo-100 text-indigo-600", onSelect: () => onOpen(menuFor.id) }]),
              ...(canChange ? [{ key: "reject", label: "Reject", icon: <AlertCircle className="h-5 w-5" />, danger: true, onSelect: () => setRejecting(menuFor.id) }] : []),
            ] : []}
          />
        </>
      )}
    </div>
  );
}
