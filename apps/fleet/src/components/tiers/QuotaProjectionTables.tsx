import React, { useMemo } from 'react';
import { formatCurrency, generateDailyProjection, generateWeeklyProjection, generateMonthlyProjection } from './quota-utils';
import { MCard, PillTabs, headingFont } from '../money/moneyLook';

interface QuotaProjectionTablesProps {
  weeklyAmount: number;
  workingDaysCount: number;
  activeTab: string;
  onTabChange: (value: string) => void;
}

type Col = { label: string; right?: boolean };

function ProjectionTable({ cols, rows, totalLabel, total, note }: { cols: Col[]; rows: React.ReactNode[][]; totalLabel: string; total: number; note: string }) {
  return (
    <div>
      <div className="max-h-[320px] overflow-auto rounded-2xl border border-[#e2e8f0] dark:border-slate-700">
        <table className="w-full text-[14px]">
          <thead className="sticky top-0 bg-[#f5f6fe] dark:bg-slate-800">
            <tr>
              {cols.map((c) => (
                <th key={c.label} scope="col" className={`px-4 py-3 text-[13px] font-semibold text-[#475569] dark:text-slate-400 ${c.right ? 'text-right' : 'text-left'}`}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-[#eef0f6] dark:border-slate-800">
                {r.map((cell, j) => (
                  <td key={j} className={`px-4 py-3 tabular-nums text-[#0b1026] dark:text-slate-100 ${cols[j]?.right ? 'text-right' : ''} ${j === 0 ? 'font-semibold' : ''}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-[#64748b] dark:text-slate-400">{note}</p>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#eef0f6] pt-3 dark:border-slate-800">
        <span className="text-[15px] text-[#334155] dark:text-slate-300">{totalLabel}</span>
        <span className="text-[17px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
          {formatCurrency(total)}
        </span>
      </div>
    </div>
  );
}

export function QuotaProjectionTables({ weeklyAmount, workingDaysCount, activeTab, onTabChange }: QuotaProjectionTablesProps) {
  const dailyData = useMemo(() => generateDailyProjection(weeklyAmount, workingDaysCount), [weeklyAmount, workingDaysCount]);
  const weeklyData = useMemo(() => generateWeeklyProjection(weeklyAmount), [weeklyAmount]);
  const monthlyData = useMemo(() => generateMonthlyProjection(weeklyAmount, workingDaysCount), [weeklyAmount, workingDaysCount]);

  return (
    <MCard className="!shadow-none">
      <h3 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
        Earnings projection
      </h3>
      <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">See how these quotas translate into earnings over time.</p>
      <div className="mt-4">
        <PillTabs
          label="Projection"
          value={activeTab}
          onChange={onTabChange}
          items={[
            { id: 'daily', label: 'Daily Projection' },
            { id: 'weekly', label: 'Weekly Projection' },
            { id: 'monthly', label: 'Monthly Projection' },
          ]}
        />
      </div>
      <div className="mt-4" role="tabpanel">
        {activeTab === 'daily' ? (
          <ProjectionTable
            cols={[{ label: 'Date' }, { label: 'Day' }, { label: 'Daily target', right: true }, { label: 'Month-to-date', right: true }]}
            rows={dailyData.map((r) => [r.date, r.dayOfWeek, formatCurrency(r.target), formatCurrency(r.cumulative)])}
            note={`${dailyData.length} working day${dailyData.length === 1 ? '' : 's'} this month.`}
            totalLabel="Total for month"
            total={dailyData[dailyData.length - 1]?.cumulative || 0}
          />
        ) : activeTab === 'monthly' ? (
          <ProjectionTable
            cols={[{ label: 'Month' }, { label: 'Monthly target', right: true }, { label: 'Year-to-date', right: true }]}
            rows={monthlyData.map((r) => [r.monthName, formatCurrency(r.target), formatCurrency(r.cumulative)])}
            note={`${monthlyData.length} months this year.`}
            totalLabel="Total for year"
            total={monthlyData[monthlyData.length - 1]?.cumulative || 0}
          />
        ) : (
          <ProjectionTable
            cols={[{ label: 'Week' }, { label: 'Date range' }, { label: 'Weekly target', right: true }, { label: 'Year-to-date', right: true }]}
            rows={weeklyData.map((r) => [`Week ${r.weekNumber}`, r.dateRange, formatCurrency(r.target), formatCurrency(r.cumulative)])}
            note={`${weeklyData.length} weeks this year.`}
            totalLabel="Total for year"
            total={weeklyData[weeklyData.length - 1]?.cumulative || 0}
          />
        )}
      </div>
    </MCard>
  );
}
