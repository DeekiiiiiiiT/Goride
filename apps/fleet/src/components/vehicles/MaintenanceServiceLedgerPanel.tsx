/**
 * Fleet maintenance service ledger UI — outstanding work + history (ops truth, not money).
 */
import React, { useCallback, useEffect, useState } from "react";
import { History, Loader2, AlertTriangle } from "lucide-react";
import { api } from "../../services/api";
import { Button } from "../ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Label } from "../ui/label";
import { TableSkeletonRows } from "../ui/LoadingSkeletons";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import type { MaintenanceServiceLedgerEntry } from "../../types/maintenance";
import { btn } from "../money/moneyLook";
import { usePhoneFrame } from "../phone/PhoneFrame";
import { PhoneMore } from "../phone/PhoneMore";
import { PhoneRow } from "../settings/PhoneRow";
import { PhoneSheetButton } from "./look/PhoneSheetButton";

type FleetVehicleOption = {
  vehicleId: string;
  licensePlate?: string;
  make?: string;
  model?: string;
  year?: string;
};

function vehicleLabel(row: FleetVehicleOption): string {
  const name = [row.make, row.model, row.year ? `(${row.year})` : ""].filter(Boolean).join(" ").trim();
  const plate = row.licensePlate?.trim();
  if (name && plate) return `${name} · ${plate}`;
  if (plate) return plate;
  if (name) return name;
  return row.vehicleId;
}

type OutstandingItem = {
  categoryId: string;
  categoryCode: string;
  categoryName: string;
  position: string | null;
  status: "pending" | "overdue";
  lastPerformedDate: string | null;
  lastPerformedMiles: number | null;
  nextDueKm: number | null;
  nextDueDate: string | null;
};

export function MaintenanceServiceLedgerPanel({
  vehicles,
  emptyText = "Nothing is due on this car.",
}: {
  vehicles: FleetVehicleOption[];
  /** Phone: what to say when no job is waiting. */
  emptyText?: string;
}) {
  const [tab, setTab] = useState<"outstanding" | "history">("outstanding");
  const [vehicleId, setVehicleId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [outstanding, setOutstanding] = useState<OutstandingItem[]>([]);
  const [history, setHistory] = useState<MaintenanceServiceLedgerEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const phone = usePhoneFrame() !== null;

  useEffect(() => {
    if (!vehicleId && vehicles[0]?.vehicleId) {
      setVehicleId(vehicles[0].vehicleId);
    }
  }, [vehicles, vehicleId]);

  const load = useCallback(async () => {
    if (!vehicleId) {
      setOutstanding([]);
      setHistory([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [out, hist] = await Promise.all([
        api.getMaintenanceOutstanding(vehicleId),
        api.getMaintenanceServiceHistory({ vehicleId, page: 1 }),
      ]);
      setOutstanding(out.items || []);
      setHistory(
        (hist.items || []).map((row) => ({
          id: String(row.line_id ?? row.lineId ?? row.id ?? ""),
          organizationId: String(row.organization_id ?? row.organizationId ?? ""),
          vehicleId: String(row.vehicle_id ?? row.vehicleId ?? vehicleId),
          performedAtDate: String(row.performed_at_date ?? row.performedAtDate ?? "").slice(0, 10),
          performedAtMiles:
            row.performed_at_miles != null
              ? Number(row.performed_at_miles)
              : row.performedAtMiles != null
                ? Number(row.performedAtMiles)
                : null,
          categoryId: String(row.category_id ?? row.categoryId ?? ""),
          categoryCode: String(row.category_code ?? row.categoryCode ?? ""),
          categoryName: String(row.category_name ?? row.categoryName ?? ""),
          position: row.position != null ? String(row.position) : null,
          action: row.action != null ? String(row.action) : null,
          templateId: row.template_id != null ? String(row.template_id) : null,
          maintenanceRecordId: null,
          workOrderId: row.work_order_id != null ? String(row.work_order_id) : null,
          notes: null,
          createdAt: String(row.completed_at ?? row.completedAt ?? ""),
        })) as MaintenanceServiceLedgerEntry[],
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load service ledger");
      setOutstanding([]);
      setHistory([]);
    } finally {
      setLoading(false);
    }
  }, [vehicleId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (phone) {
    const day = (iso: string | null) => {
      const d = iso ? new Date(`${iso.slice(0, 10)}T12:00:00`) : null;
      return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
    };
    const km = (n: number | null | undefined) => (n != null ? `${Number(n).toLocaleString()} km` : "");
    const line = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");
    if (error) {
      return (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-[20px] border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
          <button type="button" className={btn.secondary} onClick={() => void load()}>Try again</button>
        </div>
      );
    }
    if (loading) return <div aria-busy="true" className="space-y-2.5">{[0, 1, 2].map((i) => <div key={i} className="h-[76px] animate-pulse rounded-[20px] bg-slate-200/70" />)}</div>;
    return (
      <div className="space-y-2.5">
        {outstanding.length === 0 ? (
          <p className="rounded-[20px] border border-[#e9ecf5] bg-white px-4 py-6 text-center text-[15px] text-[#475569]">{emptyText}</p>
        ) : (
          <PhoneMore rows={outstanding}>
            {(rows) =>
              rows.map((row) => (
                <PhoneRow
                  key={`${row.categoryId}-${row.position ?? "all"}`}
                  title={line(row.categoryName, row.position)}
                  chip={
                    <span className={`rounded-full px-2.5 py-1 text-[13px] font-semibold ${row.status === "overdue" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
                      {row.status === "overdue" ? "Overdue" : "Due soon"}
                    </span>
                  }
                  sub={
                    <>
                      {row.nextDueKm != null || row.nextDueDate ? <span className="block">Due {line(km(row.nextDueKm), day(row.nextDueDate))}</span> : null}
                      <span className="block">{row.lastPerformedDate || row.lastPerformedMiles != null ? `Last done ${line(day(row.lastPerformedDate), km(row.lastPerformedMiles))}` : "No record yet"}</span>
                    </>
                  }
                />
              ))
            }
          </PhoneMore>
        )}
        {history.length > 0 ? (
          <PhoneSheetButton label={`Work done (${history.length})`} title="Work done">
            <PhoneMore rows={history}>
              {(rows) =>
                rows.map((row) => (
                  <PhoneRow
                    key={row.id}
                    title={line(row.categoryName || "Service", row.position)}
                    sub={line((row.action || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), day(row.performedAtDate), km(row.performedAtMiles))}
                  />
                ))
              }
            </PhoneMore>
          </PhoneSheetButton>
        ) : null}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-4 h-4 text-amber-600" />
            Service history
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            What’s still due vs what was done — by component and corner. Not expense books.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1 min-w-[200px]">
            <Label className="text-xs">Vehicle</Label>
            <Select value={vehicleId || undefined} onValueChange={setVehicleId}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="Select vehicle" />
              </SelectTrigger>
              <SelectContent>
                {vehicles.map((v) => (
                  <SelectItem key={v.vehicleId} value={v.vehicleId}>
                    {vehicleLabel(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Refresh"}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="px-4 py-2 text-sm text-red-700 bg-red-50 dark:bg-red-950/30 border-b border-red-200">
          {error}
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => setTab(v as "outstanding" | "history")} className="px-2 pt-2">
        <TabsList className="mb-2">
          <TabsTrigger value="outstanding">Outstanding</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="outstanding" className="mt-0 pb-3">
          <div className="overflow-auto max-h-[320px] rounded-lg border border-slate-100 dark:border-slate-800 mx-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Component</TableHead>
                  <TableHead>Corner</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Next due</TableHead>
                  <TableHead>Last done</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableSkeletonRows rows={4} colSpan={5} />
                ) : outstanding.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-slate-500 py-8">
                      Nothing outstanding for this vehicle.
                    </TableCell>
                  </TableRow>
                ) : (
                  outstanding.map((row) => (
                    <TableRow key={`${row.categoryId}-${row.position ?? "all"}`}>
                      <TableCell className="font-medium">{row.categoryName}</TableCell>
                      <TableCell>{row.position || "—"}</TableCell>
                      <TableCell>
                        <span
                          className={
                            row.status === "overdue"
                              ? "text-red-600 inline-flex items-center gap-1"
                              : "text-amber-700"
                          }
                        >
                          {row.status === "overdue" ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : null}
                          {row.status === "overdue" ? "Overdue" : "Due soon"}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm text-slate-600">
                        {[
                          row.nextDueKm != null ? `${Number(row.nextDueKm).toLocaleString()} km` : null,
                          row.nextDueDate,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </TableCell>
                      <TableCell className="text-sm text-slate-600">
                        {[
                          row.lastPerformedDate,
                          row.lastPerformedMiles != null
                            ? `@ ${Number(row.lastPerformedMiles).toLocaleString()} km`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" ") || "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
        <TabsContent value="history" className="mt-0 pb-3">
          <div className="overflow-auto max-h-[320px] rounded-lg border border-slate-100 dark:border-slate-800 mx-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Component</TableHead>
                  <TableHead>Corner</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Odometer</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableSkeletonRows rows={4} colSpan={5} />
                ) : history.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-slate-500 py-8">
                      No service history yet. Log a service to start the ledger.
                    </TableCell>
                  </TableRow>
                ) : (
                  history.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{row.performedAtDate}</TableCell>
                      <TableCell className="font-medium">
                        {row.categoryName || row.categoryCode || "—"}
                      </TableCell>
                      <TableCell>{row.position || "—"}</TableCell>
                      <TableCell className="capitalize">{row.action || "—"}</TableCell>
                      <TableCell>
                        {row.performedAtMiles != null
                          ? Number(row.performedAtMiles).toLocaleString()
                          : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
