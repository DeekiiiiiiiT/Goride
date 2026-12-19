// Section 06 (Stitch P2 my_car_kit_glovebox_panel): My car kit in the Cockpit look.
import { CircleCheck, CirclePlus, ClipboardCheck, ChevronRight } from 'lucide-react';
import type { DriverCarKitItem, DriverCarKitPayload } from '../../../services/driverInventoryApi';
import { carKitItemCounts } from '../carKitDisplay';
import { Dk1KitItemRows, KitRowStatus, kitItemIcon } from '../Dk1KitItemRows';
import { InfoTip } from '../../cockpit/InfoTip';
import { Chip } from '../../fleet/expenses/ExpenseListParts';

const RING = 2 * Math.PI * 30;

function KitRing({ present, total }: { present: number; total: number }) {
  const share = total > 0 ? present / total : 0;
  return (
    <div className="relative h-24 w-24 shrink-0" role="img" aria-label={total > 0 ? `${present} of ${total} kit items in the car` : 'Kit not loaded'}>
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 72 72" aria-hidden>
        <circle cx="36" cy="36" r="30" fill="transparent" stroke="var(--ck-track)" strokeWidth="6" />
        <circle
          className="ck-arc-fill"
          cx="36"
          cy="36"
          r="30"
          fill="transparent"
          stroke="var(--ck-mint)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={RING}
          strokeDashoffset={RING * (1 - share)}
        />
      </svg>
      <span className="ck-num absolute inset-0 flex items-center justify-center text-[26px] font-semibold ck-text">
        {present}/{total || '—'}
      </span>
    </div>
  );
}

export function Dk1MyCarKit({
  kit,
  onReportItem,
  onUpdateStatus,
  onOpenFixedReports,
  onCheckKit,
}: {
  kit?: DriverCarKitPayload | null;
  onReportItem?: (itemName: string | null) => void;
  onUpdateStatus?: (item: DriverCarKitItem) => void;
  onOpenFixedReports?: () => void;
  /** "Check my kit" (P1.2: saves on the phone). */
  onCheckKit?: () => void;
}) {
  const fixedUnseen = kit?.fixedUnseenCount ?? 0;
  const { present, total, missing, reported } = carKitItemCounts(kit);
  const outItems = (kit?.items ?? []).filter((i) => i.status === 'missing' || i.status === 'reported');
  const out = missing + reported;
  const title =
    total <= 0
      ? 'Kit loading'
      : out === 0
        ? 'Ready for the road'
        : out === 1
          ? `${outItems[0]?.name ?? 'One item'} missing`
          : `${out} items missing`;
  const checked = kit?.lastCheckInAt ? new Date(kit.lastCheckInAt) : null;
  const checkedLabel =
    checked && !Number.isNaN(checked.getTime())
      ? `Checked ${checked.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '')}`
      : 'Not checked yet';

  return (
    <div className="driver-car-kit-stitch space-y-4 px-4 pb-4 pt-3">
      <section className="ck-glass flex items-center gap-4 rounded-3xl p-5" aria-label="Kit summary">
        <KitRing present={present} total={total} />
        <div className="min-w-0 space-y-2">
          <h2 className="ck-head text-[22px] font-bold leading-tight ck-text">{title}</h2>
          <div className="flex flex-wrap gap-2">
            <Chip tone="neutral">{checkedLabel}</Chip>
          </div>
        </div>
      </section>

      {fixedUnseen > 0 && onOpenFixedReports ? (
        <button
          type="button"
          data-car-kit-self
          onClick={onOpenFixedReports}
          className="flex min-h-[56px] w-full items-center gap-3 rounded-3xl border border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] px-5 text-left ck-accent"
        >
          <CircleCheck className="h-5 w-5 shrink-0" aria-hidden />
          <span className="flex-1 text-[15px] font-semibold">
            {fixedUnseen} report{fixedUnseen === 1 ? '' : 's'} fixed by the fleet
          </span>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      ) : null}

      <section className="ck-glass rounded-3xl px-5 py-4" aria-label="Required kit">
        <div className="mb-1 flex items-center gap-1">
          <h2 className="text-[18px] font-semibold ck-text">
            Required{total > 0 ? ` · ${present} of ${total}` : ''}
          </h2>
          <InfoTip label="About the required kit" text="What your fleet keeps in this car. Tap an item to report a problem with it." />
        </div>
        {kit?.items?.length ? (
          <Dk1KitItemRows items={kit.items} onReport={onReportItem} onUpdateStatus={onUpdateStatus} />
        ) : (
          <p className="py-4 text-[15px] ck-muted">No kit items for this car yet.</p>
        )}
      </section>

      <section className="ck-glass rounded-3xl px-5 py-4" aria-label="Also in this car">
        {kit?.extras?.length ? (
          <>
            <h2 className="mb-1 text-[18px] font-semibold ck-text">Also in this car</h2>
            <ul className="divide-y divide-[var(--ck-raised-border)] border-b border-[var(--ck-raised-border)]">
              {kit.extras.map((extra) => {
                const Icon = kitItemIcon(extra.name);
                return (
                  <li key={extra.id ?? extra.name} className="flex min-h-[52px] items-center gap-3">
                    <Icon className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px] ck-text">{extra.name}</p>
                      {extra.description ? <p className="truncate text-[13px] ck-muted">{extra.description}</p> : null}
                    </div>
                    {extra.badge ? <Chip tone="neutral">{extra.badge}</Chip> : <KitRowStatus tone="in" label="In the car" />}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        <button type="button" className="flex min-h-[52px] w-full items-center gap-3 text-left" onClick={() => onReportItem?.(null)} data-car-kit-self>
          <CirclePlus className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
          <span className="text-[16px] ck-text">Report something else</span>
        </button>
        {onCheckKit && kit?.state !== 'no_kit' ? (
          <button type="button" className="ck-btn ck-btn-primary mt-3 w-full gap-2" onClick={onCheckKit} data-car-kit-self>
            <ClipboardCheck className="h-5 w-5" aria-hidden />
            Check my kit
          </button>
        ) : null}
      </section>
    </div>
  );
}
