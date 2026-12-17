/**
 * F6 · Owed to drivers (docs/service-work-orders-plan.md, Stitch "owed_to_drivers"). Money → Owed to drivers.
 * Repairs drivers paid for, and money a driver needs to return. Each row is settled once:
 *   owed to a driver   Paid on settlement (a pay-back line on his open week) · Paid by bank
 *   driver to return   Take from settlement (a minus line on his open week) · Got it back in cash · Write off
 */
import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Clock, RotateCcw, Wallet, Banknote } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { jmd, whenText } from "./serviceWorkOrders";
import { KpiRowSkeleton, ListSkeleton } from "../../../ui/LoadingSkeletons";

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

const PRIMARY = "min-h-[44px] rounded-xl bg-[#1a1b22] px-4 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-[#1a1b22]";
const SECONDARY = "min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-lowest px-4 text-sm font-semibold text-on-surface disabled:opacity-50";
const LABEL = "text-xs font-semibold uppercase tracking-wider text-on-surface-variant";

const day = (ymd: string | null) => (ymd ? whenText(`${ymd.slice(0, 10)}T12:00:00Z`, false) : "");

function dueChip(i: Item): { text: string; cls: string } {
  if (i.late) return { text: `Late — due ${day(i.dueDate)}`, cls: "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200" };
  if (i.direction === "from_driver") return { text: "Not back yet", cls: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200" };
  if (i.dueKind === "date" && i.dueDate) return { text: `By ${day(i.dueDate)}`, cls: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200" };
  return { text: "On the next settlement", cls: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200" };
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
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-8" data-testid="owed-to-drivers">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
            <Wallet className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-semibold text-on-surface">Owed to drivers</h1>
            <p className="text-sm text-on-surface-variant">Repairs drivers paid for, and money a driver needs to return.</p>
          </div>
        </div>
        {onBack ? (
          <button type="button" className={SECONDARY} onClick={onBack}>
            Back to work orders
          </button>
        ) : null}
      </header>

      {error && !data ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950/30">
          <AlertCircle className="mx-auto h-6 w-6 text-red-700" />
          <p className="mt-2 font-medium text-red-900 dark:text-red-100">{error}</p>
          <button type="button" className={`${PRIMARY} mt-4`} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <div className="space-y-6" aria-busy="true">
          <KpiRowSkeleton count={3} className="gap-6" />
          {["Owed to drivers", "Drivers to return"].map((title) => (
            <section key={title} className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-lowest shadow-sm">
              <div className="border-b border-outline-variant/40 bg-surface-container-low/40 px-6 py-4">
                <h2 className={LABEL}>{title}</h2>
              </div>
              <ListSkeleton rows={3} itemClassName="h-12" className="px-6 py-4" />
            </section>
          ))}
        </div>
      ) : (
        <>
          <section className="grid gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <span className={LABEL}>Owed to drivers</span>
                <Banknote className="h-5 w-5 text-on-surface-variant" />
              </div>
              <div className="mt-3 font-mono text-3xl font-semibold text-on-surface">{jmd(data.tiles.owed)}</div>
              <div className="mt-2 text-sm text-on-surface-variant">
                {data.tiles.owedDrivers} driver{data.tiles.owedDrivers === 1 ? "" : "s"}
              </div>
            </div>
            <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <span className={LABEL}>Late</span>
                <Clock className={`h-5 w-5 ${data.tiles.late ? "text-red-700" : "text-on-surface-variant"}`} />
              </div>
              <div className="mt-3 font-mono text-3xl font-semibold text-on-surface">{data.tiles.late}</div>
              <div className={`mt-2 font-mono text-sm ${data.tiles.late ? "text-red-700 dark:text-red-300" : "text-on-surface-variant"}`}>{jmd(data.tiles.lateAmount)}</div>
            </div>
            <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <span className={LABEL}>Drivers to return</span>
                <RotateCcw className="h-5 w-5 text-on-surface-variant" />
              </div>
              <div className="mt-3 font-mono text-3xl font-semibold text-on-surface">{jmd(data.tiles.toReturn)}</div>
              <div className="mt-2 text-sm text-on-surface-variant">
                {data.tiles.toReturnDrivers} driver{data.tiles.toReturnDrivers === 1 ? "" : "s"}
              </div>
            </div>
          </section>

          {[
            { key: "owed", title: "Owed to drivers", rows: data.owedToDrivers, empty: "Nobody is owed money for a repair." },
            { key: "return", title: "Drivers to return", rows: data.driversToReturn, empty: "No driver has money to return." },
          ].map((s) => (
            <section key={s.key} className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-lowest shadow-sm">
              <div className="border-b border-outline-variant/40 bg-surface-container-low/40 px-6 py-4">
                <h2 className={LABEL}>{s.title}</h2>
              </div>
              {s.rows.length === 0 ? (
                <p className="px-6 py-5 text-sm text-on-surface-variant">{s.empty}</p>
              ) : (
                <ul className="divide-y divide-outline-variant/40">
                  {s.rows.map((i) => {
                    const chip = dueChip(i);
                    return (
                      <li key={i.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-4" data-testid="owed-row">
                        <div className="min-w-0">
                          <div className="font-semibold text-on-surface">{i.driverName ?? "Driver"}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-on-surface-variant">
                            <span className="rounded-md border border-outline-variant/50 bg-surface-container-low px-2 py-0.5 font-mono text-on-surface">{i.plate ?? "—"}</span>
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
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-mono text-on-surface">{jmd(i.amount)}</span>
                          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${chip.cls}`}>{chip.text}</span>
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
            <section className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-container-lowest shadow-sm">
              <div className="border-b border-outline-variant/40 bg-surface-container-low/40 px-6 py-4">
                <h2 className={LABEL}>Paid this month</h2>
              </div>
              <ul className="divide-y divide-outline-variant/40">
                {data.paidThisMonth.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
                    <div>
                      <div className="font-medium text-on-surface-variant">{i.driverName ?? "Driver"}</div>
                      <div className="mt-1 flex items-center gap-2 text-sm text-on-surface-variant">
                        <span className="rounded-md border border-outline-variant/50 px-2 py-0.5 font-mono">{i.plate ?? "—"}</span>
                        <span>{i.carName}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-on-surface">{jmd(i.amount)}</span>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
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
          <p className="text-sm text-on-surface">{confirmText}</p>
          <DialogFooter className="gap-2">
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
