/**
 * F6 · Owed to drivers (docs/service-work-orders-plan.md, Stitch "owed_to_drivers"). Money → Owed to drivers.
 * Repairs drivers paid for, and money a driver needs to return. Each row is settled once:
 *   owed to a driver   Paid on settlement (a pay-back line on his open week) · Paid by bank
 *   driver to return   Take from settlement (a minus line on his open week) · Got it back in cash · Write off
 */
import React, { useCallback, useEffect, useState } from "react";
import { Banknote, Clock, Landmark, RotateCcw, Wallet, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../services/api";
import { whenText } from "./serviceWorkOrders";
import { useIsMobile } from "../../../ui/use-mobile";
import { cn } from "../../../ui/utils";
import { PhoneActionSheet } from "../../../drivers/look/PhoneActionSheet";
import {
  ConfirmPopup,
  DriverAvatar,
  MCard,
  MoneyHeader,
  MoneyPageStrip,
  PlateBox,
  StateEmpty,
  StateError,
  StatCard,
  btn,
  headingFont,
  jd,
} from "../../../money/moneyLook";
import { PhoneHelp, PhoneTitle } from "../../../phone/PhoneFrame";
import { PhoneMore } from "../../../phone/PhoneMore";
import { usePhoneSections } from "../../../phone/PhoneSections";
import { PhoneStats } from "../../../phone/PhoneStats";
import { PhoneRow } from "../../../settings/PhoneRow";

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

type How = "settlement" | "bank" | "returned" | "write_off";

const day = (ymd: string | null) => (ymd ? whenText(`${ymd.slice(0, 10)}T12:00:00Z`, false) : "");
const GENERIC_FAIL = "Couldn't save that change. Check your connection and try again.";

function dueChip(i: Item): { text: string; cls: string } {
  if (i.late) return { text: `Late — due ${day(i.dueDate)}`, cls: "bg-[#ffe4e6] text-[#be123c]" };
  if (i.direction === "from_driver") return { text: "Not back yet", cls: "bg-[#e0e7ff] text-[#4338ca]" };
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

function settledWords(i: Item): string {
  return (i.direction === "from_driver" ? RETURNED_WORDS : PAID_WORDS)[i.state] ?? "Settled";
}

function detailLine(i: Item): string {
  if (i.direction === "from_driver" && i.sent != null && i.cancelled) return `Sent ${jd(i.sent)} · work order cancelled`;
  if (i.direction === "from_driver" && i.sent != null) return `Sent ${jd(i.sent)}, bill ${jd(i.sent - i.amount)}`;
  return `Work order ${whenText(i.workOrderDate, false)}`;
}

/** Action-specific confirm words (never "Are you sure?" / "Yes"). */
function confirmCopy(item: Item, how: How): { title: string; verb: string; body: string; danger?: boolean } {
  const who = item.driverName ?? "the driver";
  const amt = jd(item.amount);
  switch (how) {
    case "settlement":
      return item.direction === "from_driver"
        ? { title: "Take from settlement?", verb: "Take from settlement", body: `Take ${amt} off ${who}'s open settlement week. It shows on their week as service money given back.` }
        : { title: "Pay on settlement?", verb: "Pay on settlement", body: `Add ${amt} as a pay-back on ${who}'s open settlement week.` };
    case "bank":
      return { title: "Mark paid by bank?", verb: "Mark paid by bank", body: `Record that you paid ${who} ${amt} by bank. This doesn't send money — it only marks it paid.` };
    case "returned":
      return { title: "Mark as got back in cash?", verb: "Mark as got back", body: `Record that ${who} gave back ${amt} in cash.` };
    case "write_off":
    default:
      return { title: "Write off this money?", verb: "Write off", body: `Write off ${amt}. ${item.driverName ?? "The driver"} won't be asked to return it.`, danger: true };
  }
}

function distinctDrivers(rows: Item[]): number {
  return new Set(rows.map((r) => r.driverName ?? r.id)).size;
}

function actionsFor(i: Item): { primary: { how: How; label: string }; others: { how: How; label: string; danger: boolean }[] } {
  return i.direction === "to_driver"
    ? { primary: { how: "settlement", label: "Paid on settlement" }, others: [{ how: "bank", label: "Paid by bank", danger: false }] }
    : {
        primary: { how: "settlement", label: "Take from settlement" },
        others: [
          { how: "returned", label: "Got it back in cash", danger: false },
          { how: "write_off", label: "Write off", danger: true },
        ],
      };
}

export function OwedToDriversPage({ onBack, onNavigate }: { onBack?: () => void; onNavigate?: (page: string) => void }) {
  const phone = useIsMobile();
  const parts = usePhoneSections("Owed to drivers", [
    { id: "owed", label: "Owed" },
    { id: "return", label: "To return" },
    { id: "paid", label: "Paid this month" },
  ] as const);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ item: Item; how: How } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<Item | null>(null);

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

  const ask = (item: Item, how: How) => {
    setConfirmError(null);
    setConfirm({ item, how });
  };

  const settle = async () => {
    if (!confirm || busy) return;
    setBusy(confirm.item.id);
    setConfirmError(null);
    try {
      await api.markDriverMoneyOwed(confirm.item.id, confirm.how);
      toast.success("Saved");
      setConfirm(null);
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "";
      // The server explains a blocked settlement (e.g. no open settlement week); anything else is a plain failure.
      const specific = msg && !/didn't save|failed to fetch|network|load failed/i.test(msg) ? msg : "";
      // Settled elsewhere meanwhile: refresh so the stale row and its buttons go away.
      if (/already settled|not found/i.test(specific)) void load();
      if (specific && confirm.how === "settlement" && /open|week/i.test(specific)) {
        const hint = /Paid by bank|Got it back/i.test(specific)
          ? ""
          : confirm.item.direction === "to_driver"
            ? " Use Paid by bank instead."
            : " Use Got it back in cash instead.";
        setConfirmError(`${specific}${hint}`);
      } else {
        setConfirmError(specific || GENERIC_FAIL);
      }
    } finally {
      setBusy(null);
    }
  };

  const copy = confirm ? confirmCopy(confirm.item, confirm.how) : null;

  const row = (i: Item) => {
    const chip = dueChip(i);
    const acts = actionsFor(i);
    const name = i.driverName ?? "Driver";
    if (phone) {
      return (
        <li key={i.id}>
          <PhoneRow
            testId="owed-row"
            lead={<DriverAvatar id={i.id} name={name} size={40} />}
            title={name}
            sub={
              <>
                <span className="block">{[i.plate, whenText(i.workOrderDate, false)].filter(Boolean).join(" · ")}</span>
                <span className={cn("block font-semibold", i.late ? "text-[#be123c]" : "text-[#4338ca]")}>
                  {i.late ? `Late, due ${day(i.dueDate)}` : i.direction === "to_driver" && !(i.dueKind === "date" && i.dueDate) ? "Next settlement" : chip.text}
                </span>
              </>
            }
            value={jd(i.amount)}
            disabled={busy === i.id}
            onClick={() => setMenuFor(i)}
          />
        </li>
      );
    }
    return (
      <li key={i.id} className="flex flex-wrap items-center justify-between gap-4 py-4" data-testid="owed-row">
        <div className="min-w-0">
          <div className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px] text-[#475569] dark:text-slate-400">
            {i.plate ? <PlateBox plate={i.plate} /> : null}
            {i.carName ? <span>{i.carName}</span> : null}
            <span aria-hidden>·</span>
            <span>{detailLine(i)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-[17px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{jd(i.amount)}</span>
          <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold", chip.cls)}>
            {chip.text}
          </span>
          {[...acts.others].reverse().map((a) => (
            <button
              key={a.how}
              type="button"
              className={cn(a.danger ? btn.danger : btn.secondary, "!h-11 !px-4 !text-[14px]")}
              disabled={busy === i.id}
              onClick={() => ask(i, a.how)}
            >
              {a.label}
            </button>
          ))}
          <button type="button" className={cn(btn.primary, "!h-11 !px-4 !text-[14px]")} disabled={busy === i.id} onClick={() => ask(i, acts.primary.how)}>
            {acts.primary.label}
          </button>
        </div>
      </li>
    );
  };

  const section = (key: string, title: string, rows: Item[], empty: string) => {
    const n = distinctDrivers(rows);
    const head = (
      <div className="flex items-center justify-between gap-3 md:justify-start">
        <h2 className="text-[20px] font-bold text-[#0b1026] dark:text-slate-50 md:text-[24px]" style={headingFont}>
          {title}
        </h2>
        {rows.length ? (
          <span className="rounded-full bg-[#f1f5f9] px-3 py-1 text-[13px] font-semibold text-[#334155] dark:bg-slate-800 dark:text-slate-200">
            {n} driver{n === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>
    );
    if (phone) {
      return (
        <section key={key} aria-label={title} data-testid={`owed-section-${key}`}>
          {rows.length === 0 ? <StateEmpty icon="payments" title={empty} /> : <PhoneMore rows={rows} step={12}>{(some) => <ul className="space-y-2.5">{some.map(row)}</ul>}</PhoneMore>}
        </section>
      );
    }
    return (
      <MCard key={key} data-testid={`owed-section-${key}`}>
        {head}
        {rows.length === 0 ? <p className="pt-4 text-[15px] text-[#64748b]">{empty}</p> : <ul className="mt-2 divide-y divide-[#f0f2f8] dark:divide-slate-800">{rows.map(row)}</ul>}
      </MCard>
    );
  };

  const monthStart = (() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  })();

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6 max-md:space-y-0 max-md:pb-2" data-testid="owed-to-drivers">
      {onBack ? <PhoneTitle title="Owed to drivers" onBack={onBack} level={2} /> : null}
      {!onBack ? <MoneyPageStrip current="owed-to-drivers" onNavigate={onNavigate} /> : null}
      {phone ? <PhoneHelp>Repairs drivers paid for, and money a driver needs to return.</PhoneHelp> : null}
      <div className="flex flex-wrap items-center justify-between gap-4 max-md:hidden">
        <div className="flex items-center gap-4">
          <span aria-hidden className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0369a1] md:inline-flex">
            <Wallet className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <MoneyHeader title="Owed to drivers" subtitle="Repairs drivers paid for, and money a driver needs to return." />
          </div>
        </div>
        {onBack ? (
          <button type="button" className={btn.secondary} onClick={onBack}>
            Back to work orders
          </button>
        ) : null}
      </div>

      {error && !data ? (
        <StateError title="Couldn't load the list" message="Check your connection and try again." onRetry={() => void load()} />
      ) : !data && phone ? (
        <div className="space-y-2.5" role="status" aria-label="Loading owed money">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="h-[110px] animate-pulse rounded-[20px] bg-[#eef0f6]" />
          ))}
        </div>
      ) : !data ? (
        <div className="space-y-6" role="status" aria-label="Loading owed money">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-6">
            {[0, 1, 2].map((k) => (
              <div key={k} className={cn("h-[140px] animate-pulse rounded-[24px] bg-[#eef0f6] dark:bg-slate-800", k === 2 && "col-span-2 md:col-span-1")} />
            ))}
          </div>
          {[0, 1].map((k) => (
            <div key={k} className="h-[200px] animate-pulse rounded-[24px] bg-[#eef0f6] dark:bg-slate-800" />
          ))}
        </div>
      ) : (
        <>
          {parts.strip}
          <PhoneStats
            label="Owed money"
            items={[
              { label: `Owed to ${data.tiles.owedDrivers} driver${data.tiles.owedDrivers === 1 ? "" : "s"}`, value: jd(data.tiles.owed), testId: "owed-tile-owed" },
              { label: `${data.tiles.toReturnDrivers} driver${data.tiles.toReturnDrivers === 1 ? "" : "s"} to return`, value: jd(data.tiles.toReturn), testId: "owed-tile-return" },
              ...(data.tiles.late ? [
                { label: "Late", value: data.tiles.late, tone: "bad" as const, testId: "owed-tile-late" },
                { label: "Late money", value: jd(data.tiles.lateAmount), tone: "bad" as const },
              ] : []),
            ]}
          >
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-6">
            <StatCard
              tone="indigo"
              compact={phone}
              icon={<Banknote className="h-5 w-5" />}
              value={jd(data.tiles.owed)}
              label="Owed to drivers"
              helper={`Money out · ${data.tiles.owedDrivers} driver${data.tiles.owedDrivers === 1 ? "" : "s"}`}
              testId="owed-tile-owed"
            />
            <StatCard
              tone={data.tiles.late ? "rose" : "slate"}
              compact={phone}
              icon={<Clock className="h-5 w-5" />}
              value={data.tiles.late}
              label="Late"
              helper={`${jd(data.tiles.lateAmount)} owed`}
              testId="owed-tile-late"
            />
            <div className="col-span-2 md:col-span-1">
              <StatCard
                tone="sky"
                compact={phone}
                icon={<RotateCcw className="h-5 w-5" />}
                value={jd(data.tiles.toReturn)}
                label="Drivers to return"
                helper={`Money in · ${data.tiles.toReturnDrivers} driver${data.tiles.toReturnDrivers === 1 ? "" : "s"}`}
                testId="owed-tile-return"
              />
            </div>
          </section>
          </PhoneStats>

          {parts.show("owed") ? section("owed", "Owed to drivers", data.owedToDrivers, "Nobody is owed money for a repair.") : null}
          {parts.show("return") ? section("return", "Drivers to return", data.driversToReturn, "No driver has money to return.") : null}

          {phone ? (
            parts.show("paid") ? (
              <section aria-label="Paid this month" data-testid="owed-section-paid">
                {data.paidThisMonth.length ? (
                  <PhoneMore rows={data.paidThisMonth} step={12}>
                    {(some) => (
                      <ul className="space-y-2.5">
                        {some.map((i) => (
                          <li key={i.id}>
                            <PhoneRow
                              lead={<DriverAvatar id={i.id} name={i.driverName ?? "Driver"} size={40} />}
                              title={i.driverName ?? "Driver"}
                              sub={
                                <>
                                  <span className="block">{[i.plate, i.carName].filter(Boolean).join(" · ")}</span>
                                  <span className="block font-semibold text-[#047857]">
                                    {settledWords(i)}
                                    {i.paidAt ? ` · ${whenText(i.paidAt, false)}` : ""}
                                  </span>
                                </>
                              }
                              value={jd(i.amount)}
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </PhoneMore>
                ) : (
                  <StateEmpty icon="payments" title={`Nothing settled since ${monthStart}`} />
                )}
              </section>
            ) : null
          ) : data.paidThisMonth.length ? (
            <MCard data-testid="owed-section-paid">
              <h2 className="text-[20px] font-bold text-[#0b1026] dark:text-slate-50 md:text-[24px]" style={headingFont}>
                Paid this month
              </h2>
              <p className="text-[14px] text-[#64748b]">Settled since {monthStart}</p>
              <ul className="mt-2 divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {data.paidThisMonth.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0b1026] dark:text-slate-100">{i.driverName ?? "Driver"}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px] text-[#475569] dark:text-slate-400">
                        {i.plate ? <PlateBox plate={i.plate} /> : null}
                        <span>{i.carName}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-3">
                      <span className="font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{jd(i.amount)}</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d1fae5] px-2.5 py-0.5 text-[13px] font-semibold text-[#047857]">
                        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                        {settledWords(i)}
                        {i.paidAt ? ` · ${whenText(i.paidAt, false)}` : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </MCard>
          ) : null}
        </>
      )}

      <ConfirmPopup
        open={!!confirm}
        onOpenChange={(o) => !o && !busy && setConfirm(null)}
        title={copy?.title ?? ""}
        confirmLabel={copy?.verb}
        danger={copy?.danger}
        busy={!!busy}
        error={confirmError}
        onConfirm={() => void settle()}
        testId="owed-confirm"
      >
        {copy?.body}
      </ConfirmPopup>

      {menuFor ? (
        <PhoneActionSheet
          open
          onOpenChange={(o) => !o && setMenuFor(null)}
          title={menuFor.driverName ?? "Driver"}
          actions={[{ ...actionsFor(menuFor).primary, danger: false }, ...actionsFor(menuFor).others].map((a, idx) => ({
            key: a.how,
            label: a.label,
            icon: a.how === "settlement" ? <Wallet className="h-5 w-5" /> : a.how === "bank" ? <Landmark className="h-5 w-5" /> : a.how === "returned" ? <Banknote className="h-5 w-5" /> : <XCircle className="h-5 w-5" />,
            tint: a.danger ? undefined : "bg-indigo-100 text-indigo-600",
            danger: a.danger,
            groupStart: idx === 0 ? [jd(menuFor.amount), menuFor.plate, menuFor.carName, detailLine(menuFor)].filter(Boolean).join(" · ") : a.danger ? true : undefined,
            onSelect: () => ask(menuFor, a.how),
          }))}
        />
      ) : null}
    </div>
  );
}
