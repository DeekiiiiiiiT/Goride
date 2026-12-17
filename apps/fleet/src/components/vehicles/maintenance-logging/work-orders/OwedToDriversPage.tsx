/**
 * F6 · Owed to drivers (docs/service-work-orders-plan.md, Stitch "owed_to_drivers"). Money → Owed to drivers.
 * Repairs drivers paid for, and money a driver needs to return. Each row is settled once:
 *   owed to a driver   Paid on settlement (a pay-back line on his open week) · Paid by bank
 *   driver to return   Take from settlement (a minus line on his open week) · Got it back in cash · Write off
 */
import React, { useCallback, useEffect, useState } from "react";
import { Clock, RotateCcw, Wallet, Banknote } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { jmd, whenText } from "./serviceWorkOrders";
import { KpiRowSkeleton, ListSkeleton } from "../../../ui/LoadingSkeletons";
import { PlateBox, StatCard, StateError, headingFont } from "../maintLook";
import { useIsMobile } from "../../../ui/use-mobile";

type Item = {
  id: string;
  workOrderId: string;
  workOrderDate: string | null;
  driverName: string | null;
  plate: string | null;
  carName: string | null;
  direction: "to_driver" | "from_driver";
  amount: number;
  dueKind: "settlement" | "date";
  dueDate: string | null;
  late: boolean;
  state: string;
  paidAt: string | null;
  sent: number | null;
  /** The work order was cancelled: there was no bill. */
  cancelled?: boolean;
};

type Data = {
  tiles: { owed: number; owedDrivers: number; late: number; lateAmount: number; toReturn: number; toReturnDrivers: number };
  owedToDrivers: Item[];
  driversToReturn: Item[];
  paidThisMonth: Item[];
};

const PRIMARY = "min-h-[48px] rounded-[14px] px-5 text-[15px] font-semibold disabled:opacity-50 max-md:min-h-[52px] max-md:w-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105";
const SECONDARY = "min-h-[48px] rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-5 text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe] disabled:opacity-50 max-md:min-h-[52px] max-md:w-full dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const LABEL = "text-[18px] font-bold text-[#0b1026] dark:text-slate-50";

const day = (ymd: string | null) => (ymd ? whenText(`${ymd.slice(0, 10)}T12:00:00Z`, false) : "");

function dueChip(i: Item): { text: string; cls: string } {
  if (i.late) return { text: `Late — due ${day(i.dueDate)}`, cls: "bg-[#ffe4e6] text-[#be123c]" };
  if (i.direction === "from_driver") return { text: "Not back yet", cls: "bg-[#fef3c7] text-[#b45309]" };
  if (i.dueKind === "date" && i.dueDate) return { text: `By ${day(i.dueDate)}`, cls: "bg-[#e0e7ff] text-[#4338ca]" };
  return { text: "On the next settlement", cls: "bg-[#e0e7ff] text-[#4338ca]" };
}

const PAID_WORDS: Record<string, string> = {
  paid_settlement: "Paid on settlement",
  paid_bank: "Paid by bank",
  written_off: "Written off",
};

/** Money the driver gave back reads differently from money paid to the driver. */
const RETURNED_WORDS: Record<string, string> = {
  paid_settlement: "Taken from settlement",
  paid_bank: "Got it back",
  written_off: "Written off",
};

export function OwedToDriversPage({ onBack }: { onBack?: () => void }) {
  const phone = useIsMobile();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ item: Item; how: "settlement" | "bank" | "returned" | "write_off" } | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setData((await api.listDriverMoneyOwed()) as unknown as Data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't load the list.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const settle = async () => {
    if (!confirm) return;
    setBusy(confirm.item.id);
    try {
      await api.markDriverMoneyOwed(confirm.item.id, confirm.how);
      toast.success("Saved");
      setConfirm(null);
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const confirmText = confirm
    ? {
      settlement:
        confirm.item.direction === "from_driver"
          ? `Take ${jmd(confirm.item.amount)} off ${confirm.item.driverName ?? "the driver"}'s open settlement week? It shows on their week as service money given back.`
          : `Add ${jmd(confirm.item.amount)} as a pay-back on ${confirm.item.driverName ?? "the driver"}'s open settlement week?`,
      bank: `Record that you paid ${confirm.item.driverName ?? "the driver"} ${jmd(confirm.item.amount)} by bank? This doesn't send money — it marks it paid.`,
      returned: `Record that ${confirm.item.driverName ?? "the driver"} gave back ${jmd(confirm.item.amount)}?`,
      write_off: `Write off ${jmd(confirm.item.amount)}? ${confirm.item.driverName ?? "The driver"} won't be asked to return it.`,
    }[confirm.how]
    : "";

  return (
    <div className="mx-auto max-w-7xl space-y-6 py-2 md:py-6" data-testid="owed-to-drivers">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
            <Wallet className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-[28px] font-extrabold text-[#0b1026] dark:text-slate-50" style={headingFont}>Owed to drivers</h1>
            <p className="text-[15px] text-[#475569] dark:text-slate-400">Repairs drivers paid for, and money a driver needs to return.</p>
          </div>
        </div>
        {onBack ? (
          <button type="button" className={SECONDARY} onClick={onBack}>
            Back to work orders
          </button>
        ) : null}
      </header>

      {error && !data ? (
        <StateError title="Couldn't load the list" message={error} onRetry={() => void load()} />
      ) : !data ? (
        <div className="space-y-6" aria-busy="true">
          <KpiRowSkeleton count={3} className="gap-6" />
          {["Owed to drivers", "Drivers to return"].map((title) => (
            <section key={title} className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-[#f0f2f8] px-5 py-4 md:px-6 dark:border-slate-800">
                <h2 className={LABEL} style={headingFont}>{title}</h2>
              </div>
              <ListSkeleton rows={3} itemClassName="h-12" className="px-6 py-4" />
            </section>
          ))}
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
            <StatCard
              tone="indigo"
              compact={phone}
              icon={<Banknote className="h-5 w-5" />}
              value={jmd(data.tiles.owed)}
              label={phone ? `Owed to drivers · ${data.tiles.owedDrivers}` : "Owed to drivers"}
              helper={`${data.tiles.owedDrivers} driver${data.tiles.owedDrivers === 1 ? "" : "s"}`}
            />
            <div className="col-span-2 row-start-2 md:col-span-1 md:row-start-auto">
              <StatCard
                tone={data.tiles.late ? "rose" : "slate"}
                compact={phone}
                icon={<Clock className="h-5 w-5" />}
                value={data.tiles.late}
                label={phone ? `Late · ${jmd(data.tiles.lateAmount)}` : "Late"}
                helper={jmd(data.tiles.lateAmount)}
              />
            </div>
            <StatCard
              tone="amber"
              compact={phone}
              icon={<RotateCcw className="h-5 w-5" />}
              value={jmd(data.tiles.toReturn)}
              label={phone ? `Drivers to return · ${data.tiles.toReturnDrivers}` : "Drivers to return"}
              helper={`${data.tiles.toReturnDrivers} driver${data.tiles.toReturnDrivers === 1 ? "" : "s"}`}
            />
          </section>

          {[
            { key: "owed", title: "Owed to drivers", rows: data.owedToDrivers, empty: "Nobody is owed money for a repair." },
            { key: "return", title: "Drivers to return", rows: data.driversToReturn, empty: "No driver has money to return." },
          ].map((s) => (
            <section key={s.key} className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-[#f0f2f8] px-5 py-4 md:px-6 dark:border-slate-800">
                <h2 className={LABEL} style={headingFont}>{s.title}</h2>
              </div>
              {s.rows.length === 0 ? (
                <p className="px-5 py-6 text-[15px] text-[#64748b] md:px-6">{s.empty}</p>
              ) : (
                <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                  {s.rows.map((i) => {
                    const chip = dueChip(i);
                    return (
                      <li key={i.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-6" data-testid="owed-row">
                        <div className="min-w-0">
                          <div className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{i.driverName ?? "Driver"}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#475569]">
                            <PlateBox plate={i.plate} />
                            <span>{i.carName}</span>
                            <span>·</span>
                            <span>
                              {i.direction === "from_driver" && i.sent != null && i.cancelled
                                ? `Sent ${jmd(i.sent)} · work order cancelled`
                                : i.direction === "from_driver" && i.sent != null
                                ? `Sent ${jmd(i.sent)}, bill ${jmd(i.sent - i.amount)}`
                                : `Work order ${whenText(i.workOrderDate, false)}`}
                            </span>
                          </div>
                        </div>
                        <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
                          <span className="text-[17px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{jmd(i.amount)}</span>
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${chip.cls}`}>
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                            {chip.text}
                          </span>
                          {i.direction === "to_driver" ? (
                            <>
                              <button type="button" className={SECONDARY} disabled={busy === i.id} onClick={() => setConfirm({ item: i, how: "bank" })}>
                                Paid by bank
                              </button>
                              <button type="button" className={PRIMARY} disabled={busy === i.id} onClick={() => setConfirm({ item: i, how: "settlement" })}>
                                Paid on settlement
                              </button>
                            </>
                          ) : (
                            <>
                              <button type="button" className={SECONDARY} disabled={busy === i.id} onClick={() => setConfirm({ item: i, how: "write_off" })}>
                                Write off
                              </button>
                              <button type="button" className={SECONDARY} disabled={busy === i.id} onClick={() => setConfirm({ item: i, how: "returned" })}>
                                Got it back in cash
                              </button>
                              <button type="button" className={PRIMARY} disabled={busy === i.id} onClick={() => setConfirm({ item: i, how: "settlement" })}>
                                Take from settlement
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}

          {data.paidThisMonth.length ? (
            <section className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-[#f0f2f8] px-5 py-4 md:px-6 dark:border-slate-800">
                <h2 className={LABEL} style={headingFont}>Paid this month</h2>
              </div>
              <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {data.paidThisMonth.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-6">
                    <div>
                      <div className="font-medium text-[#475569]">{i.driverName ?? "Driver"}</div>
                      <div className="mt-1 flex items-center gap-2 text-sm text-[#475569]">
                        <PlateBox plate={i.plate} />
                        <span>{i.carName}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{jmd(i.amount)}</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-2.5 py-0.5 text-[13px] font-semibold text-[#047857]">
                        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                        {(i.direction === "from_driver" ? RETURNED_WORDS : PAID_WORDS)[i.state] ?? "Settled"}
                        {i.paidAt ? ` · ${whenText(i.paidAt, false)}` : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="max-w-md rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]">
          <DialogHeader>
            <DialogTitle>Are you sure?</DialogTitle>
          </DialogHeader>
          <p className="text-[15px] text-[#0b1026] dark:text-slate-200">{confirmText}</p>
          <DialogFooter className="gap-3">
            <button type="button" className={SECONDARY} onClick={() => setConfirm(null)}>
              Back
            </button>
            <button type="button" className={PRIMARY} disabled={!!busy} onClick={() => void settle()}>
              Yes
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
