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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { StageChip } from "./ServiceWorkOrdersTab";
import { Skeleton } from "../../../ui/skeleton";
import { ListSkeleton } from "../../../ui/LoadingSkeletons";
import { jmd, whenText } from "./serviceWorkOrders";
import { amountOf, billBanner, billMoneySentence, fleetPaySentence, priceLine, startLines, sums, tickLine, type PayMethod, type PriceLine, type WoDetail } from "./workOrderScreen";

const PRIMARY = "min-h-[44px] rounded-xl bg-[#1a1b22] px-5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]";
const SECONDARY = "min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-lowest px-5 text-sm font-semibold text-on-surface disabled:opacity-50";
const DANGER = "min-h-[44px] rounded-xl border border-red-300 bg-surface-container-lowest px-5 text-sm font-semibold text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300";
const CARD = "rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-6 shadow-sm";
const LABEL = "text-xs font-semibold uppercase tracking-wider text-on-surface-variant";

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
            <button type="button" aria-label="Zoom in" onClick={() => setZoom(true)} className="flex h-11 w-11 items-center justify-center rounded-xl border border-outline-variant">
              <Zoom className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Turn the photo" onClick={() => setTurn((t) => (t + 90) % 360)} className="flex h-11 w-11 items-center justify-center rounded-xl border border-outline-variant">
              <RotateCw className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>
      {page ? (
        <button type="button" onClick={() => setZoom(true)} className="flex w-full items-center justify-center overflow-hidden rounded-xl bg-surface-container-low">
          <img src={page.url} alt={`Page ${page.pageNo}`} className="max-h-[560px] w-full object-contain" style={{ transform: `rotate(${turn}deg)` }} />
        </button>
      ) : (
        <p className="rounded-xl bg-surface-container-low p-8 text-center text-sm text-on-surface-variant">No photo yet.</p>
      )}
      {pages.length > 1 ? (
        <div className="mt-4 flex gap-3">
          {pages.map((p, n) => (
            <button
              key={p.pageNo}
              type="button"
              onClick={() => setI(n)}
              className={`h-20 w-16 overflow-hidden rounded-lg border-2 ${n === i ? "border-[#1a1b22] dark:border-white" : "border-outline-variant/50"}`}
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
    <div className={`rounded-xl border p-4 ${on ? "border-2 border-[#1a1b22] dark:border-white" : "border-outline-variant"}`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="radio" name="pay" checked={on} onChange={() => onPick(value)} className="mt-1 h-5 w-5 accent-[#1a1b22]" />
        <span>
          <span className="block font-semibold text-on-surface">{title}</span>
          <span className="block text-sm text-on-surface-variant">{line}</span>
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
        <button type="button" className={`${SECONDARY} flex items-center gap-2`} onClick={onBack}>
          <ArrowLeft className="h-4 w-4" /> Work orders
        </button>
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950/30">
          <AlertCircle className="mx-auto h-6 w-6 text-red-700" />
          <p className="mt-2 font-medium text-red-900 dark:text-red-100">{error}</p>
          <button type="button" className={`${PRIMARY} mt-4`} onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!d) {
    return (
      <div className="space-y-6" aria-busy="true" data-testid="swo-screen-loading">
        <header className="space-y-2">
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" className={`${SECONDARY} flex items-center gap-2`} onClick={onBack}>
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
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className={`${SECONDARY} flex items-center gap-2`} onClick={onBack}>
            <ArrowLeft className="h-4 w-4" /> Work orders
          </button>
          <h1 className="text-2xl font-semibold text-on-surface">{title}</h1>
          <span className="rounded-md border border-outline-variant/60 bg-[#e6eeff] px-2.5 py-1 font-mono text-sm font-semibold text-[#0b1c30]">{w.plate ?? "—"}</span>
          <span className="text-on-surface-variant">{[w.carName, w.driverName].filter(Boolean).join(" · ")}</span>
          <StageChip status={w.status} label={w.stageLabel} />
        </div>
        <p className="text-sm text-on-surface-variant">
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
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/40 pt-6">
          <div className="flex gap-3">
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
          <div className="flex flex-wrap items-center gap-3">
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
                {d.final?.paper?.status === "needs_page" ? <span className="text-sm text-on-surface-variant">Wait for the page you asked for</span> : d.bill.reading || !d.bill.hasLines ? <span className="text-sm text-on-surface-variant">The bill is still being read — refresh in a minute</span> : !d.bill.allAnswered ? <span className="text-sm text-on-surface-variant">Answer the red lines first</span> : null}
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
        <DialogContent className="max-w-md rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]">
          <DialogHeader>
            <DialogTitle>{ask?.title}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-on-surface-variant">{ask?.hint}</p>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm" autoFocus />
          <DialogFooter className="gap-2">
            <button type="button" className={SECONDARY} onClick={() => setAsk(null)}>
              Back
            </button>
            <button type="button" className={ask?.kind === "cancel" ? "min-h-[44px] rounded-xl bg-red-700 px-5 text-sm font-semibold text-white disabled:opacity-50" : PRIMARY} disabled={reason.trim().length < 2 || busy === "ask"} onClick={submitAsk}>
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
      <span className="text-sm text-on-surface-variant">Pay {first} back:</span>
      {(["settlement", "date"] as const).map((k) => (
        <label key={k} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-4 text-sm ${p.backBy === k ? "border-[#1a1b22] font-semibold dark:border-white" : "border-outline-variant"}`}>
          <input type="radio" name="backby" checked={p.backBy === k} onChange={() => p.setBackBy(k)} className="accent-[#1a1b22]" />
          {k === "settlement" ? "On the next settlement" : "By a date"}
        </label>
      ))}
      {p.backBy === "date" ? (
        <input type="date" min={minDate} value={p.backDate} onChange={(e) => p.setBackDate(e.target.value)} className="min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm" />
      ) : null}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="space-y-6">
        <Pages title="Quote document" pages={d.quote?.pages ?? []} />
        {w.driverNote ? (
          <div className="rounded-2xl bg-indigo-50/70 p-5 dark:bg-indigo-950/30">
            <div className={LABEL}>Driver's note</div>
            <p className="mt-1 text-on-surface">{w.driverNote}</p>
          </div>
        ) : null}
      </div>
      <div className="space-y-6">
        <div className={CARD}>
          <div className={LABEL}>The shop's prices</div>
          <p className="mt-1 mb-3 text-sm text-on-surface-variant">Tick what the mechanic should do now. Anything you untick is saved for a later visit.</p>
          {lines.length ? (
            <div className="flex items-center gap-3 border-b border-outline-variant/40 pb-2 text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
              <span className="w-5 shrink-0" aria-hidden="true" />
              <span className="flex-1">Item</span>
              <span className="w-12 text-right">Qty</span>
              <span className="w-[8.5rem] text-right">Line total</span>
            </div>
          ) : null}
          {d.quote?.reading ? (
            <p className="rounded-xl bg-surface-container-low p-4 text-sm text-on-surface-variant">
              Reading the quote… this takes a minute. You can also type the lines in below.
            </p>
          ) : null}
          <ul className="divide-y divide-outline-variant/40">
            {lines.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center gap-3 py-3">
                <input
                  type="checkbox"
                  aria-label={`Approve ${l.name}`}
                  checked={l.approved}
                  onChange={(e) => setLines((cur) => tickLine(cur, l.key, e.target.checked))}
                  className="h-5 w-5 shrink-0 accent-[#1a1b22]"
                />
                <div className="min-w-0 flex-1">
                  <input
                    value={l.name}
                    onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, name: e.target.value } : x)))}
                    className="w-full bg-transparent font-medium text-on-surface outline-none focus:underline"
                    aria-label="Line name"
                  />
                  <span
                    className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      l.foundByMechanic ? "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200" : l.jobLineId ? "bg-surface-container text-on-surface-variant" : "bg-surface-container-low text-on-surface-variant"
                    }`}
                  >
                    {l.foundByMechanic ? "Found by the mechanic" : l.jobLineId ? "On the work order" : l.follows ? `Goes with ${l.followsName ?? "that part"}` : l.tax ? (l.tax.edited ? "Tax — as you typed it" : "Tax on the ticked work") : "With the work"}
                  </span>
                  {!l.approved ? <span className="ml-1.5 mt-1 inline-flex rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant">Saved for a later visit</span> : null}
                </div>
                <span className="w-12 text-right text-sm text-on-surface-variant">{l.qty ?? ""}</span>
                <label className="flex items-center gap-1 font-mono text-sm">
                  J$
                  <input
                    inputMode="decimal"
                    value={l.amount}
                    onChange={(e) => setLines((cur) => priceLine(cur, l.key, e.target.value))}
                    className={`w-28 rounded-lg border px-2 py-1.5 text-right ${amountOf(l.amount) == null ? "border-red-400" : "border-outline-variant/60"} bg-surface-container-lowest`}
                    aria-label={`Price for ${l.name}`}
                  />
                </label>
              </li>
            ))}
            {(d.quote?.notOnQuote ?? []).map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-3 py-3 text-on-surface-variant">
                <span>{j.name}</span>
                <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[11px] font-semibold">Not on the quote — ask the driver</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={`${SECONDARY} mt-3 flex items-center gap-2`}
            onClick={() => setLines((cur) => [...cur, { key: `new-${cur.length}`, ref: null, name: "", amount: "", qty: null, jobLineId: null, foundByMechanic: false, approved: true }])}
          >
            <Plus className="h-4 w-4" /> Add a line
          </button>
          <div className="mt-4 flex justify-between border-t border-outline-variant/40 pt-4 text-sm">
            <span className="text-on-surface-variant">Quote total</span>
            <span className="font-mono">{jmd(s.quote)}</span>
          </div>
        </div>

        <div className={`${CARD} flex flex-wrap items-end justify-between gap-3`}>
          <div>
            <div className={LABEL}>Approved</div>
            <div className="mt-1 font-mono text-3xl font-semibold text-on-surface" data-testid="swo-approved-total">{jmd(s.approved)}</div>
          </div>
          <div className="text-sm text-on-surface-variant">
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
              <label className="flex flex-wrap items-center gap-2 text-sm">
                We pay J$
                <input inputMode="decimal" value={p.fleetPart} onChange={(e) => p.setFleetPart(e.target.value)} className="w-32 rounded-lg border border-outline-variant bg-surface-container-lowest px-2 py-1.5 text-right font-mono" />
                {amountOf(p.fleetPart) != null ? <span className="text-on-surface-variant">· {first} pays {jmd(Math.max(0, s.approved - (amountOf(p.fleetPart) ?? 0)))}</span> : null}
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
    <div className="flex items-center gap-3">
      {problem ? <span className="text-sm text-on-surface-variant">{problem}</span> : null}
      <button
        type="button"
        className={PRIMARY}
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
  const RESULT: Record<string, { text: string; cls: string }> = {
    same: { text: "Same", cls: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" },
    lower: { text: "Lower", cls: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" },
    higher: { text: "Higher", cls: "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200" },
    not_approved: { text: "Not approved", cls: "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200" },
    not_done: { text: "Not done", cls: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200" },
  };
  const ANSWER: Record<string, string> = { accepted: "Accepted", questioned: "Asked the driver", not_paying: "Not paying" };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Pages title={`${w.shopName ?? "Shop"} — invoice`} pages={d.final?.pages ?? []} />
      <div className="space-y-6">
        {b?.reading ? (
          <div className="rounded-2xl bg-surface-container-low p-5 text-sm text-on-surface-variant">Reading the bill… this takes a minute. Refresh to see the lines.</div>
        ) : null}
        {d.final?.paper?.status === "needs_page" ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100" data-testid="swo-needs-page">
            <p className="font-semibold">Waiting for another page from {first}</p>
            <p className="mt-1 text-sm">You asked: “{String(d.final.paper.needs_page_reason ?? "another page")}”. Wait for it before you log the service.</p>
          </div>
        ) : null}
        {banner ? (
          <div
            data-testid="swo-bill-banner"
            className={`flex items-center gap-3 rounded-2xl border p-5 font-medium ${
              banner.tone === "green"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"
                : banner.tone === "red"
                  ? "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100"
                  : "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
            }`}
          >
            {banner.tone === "green" ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <AlertCircle className="h-5 w-5 shrink-0" />}
            {banner.text}
          </div>
        ) : null}
        {b ? (
          <div className={CARD}>
            <div className={`${LABEL} mb-3`}>Approved vs bill</div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-outline-variant/50 text-left text-on-surface-variant">
                  <th className="py-2 font-medium">Job</th>
                  <th className="whitespace-nowrap py-2 pl-4 text-right font-medium">Approved</th>
                  <th className="whitespace-nowrap py-2 pl-4 text-right font-medium">Bill</th>
                  <th className="py-2 text-right font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {b.rows.map((r) => {
                  const red = !r.tax && (r.result === "higher" || r.result === "not_approved");
                  return (
                    <tr key={r.key}>
                      <td className="py-3 pr-2 align-top">
                        <div className="text-on-surface">{r.name}</div>
                        {r.result === "not_done" ? <div className="text-xs text-on-surface-variant">Goes back to Not done yet</div> : null}
                        {r.tax ? <div className="text-xs text-on-surface-variant">Follows what you accept — no answer needed</div> : null}
                      </td>
                      <td className="whitespace-nowrap py-3 pl-4 text-right align-top font-mono">{r.approved != null ? jmd(r.approved) : "—"}</td>
                      <td className="whitespace-nowrap py-3 pl-4 text-right align-top font-mono">{r.bill != null ? jmd(r.bill) : "—"}</td>
                      <td className="py-3 text-right align-top">
                        {r.tax ? null : <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${RESULT[r.result].cls}`}>{RESULT[r.result].text}</span>}
                        {red && canEdit ? (
                          <div className="mt-2 flex flex-wrap justify-end gap-2">
                            {r.answer && r.answer !== "questioned" ? (
                              <span className="text-xs font-semibold text-on-surface">{ANSWER[r.answer]}</span>
                            ) : (
                              <>
                                {r.answer === "questioned" ? <span className="w-full text-right text-xs text-on-surface-variant">Asked the driver — answer when you know</span> : null}
                                <button type="button" disabled={busy === `a-${r.key}`} className="min-h-[44px] rounded-lg border border-outline-variant px-3 text-xs font-semibold" onClick={() => onAnswer(r.key, "accepted")}>
                                  Accept
                                </button>
                                {r.answer !== "questioned" ? (
                                  <button type="button" disabled={busy === `a-${r.key}`} className="min-h-[44px] rounded-lg border border-outline-variant px-3 text-xs font-semibold" onClick={() => onAnswer(r.key, "questioned")}>
                                    Ask the driver
                                  </button>
                                ) : null}
                                <button type="button" disabled={busy === `a-${r.key}`} className="min-h-[44px] rounded-lg border border-red-300 px-3 text-xs font-semibold text-red-700 dark:border-red-800 dark:text-red-300" onClick={() => onAnswer(r.key, "not_paying")}>
                                  Not paying
                                </button>
                              </>
                            )}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-outline-variant/60 font-semibold">
                  <td className="py-3">Total</td>
                  <td className="whitespace-nowrap py-3 pl-4 text-right font-mono">{jmd(b.approvedTotal)}</td>
                  <td className="whitespace-nowrap py-3 pl-4 text-right font-mono">{jmd(b.billTotal)}</td>
                  <td className={`py-3 text-right font-mono ${b.difference > 0 ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                    {b.difference === 0 ? "Same" : b.difference > 0 ? `${jmd(b.difference)} more` : `${jmd(-b.difference)} less`}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : null}
        <div className={`${CARD} flex gap-4`}>
          <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-on-surface-variant" />
          <div>
            <div className={LABEL}>Payment</div>
            <p className="mt-1 font-medium text-on-surface">{money.main}</p>
            <p className="text-sm text-on-surface-variant">{money.sub}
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
                <div className="font-medium text-on-surface">{j.name}</div>
                {j.reasonLine ? <div className="text-sm text-on-surface-variant">{j.reasonLine}</div> : null}
              </li>
            ))}
            {w.inspection ? <li className="rounded-lg bg-indigo-50/70 p-3 text-sm text-on-surface dark:bg-indigo-950/30">+ Full inspection — the mechanic prices anything he finds.</li> : null}
          </ul>
          {w.note ? <p className="mt-4 rounded-lg bg-surface-container-low p-3 text-sm text-on-surface">“{w.note}”</p> : null}
        </div>
        {w.cancelReason ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100">Cancelled: {w.cancelReason}</div>
        ) : null}
        {w.newQuoteReason && w.status === "at_shop" ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">Asked for a new quote: {w.newQuoteReason}</div>
        ) : null}
      </div>
      <div className="space-y-6">
        <div className={CARD}>
          <div className={`${LABEL} mb-3`}>Where it is</div>
          <ol className="space-y-2">
            {steps.map(([label, at]) => (
              <li key={label} className="flex justify-between gap-3 text-sm">
                <span className={at ? "text-on-surface" : "text-on-surface-variant"}>{label}</span>
                <span className="text-on-surface-variant">{at ? whenText(at) : "—"}</span>
              </li>
            ))}
          </ol>
        </div>
        {d.answered.length ? (
          <div className={CARD}>
            <div className={`${LABEL} mb-3`}>Approved</div>
            <ul className="divide-y divide-outline-variant/40 text-sm">
              {d.answered.map((l) => (
                <li key={l.id} className="flex justify-between gap-3 py-2">
                  <span className={l.approved ? "text-on-surface" : "text-on-surface-variant line-through"}>{l.name}</span>
                  <span className="font-mono">{l.amount != null ? jmd(l.amount) : "—"}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex justify-between border-t border-outline-variant/40 pt-3 font-semibold">
              <span>Approved total</span>
              <span className="font-mono">{jmd(w.approvedTotal)}</span>
            </div>
            <p className="mt-3 text-sm text-on-surface-variant">{fleetPaySentence(w)}</p>
          </div>
        ) : null}
        {w.payMethod === "money_to_driver" && w.status === "approved" ? (
          <div className={`${CARD} space-y-3`}>
            <div className={LABEL}>Money to the driver</div>
            {w.moneySentAt ? (
              <p className="text-sm text-on-surface">
                Sent {jmd(w.moneySentAmount)} from {w.moneySentFrom} · {whenText(w.moneySentAt, false)}.{" "}
                {w.moneyReceivedAt ? `Driver confirmed received · ${whenText(w.moneyReceivedAt, false)}.` : w.moneyNotReceivedAt ? "The driver says it hasn't arrived yet." : "Waiting for the driver to confirm."}
              </p>
            ) : (
              <p className="text-sm text-on-surface-variant">Not sent yet. The driver is waiting for {jmd(w.approvedTotal)}.</p>
            )}
            {canEdit && !w.moneySentAt ? (
              <button type="button" className={`${PRIMARY} flex items-center gap-2`} onClick={onMoneySent} data-testid="swo-money">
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
        if (live[0]) setFrom(`${live[0].nickname || live[0].bankName}${live[0].last4 ? ` ••${live[0].last4}` : ""}`);
      })
      .catch(() => setAccounts([]));
  }, []);
  const name = (a: MoneyAccount) => `${a.nickname || a.bankName}${a.last4 ? ` ••${a.last4}` : ""}`;
  const ok = (amountOf(amount) ?? 0) > 0 && from.trim().length > 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]">
        <DialogHeader>
          <DialogTitle>Money sent to {first}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-on-surface-variant">
          Work order for {w.carName} · {w.plate} · approved {jmd(w.approvedTotal)}
        </p>
        <label className="block space-y-1 text-sm font-medium">
          Amount
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 font-mono" />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          From
          <select value={from} onChange={(e) => setFrom(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3">
            {accounts.map((a) => (
              <option key={a.id} value={name(a)}>
                {name(a)}
              </option>
            ))}
            <option value="Cash">Cash</option>
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3" />
        </label>
        <p className="rounded-xl bg-indigo-50/70 p-3 text-sm text-on-surface dark:bg-indigo-950/30">{first} will see the money is coming and tap Money received when it's in his account.</p>
        <DialogFooter className="gap-2">
          <button type="button" className={SECONDARY} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={PRIMARY} disabled={!ok || busy} onClick={() => onSave({ amount: amountOf(amount), from, date })}>
            Mark money sent
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
