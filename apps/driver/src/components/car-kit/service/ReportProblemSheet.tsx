/**
 * Maintenance step 13 (MER-16): Report a problem → Sent, ported from docs/stitch/maintenance-rebuild-driver
 * screens 4–5 (Round 2: no "Ref #", depot queue, response-time promise, and never "Vehicle cleared for light
 * transit"). The report becomes a driver request; the fleet sees it on Requests and Work orders.
 */
import { useEffect, useState } from "react";
import { Check, CircleCheck, Smartphone } from "lucide-react";
import { useOffline } from "../../providers/OfflineProvider";
import { CockpitSheet } from "../../cockpit/CockpitSheet";
import { Chip } from "../../fleet/expenses/ExpenseListParts";
import { VehicleChip } from "../../fleet/expenses/ExpenseStepParts";
import { KIT_TEXTAREA, PhotoRow } from "../KitSheetParts";
import { REPORT_CATEGORIES, REPORT_URGENCY, reportPayload, reportProblem, reportSummary, type ReportDraft } from "./carServiceModel";

export function ReportProblemSheet({
  plate,
  vehicleId,
  odometer,
  onClose,
  onSent,
}: {
  plate: string;
  vehicleId?: string | null;
  odometer?: number | null;
  onClose: () => void;
  onSent?: () => void;
}) {
  const [draft, setDraft] = useState<ReportDraft>({ category: "", urgency: "Soon", text: "", photoUrl: null });
  const uploading = false;
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  // P1.4: the photo stays on the phone until the report goes (no upload at pick time).
  const [photo, setPhoto] = useState<File | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);
  const { addToQueue, isOnline } = useOffline();
  const problem = reportProblem(draft);

  useEffect(() => {
    if (!photo) {
      setDraft((d) => ({ ...d, photoUrl: null }));
      return;
    }
    const url = URL.createObjectURL(photo);
    setDraft((d) => ({ ...d, photoUrl: url }));
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const addPhoto = async (file: File) => {
    setError("");
    setPhoto(file);
  };

  const send = async () => {
    if (problem || sending) return;
    setSending(true);
    setError("");
    try {
      // One item, one id made now: it is the report's id on the server, so a re-send is the same report.
      const id = crypto.randomUUID();
      const p = reportPayload(draft, vehicleId, odometer);
      const photoBlobKey = photo ? `report:${id}:photo` : undefined;
      await addToQueue(
        {
          type: "SUBMIT_SERVICE_REPORT",
          payload: {
            vehicleId: vehicleId ?? null,
            vehiclePlate: plate || undefined,
            category: p.category,
            urgency: draft.urgency,
            priority: p.priority,
            description: p.description,
            odometer: odometer ?? null,
            capturedAt: new Date().toISOString(),
            photoBlobKey,
          },
        },
        { id, blobs: photo && photoBlobKey ? [{ key: photoBlobKey, blob: photo }] : undefined },
      );
      setSavedOffline(!isOnline);
      setSent(true);
      onSent?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the report on this phone. Try again.");
    } finally {
      setSending(false);
    }
  };

  const chip = (on: boolean) =>
    `inline-flex min-h-12 items-center gap-2 rounded-full border px-5 text-[16px] ${
      on ? "border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] font-medium ck-accent" : "border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text"
    }`;

  return (
    <CockpitSheet
      open
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title={sent ? (savedOffline ? "Saved on this phone" : "Sent") : "Report a car problem"}
      dismissible={!sending}
      tall
      footer={
        sent ? (
          <button type="button" onClick={onClose} className="ck-btn ck-btn-primary w-full">
            Back to My car kit
          </button>
        ) : (
          <>
            {error ? (
              <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
                {error}
              </p>
            ) : null}
            <button type="button" onClick={onClose} disabled={sending} className="ck-btn ck-btn-secondary w-full">
              Close
            </button>
            <button
              type="button"
              disabled={!!problem || sending || uploading}
              onClick={() => void send()}
              className="ck-btn ck-btn-primary w-full"
              data-testid="report-send"
            >
              {sending ? "Saving…" : isOnline ? "Send to fleet" : "Save on this phone"}
            </button>
            {problem && draft.category === "" ? <p className="text-center text-[14px] ck-muted">{problem}</p> : null}
          </>
        )
      }
    >
      <div data-testid="report-sheet">
        {sent ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center" data-testid="report-sent">
            <span
              className={`flex h-24 w-24 items-center justify-center rounded-full border-2 ${
                savedOffline ? "border-[var(--ck-gold)] ck-gold" : "border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent"
              }`}
            >
              {savedOffline ? <Smartphone className="h-11 w-11" aria-hidden /> : <CircleCheck className="h-12 w-12" aria-hidden />}
            </span>
            <p className="text-[22px] font-semibold ck-text">{savedOffline ? "Saved on this phone" : "Sending to the fleet"}</p>
            <p className="text-[16px] ck-muted">{reportSummary(draft)}</p>
            {savedOffline ? (
              <Chip tone="gold" icon={Smartphone}>Sends when you have signal</Chip>
            ) : (
              <Chip tone="mint" icon={CircleCheck}>The fleet will reply here</Chip>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {plate ? <VehicleChip plate={plate} /> : null}
            <div>
              <p className="mb-2 text-[16px] font-medium ck-text">What's wrong?</p>
              <div className="flex flex-wrap gap-2">
                {REPORT_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={draft.category === c}
                    onClick={() => setDraft((d) => ({ ...d, category: c }))}
                    className={chip(draft.category === c)}
                  >
                    {draft.category === c ? <Check className="h-4 w-4" aria-hidden /> : null}
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-[16px] font-medium ck-text">How soon?</p>
              <div className="flex flex-wrap gap-2">
                {REPORT_URGENCY.map((u) => (
                  <button
                    key={u.label}
                    type="button"
                    aria-pressed={draft.urgency === u.label}
                    onClick={() => setDraft((d) => ({ ...d, urgency: u.label }))}
                    className={chip(draft.urgency === u.label)}
                  >
                    {draft.urgency === u.label ? <Check className="h-4 w-4" aria-hidden /> : null}
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="car-problem-note" className="block text-[16px] font-medium ck-text">
                Note (optional)
              </label>
              <textarea
                id="car-problem-note"
                rows={3}
                className={KIT_TEXTAREA}
                placeholder="Add a note"
                value={draft.text}
                onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
              />
            </div>
            <PhotoRow photo={photo} onPick={(f) => void addPhoto(f)} />
          </div>
        )}
      </div>
    </CockpitSheet>
  );
}
