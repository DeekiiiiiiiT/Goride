// Section 06 (Stitch P2 my_car_kit_glovebox_panel): My car kit in the Cockpit look.
import { ChevronRight, CirclePlus } from 'lucide-react';
import type { DriverCarKitItem, DriverCarKitPayload } from '../../../services/driverInventoryApi';
import { carKitItemCounts } from '../carKitDisplay';
import { Dk1KitItemRows, KitRowStatus, kitItemIcon } from '../Dk1KitItemRows';
import { InfoTip } from '../../cockpit/InfoTip';
import { Chip } from '../../fleet/expenses/ExpenseListParts';

export function Dk1MyCarKit({
  kit,
  onReportItem,
  onUpdateStatus,
}: {
  kit?: DriverCarKitPayload | null;
  onReportItem?: (itemName: string | null) => void;
  onUpdateStatus?: (item: DriverCarKitItem) => void;
}) {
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
    <div className="driver-car-kit-stitch space-y-3">
      <section className="ck-glass rounded-2xl px-4 py-3" aria-label="Kit summary">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="ck-head text-[18px] font-bold leading-tight ck-text">{title}</h2>
            <p className="text-[13px] ck-muted">{checkedLabel}</p>
          </div>
          <span
            className="ck-num shrink-0 text-[26px] font-extrabold ck-text"
            role="img"
            aria-label={total > 0 ? `${present} of ${total} kit items in the car` : 'Kit not loaded'}
          >
            {present}/{total || '—'}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--ck-track)]" aria-hidden>
          <span className="block h-full rounded-full bg-[var(--ck-mint)]" style={{ width: `${total > 0 ? (present / total) * 100 : 0}%` }} />
        </div>
      </section>

      <section className="ck-glass rounded-2xl px-4 py-2" aria-label="Required kit">
        <div className="flex items-center gap-1">
          <h2 className="text-[16px] font-semibold ck-text">Required</h2>
          <InfoTip label="About the required kit" text="What your fleet keeps in this car. Tap an item to report a problem with it." />
        </div>
        {kit?.items?.length ? (
          <Dk1KitItemRows items={kit.items} onReport={onReportItem} onUpdateStatus={onUpdateStatus} />
        ) : (
          <p className="py-4 text-[15px] ck-muted">No kit items for this car yet.</p>
        )}
      </section>

      <section className="ck-glass rounded-2xl px-4 py-2" aria-label="Also in this car">
        {kit?.extras?.length ? (
          <>
            <h2 className="flex min-h-12 items-center text-[16px] font-semibold ck-text">Also in this car</h2>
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
          <span className="flex-1 text-[16px] ck-text">Report something else</span>
          <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
        </button>
      </section>
    </div>
  );
}
