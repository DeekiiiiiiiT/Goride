/**
 * One service work order in Fleet (docs/service-work-orders-plan.md):
 *   quote_in  → F3 Approve the prices (Stitch "approve_the_prices")
 *   approved  → details + F4 Mark money sent (Stitch "mark_money_sent_to_the_driver") when the fleet sends money
 *   final_in  → F5 Check the final bill (Stitch "check_the_final_bill_*")
 *   others    → the work order's details
 * Every overlay is an in-app dialog (no browser pop-ups).
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Landmark, Loader2, Plus, RotateCw, Search as Zoom, Wallet } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { bankCardsService, type MoneyAccount } from "../../../../services/bankCardsService";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { headingFont, PlateBox, StateError } from "../maintLook";
import { StageChip } from "./ServiceWorkOrdersTab";
import { Skeleton } from "../../../ui/skeleton";
import { ListSkeleton } from "../../../ui/LoadingSkeletons";
import { jmd, whenText } from "./serviceWorkOrders";
import { amountOf, billBanner, billMoneySentence, fleetPaySentence, priceLine, startLines, sums, tickLine, type PayMethod, type PriceLine, type WoDetail } from "./workOrderScreen";
import { PhoneTitle } from "../../../phone/PhoneFrame";

const PRIMARY =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] px-5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] disabled:opacity-50 disabled:shadow-none max-md:min-h-[52px]";
const SECONDARY =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-5 text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 max-md:min-h-[52px]";
const DANGER =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-[#fda4af] bg-white px-5 text-[15px] font-semibold text-[#be123c] hover:bg-[#fff1f2] disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 max-md:min-h-[52px]";
const CARD =
  "rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900 md:p-6";
const LABEL = "text-[18px] font-bold text-[#0b1026] dark:text-slate-50";
const INPUT =
  "h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[15px] text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const PILL: Record<string, string> = {
  emerald: "bg-[#d1fae5] text-[#047857]",
  rose: "bg-[#ffe4e6] text-[#be123c]",
  amber: "bg-[#fef3c7] text-[#b45309]",
  indigo: "bg-[#e0e7ff] text-[#4338ca]",
  neutral: "bg-[#f1f5f9] text-[#334155]",
};
function Pill({ tone, children }: { tone: keyof typeof PILL; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${PILL[tone]}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
const SHEET =
  "max-w-md rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,var(--safe-b))]";

type Ask = { kind: "cancel" | "new-quote" | "needs-page"; title: string; hint: string; button: string } | null;

function Pages({ title, pages }: { title: string; pages: Array<{ pageNo: number; kind: string; url: string }> }) {
  const [i, setI] = useState(0);
  const [turn, setTurn] = useState(0);
  const [zoom, setZoom] = useState(false);
  const page = pages[Math.min(i, pages.length - 1)];
  return (
    <div className={CARD}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className={LABEL}>
          {title}
          {pages.length > 1 ? ` · Page ${Math.min(i, pages.length - 1) + 1} of ${pages.length}` : ""}
        </span>
        {page ? (
          <div className="flex gap-2">
            <button type="button" aria-label="Zoom in" onClick={() => setZoom(true)} className="flex h-11 w-11 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
              <Zoom className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Turn the photo" onClick={() => setTurn((t) => (t + 90) % 360)} className="flex h-11 w-11 items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
              <RotateCw className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>
      {page ? (
        <button type="button" onClick={() => setZoom(true)} className="flex w-full items-center justify-center overflow-hidden rounded-2xl bg-[#f1f5f9] dark:bg-slate-800">
          <img src={page.url} alt={`Page ${page.pageNo}`} className="max-h-[560px] w-full object-contain" style={{ transform: `rotate(${turn}deg)` }} />
        </button>
      ) : (
        <p className="rounded-2xl bg-[#f1f5f9] p-8 text-center text-[14px] text-[#64748b] dark:bg-slate-800">No photo yet.</p>
      )}
      {pages.length > 1 ? (
        <div className="mt-4 flex gap-3">
          {pages.map((p, n) => (
            <button
              key={p.pageNo}
              type="button"
              onClick={() => setI(n)}
              className={`h-20 w-16 overflow-hidden rounded-lg border-2 ${n === i ? "border-[#4f46e5]" : "border-[#e2e8f0] dark:border-slate-700"}`}
              aria-label={p.kind === "mileage" ? "Mileage photo" : `Page ${p.pageNo}`}
            >
              <img src={p.url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      <Dialog open={zoom} onOpenChange={setZoom}>
        <DialogContent className="max-h-[92vh] max-w-5xl overflow-auto p-2 rmt rounded-[28px] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0">
          <DialogTitle className="sr-only">Page {page?.pageNo}</DialogTitle>
          {page ? <img src={page.url} alt="" className="w-full" style={{ transform: `rotate(${turn}deg)` }} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PayChoice({
  value,
  current,
  title,
  line,
  onPick,
  children,
}: {
  value: PayMethod;
  current: PayMethod | null;
  title: string;
  line: string;
  onPick: (v: PayMethod) => void;
  children?: React.ReactNode;
}) {
  const on = current === value;
  return (
    <div className={`rounded-[20px] p-4 ${on ? "border-2 border-[#4f46e5] bg-[#f5f6fe] dark:bg-indigo-950/30" : "border-[1.5px] border-[#e2e8f0] dark:border-slate-700"}`}>
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
        <input type="radio" name="pay" checked={on} onChange={() => onPick(value)} className="mt-1 h-5 w-5 accent-[#4f46e5]" />
        <span>
          <span className="block text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{title}</span>
          <span className="block text-[13px] text-[#64748b]">{line}</span>
        </span>
      </label>
      {on && children ? <div className="mt-3 pl-8">{children}</div> : null}
    </div>
  );
}

export function ServiceWorkOrderScreen({
  id,
  onBack,
  onLogService,
  canEdit = true,
}: {
  id: string;
  onBack: () => void;
  /** Opens Check one paper → Log service on the final bill. */
  onLogService: (paperId: string) => void;
  canEdit?: boolean;
}) {
  const [d, setD] = useState<WoDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [lines, setLines] = useState<PriceLine[]>([]);
  const [pay, setPay] = useState<PayMethod | null>(null);
  const [fleetPart, setFleetPart] = useState("");
  const [backBy, setBackBy] = useState<"settlement" | "date">("settlement");
  const [backDate, setBackDate] = useState("");
  const [ask, setAsk] = useState<Ask>(null);
  const [reason, setReason] = useState("");
  const [moneyOpen, setMoneyOpen] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const raw = (await api.getServiceWorkOrder(id)) as unknown as WoDetail;
      setD(raw);
      setLines(startLines(raw));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't load the work order.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      after?.();
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  if (error && !d) {
    return (
      <div className="space-y-4">
        <PhoneTitle title="Work order" onBack={onBack} level={2} />
        <button type="button" className={`${SECONDARY} flex items-center gap-2 max-md:hidden`} onClick={onBack}>
          <ArrowLeft className="h-4 w-4" /> Work orders
        </button>
        <StateError title="Couldn't load this work order" message={error} onRetry={() => void load()} />
      </div>
    );
  }
  if (!d) {
    return (
      <div className="space-y-6" aria-busy="true" data-testid="swo-screen-loading">
        <PhoneTitle title="Work order" onBack={onBack} level={2} />
      <header className="space-y-2">
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" className={`${SECONDARY} flex items-center gap-2 max-md:hidden`} onClick={onBack}>
              <ArrowLeft className="h-4 w-4" /> Work orders
            </button>
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-7 w-24" />
          </div>
          <Skeleton className="h-4 w-72 max-w-full" />
        </header>
        <ListSkeleton rows={4} itemClassName="h-24 rounded-2xl" />
      </div>
    );
  }

  const w = d.workOrder;
  const title = w.status === "quote_in" ? "Approve the prices" : w.status === "final_in" ? "Check the final bill" : "Work order";
  const open = !["done", "cancelled"].includes(w.status);

  const submitAsk = () => {
    if (!ask || reason.trim().length < 2) return;
    const body = { reason: reason.trim() };
    if (ask.kind === "needs-page") {
      if (!w.finalPaperId) return;
      void run("ask", () => api.servicePaperAction(w.finalPaperId as string, "needs-page", body), "Asked the driver for another page", () => setAsk(null));
    } else {
      void run(
        "ask",
        () => api.serviceWorkOrderAction(w.id, ask.kind as "cancel" | "new-quote", body),
        ask.kind === "cancel" ? "Work order cancelled" : "Asked the driver for a new quote",
        () => setAsk(null),
      );
    }
  };

  return (
    <div className="space-y-6" data-testid="swo-screen">
      <PhoneTitle title={title} onBack={onBack} level={2} />
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-3 md:gap-4">
          <button type="button" className={`${SECONDARY} min-h-[44px] max-md:hidden`} onClick={onBack}>
            <ArrowLeft className="h-4 w-4" /> Work orders
          </button>
          <h1 className="max-md:hidden w-full text-[24px] font-extrabold text-[#0b1026] dark:text-slate-50 md:w-auto md:text-[28px]" style={headingFont}>
            {title}
          </h1>
          <span className="flex flex-wrap items-center gap-3">
            <PlateBox plate={w.plate} />
            <span className="text-[15px] text-[#475569] dark:text-slate-300">{[w.carName, w.driverName].filter(Boolean).join(" · ")}</span>
            <StageChip status={w.status} label={w.stageLabel} />
          </span>
        </div>
        <p className="text-[14px] text-[#64748b]">
          {w.status === "quote_in"
            ? [w.shopName, w.quoteInAt ? `Prices sent ${whenText(w.quoteInAt)}` : null, d.quote ? `${d.quote.pages.length} page${d.quote.pages.length === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")
            : w.status === "final_in"
              ? [w.shopName, w.finalInAt ? whenText(w.finalInAt, false) : null].filter(Boolean).join(" · ")
              : [w.sentAt ? `Sent ${whenText(w.sentAt)}` : `Made ${whenText(w.createdAt)}`, w.shopName].filter(Boolean).join(" · ")}
        </p>
      </header>

      {w.status === "quote_in" ? (
        <ApproveBody
          d={d}
          lines={lines}
          setLines={setLines}
          pay={pay}
          setPay={setPay}
          fleetPart={fleetPart}
          setFleetPart={setFleetPart}
          backBy={backBy}
          setBackBy={setBackBy}
          backDate={backDate}
          setBackDate={setBackDate}
        />
      ) : w.status === "final_in" ? (
        <BillBody d={d} busy={busy} onAnswer={(key, answer) => void run(`a-${key}`, () => api.serviceWorkOrderAction(w.id, "bill-answer", { ref: key, answer }), "Saved")} canEdit={canEdit} />
      ) : (
        <DetailsBody d={d} onMoneySent={() => setMoneyOpen(true)} canEdit={canEdit} />
      )}

      {canEdit ? (
        <footer className="flex flex-col gap-3 border-t border-[#f0f2f8] pt-6 dark:border-slate-800 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div className="flex flex-col gap-3 md:flex-row">
            {open && w.status !== "final_in" ? (
              <button type="button" className={DANGER} onClick={() => { setReason(""); setAsk({ kind: "cancel", title: "Cancel this work order?", hint: "Tell the driver why. They see it on their phone.", button: "Cancel work order" }); }}>
                Cancel work order
              </button>
            ) : null}
            {w.status === "final_in" ? (
              <button type="button" className={SECONDARY} onClick={() => { setReason(""); setAsk({ kind: "needs-page", title: "Ask for another page", hint: "What's missing? e.g. The second page of the bill.", button: "Ask the driver" }); }}>
                Ask for another page
              </button>
            ) : null}
          </div>
          <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
            {w.status === "quote_in" ? (
              <>
                <button type="button" className={SECONDARY} onClick={() => { setReason(""); setAsk({ kind: "new-quote", title: "Ask for a new quote", hint: "What's wrong with these prices? The driver sees this.", button: "Ask the driver" }); }}>
                  Ask for a new quote
                </button>
                <ApproveButton d={d} lines={lines} pay={pay} fleetPart={fleetPart} backBy={backBy} backDate={backDate} busy={busy === "approve"} onApprove={(body) => void run("approve", () => api.serviceWorkOrderAction(w.id, "approve", body), `Approved — ${w.driverName ?? "the driver"} can see it now`)} />
              </>
            ) : null}
            {w.status === "final_in" && d.bill ? (
              <>
                {d.final?.paper?.status === "needs_page" ? <span className="text-[13px] text-[#64748b]">Wait for the page you asked for</span> : d.bill.reading || !d.bill.hasLines ? <span className="text-[13px] text-[#64748b]">The bill is still being read — refresh in a minute</span> : !d.bill.allAnswered ? <span className="text-[13px] text-[#64748b]">Answer the red lines first</span> : null}
                <button type="button" className={PRIMARY} disabled={!d.bill.allAnswered || d.bill.reading || !d.bill.hasLines || !w.finalPaperId || d.final?.paper?.status === "needs_page"} onClick={() => w.finalPaperId && onLogService(w.finalPaperId)} data-testid="swo-log">
                  Log the service
                </button>
              </>
            ) : null}
            {w.status === "draft" ? (
              <button type="button" className={PRIMARY} disabled={busy === "send"} onClick={() => void run("send", () => api.serviceWorkOrderAction(w.id, "send"), `Sent to ${w.driverName ?? "the driver"}`)}>
                Send to driver
              </button>
            ) : null}
          </div>
        </footer>
      ) : null}

      <Dialog open={!!ask} onOpenChange={(o) => !o && setAsk(null)}>
        <DialogContent className={SHEET}>
          <DialogHeader>
            <span aria-hidden className={`mb-1 inline-flex h-12 w-12 items-center justify-center rounded-full ${ask?.kind === "cancel" ? "bg-[#ffe4e6] text-[#e11d48]" : "bg-[#e0e7ff] text-[#4f46e5]"}`}>
              <span className="material-symbols-outlined text-[24px]">{ask?.kind === "cancel" ? "block" : ask?.kind === "needs-page" ? "note_add" : "request_quote"}</span>
            </span>
            <DialogTitle className="!text-[22px] !font-bold">{ask?.title}</DialogTitle>
            <DialogDescription className="text-[14px] text-[#475569]">{ask?.hint}</DialogDescription>
          </DialogHeader>
          <textarea aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} className="min-h-[96px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white p-3 text-[15px] dark:border-slate-600 dark:bg-slate-900" autoFocus />
          <DialogFooter className="gap-3 max-md:flex-col-reverse">
            <button type="button" className={`${SECONDARY} max-md:w-full`} onClick={() => setAsk(null)}>
              Back
            </button>
            <button type="button" className={ask?.kind === "cancel" ? "inline-flex min-h-[48px] items-center justify-center rounded-[14px] bg-[#e11d48] px-5 text-[15px] font-semibold text-white disabled:opacity-50 max-md:min-h-[52px] max-md:w-full" : `${PRIMARY} max-md:w-full`} disabled={reason.trim().length < 2 || busy === "ask"} onClick={submitAsk}>
              {ask?.button}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {moneyOpen ? (
        <MoneySentDialog
          d={d}
          busy={busy === "money"}
          onClose={() => setMoneyOpen(false)}
          onSave={(body) => void run("money", () => api.serviceWorkOrderAction(w.id, "money-sent", body), "Marked as sent", () => setMoneyOpen(false))}
        />
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- F3 Approve the prices

function ApproveBody(p: {
  d: WoDetail;
  lines: PriceLine[];
  setLines: React.Dispatch<React.SetStateAction<PriceLine[]>>;
  pay: PayMethod | null;
  setPay: (v: PayMethod) => void;
  fleetPart: string;
  setFleetPart: (v: string) => void;
  backBy: "settlement" | "date";
  setBackBy: (v: "settlement" | "date") => void;
  backDate: string;
  setBackDate: (v: string) => void;
}) {
  const { d, lines, setLines } = p;
  const w = d.workOrder;
  const s = sums(lines);
  const first = (w.driverName ?? "the driver").split(/\s+/)[0];
  const minDate = w.createdAt.slice(0, 10);
  const backChoice = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-full text-[13px] font-semibold text-[#475569] md:w-auto">Pay {first} back:</span>
      {(["settlement", "date"] as const).map((k) => (
        <label key={k} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full px-4 text-[14px] ${p.backBy === k ? "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] font-semibold text-white" : "border-[1.5px] border-[#d7dbe8] bg-white text-[#334155] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"}`}>
          <input type="radio" name="backby" checked={p.backBy === k} onChange={() => p.setBackBy(k)} className="sr-only" />
          {k === "settlement" ? "On the next settlement" : "By a date"}
        </label>
      ))}
      {p.backBy === "date" ? (
        <input type="date" aria-label="Pay-back date" min={minDate} value={p.backDate} onChange={(e) => p.setBackDate(e.target.value)} className={INPUT} />
      ) : null}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="space-y-6">
        <Pages title="Quote document" pages={d.quote?.pages ?? []} />
        {w.driverNote ? (
          <div className="rounded-[24px] bg-[#eef2ff] p-5 dark:bg-indigo-950/30">
            <div className="text-[15px] font-semibold text-[#4338ca] dark:text-indigo-200">Driver's note</div>
            <p className="mt-1 text-[15px] text-[#0b1026] dark:text-slate-100">{w.driverNote}</p>
          </div>
        ) : null}
      </div>
      <div className="space-y-6">
        <div className={CARD}>
          <div className={LABEL}>The shop's prices</div>
          <p className="mt-1 mb-3 text-[13px] text-[#64748b]">Tick what the mechanic should do now. Anything you untick is saved for a later visit.</p>
          {lines.length ? (
            <div className="flex items-center gap-3 border-b border-[#f0f2f8] pb-2 text-[13px] font-semibold text-[#64748b] dark:border-slate-800 max-md:hidden">
              <span className="w-5 shrink-0" aria-hidden="true" />
              <span className="flex-1">Item</span>
              <span className="w-12 text-right">Qty</span>
              <span className="w-[8.5rem] text-right">Line total</span>
            </div>
          ) : null}
          {d.quote?.reading ? (
            <p className="rounded-2xl bg-[#f1f5f9] p-4 text-[14px] text-[#475569] dark:bg-slate-800">
              Reading the quote… this takes a minute. You can also type the lines in below.
            </p>
          ) : null}
          <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
            {lines.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center gap-3 py-3">
                <input
                  type="checkbox"
                  aria-label={`Approve ${l.name}`}
                  checked={l.approved}
                  onChange={(e) => setLines((cur) => tickLine(cur, l.key, e.target.checked))}
                  className="h-5 w-5 shrink-0 accent-[#4f46e5]"
                />
                <div className="min-w-0 flex-1 max-md:basis-[calc(100%-2.25rem)]">
                  <input
                    value={l.name}
                    onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, name: e.target.value } : x)))}
                    className="rmt-bare min-h-[44px] w-full rounded-lg bg-transparent px-1 text-[15px] font-semibold text-[#0b1026] outline-none focus:bg-[#f5f6fe] dark:text-slate-100 dark:focus:bg-slate-800"
                    aria-label="Line name"
                  />
                  <Pill tone={l.foundByMechanic ? "amber" : l.jobLineId ? "indigo" : "neutral"}>
                    {l.foundByMechanic ? "Found by the mechanic" : l.jobLineId ? "On the work order" : l.follows ? `Goes with ${l.followsName ?? "that part"}` : l.tax ? (l.tax.edited ? "Tax — as you typed it" : "Tax on the ticked work") : "With the work"}
                  </Pill>
                  {!l.approved ? <span className="ml-1.5 mt-1 inline-flex"><Pill tone="neutral">Saved for a later visit</Pill></span> : null}
                </div>
                <span className="w-12 text-right text-[14px] text-[#64748b] max-md:w-auto max-md:pl-8 max-md:text-left">{l.qty != null ? <><span className="md:hidden">Qty </span>{l.qty}</> : ""}</span>
                <label className="ml-auto flex items-center gap-1 tabular-nums text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
                  J$
                  <input
                    inputMode="decimal"
                    value={l.amount}
                    onChange={(e) => setLines((cur) => priceLine(cur, l.key, e.target.value))}
                    aria-invalid={amountOf(l.amount) == null}
                    className={`h-11 w-32 rounded-[12px] border-[1.5px] px-2 text-right ${amountOf(l.amount) == null ? "border-[#f43f5e]" : "border-[#d7dbe8] dark:border-slate-600"} bg-white dark:bg-slate-900`}
                    aria-label={`Price for ${l.name}`}
                  />
                </label>
              </li>
            ))}
            {(d.quote?.notOnQuote ?? []).map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[#64748b]">
                <span className="text-[15px]">{j.name}</span>
                <Pill tone="neutral">Not on the quote — ask the driver</Pill>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={`${SECONDARY} mt-3 w-full border-dashed md:w-auto`}
            onClick={() => setLines((cur) => [...cur, { key: `new-${cur.length}`, ref: null, name: "", amount: "", qty: null, jobLineId: null, foundByMechanic: false, approved: true }])}
          >
            <Plus className="h-4 w-4" /> Add a line
          </button>
          <div className="mt-4 flex justify-between border-t border-[#f0f2f8] pt-4 text-[15px] dark:border-slate-800">
            <span className="text-[#475569]">Quote total</span>
            <span className="tabular-nums font-semibold text-[#0b1026] dark:text-slate-100">{jmd(s.quote)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 rounded-[24px] bg-[#eef2ff] p-5 dark:bg-indigo-950/30 md:p-6">
          <div>
            <div className="text-[15px] font-semibold text-[#4338ca] dark:text-indigo-200">Approved</div>
            <div className="mt-1 text-[32px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont} data-testid="swo-approved-total">{jmd(s.approved)}</div>
          </div>
          <div className="text-[14px] text-[#475569] dark:text-slate-300">
            of {jmd(s.quote)}
            {s.laterCount ? ` · ${s.laterCount} line${s.laterCount === 1 ? "" : "s"} planned for later` : ""}
          </div>
        </div>

        <div className={`${CARD} space-y-3`}>
          <div className={LABEL}>How will the shop be paid?</div>
          <PayChoice value="fleet_pays_shop" current={p.pay} onPick={p.setPay} title="We pay the shop" line={`You pay ${w.shopName ?? "the shop"} directly. ${first} pays nothing.`} />
          <PayChoice value="money_to_driver" current={p.pay} onPick={p.setPay} title="We send money to the driver" line={`You send ${jmd(s.approved)} to ${first}, then ${first} pays the shop.`} />
          <PayChoice value="driver_pays_back" current={p.pay} onPick={p.setPay} title={`${first} pays now, we pay back`} line={`For when funds are short. ${first} pays the shop; it goes on Owed to drivers.`}>
            {backChoice}
          </PayChoice>
          <PayChoice value="split" current={p.pay} onPick={p.setPay} title="Split" line={`You pay part, ${first} pays the rest and is paid back.`}>
            <div className="space-y-3">
              <label className="flex flex-wrap items-center gap-2 text-[15px]">
                We pay J$
                <input inputMode="decimal" aria-label="The fleet's part" value={p.fleetPart} onChange={(e) => p.setFleetPart(e.target.value)} className={`${INPUT} w-36 text-right tabular-nums`} />
                {amountOf(p.fleetPart) != null ? <span className="text-[#64748b]">· {first} pays {jmd(Math.max(0, s.approved - (amountOf(p.fleetPart) ?? 0)))}</span> : null}
              </label>
              {backChoice}
            </div>
          </PayChoice>
        </div>
      </div>
    </div>
  );
}

function ApproveButton({
  d,
  lines,
  pay,
  fleetPart,
  backBy,
  backDate,
  busy,
  onApprove,
}: {
  d: WoDetail;
  lines: PriceLine[];
  pay: PayMethod | null;
  fleetPart: string;
  backBy: "settlement" | "date";
  backDate: string;
  busy: boolean;
  onApprove: (body: Record<string, unknown>) => void;
}) {
  const s = sums(lines);
  const problem = useMemo(() => {
    if (!lines.length) return "Add the shop's prices first.";
    if (s.bad || lines.some((l) => !l.name.trim())) return "Every line needs a name and a price.";
    if (!lines.some((l) => l.approved)) return "Tick at least one line.";
    if (!pay) return "Choose how the shop will be paid.";
    if (pay === "split") {
      const f = amountOf(fleetPart);
      if (f == null || f <= 0 || f >= s.approved) return "Type the fleet's part of the split.";
    }
    if ((pay === "driver_pays_back" || pay === "split") && backBy === "date" && !backDate) return "Pick the pay-back date.";
    return null;
  }, [lines, s, pay, fleetPart, backBy, backDate]);
  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
      {problem ? <span className="text-[13px] text-[#64748b]" role="status">{problem}</span> : null}
      <button
        type="button"
        className={`${PRIMARY} max-md:w-full`}
        disabled={!!problem || busy}
        data-testid="swo-approve"
        onClick={() =>
          onApprove({
            lines: lines.map((l) => ({
              name: l.name.trim(),
              amount: amountOf(l.amount),
              qty: l.qty,
              approved: l.approved,
              jobLineId: l.jobLineId,
              foundByMechanic: l.foundByMechanic,
              paperLineId: l.ref,
            })),
            payMethod: pay,
            fleetAmount: pay === "split" ? amountOf(fleetPart) : null,
            paybackDue: backBy,
            paybackDueDate: backBy === "date" ? backDate : null,
          })
        }
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Approve and tell the driver"}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- F5 Check the final bill

function BillBody({ d, busy, onAnswer, canEdit }: { d: WoDetail; busy: string | null; onAnswer: (key: string, answer: "accepted" | "questioned" | "not_paying") => void; canEdit: boolean }) {
  const w = d.workOrder;
  const b = d.bill;
  const banner = b ? billBanner(b) : null;
  const money = billMoneySentence(w, b ? b.paidTotal : w.approvedTotal ?? 0, b ? b.allAnswered : true);
  const first = (w.driverName ?? "The driver").split(/\s+/)[0];
  const RESULT: Record<string, { text: string; tone: keyof typeof PILL }> = {
    same: { text: "Same", tone: "emerald" },
    lower: { text: "Lower", tone: "emerald" },
    higher: { text: "Higher", tone: "rose" },
    not_approved: { text: "Not approved", tone: "rose" },
    not_done: { text: "Not done", tone: "indigo" },
  };
  const ANS_BTN = "inline-flex min-h-[44px] items-center justify-center rounded-[12px] border-[1.5px] px-3 text-[14px] font-semibold disabled:opacity-50";
  const answerButtons = (r: NonNullable<WoDetail["bill"]>["rows"][number]) =>
    r.answer && r.answer !== "questioned" ? (
      <span className="text-[13px] font-semibold text-[#0b1026] dark:text-slate-100">{ANSWER[r.answer]}</span>
    ) : (
      <>
        {r.answer === "questioned" ? <span className="w-full text-[13px] text-[#64748b] md:text-right">Asked the driver — answer when you know</span> : null}
        <button type="button" disabled={busy === `a-${r.key}`} className={`${ANS_BTN} border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100`} onClick={() => onAnswer(r.key, "accepted")}>
          Accept
        </button>
        {r.answer !== "questioned" ? (
          <button type="button" disabled={busy === `a-${r.key}`} className={`${ANS_BTN} border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100`} onClick={() => onAnswer(r.key, "questioned")}>
            Ask the driver
          </button>
        ) : null}
        <button type="button" disabled={busy === `a-${r.key}`} className={`${ANS_BTN} border-[#fda4af] bg-white text-[#be123c] dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300`} onClick={() => onAnswer(r.key, "not_paying")}>
          Not paying
        </button>
      </>
    );
  const ANSWER: Record<string, string> = { accepted: "Accepted", questioned: "Asked the driver", not_paying: "Not paying" };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Pages title={`${w.shopName ?? "Shop"} — invoice`} pages={d.final?.pages ?? []} />
      <div className="space-y-6">
        {b?.reading ? (
          <div className="rounded-[24px] bg-[#f1f5f9] p-5 text-[14px] text-[#475569] dark:bg-slate-800">Reading the bill… this takes a minute. Refresh to see the lines.</div>
        ) : null}
        {d.final?.paper?.status === "needs_page" ? (
          <div className="rounded-[24px] border-[1.5px] border-[#f59e0b] bg-[#fffbeb] p-5 text-[#78350f] dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100" data-testid="swo-needs-page">
            <p className="text-[15px] font-semibold">Waiting for another page from {first}</p>
            <p className="mt-1 text-[14px]">You asked: “{String(d.final.paper.needs_page_reason ?? "another page")}”. Wait for it before you log the service.</p>
          </div>
        ) : null}
        {banner ? (
          <div
            data-testid="swo-bill-banner"
            className={`flex items-center gap-3 rounded-[24px] p-5 text-[15px] font-semibold ${
              banner.tone === "green"
                ? "bg-[#ecfdf5] text-[#047857] dark:bg-emerald-950/30 dark:text-emerald-100"
                : banner.tone === "red"
                  ? "bg-[#fff1f2] text-[#be123c] dark:bg-rose-950/30 dark:text-rose-100"
                  : "bg-[#fffbeb] text-[#b45309] dark:bg-amber-950/30 dark:text-amber-100"
            }`}
          >
            {banner.tone === "green" ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <AlertCircle className="h-5 w-5 shrink-0" />}
            {banner.text}
          </div>
        ) : null}
        {b ? (
          <div className={CARD}>
            <div className={`${LABEL} mb-3`}>Approved vs bill</div>
            <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800 md:hidden">
              {b.rows.map((r) => {
                const red = !r.tax && (r.result === "higher" || r.result === "not_approved");
                return (
                  <li key={r.key} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{r.name}</span>
                      {r.tax ? null : <Pill tone={RESULT[r.result].tone}>{RESULT[r.result].text}</Pill>}
                    </div>
                    {r.result === "not_done" ? <div className="text-[13px] text-[#64748b]">Goes back to Not done yet</div> : null}
                    {r.tax ? <div className="text-[13px] text-[#64748b]">Follows what you accept — no answer needed</div> : null}
                    <div className="mt-1 flex gap-4 text-[14px] text-[#475569] dark:text-slate-300">
                      <span>Approved <b className="tabular-nums text-[#0b1026] dark:text-slate-100">{r.approved != null ? jmd(r.approved) : "—"}</b></span>
                      <span>Bill <b className="tabular-nums text-[#0b1026] dark:text-slate-100">{r.bill != null ? jmd(r.bill) : "—"}</b></span>
                    </div>
                    {red && canEdit ? <div className="mt-2 flex flex-wrap gap-2">{answerButtons(r)}</div> : null}
                  </li>
                );
              })}
              <li className="flex flex-wrap justify-between gap-2 pt-3 text-[15px] font-semibold">
                <span>Total {jmd(b.approvedTotal)} → {jmd(b.billTotal)}</span>
                <span className={b.difference > 0 ? "text-[#be123c]" : "text-[#047857]"}>
                  {b.difference === 0 ? "Same" : b.difference > 0 ? `${jmd(b.difference)} more` : `${jmd(-b.difference)} less`}
                </span>
              </li>
            </ul>
            <table className="w-full text-[14px] max-md:hidden">
              <thead>
                <tr className="border-b border-[#f0f2f8] text-left text-[13px] text-[#64748b] dark:border-slate-800">
                  <th className="py-2 font-medium">Job</th>
                  <th className="whitespace-nowrap py-2 pl-4 text-right font-medium">Approved</th>
                  <th className="whitespace-nowrap py-2 pl-4 text-right font-medium">Bill</th>
                  <th className="py-2 text-right font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {b.rows.map((r) => {
                  const red = !r.tax && (r.result === "higher" || r.result === "not_approved");
                  return (
                    <tr key={r.key}>
                      <td className="py-3 pr-2 align-top">
                        <div className="text-[#0b1026] dark:text-slate-100">{r.name}</div>
                        {r.result === "not_done" ? <div className="text-[13px] text-[#64748b]">Goes back to Not done yet</div> : null}
                        {r.tax ? <div className="text-[13px] text-[#64748b]">Follows what you accept — no answer needed</div> : null}
                      </td>
                      <td className="whitespace-nowrap py-3 pl-4 text-right align-top tabular-nums">{r.approved != null ? jmd(r.approved) : "—"}</td>
                      <td className="whitespace-nowrap py-3 pl-4 text-right align-top tabular-nums">{r.bill != null ? jmd(r.bill) : "—"}</td>
                      <td className="py-3 text-right align-top">
                        {r.tax ? null : <Pill tone={RESULT[r.result].tone}>{RESULT[r.result].text}</Pill>}
                        {red && canEdit ? <div className="mt-2 flex flex-wrap justify-end gap-2">{answerButtons(r)}</div> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#e2e8f0] font-semibold dark:border-slate-700">
                  <td className="py-3">Total</td>
                  <td className="whitespace-nowrap py-3 pl-4 text-right tabular-nums">{jmd(b.approvedTotal)}</td>
                  <td className="whitespace-nowrap py-3 pl-4 text-right tabular-nums">{jmd(b.billTotal)}</td>
                  <td className={`py-3 text-right tabular-nums ${b.difference > 0 ? "text-[#be123c] dark:text-rose-300" : "text-[#047857] dark:text-emerald-300"}`}>
                    {b.difference === 0 ? "Same" : b.difference > 0 ? `${jmd(b.difference)} more` : `${jmd(-b.difference)} less`}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : null}
        <div className={`${CARD} flex gap-4`}>
          <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
            <Wallet className="h-5 w-5" />
          </span>
          <div>
            <div className={LABEL}>Payment</div>
            <p className="mt-1 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{money.main}</p>
            <p className="text-[14px] text-[#64748b]">{money.sub}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- details + F4

function DetailsBody({ d, onMoneySent, canEdit }: { d: WoDetail; onMoneySent: () => void; canEdit: boolean }) {
  const w = d.workOrder;
  const steps: Array<[string, string | null]> = [
    ["Sent to the driver", w.sentAt],
    ["At the shop", w.atShopAt],
    ["Prices in", w.quoteInAt],
    ["Approved", w.approvedAt],
    ["Final bill in", w.finalInAt],
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <div className={CARD}>
          <div className={`${LABEL} mb-3`}>Jobs</div>
          <ul className="space-y-2">
            {d.jobs.map((j) => (
              <li key={j.id}>
                <div className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{j.name}</div>
                {j.reasonLine ? <div className="text-[13px] text-[#64748b]">{j.reasonLine}</div> : null}
              </li>
            ))}
            {w.inspection ? <li className="rounded-2xl bg-[#eef2ff] p-3 text-[14px] text-[#3730a3] dark:bg-indigo-950/30 dark:text-indigo-100">+ Full inspection — the mechanic prices anything they find.</li> : null}
          </ul>
          {w.note ? <p className="mt-4 rounded-2xl bg-[#f8f9fe] p-3 text-[14px] text-[#0b1026] dark:bg-slate-800 dark:text-slate-100">“{w.note}”</p> : null}
        </div>
        {w.cancelReason ? (
          <div className="rounded-[24px] bg-[#fff1f2] p-5 text-[15px] text-[#be123c] dark:bg-rose-950/30 dark:text-rose-100">Cancelled: {w.cancelReason}</div>
        ) : null}
        {w.newQuoteReason && w.status === "at_shop" ? (
          <div className="rounded-[24px] bg-[#fffbeb] p-5 text-[15px] text-[#b45309] dark:bg-amber-950/30 dark:text-amber-100">Asked for a new quote: {w.newQuoteReason}</div>
        ) : null}
      </div>
      <div className="space-y-6">
        <div className={CARD}>
          <div className={`${LABEL} mb-3`}>Where it is</div>
          <ol className="space-y-2">
            {steps.map(([label, at]) => (
              <li key={label} className="flex min-h-[32px] items-center justify-between gap-3 text-[14px]">
                <span className={`flex items-center gap-2 ${at ? "font-semibold text-[#0b1026] dark:text-slate-100" : "text-[#64748b]"}`}>
                  <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${at ? "bg-[#10b981]" : "border-[1.5px] border-[#cbd5e1]"}`} />
                  {label}
                </span>
                <span className="text-[#64748b]">{at ? whenText(at) : "—"}</span>
              </li>
            ))}
          </ol>
        </div>
        {d.answered.length ? (
          <div className={CARD}>
            <div className={`${LABEL} mb-3`}>Approved</div>
            <ul className="divide-y divide-[#f0f2f8] text-[14px] dark:divide-slate-800">
              {d.answered.map((l) => (
                <li key={l.id} className="flex justify-between gap-3 py-2">
                  <span className={l.approved ? "text-[#0b1026] dark:text-slate-100" : "text-[#64748b] line-through"}>{l.name}</span>
                  <span className="tabular-nums">{l.amount != null ? jmd(l.amount) : "—"}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-[#f0f2f8] pt-3 text-[15px] font-semibold dark:border-slate-800">
              <span>Approved total</span>
              <span className="tabular-nums">{jmd(w.approvedTotal)}</span>
            </div>
            <p className="mt-3 text-[14px] text-[#64748b]">{fleetPaySentence(w)}</p>
          </div>
        ) : null}
        {w.payMethod === "money_to_driver" && w.status === "approved" ? (
          <div className={`${CARD} space-y-3`}>
            <div className={LABEL}>Money to the driver</div>
            {w.moneySentAt ? (
              <p className="text-[14px] text-[#0b1026] dark:text-slate-100">
                Sent {jmd(w.moneySentAmount)} from {w.moneySentFrom} · {whenText(w.moneySentAt, false)}.{" "}
                {w.moneyReceivedAt ? `Driver confirmed received · ${whenText(w.moneyReceivedAt, false)}.` : w.moneyNotReceivedAt ? "The driver says it hasn't arrived yet." : "Waiting for the driver to confirm."}
              </p>
            ) : (
              <p className="text-[14px] text-[#64748b]">Not sent yet. The driver is waiting for {jmd(w.approvedTotal)}.</p>
            )}
            {canEdit && !w.moneySentAt ? (
              <button type="button" className={`${PRIMARY} max-md:w-full`} onClick={onMoneySent} data-testid="swo-money">
                <Landmark className="h-4 w-4" /> Mark money sent
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function MoneySentDialog({ d, busy, onClose, onSave }: { d: WoDetail; busy: boolean; onClose: () => void; onSave: (body: Record<string, unknown>) => void }) {
  const w = d.workOrder;
  const first = (w.driverName ?? "the driver").split(/\s+/)[0];
  const [amount, setAmount] = useState((w.approvedTotal ?? 0).toFixed(2));
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [from, setFrom] = useState("");
  const [date, setDate] = useState(new Date().toLocaleDateString("en-CA"));
  useEffect(() => {
    bankCardsService
      .accounts()
      .then((r) => {
        const live = (r.items ?? []).filter((a) => a.isActive && a.kind === "bank");
        setAccounts(live);
        setFrom(live[0] ? `${live[0].nickname || live[0].bankName}${live[0].last4 ? ` ••${live[0].last4}` : ""}` : "Cash");
      })
      .catch(() => {
        setAccounts([]);
        setFrom("Cash");
      });
  }, []);
  const name = (a: MoneyAccount) => `${a.nickname || a.bankName}${a.last4 ? ` ••${a.last4}` : ""}`;
  const ok = (amountOf(amount) ?? 0) > 0 && from.trim().length > 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className={`${SHEET} md:max-w-lg`}>
        <DialogHeader>
          <span aria-hidden className="mb-1 inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
            <Landmark className="h-6 w-6" />
          </span>
          <DialogTitle className="!text-[22px] !font-bold">Money sent to {first}</DialogTitle>
          <DialogDescription className="text-[14px] text-[#475569]">
            Work order for {w.carName} · {w.plate} · approved {jmd(w.approvedTotal)}
          </DialogDescription>
        </DialogHeader>
        <label className="block space-y-1.5 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
          Amount
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${INPUT} w-full tabular-nums font-normal`} />
        </label>
        <label className="block space-y-1.5 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
          From
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={`${INPUT} w-full font-normal`}>
            {accounts.map((a) => (
              <option key={a.id} value={name(a)}>
                {name(a)}
              </option>
            ))}
            <option value="Cash">Cash</option>
          </select>
        </label>
        <label className="block space-y-1.5 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} w-full font-normal`} />
        </label>
        <p className="rounded-2xl bg-[#eef2ff] p-3 text-[14px] text-[#3730a3] dark:bg-indigo-950/30 dark:text-indigo-100">{first} will see the money is coming and tap Money received when it's in their account.</p>
        <DialogFooter className="gap-3 max-md:flex-col-reverse">
          <button type="button" className={`${SECONDARY} max-md:w-full`} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`${PRIMARY} max-md:w-full`} disabled={!ok || busy} onClick={() => onSave({ amount: amountOf(amount), from, date })}>
            Mark money sent
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
