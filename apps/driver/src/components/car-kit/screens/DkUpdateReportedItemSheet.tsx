// Section 06 (Stitch P2 update_your_report_service_light_sheet): update a kit report, Cockpit sheet.
import { Camera, CircleCheck, Clock, Eye, MessageSquare, Phone, ShieldAlert, WifiOff } from 'lucide-react';
import type { DriverReportRow } from '../../../services/driverInventoryApi';
import { fleetPhoneTel, humanizeIssue } from '../carKitDisplay';
import { useDriverReportUpdate, type ReportUpdateKind } from '../useDriverReportUpdate';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { Chip } from '../../fleet/expenses/ExpenseListParts';
import { CK_INPUT } from '../../fleet/expenses/ExpenseStepParts';
import { ChoiceRows, KIT_TEXTAREA } from '../KitSheetParts';

const KIND_OPTIONS: { value: ReportUpdateKind; label: string }[] = [
  { value: 'found_it', label: 'I found it' },
  { value: 'got_replacement', label: 'I got a replacement' },
  { value: 'still_missing', label: 'Still missing' },
];

function reportedDay(createdAt?: string) {
  if (!createdAt) return null;
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');
}

export function DkUpdateReportedItemSheet({
  report,
  fleetSupportPhone,
  offline,
  onClose,
  onSent,
}: {
  report: DriverReportRow;
  fleetSupportPhone?: string | null;
  offline?: boolean;
  onClose?: () => void;
  onSent?: () => void;
}) {
  const flow = useDriverReportUpdate(report, onSent);
  const supportTel = fleetPhoneTel(fleetSupportPhone?.trim() || null);
  const fixed = report.status === 'fixed' || flow.sent;
  const itemLabel = report.itemLabel ?? report.displayName ?? 'Kit item';
  const issueLabel = humanizeIssue(report.issue ?? 'missing');
  const urgentSafety = /warning triangle|safety|emergency/i.test(itemLabel);
  const day = reportedDay(report.createdAt);
  const busy = flow.sending || flow.photoUploading;

  return (
    <CockpitSheet
      open
      onOpenChange={(o) => (!o ? onClose?.() : undefined)}
      title="Update your report"
      dismissible={!busy}
      tall
      footer={
        fixed ? (
          <button type="button" className="ck-btn ck-btn-primary w-full" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            {flow.error ? (
              <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
                {flow.error}
              </p>
            ) : null}
            <button type="button" className="ck-btn ck-btn-secondary w-full" disabled={busy} onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              disabled={!flow.canSubmit || busy}
              className="ck-btn ck-btn-primary w-full"
              onClick={() => void flow.submit()}
            >
              {flow.photoUploading ? 'Uploading photo…' : flow.sending ? 'Sending…' : offline ? 'Save on this phone' : 'Send update'}
            </button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <div className="space-y-3">
          <p className="text-[17px] ck-muted">
            {itemLabel} · {issueLabel}
            {day ? ` · ${day}` : ''}
          </p>
          {fixed ? (
            <Chip tone="mint" icon={CircleCheck}>{flow.sent ? 'Update sent' : 'Fixed'}</Chip>
          ) : report.status === 'seen' || report.seenAt ? (
            <Chip tone="gold" icon={Eye}>Seen by fleet</Chip>
          ) : (
            <Chip tone="neutral" icon={Clock}>Reported</Chip>
          )}
        </div>

        {offline ? (
          <div className="flex items-start gap-3 rounded-2xl border border-[var(--ck-gold)] px-4 py-3">
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0 ck-gold" aria-hidden />
            <p className="text-[15px] ck-text">Your update is saved on this phone and sends by itself when you have signal.</p>
          </div>
        ) : null}

        {report.fleetReply ? (
          <div className="flex items-start gap-3 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3">
            <MessageSquare className="mt-0.5 h-5 w-5 shrink-0 ck-accent" aria-hidden />
            <div className="min-w-0">
              <p className="text-[13px] ck-muted">Fleet</p>
              <p className="text-[15px] ck-text">{report.fleetReply}</p>
            </div>
          </div>
        ) : null}

        {!fixed && urgentSafety ? (
          <div className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3">
            <p className="flex items-center gap-2 text-[15px] font-medium text-[var(--ck-danger)]">
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />
              Safety item — don't drive without it
            </p>
            {supportTel ? (
              <a href={supportTel} className="ck-btn ck-btn-danger mt-3 w-full !min-h-12 gap-2">
                <Phone className="h-5 w-5" aria-hidden />
                Call the fleet
              </a>
            ) : null}
          </div>
        ) : null}

        {!fixed ? (
          <>
            <div className="space-y-2">
              <p className="text-[16px] font-medium ck-text">Latest</p>
              <ChoiceRows label="Latest" options={KIND_OPTIONS} value={flow.kind} onChange={flow.setKind} />
            </div>

            {flow.kind === 'got_replacement' ? (
              <div className="space-y-3">
                <input
                  ref={flow.fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => flow.onPhotoSelected(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  onClick={() => (flow.photoFile ? flow.clearPhoto() : flow.pickPhoto())}
                  className="flex min-h-[64px] w-full items-center gap-4 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-3 text-left"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--ck-raised-border)]">
                    {flow.photoPreview ? (
                      <img alt="Replacement item" src={flow.photoPreview} className="h-full w-full object-cover" />
                    ) : (
                      <Camera className="h-5 w-5 ck-muted" aria-hidden />
                    )}
                  </span>
                  <span className="flex-1 text-[16px] ck-text">{flow.photoFile ? 'Photo added' : 'Add a photo of the new one'}</span>
                  {flow.photoFile ? <span className="pr-2 text-[14px] font-medium ck-accent">Retake</span> : null}
                </button>
                <div className="space-y-2">
                  <label htmlFor="replacement-source" className="block text-[16px] font-medium ck-text">
                    Where did you get it? (optional)
                  </label>
                  <input
                    id="replacement-source"
                    className={CK_INPUT}
                    placeholder="Shop name"
                    value={flow.source}
                    onChange={(e) => flow.setSource(e.target.value)}
                  />
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <label htmlFor="driver-notes" className="block text-[16px] font-medium ck-text">
                Note (optional)
              </label>
              <textarea
                id="driver-notes"
                rows={2}
                className={KIT_TEXTAREA}
                placeholder="Add a note"
                value={flow.note}
                onChange={(e) => flow.setNote(e.target.value)}
              />
            </div>
          </>
        ) : null}
      </div>
    </CockpitSheet>
  );
}
