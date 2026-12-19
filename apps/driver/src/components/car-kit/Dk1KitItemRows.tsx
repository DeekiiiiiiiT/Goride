// Section 06 (Stitch P2 my_car_kit_glovebox_panel): kit rows in the Cockpit look.
import type { LucideIcon } from 'lucide-react';
import {
  BriefcaseMedical,
  Cable,
  CircleAlert,
  CircleCheck,
  CircleDot,
  FireExtinguisher,
  Flashlight,
  Key,
  Link2,
  Package,
  Shirt,
  ShoppingBag,
  Smartphone,
  TriangleAlert,
  Umbrella,
  Wrench,
} from 'lucide-react';
import type { DriverCarKitItem } from '../../services/driverInventoryApi';
import { formatReportedDate } from './carKitDisplay';

const ICONS: [RegExp, LucideIcon][] = [
  [/vest|jacket|reflect/i, Shirt],
  [/triangle|warning/i, TriangleAlert],
  [/first.?aid|medical/i, BriefcaseMedical],
  [/charg|cable/i, Cable],
  [/phone|mount|holder/i, Smartphone],
  [/extinguish|fire/i, FireExtinguisher],
  [/jack|brace|spanner|wrench|tool/i, Wrench],
  [/tyre|tire|wheel/i, CircleDot],
  [/umbrella/i, Umbrella],
  [/bag/i, ShoppingBag],
  [/torch|flashlight/i, Flashlight],
  [/key/i, Key],
];

/** A plain line icon from the item's name (no pictures of people or brands). */
export function kitItemIcon(name: string): LucideIcon {
  return ICONS.find(([re]) => re.test(name))?.[1] ?? Package;
}

export function KitRowStatus({ tone, label }: { tone: 'in' | 'out' | 'linked'; label: string }) {
  const Icon = tone === 'in' ? CircleCheck : tone === 'out' ? CircleAlert : Link2;
  const color = tone === 'in' ? 'ck-accent' : tone === 'out' ? 'text-[var(--ck-danger)]' : 'ck-muted';
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-[13px] font-medium ${color}`}>
      {label}
      <Icon className="h-[18px] w-[18px]" aria-hidden />
    </span>
  );
}

export function Dk1KitItemRows({
  items,
  onReport,
  onUpdateStatus,
}: {
  items: DriverCarKitItem[];
  onReport?: (name: string) => void;
  onUpdateStatus?: (item: DriverCarKitItem) => void;
}) {
  return (
    <ul className="divide-y divide-[var(--ck-raised-border)]">
      {items.map((item) => {
        const reportedDate = formatReportedDate(item.reportedAt);
        const isOut = item.status === 'missing' || item.status === 'reported';
        const isLinked = item.status === 'linked';
        const Icon = kitItemIcon(item.name);
        const icon = <Icon className={`h-5 w-5 shrink-0 ${isOut ? 'text-[var(--ck-danger)]' : 'ck-muted'}`} aria-hidden />;
        if (isOut) {
          const hint = item.statusHint || (reportedDate ? `Reported ${reportedDate}` : 'Fleet notified');
          return (
            <li key={item.id ?? item.name} className="py-3">
              <div className="flex min-h-12 items-center gap-3">
                {icon}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] ck-text">{item.name}</p>
                  <p className="truncate text-[13px] ck-muted">{hint}</p>
                </div>
                <KitRowStatus tone="out" label="Not in this car" />
              </div>
              <button
                type="button"
                className="ck-btn ck-btn-secondary mt-2 w-full !min-h-12"
                data-car-kit-self
                onClick={() => onUpdateStatus?.(item)}
              >
                Update status
              </button>
            </li>
          );
        }
        if (isLinked) {
          return (
            <li key={item.id ?? item.name} className="flex min-h-[52px] items-center gap-3">
              {icon}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] ck-text">{item.name}</p>
                <p className="text-[13px] ck-muted">Managed by fleet</p>
              </div>
              <KitRowStatus tone="linked" label="Linked" />
            </li>
          );
        }
        return (
          <li key={item.id ?? item.name}>
            <button
              type="button"
              data-car-kit-self
              aria-label={`${item.name}, in the car. Report a problem`}
              onClick={() => onReport?.(item.name)}
              className="flex min-h-[52px] w-full items-center gap-3 text-left"
            >
              {icon}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] ck-text">{item.name}</span>
                {item.locationHint ? <span className="block truncate text-[13px] ck-muted">{item.locationHint}</span> : null}
              </span>
              <KitRowStatus tone="in" label="In the car" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
