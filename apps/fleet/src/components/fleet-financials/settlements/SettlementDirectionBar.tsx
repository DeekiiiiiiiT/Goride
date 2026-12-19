import { Plus } from 'lucide-react';
import { cn } from '../../ui/utils';
import { btn, DeskModeSwitch, DirectionSwitch, Hint, type DeskMode } from './settlementsLook';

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
