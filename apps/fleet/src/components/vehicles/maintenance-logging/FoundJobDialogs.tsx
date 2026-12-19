/**
 * Not done yet — owner 2 Dec: each button on a waiting job is one small in-app overlay.
 * - Edit quote → EditQuoteDialog: the garage's price and note for that job (nothing is logged).
 * - Done → DoneJobDialog: confirm date, odometer, garage, price, part and items used, with a "Before you save" list,
 *   then it is saved to Service history and leaves the list.
 * - Not needed → NotNeededDialog (FoundByInspection.tsx).
 * "Open full form" on both keeps the long Log service window for anything these don't cover.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../services/api";
import { MaintenanceSaveError } from "../../../services/maintenanceSaveError";
import { sumMaintenanceLogLines, type FoundWorkItem, type LineItemDraft, type MaintenanceServiceCategory } from "../../../types/maintenance";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/dialog";
import { ItemsUsedSection } from "./log-service/ItemsUsedSection";
import type { CatalogSupply, JobItem } from "./log-service/itemsUsed";
import { PartsThatFitPanel } from "./log-service/PartsThatFitPanel";
import type { FitPart } from "./log-service/partsThatFit";
import { linePositionsText } from "./log-service/positionChips";
import { followUpQueue, saveFailureReason, type FollowUpItem } from "./log-service/logServiceSave";
import { jobItemsFromSections } from "./log-service/systemSections";
import { linesForSave } from "./log-service/logServiceDialogModel";
import { OdometerCheckPanel, type OdometerCheckResult } from "./log-service/LogServiceDateMileageStep";
import {
  doneLine,
  doneMissing,
  editedQuote,
  isServiceItem,
  itemsFromQuote,
  jobCharge,
  moneyBoxError,
  moneyFromQuote,
  snapshotOf,
  todayIso,
  type DoneForm,
  type JobMoney,
} from "./foundJobForms";

function Sym({ name, size, className = "" }: { name: string; size: number; className?: string }) {
  return (
    <span className={`material-symbols-outlined ${className}`} style={{ fontSize: size }} aria-hidden>
      {name}
    </span>
  );
}

const BTN_SECONDARY =
  "border-[1.5px] border-[#d7dbe8] dark:border-[#47464c] bg-white dark:bg-[#15161d] hover:bg-[#f5f6fe] dark:hover:bg-[#23242e] text-[#0b1026] dark:text-[#e4e1ec] transition-colors";
const BTN_PRIMARY = "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105 transition";
const BTN_DONE = "bg-[#047857] hover:bg-[#065f46] text-white dark:bg-[#34d399] dark:text-[#022c22] dark:hover:bg-[#6ee7b7] shadow-sm transition-colors";
const INPUT =
  "w-full h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] dark:border-[#47464c] bg-white dark:bg-[#15161d] px-3 text-[15px] text-[#0b1026] dark:text-[#e4e1ec] focus:outline-none focus:ring-2 focus:ring-[#c7d2fe]";
const LABEL = "text-[13px] font-semibold text-[#0b1026] dark:text-[#e4e1ec]";
const MUTED = "text-[12px] text-[#475569] dark:text-[#c9c5cd]";

const jmd = (n: number) => `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const FOUND_JOB_COPY = {
  editTitle: (job: string) => `Edit quote · ${job}`,
  editHelper: "What the garage quoted for this job. Nothing is paid or logged yet.",
  price: "Price",
  quotePrice: "Quote price",
  partPrice: "Part price",
  labour: "Labour",
  note: "Note",
  notePlaceholder: "What the garage said",
  itemsOnQuote: (n: number, amount: number) => `${n} item${n === 1 ? "" : "s"} on the quote · ${jmd(amount)}`,
  quoteTotal: "Quote total",
  saveQuote: "Save quote",
  quoteSaved: (job: string) => `Quote saved for ${job}`,
  openFullForm: "Open full form",
  cancel: "Cancel",
  saving: "Saving…",
  doneTitle: (job: string) => `Confirm ${job} is done`,
  doneHelper: "Check each box. It goes into Service history and leaves the Not done yet list.",
  dateDone: "Date done",
  odometer: "Odometer (km)",
  lastReading: (km: number) => `Last reading ${km.toLocaleString("en-US")} km`,
  expected: (km: number) => `Expected ~${Math.round(km).toLocaleString("en-US")} km for this time period`,
  garage: "Garage",
  pricePaid: "Price paid",
  quoteWas: (amount: number) => `Quote was ${jmd(amount)}`,
  partFitted: "Part fitted",
  brand: "Brand",
  partNumber: "Part number",
  total: "Total",
  beforeSave: "Before you save",
  allGood: "Everything is filled in.",
  saveDone: "Save as done",
  savedDone: (job: string) => `${job} saved to Service history`,
  loading: "Loading this job…",
  loadFailed: "Couldn't load this job",
  jobGone: "This job is no longer in the job list. Use the full form.",
  tryAgain: "Try again",
  notFinished: "It saved but didn't finish. Press Save as done again to finish it.",
  fitTitle: "Did the part fit?",
  fitBody: "This is how Dominion learns which parts actually fit your cars.",
  warrantyTitle: "Claim warranty?",
  warrantyBody: "This part was replaced again inside the last part's warranty. Claim it instead of buying another.",
} as const;

const isConflict = (e: unknown) =>
  e instanceof MaintenanceSaveError ? e.status === 409 || e.code === "found_line_not_open" : false;

function MoneyBox({
  label,
  value,
  onChange,
  hint,
  testId,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string | null;
  testId: string;
}) {
  const err = moneyBoxError(value);
  return (
    <label className="flex flex-col gap-1.5 flex-1 min-w-[140px]">
      <span className={LABEL}>{label}</span>
      <span className={`flex items-center ${INPUT} ${err ? "border-[#e11d48] dark:border-[#f87171]" : ""}`}>
        <span className="text-[#475569] dark:text-[#c9c5cd] mr-1.5 text-[14px]">J$</span>
        <input
          inputMode="decimal"
          data-testid={testId}
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1 min-w-0 bg-transparent focus:outline-none tabular-nums"
          placeholder="0"
        />
      </span>
      {err ? <span className="text-[12px] text-[#e11d48] dark:text-[#f87171]">{err}</span> : hint ? <span className={MUTED}>{hint}</span> : null}
    </label>
  );
}

function MoneyBoxes({ item, money, setMoney, priceLabel, quoteHint }: {
  item: FoundWorkItem;
  money: JobMoney;
  setMoney: (m: JobMoney) => void;
  priceLabel: string;
  quoteHint?: string | null;
}) {
  if (isServiceItem(item)) {
    return (
      <div className="flex flex-wrap gap-3">
        <MoneyBox label={priceLabel} value={money.price} onChange={(price) => setMoney({ ...money, price })} hint={quoteHint} testId="found-job-price" />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-3">
      <MoneyBox label={FOUND_JOB_COPY.partPrice} value={money.partPrice} onChange={(partPrice) => setMoney({ ...money, partPrice })} hint={quoteHint} testId="found-job-part-price" />
      <MoneyBox label={FOUND_JOB_COPY.labour} value={money.labour} onChange={(labour) => setMoney({ ...money, labour })} testId="found-job-labour" />
    </div>
  );
}

function Header({ icon, title, helper, sub, onClose, busy }: {
  icon: string;
  title: string;
  helper: string;
  sub: string | null;
  onClose: () => void;
  busy: boolean;
}) {
  return (
    <div className="flex items-start gap-4">
      <div className="w-11 h-11 rounded-[14px] bg-[#eef2ff] dark:bg-[#23242e] text-[#0b1026] dark:text-[#e4e1ec] flex items-center justify-center shrink-0">
        <Sym name={icon} size={22} />
      </div>
      <div className="flex-1 min-w-0">
        <DialogTitle className="text-[20px] leading-7 font-semibold text-[#0b1026] dark:text-[#e4e1ec]">{title}</DialogTitle>
        {sub ? <p className="text-[13px] font-medium text-[#0b1026] dark:text-[#e4e1ec] mt-0.5">{sub}</p> : null}
        <DialogDescription className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-[#c9c5cd]">{helper}</DialogDescription>
      </div>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        disabled={busy}
        className={`w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 ${BTN_SECONDARY}`}
      >
        <Sym name="close" size={20} />
      </button>
    </div>
  );
}

function placesText(item: FoundWorkItem): string | null {
  return (
    linePositionsText({
      categoryCode: item.jobCode ?? "",
      positionScheme: item.positionScheme ?? null,
      positionAware: item.positionAware ?? null,
      positions: item.positions ?? [],
    }) || null
  );
}

function subLine(item: FoundWorkItem, carName: string | null): string | null {
  return [placesText(item), carName, item.garage].filter(Boolean).join(" · ") || null;
}

// ---------------------------------------------------------------------------------------------------------------
// Edit quote
// ---------------------------------------------------------------------------------------------------------------

export function EditQuoteDialog({
  item,
  carName = null,
  onClose,
  onSaved,
  onConflict,
  onOpenFullForm,
}: {
  item: FoundWorkItem | null;
  carName?: string | null;
  onClose: () => void;
  onSaved: () => void;
  onConflict: () => void;
  onOpenFullForm?: (item: FoundWorkItem) => void;
}) {
  const [money, setMoney] = useState<JobMoney>({ price: "", partPrice: "", labour: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!item) return;
    setMoney(moneyFromQuote(item));
    setNote(item.note ?? "");
  }, [item]);

  if (!item) return null;
  const items = (snapshotOf(item)?.items ?? []) as LineItemDraft[];
  const result = editedQuote(item, money);
  const itemsAmount = Math.max(0, (result.quote ?? 0) - jobCharge(item, money));
  const hasError = (["price", "partPrice", "labour"] as const).some((k) => moneyBoxError(money[k]));

  const save = async () => {
    if (hasError || busy) return;
    setBusy(true);
    try {
      await api.setFoundQuote(item.lineId, { quote: result.quote, quoteDetail: result.quoteDetail, note: note.trim() || null });
      toast.success(FOUND_JOB_COPY.quoteSaved(item.jobName));
      onSaved();
      onClose();
    } catch (e) {
      if (isConflict(e)) {
        onClose();
        onConflict();
      } else {
        toast.error(saveFailureReason(e) || "Could not save the quote. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent hideCloseButton className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto rounded-xl p-6 gap-5 rmt rounded-[28px] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0" data-testid="found-edit-quote-dialog">
        <Header
          icon="request_quote"
          title={FOUND_JOB_COPY.editTitle(item.jobName)}
          helper={FOUND_JOB_COPY.editHelper}
          sub={subLine(item, carName)}
          onClose={onClose}
          busy={busy}
        />
        <MoneyBoxes item={item} money={money} setMoney={setMoney} priceLabel={FOUND_JOB_COPY.quotePrice} />
        {items.length ? (
          <p className={MUTED} data-testid="found-edit-quote-items">
            {FOUND_JOB_COPY.itemsOnQuote(items.length, itemsAmount)}
          </p>
        ) : null}
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>{FOUND_JOB_COPY.note}</span>
          <textarea
            data-testid="found-edit-quote-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={FOUND_JOB_COPY.notePlaceholder}
            rows={3}
            className={`${INPUT} h-auto py-2`}
          />
        </label>
        <div className="flex items-center justify-between rounded-[14px] bg-[#f5f6fe] dark:bg-[#1c1d26] px-4 py-3">
          <span className={LABEL}>{FOUND_JOB_COPY.quoteTotal}</span>
          <span className="text-[16px] font-semibold tabular-nums text-[#0b1026] dark:text-[#e4e1ec]" data-testid="found-edit-quote-total">
            {jmd(result.quote ?? 0)}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {onOpenFullForm ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onClose();
                onOpenFullForm(item);
              }}
              className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`}
              data-testid="found-edit-quote-full"
            >
              {FOUND_JOB_COPY.openFullForm}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`}>
              {FOUND_JOB_COPY.cancel}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || hasError}
              data-testid="found-edit-quote-save"
              className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold disabled:opacity-60 ${BTN_PRIMARY}`}
            >
              {busy ? FOUND_JOB_COPY.saving : FOUND_JOB_COPY.saveQuote}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Done
// ---------------------------------------------------------------------------------------------------------------

type JobLoad =
  | { kind: "loading" }
  | { kind: "error"; gone: boolean }
  | {
      kind: "ok";
      cat: MaintenanceServiceCategory;
      system: MaintenanceServiceCategory | null;
      jobItems: JobItem[];
      itemsStatus: "ok" | "error" | "none";
      itemsEnabled: boolean | null;
      gapsEnabled: boolean;
      supplies: CatalogSupply[];
    };

function initialDoneForm(item: FoundWorkItem, lastOdometer: number | null): DoneForm {
  const snap = snapshotOf(item);
  return {
    date: todayIso(),
    // Starts on the car's last reading, like Log service; the check below says if it doesn't fit the date.
    odo: lastOdometer != null && lastOdometer > 0 ? String(lastOdometer) : "",
    garage: item.garage ?? "",
    money: moneyFromQuote(item),
    brand: item.partBrand ?? snap?.brand ?? "",
    partNumber: item.partNumber ?? snap?.partNumber ?? "",
    partId: item.partId ?? snap?.partId ?? null,
    partConfirmedFit: false,
    items: itemsFromQuote(item),
    note: "",
  };
}

export function DoneJobDialog({
  item,
  carName = null,
  lastOdometer = null,
  onClose,
  onSaved,
  onConflict,
  onOpenFullForm,
}: {
  item: FoundWorkItem | null;
  carName?: string | null;
  lastOdometer?: number | null;
  onClose: () => void;
  onSaved: () => void;
  onConflict: () => void;
  onOpenFullForm?: (item: FoundWorkItem) => void;
}) {
  const [load, setLoad] = useState<JobLoad>({ kind: "loading" });
  const [form, setForm] = useState<DoneForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveKey, setSaveKey] = useState("");
  const [follow, setFollow] = useState<FollowUpItem[]>([]);
  const [tried, setTried] = useState(false);
  /** Log service's odometer check: does this reading fit the car's readings around that day? */
  const [odoCheck, setOdoCheck] = useState<OdometerCheckResult | null>(null);
  const [odoChecking, setOdoChecking] = useState(false);
  const [odoKept, setOdoKept] = useState(false);
  const odoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchJob = useCallback(() => {
    if (!item) return () => undefined;
    let live = true;
    setLoad({ kind: "loading" });
    Promise.all([api.listMaintenanceCategories("component"), api.listMaintenanceSystems()])
      .then(async ([comps, systems]) => {
        const cat = (comps.items || []).find((c) => c.id === item.jobId) ?? null;
        if (!cat) {
          if (live) setLoad({ kind: "error", gone: true });
          return;
        }
        const system = (systems.items || []).find((s) => s.id === cat.parent_id) ?? null;
        let jobItems: JobItem[] = [];
        let itemsStatus: "ok" | "error" | "none" = system ? "ok" : "none";
        let itemsEnabled: boolean | null = null;
        let gapsEnabled = false;
        let supplies: CatalogSupply[] = [];
        if (system) {
          try {
            const s = await api.getSystemSections(system.id);
            jobItems = jobItemsFromSections(s).get(cat.id) ?? [];
            if (typeof s.serviceItemsEnabled === "boolean") itemsEnabled = s.serviceItemsEnabled;
            gapsEnabled = s.logServicePartsGapsEnabled === true;
            supplies = s.supplies ?? [];
          } catch {
            itemsStatus = "error";
          }
        }
        if (live) setLoad({ kind: "ok", cat, system, jobItems, itemsStatus, itemsEnabled, gapsEnabled, supplies });
      })
      .catch(() => live && setLoad({ kind: "error", gone: false }));
    return () => {
      live = false;
    };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    setForm(initialDoneForm(item, lastOdometer));
    setOdoCheck(null);
    setOdoKept(false);
    setSaveKey(crypto.randomUUID());
    setFollow([]);
    setTried(false);
    return fetchJob();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start once per job opened
  }, [item, fetchJob]);

  // Same check, same pause as Log service step 1 (400 ms after the last key).
  const checkDate = form?.date ?? "";
  const checkOdo = Number(form?.odo ?? 0);
  useEffect(() => {
    if (!item) return;
    if (!checkDate || !Number.isFinite(checkOdo) || checkOdo <= 0) {
      setOdoCheck(null);
      return;
    }
    let live = true;
    if (odoTimer.current) clearTimeout(odoTimer.current);
    odoTimer.current = setTimeout(() => {
      setOdoChecking(true);
      api
        .checkMaintenanceOdometer({ vehicleId: item.vehicleId, date: checkDate, reading: checkOdo })
        .then((res) => {
          if (!live) return;
          setOdoCheck(res);
          if (!res.isAnomaly) setOdoKept(false);
        })
        .catch(() => live && setOdoCheck(null))
        .finally(() => live && setOdoChecking(false));
    }, 400);
    return () => {
      live = false;
      if (odoTimer.current) clearTimeout(odoTimer.current);
    };
  }, [item, checkDate, checkOdo]);

  const line = useMemo(
    () => (item && form && load.kind === "ok" ? doneLine(item, load.cat, load.system, form) : null),
    [item, form, load],
  );
  const missing = useMemo(
    () =>
      item && form
        ? doneMissing(item, form, {
            odoNeedsCheck: odoCheck?.isAnomaly === true && !odoKept,
            jobItems: load.kind === "ok" ? load.jobItems : [],
            line,
          })
        : [],
    [item, form, odoCheck, odoKept, load, line],
  );

  if (!item || !form) return null;
  const set = (patch: Partial<DoneForm>) => {
    // A new date or reading is checked again; "keep it anyway" only covers the reading it was said for.
    if ("date" in patch || "odo" in patch) setOdoKept(false);
    setForm((f) => (f ? { ...f, ...patch } : f));
  };
  const showOdoCheck = odoCheck?.isAnomaly === true && !odoKept && Number(form.odo) > 0 && Boolean(form.date);
  const blocked = missing.some((m) => m.blocks);
  const quote = Number(item.quoteAmount) > 0 ? Number(item.quoteAmount) : null;
  const charge = jobCharge(item, form.money);
  // Same sum the long form and Service history use.
  const grand = line ? sumMaintenanceLogLines([line]) : charge;
  const showItems = load.kind === "ok" && load.itemsEnabled !== false;

  const pickPart = (part: FitPart | null) => {
    if (!part) {
      set({ partId: null, partConfirmedFit: false, brand: "", partNumber: "" });
      return;
    }
    // A by-size part isn't a Roam part id: it is saved as brand + number only (same rule as the long form).
    if (part.fitLabel === "fits_by_size") {
      set({ partId: null, partConfirmedFit: false, brand: part.brand, partNumber: part.number });
      return;
    }
    set({ partId: part.partId, partConfirmedFit: part.verified, brand: part.brand, partNumber: part.number });
  };

  const finishFollow = (next: FollowUpItem[]) => {
    setFollow(next);
    if (!next.length) onClose();
  };

  const save = async () => {
    setTried(true);
    if (blocked || busy || !line || load.kind !== "ok") return;
    setBusy(true);
    try {
      const res = await api.createWorkOrder({
        vehicleId: item.vehicleId,
        status: "in_progress",
        performedAtDate: form.date,
        odometer: Number(form.odo),
        provider: form.garage.trim() || null,
        currency: "JMD",
        templateId: null,
        packageComplete: false,
        logMode: "quick_job",
        notes: form.note.trim() || null,
        invoiceUrl: null,
        lines: linesForSave([line], load.itemsEnabled),
        completeNow: true,
        idempotencyKey: saveKey,
        discount: 0,
      });
      if (res.ledgerWarning) toast.warning(res.ledgerWarning);
      else toast.success(FOUND_JOB_COPY.savedDone(item.jobName));
      onSaved();
      const queue = followUpQueue(res as Parameters<typeof followUpQueue>[0], [line]);
      if (queue.length) setFollow(queue);
      else onClose();
    } catch (e) {
      if (isConflict(e) && !(e instanceof MaintenanceSaveError && (e.isNotFinished || e.isStillFinishing))) {
        onClose();
        onConflict();
      } else if (e instanceof MaintenanceSaveError && (e.isNotFinished || e.isStillFinishing)) {
        // Same save key: pressing Save again finishes the saved service, never a second one.
        toast.error(FOUND_JOB_COPY.notFinished);
      } else {
        toast.error(saveFailureReason(e) || "Could not save. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const followUp = follow[0] ?? null;
  if (followUp) {
    const answerFit = async (outcome: "fit" | "no_fit" | "modified") => {
      try {
        await api.submitPartFitFeedback({ partId: followUp.partId, outcome, vehicleId: item.vehicleId, workOrderLineId: followUp.workOrderLineId ?? undefined });
        toast.success("Fit recorded");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save");
      } finally {
        finishFollow(follow.slice(1));
      }
    };
    return (
      <Dialog open onOpenChange={(o) => !o && finishFollow([])}>
        <DialogContent hideCloseButton className="sm:max-w-[480px] rounded-xl p-6 gap-4 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="found-done-followup">
          <DialogTitle className="text-[20px] font-semibold text-[#0b1026] dark:text-[#e4e1ec]">
            {followUp.kind === "warranty" ? FOUND_JOB_COPY.warrantyTitle : FOUND_JOB_COPY.fitTitle}
          </DialogTitle>
          <DialogDescription className="text-[14px] text-[#475569] dark:text-[#c9c5cd]">
            {followUp.kind === "warranty" ? FOUND_JOB_COPY.warrantyBody : FOUND_JOB_COPY.fitBody}
          </DialogDescription>
          <div className="flex flex-wrap gap-2">
            {followUp.kind === "warranty" ? (
              <>
                <button
                  type="button"
                  className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_PRIMARY}`}
                  onClick={async () => {
                    try {
                      await api.createWarrantyClaim({ partId: followUp.partId, supplierId: followUp.supplierId, vehicleId: item.vehicleId, workOrderLineId: followUp.workOrderLineId });
                      toast.success("Warranty claim opened");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not open the claim");
                    } finally {
                      finishFollow(follow.slice(1));
                    }
                  }}
                >
                  Claim warranty
                </button>
                <button
                  type="button"
                  className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`}
                  onClick={() => setFollow((q) => (q.length ? [{ ...q[0], kind: "fit" }, ...q.slice(1)] : q))}
                >
                  It was a new buy
                </button>
              </>
            ) : (
              <>
                <button type="button" className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_PRIMARY}`} onClick={() => void answerFit("fit")}>
                  Yes
                </button>
                <button type="button" className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`} onClick={() => void answerFit("no_fit")}>
                  No
                </button>
                <button type="button" className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`} onClick={() => void answerFit("modified")}>
                  Had to modify
                </button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  const odoNum = Number(form.odo);
  const fullFormButton = onOpenFullForm ? (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        onClose();
        onOpenFullForm(item);
      }}
      className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`}
      data-testid="found-done-full"
    >
      {FOUND_JOB_COPY.openFullForm}
    </button>
  ) : (
    <span />
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent hideCloseButton className="sm:max-w-[640px] max-h-[90vh] overflow-y-auto rounded-xl p-6 gap-5 rmt rounded-[28px] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0" data-testid="found-done-dialog">
        <Header
          icon="task_alt"
          title={FOUND_JOB_COPY.doneTitle(item.jobName)}
          helper={FOUND_JOB_COPY.doneHelper}
          sub={subLine(item, carName)}
          onClose={onClose}
          busy={busy}
        />

        {load.kind === "loading" ? (
          <div className="space-y-3 animate-pulse" data-testid="found-done-loading" aria-label={FOUND_JOB_COPY.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 rounded-[14px] bg-[#eef2ff] dark:bg-[#23242e]" />
            ))}
          </div>
        ) : load.kind === "error" ? (
          <div className="rounded-xl bg-[#fff1f2] dark:bg-[#450a0a] p-4 flex flex-col gap-3" data-testid="found-done-error">
            <p className="text-[14px] font-semibold text-[#e11d48] dark:text-[#f87171]">
              {load.gone ? FOUND_JOB_COPY.jobGone : FOUND_JOB_COPY.loadFailed}
            </p>
            <div className="flex flex-wrap gap-2">
              {!load.gone ? (
                <button type="button" onClick={() => fetchJob()} className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`}>
                  {FOUND_JOB_COPY.tryAgain}
                </button>
              ) : null}
              {fullFormButton}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className={LABEL}>{FOUND_JOB_COPY.dateDone}</span>
                <input
                  type="date"
                  data-testid="found-done-date"
                  value={form.date}
                  max={todayIso()}
                  onChange={(e) => set({ date: e.target.value })}
                  className={INPUT}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={LABEL}>{FOUND_JOB_COPY.odometer}</span>
                <span className="relative flex items-center">
                <input
                  id="found-done-odo-input"
                  inputMode="numeric"
                  data-testid="found-done-odo"
                  value={form.odo}
                  placeholder={lastOdometer ? String(lastOdometer) : "e.g. 85000"}
                  onChange={(e) => set({ odo: e.target.value.replace(/[^\d.]/g, "") })}
                  className={`${INPUT} tabular-nums ${(tried && !(odoNum > 0)) || showOdoCheck ? "border-[#d97706] dark:border-[#fbbf24]" : ""}`}
                />
                {odoChecking ? (
                  <Sym name="progress_activity" size={18} className="absolute right-3 animate-spin text-[#475569] dark:text-[#c9c5cd]" />
                ) : null}
                </span>
                {showOdoCheck && odoCheck?.expected != null ? (
                  <span className={MUTED} data-testid="found-done-odo-expected">{FOUND_JOB_COPY.expected(odoCheck.expected)}</span>
                ) : lastOdometer ? (
                  <span className={MUTED}>{FOUND_JOB_COPY.lastReading(lastOdometer)}</span>
                ) : null}
              </label>
            </div>
            {showOdoCheck && odoCheck ? (
              <div data-testid="found-done-odo-check">
                <OdometerCheckPanel
                  checkResult={odoCheck}
                  date={form.date}
                  odometer={odoNum}
                  onOdometerChange={(odo) => set({ odo: String(odo) })}
                  onAcknowledge={() => setOdoKept(true)}
                  inputId="found-done-odo-input"
                />
              </div>
            ) : null}
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>{FOUND_JOB_COPY.garage}</span>
              <input data-testid="found-done-garage" value={form.garage} onChange={(e) => set({ garage: e.target.value })} className={INPUT} />
            </label>

            <MoneyBoxes
              item={item}
              money={form.money}
              setMoney={(money) => set({ money })}
              priceLabel={FOUND_JOB_COPY.pricePaid}
              quoteHint={quote != null ? FOUND_JOB_COPY.quoteWas(quote) : null}
            />

            {!isServiceItem(item) ? (
              <div className="flex flex-col gap-2" data-testid="found-done-part">
                <span className={LABEL}>{FOUND_JOB_COPY.partFitted}</span>
                <PartsThatFitPanel
                  vehicleId={item.vehicleId}
                  jobId={item.jobId}
                  jobName={(item.jobName || "part").toLowerCase()}
                  places={(item.positions ?? []).filter(Boolean)}
                  placeLabels={placesText(item) ? [placesText(item) as string] : []}
                  needsPlace={false}
                  partId={form.partId}
                  chosenInfo={form.partId ? { name: item.partName ?? item.jobName, brand: form.brand, number: form.partNumber } : null}
                  onPick={pickPart}
                />
                <div className="flex flex-wrap gap-3">
                  <label className="flex flex-col gap-1.5 flex-1 min-w-[140px]">
                    <span className={MUTED}>{FOUND_JOB_COPY.brand}</span>
                    <input
                      data-testid="found-done-brand"
                      value={form.brand}
                      onChange={(e) => set({ brand: e.target.value, partId: null, partConfirmedFit: false })}
                      className={INPUT}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 flex-1 min-w-[140px]">
                    <span className={MUTED}>{FOUND_JOB_COPY.partNumber}</span>
                    <input
                      data-testid="found-done-part-number"
                      value={form.partNumber}
                      onChange={(e) => set({ partNumber: e.target.value, partId: null, partConfirmedFit: false })}
                      className={`${INPUT}`}
                    />
                  </label>
                </div>
              </div>
            ) : null}

            {showItems && load.kind === "ok" ? (
              <ItemsUsedSection
                jobItems={load.jobItems}
                status={load.itemsStatus}
                onRetry={() => fetchJob()}
                items={form.items}
                onChange={(items) => set({ items })}
                currency="JMD"
                jobCharge={charge}
                gapsEnabled={load.gapsEnabled}
                supplies={load.supplies}
                onPickPart={() => {
                  // Picking a part for an item lives in the full form.
                  if (onOpenFullForm) {
                    onClose();
                    onOpenFullForm(item);
                  }
                }}
              />
            ) : null}

            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>{FOUND_JOB_COPY.note}</span>
              <textarea
                data-testid="found-done-note"
                value={form.note}
                onChange={(e) => set({ note: e.target.value })}
                rows={2}
                className={`${INPUT} h-auto py-2`}
              />
            </label>

            {/* Items used already shows "Job + items = total"; this row is only for jobs without it. */}
            {!showItems ? (
              <div className="flex items-center justify-between rounded-[14px] bg-[#f5f6fe] dark:bg-[#1c1d26] px-4 py-3">
                <span className={LABEL}>{FOUND_JOB_COPY.total}</span>
                <span className="text-[16px] font-semibold tabular-nums text-[#0b1026] dark:text-[#e4e1ec]" data-testid="found-done-total">
                  {jmd(grand)}
                </span>
              </div>
            ) : null}

            <section
              className={`rounded-xl p-4 flex flex-col gap-2 ${missing.length ? "bg-[#fffbeb] dark:bg-[#451a03]" : "bg-[#ecfdf5] dark:bg-[#064e3b]"}`}
              data-testid="found-done-missing"
            >
              <p className="text-[14px] font-semibold text-[#0b1026] dark:text-[#e4e1ec]">{FOUND_JOB_COPY.beforeSave}</p>
              {missing.length ? (
                <ul className="flex flex-col gap-1.5">
                  {missing.map((m) => (
                    <li key={m.key} className="flex items-start gap-2 text-[13px]" data-testid="found-done-missing-row" data-blocks={m.blocks ? "yes" : "no"}>
                      <Sym
                        name={m.blocks ? "error" : "info"}
                        size={16}
                        className={`mt-0.5 ${m.blocks ? "text-[#e11d48] dark:text-[#f87171]" : "text-[#b45309] dark:text-[#fbbf24]"}`}
                      />
                      <span className="text-[#0b1026] dark:text-[#e4e1ec]">{m.text}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-center gap-2 text-[13px] text-[#047857] dark:text-[#34d399]">
                  <Sym name="check_circle" size={16} />
                  {FOUND_JOB_COPY.allGood}
                </p>
              )}
            </section>
          </>
        )}

        {load.kind === "ok" ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {fullFormButton}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} disabled={busy} className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold ${BTN_SECONDARY}`}>
                {FOUND_JOB_COPY.cancel}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy || blocked}
                data-testid="found-done-save"
                className={`h-12 px-5 rounded-[14px] text-[15px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 ${BTN_DONE}`}
              >
                <Sym name="check_circle" size={18} />
                {busy ? FOUND_JOB_COPY.saving : FOUND_JOB_COPY.saveDone}
              </button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
