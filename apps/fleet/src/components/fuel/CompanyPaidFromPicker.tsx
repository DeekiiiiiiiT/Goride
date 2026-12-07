import type { CompanyPaidFrom } from '../../utils/fuelPaymentSource';
import { cn } from '../ui/utils';

type CompanyPaidFromPickerProps = {
  value: CompanyPaidFrom;
  onChange: (value: CompanyPaidFrom) => void;
  className?: string;
};

const OPTIONS: Array<{ value: CompanyPaidFrom; label: string; hint: string }> = [
  { value: 'petty_cash', label: 'Petty cash', hint: 'From the office cash box' },
  { value: 'owner', label: "Owner's own money", hint: 'Company owes the owner back' },
];

/**
 * Shown under Paid By when "Company paid" is picked: where the company money came from.
 * The driver is never paid back for a Company paid fill.
 */
export function CompanyPaidFromPicker({ value, onChange, className }: CompanyPaidFromPickerProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <div role="radiogroup" aria-label="Where the money came from" className="grid grid-cols-2 gap-2">
        {OPTIONS.map((opt) => {
          const selected = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(opt.value)}
              className={cn(
                'min-h-11 rounded-lg border px-3 py-2 text-left transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2',
                selected
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-900 hover:border-slate-400',
              )}
            >
              <span className="block text-sm font-medium leading-tight">{opt.label}</span>
              <span className={cn('block text-[11px] leading-tight', selected ? 'text-slate-200' : 'text-slate-500')}>
                {opt.hint}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] leading-tight text-slate-500">
        The driver is not paid back for this fill. They only pay their share of the fuel.
      </p>
    </div>
  );
}

export default CompanyPaidFromPicker;
