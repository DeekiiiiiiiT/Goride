/** Fuel columns side panel (Stitch fuel_columns_panel). Saved on this computer. */
import React from 'react';
import { LedgerPanel, btn } from '../ledgerPhone';
import { cx, r } from '../../reports/reportsUi';
import { DEFAULT_FUEL_COLUMNS, FUEL_COLUMN_GROUPS, FUEL_COLUMNS } from './fuelTabModel';

function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className="w-full flex items-center justify-between gap-4 min-h-[48px] py-1.5 border-b border-[#c7c4d8]/50 last:border-b-0 dark:border-[#2a2a35]"
    >
      <span className={r.body}>{label}</span>
      <span
        className={cx(
          'relative inline-flex w-11 h-6 shrink-0 rounded-full transition-colors',
          on ? 'bg-[#4f46e5] dark:bg-[#818cf8]' : 'bg-[#c7c4d8] dark:bg-[#2a2a35]',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 w-5 h-5 rounded-full bg-[#ffffff] shadow transition-all',
            on ? 'left-[22px]' : 'left-0.5',
          )}
        />
      </span>
    </button>
  );
}

export function FuelColumnsPanel({
  value,
  onChange,
  onClose,
}: {
  value: string[];
  onChange: (keys: string[]) => void;
  onClose: () => void;
}) {
  const on = new Set(value);
  function toggle(key: string) {
    const next = on.has(key) ? value.filter((k) => k !== key) : [...value, key];
    if (next.length === 0) return; // always keep one column
    onChange(next);
  }
  return (
    <LedgerPanel short
      title="Columns"
      subtitle="Pick what the fill-ups table shows. Saved on this computer."
      onClose={onClose}
      testId="fuel-columns"
      footer={
        <div className="flex gap-3 lg:justify-between">
          <button type="button" className={cx(btn.secondary, 'max-lg:flex-1 lg:!h-11')} onClick={() => onChange([...DEFAULT_FUEL_COLUMNS])}>
            Reset to default
          </button>
          <button type="button" className={cx(btn.primary, 'max-lg:flex-1 lg:!h-11')} onClick={onClose}>
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {FUEL_COLUMN_GROUPS.map((g) => (
          <div key={g}>
            <h3 className={cx(r.label, 'mb-1')}>{g}</h3>
            {FUEL_COLUMNS.filter((c) => c.group === g).map((c) => (
              <Switch key={c.key} on={on.has(c.key)} label={c.label} onClick={() => toggle(c.key)} />
            ))}
          </div>
        ))}
      </div>
    </LedgerPanel>
  );
}
