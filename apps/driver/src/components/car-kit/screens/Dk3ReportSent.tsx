// Section 06 (Stitch P2 report_sent_service_light_result): the kit report went (or waits on this phone).
import { CircleCheck, Smartphone } from 'lucide-react';
import type { DriverReportRow } from '../../../services/driverInventoryApi';
import { humanizeIssue } from '../carKitDisplay';
import { Screen } from '../../frame/Screen';
import { Chip } from '../../fleet/expenses/ExpenseListParts';

export function Dk3ReportSent({
  report,
  onBack,
  savedOnPhone,
  photoUrl,
}: {
  report?: DriverReportRow | null;
  onBack?: () => void;
  /** Kept for callers; the old hidden offline view that used them is gone. */
  onRetry?: () => void;
  onDismiss?: () => void;
  /** P1.4: the report is on this phone and sends by itself; `photoUrl` = the driver's own photo. */
  savedOnPhone?: boolean;
  photoUrl?: string | null;
}) {
  const itemTitle = report?.displayName ?? report?.itemLabel ?? report?.note ?? 'Kit item';
  const issue = report?.issue ? humanizeIssue(report.issue) : null;
  return (
    <Screen
      title={savedOnPhone ? 'Report saved' : 'Report sent'}
      nav={false}
      onBack={onBack}
      footer={
        <button type="button" onClick={() => onBack?.()} className="ck-btn ck-btn-primary w-full">
          Back to my kit
        </button>
      }
      bodyClassName="driver-car-kit-stitch justify-center"
    >
      <div className="flex flex-col items-center text-center">
        <span
          className={`flex h-24 w-24 items-center justify-center rounded-full border-2 ${
            savedOnPhone ? 'border-[var(--ck-gold)] ck-gold' : 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent'
          }`}
        >
          {savedOnPhone ? <Smartphone className="h-11 w-11" aria-hidden /> : <CircleCheck className="h-12 w-12" aria-hidden />}
        </span>
        <h2 className="ck-head mt-5 text-[28px] font-bold ck-text">{savedOnPhone ? 'Saved on this phone' : 'Sent'}</h2>
        <p className="mt-1 text-[17px] ck-muted">
          {itemTitle} report{issue ? ` · ${issue}` : ''}
        </p>
        <div className="mt-4">
          {savedOnPhone ? (
            <Chip tone="gold" icon={Smartphone}>On this phone · sends with signal</Chip>
          ) : (
            <Chip tone="mint" icon={CircleCheck}>In My reports</Chip>
          )}
        </div>
        {photoUrl ? (
          <img alt="Your photo" src={photoUrl} className="mt-5 h-24 w-24 rounded-2xl border border-[var(--ck-raised-border)] object-cover" />
        ) : null}
      </div>
    </Screen>
  );
}
