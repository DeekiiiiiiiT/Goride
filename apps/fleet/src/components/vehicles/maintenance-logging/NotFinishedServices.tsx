/**
 * "Not finished saving" cards on Service history — Stitch service-items-fleet screens 5 and 6.
 * A log that saved but didn't finish has no service record yet, so history doesn't list it; these
 * cards come from the in-progress work orders the server marks notFinished (plan section 3).
 */
import React, { useCallback, useEffect, useState } from "react";
import { api } from "../../../services/api";
import { finishFailureText } from "../../../services/maintenanceSaveError";
import type { MaintenanceLogLine, MaintenanceWorkOrder } from "../../../types/maintenance";
import { formatMaintenanceServiceDateLabel } from "../../../utils/maintenanceDisplayFormat";
import { sumMaintenanceLogLines } from "../../../types/maintenance";
import { money } from "./log-service/itemsUsed";
import {
  CompletedPill,
  FinishSavingButton,
  NotFinishedNote,
  NotFinishedPill,
  type FinishState,
} from "./ServiceSaveStates";
import { itemsUsedText } from "./serviceHistoryItems";

type Card = { wo: MaintenanceWorkOrder; state: FinishState };

function activeLines(wo: MaintenanceWorkOrder): MaintenanceLogLine[] {
  return (wo.lines ?? []).filter((l) => !l.recommended && !l.voidedAt);
}

export function NotFinishedServices({
  vehicleId,
  vehicleName,
  onFinished,
  onView,
}: {
  /** null = all cars. */
  vehicleId: string | null;
  vehicleName: (vehicleId: string) => string;
  onFinished: () => void;
  onView: (workOrderId: string, label: string) => void;
}) {
  const [cards, setCards] = useState<Card[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await api.listMaintenanceWorkOrders({ vehicleId: vehicleId ?? undefined, status: "in_progress" });
      const stuck = res.items.filter((w) => w.notFinished === true);
      const full = await Promise.all(
        stuck.map((w) => api.getWorkOrder(w.id).then((x) => ((x as { item?: MaintenanceWorkOrder }).item ?? x)).catch(() => w)),
      );
      setCards(full.map((wo) => ({ wo, state: { kind: "idle" } })));
    } catch {
      // History still works without these cards; nothing to show.
      setCards([]);
    }
  }, [vehicleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const setState = (id: string, state: FinishState) =>
    setCards((prev) => prev.map((c) => (c.wo.id === id ? { ...c, state } : c)));

  const finish = async (wo: MaintenanceWorkOrder) => {
    setState(wo.id, { kind: "busy" });
    try {
      await api.completeWorkOrder(wo.id);
      setState(wo.id, { kind: "done" });
      onFinished();
    } catch (err) {
      const e = err as { isStillFinishing?: boolean };
      setState(wo.id, e?.isStillFinishing ? { kind: "still" } : { kind: "failed", why: finishFailureText(err) });
    }
  };

  if (!cards.length) return null;

  return (
    <div className="flex flex-col gap-3" data-testid="not-finished-services">
      {cards.map(({ wo, state }) => {
        const lines = activeLines(wo);
        const lineTotal = (l: MaintenanceLogLine) => (typeof l.lineTotal === "number" ? l.lineTotal : sumMaintenanceLogLines([l]));
        const total = Math.round(lines.reduce((s, l) => s + lineTotal(l), 0) * 100) / 100;
        const done = state.kind === "done";
        const label = [
          formatMaintenanceServiceDateLabel(String(wo.performedAtDate ?? "").slice(0, 10) || null, false),
          vehicleName(wo.vehicleId),
        ].join(" · ");
        return (
          <div
            key={wo.id}
            data-testid="not-finished-card"
            className={`relative overflow-hidden rounded-[24px] border ${
              done
                ? "border-[#eef0f6] bg-white dark:border-slate-800 dark:bg-slate-900"
                : "border-[#fde68a] bg-[#fffbeb] dark:border-amber-900 dark:bg-amber-950/20"
            }`}
          >
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    aria-hidden
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
                    style={done ? { backgroundColor: "#d1fae5", color: "#047857" } : { backgroundColor: "#fef3c7", color: "#b45309" }}
                  >
                    <span className="material-symbols-outlined text-[24px]">{done ? "check_circle" : "pending_actions"}</span>
                  </span>
                  <div className="min-w-0">
                    {done ? <CompletedPill /> : <NotFinishedPill />}
                    <p className="mt-1 text-[17px] font-bold text-[#0b1026] dark:text-slate-50 md:text-[18px]">{wo.provider?.trim() || "Service"}</p>
                    <p className="text-[13px] text-[#475569] dark:text-slate-400">
                      {[
                        formatMaintenanceServiceDateLabel(String(wo.performedAtDate ?? "").slice(0, 10) || null, false),
                        wo.odometer != null ? `${Number(wo.odometer).toLocaleString("en-US")} km` : null,
                        vehicleName(wo.vehicleId),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </div>
                <div className="md:text-right">
                  <p className="text-[13px] font-semibold text-[#475569] dark:text-slate-400">{done ? "Service total" : "Subtotal logged"}</p>
                  <p className="text-[22px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50 md:text-[24px]">{money(wo.currency, total)}</p>
                </div>
              </div>
              <div className="flex flex-col gap-2 rounded-2xl bg-white p-3 dark:bg-slate-900">
                {lines.map((l, i) => {
                  const used = itemsUsedText(l.items, wo.currency);
                  return (
                    <div key={l.id ?? i} className="flex flex-col gap-1">
                      <div className="flex justify-between gap-3 text-[14px]">
                        <span className="flex items-center gap-2 font-semibold text-[#0b1026] dark:text-slate-100">
                          <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: done ? "#059669" : "#f59e0b" }} />
                          {l.categoryName}
                        </span>
                        <span className="font-semibold tabular-nums">
                          {money(wo.currency, lineTotal(l))}
                        </span>
                      </div>
                      {used ? (
                        <p className="ml-4 text-[13px] text-[#475569] dark:text-slate-400">
                          <span className="font-semibold text-[#0b1026] dark:text-slate-100">Items used:</span> {used}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
                {done ? null : <NotFinishedNote />}
              </div>
              <FinishSavingButton state={state} onFinish={() => void finish(wo)} onView={() => onView(wo.id, label)} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
