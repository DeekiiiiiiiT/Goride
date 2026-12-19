// Section 06 (Stitch P2 report_a_kit_problem_service_light_sheet): report a kit item, Cockpit sheet.
import { useState } from 'react';
import type { DriverCarKitPayload } from '../../../services/driverInventoryApi';
import { carKitVehicleLabel } from '../carKitDisplay';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { InfoTip } from '../../cockpit/InfoTip';
import { VehicleChip } from '../../fleet/expenses/ExpenseStepParts';
import { ChoiceChips, KIT_TEXTAREA, PhotoRow } from '../KitSheetParts';

const ISSUE_OPTIONS = ['Missing', 'Damaged', 'Not working'] as const;
type Issue = (typeof ISSUE_OPTIONS)[number];

export function Dk2ReportSheet({
  kit,
  itemLabel,
  onClose,
  onSend,
  sending,
  sendError,
  offline,
}: {
  kit?: DriverCarKitPayload | null;
  itemLabel?: string | null;
  onClose?: () => void;
  onSend?: (payload: { issueType: string; notes: string; hasPhoto: boolean; photo?: File | null }) => void;
  sending?: boolean;
  sendError?: string | null;
  /** P1.4: no signal → the button says "Save on this phone". */
  offline?: boolean;
}) {
  const vehicleLabel = kit?.vehicleLabel ? carKitVehicleLabel(kit) : '';
  const problemItem = itemLabel?.trim() || '';
  const [reportNotes, setReportNotes] = useState('');
  const [issueType, setIssueType] = useState<Issue>('Missing');
  // P1.4: a real photo (kept on the phone until the report goes), not a tick box.
  const [photo, setPhoto] = useState<File | null>(null);

  return (
    <CockpitSheet
      open
      onOpenChange={(o) => (!o ? onClose?.() : undefined)}
      title="Report a kit problem"
      dismissible={!sending}
      tall
      footer={
        <>
          {sendError ? (
            <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
              {sendError}
            </p>
          ) : null}
          <button type="button" className="ck-btn ck-btn-secondary w-full" disabled={sending} onClick={() => onClose?.()}>
            Close
          </button>
          <button
            type="button"
            id="submitReportBtn"
            data-car-kit-self
            disabled={sending}
            className="ck-btn ck-btn-primary w-full"
            onClick={() => onSend?.({ issueType, notes: reportNotes, hasPhoto: photo != null, photo })}
          >
            {sending ? 'Saving…' : offline ? 'Save on this phone' : 'Send report'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          {problemItem ? <p className="text-[17px] ck-muted">{problemItem}</p> : null}
          <VehicleChip name={vehicleLabel || undefined} />
        </div>
        <ChoiceChips
          label="What's wrong?"
          options={ISSUE_OPTIONS}
          value={issueType}
          onChange={setIssueType}
          tip={<InfoTip label="About kit reports" text="Your fleet manager reviews it. Your kit list only changes once they do." />}
        />
        <div className="space-y-2">
          <label htmlFor="reportNotes" className="block text-[16px] font-medium ck-text">
            What happened? (optional)
          </label>
          <textarea id="reportNotes" rows={3} className={KIT_TEXTAREA} placeholder="Add a note" value={reportNotes} onChange={(e) => setReportNotes(e.target.value)} />
        </div>
        <PhotoRow label="Attach a photo (optional)" photo={photo} onPick={setPhoto} inputTestId="kit-report-photo" />
      </div>
    </CockpitSheet>
  );
}
