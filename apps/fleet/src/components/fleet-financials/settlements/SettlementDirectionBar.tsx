import { Plus } from 'lucide-react';
import { cn } from '../../ui/utils';
import { useChosenTabInView } from '../../business-finance/PhoneRow';
import { btn, DeskModeSwitch, DirectionSwitch, Hint, type DeskMode, type StatusTab } from './settlementsLook';

export type SettlementDeskMode = DeskMode;

export type SettlementDirectionBarProps = {
  deskMode: SettlementDeskMode;
  onDeskModeChange: (mode: SettlementDeskMode) => void;
  /** Opens the Log cash driver picker. */
  onLogCash?: () => void;
  /** Kept for old callers; the phone uses SettlementCollectPaySegment instead. */
  compact?: boolean;
  className?: string;
};

const HINT: Record<SettlementDeskMode, string> = {
  collect: 'Collect = money drivers owe you.',
  pay: 'Pay = money you owe drivers.',
  reconciled: 'Closed weeks: what the fleet kept and what the driver kept.',
};

/** Desktop: Collect / Pay / Reconciled switch with Log cash at the right, and one hint line. */
export function SettlementDirectionBar({ deskMode, onDeskModeChange, onLogCash, className }: SettlementDirectionBarProps) {
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DeskModeSwitch value={deskMode} onChange={onDeskModeChange} />
        {onLogCash ? (
          <button type="button" className={btn.secondary} onClick={onLogCash} data-testid="log-cash-open">
            <Plus className="h-4 w-4" aria-hidden />
            Log cash
          </button>
        ) : null}
      </div>
      <Hint>{HINT[deskMode]}</Hint>
    </div>
  );
}

/** Phone: Outstanding, Awaiting clear, Cash logged (or Paid out), and Approvals when a payment waits for one. */
export function SettlementPhoneTabs({
  value,
  onChange,
  direction,
  approvals,
}: {
  value: StatusTab | 'approvals';
  onChange: (t: StatusTab | 'approvals') => void;
  direction: 'collect' | 'pay';
  approvals: number;
}) {
  const row = useChosenTabInView(value);
  const items: { id: StatusTab | 'approvals'; label: string }[] = [
    ...(approvals > 0 ? [{ id: 'approvals' as const, label: `Approvals · ${approvals}` }] : []),
    { id: 'outstanding', label: 'Outstanding' },
    { id: 'awaiting', label: 'Awaiting clear' },
    { id: 'done', label: direction === 'pay' ? 'Paid out' : 'Cash logged' },
  ];
  return (
    <div ref={row} className="overflow-x-auto rounded-[18px] bg-[#eceefb] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div role="tablist" aria-label="Status" className="flex w-max min-w-full p-1">
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === value}
            data-testid={`status-${t.id}`}
            onClick={() => onChange(t.id)}
            className={cn(
              'min-h-12 flex-auto whitespace-nowrap rounded-[14px] px-3 text-[14px] font-semibold',
              t.id === value ? 'bg-white text-[#4338ca] shadow-[0_6px_16px_-10px_rgba(79,70,229,0.6)]' : 'text-[#475569]',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Phone: the big Collect / Pay switch. */
export function SettlementCollectPaySegment({
  direction,
  onChange,
  className,
}: {
  direction: 'collect' | 'pay';
  onChange: (d: 'collect' | 'pay') => void;
  className?: string;
}) {
  return <DirectionSwitch value={direction} onChange={onChange} className={className} />;
}
