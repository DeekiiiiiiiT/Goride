/** How a report looks on a phone: the four numbers in one slim card, one list, then the charts, each behind its own row. */
import React from 'react';
import { changeIsGood, changePct } from '@roam/finance-core';
import { PhoneFacts, PhoneRowList, PhoneSheetRow } from '../drivers/look/PhoneRows';
import { PhoneMore } from '../phone/PhoneMore';
import { PhoneStats, type PhoneStat } from '../phone/PhoneStats';
import type { ReportCtx } from './reportsContext';
import { Card, CardError, CardSkeleton, Chip, ChangeChip, cx, EmptyLine, r } from './reportsUi';

export interface ReportNumber {
  label: string;
  value: string;
  tone?: PhoneStat['tone'];
  current?: number;
  previous?: number;
  /** Written out: "J$84,000", "812 km". */
  before?: string;
  higherIsBetter?: boolean;
  note?: string;
}

type Query = { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };

/** The still card, plus the row that shows how each number moved. */
export function ReportNumbers({ items }: { items: ReportNumber[] }) {
  return <PhoneStats label="Report numbers" items={items.map(({ label, value, tone }) => ({ label, value, tone }))} />;
}

export function AllNumbersRow({ items, ctx }: { items: ReportNumber[]; ctx: ReportCtx }) {
  const moved = (i: ReportNumber) => ctx.showCompare && i.before !== undefined && i.current !== undefined && i.previous !== undefined;
  const first = items.find(moved);
  if (!first && !items.some((i) => i.note)) return null;
  const pct = first ? changePct(first.current!, first.previous!) : null;
  return (
    <PhoneSheetRow
      title={first ? `Compared with ${ctx.vsLabel}` : 'About these numbers'}
      sub={first ? first.label : undefined}
      chip={pct === null || !first ? undefined : (
        <Chip tone={pct === 0 ? 'grey' : changeIsGood(pct, first.higherIsBetter !== false) ? 'green' : 'red'}>
          {pct > 0 ? '▲' : pct < 0 ? '▼' : ''} {Math.abs(pct)}%
        </Chip>
      )}
      sheetTitle={first ? `Compared with ${ctx.vsLabel}` : 'About these numbers'}
    >
      <PhoneFacts
        items={items.map((i) => ({
          label: i.label,
          note: [i.note, moved(i) ? `${i.before} in ${ctx.vsLabel}` : null].filter(Boolean).join(' · ') || undefined,
          value: (
            <span className="flex flex-col items-end gap-1">
              {i.value}
              {moved(i) ? <ChangeChip current={i.current} previous={i.previous} higherIsBetter={i.higherIsBetter !== false} /> : null}
            </span>
          ),
        }))}
      />
    </PhoneSheetRow>
  );
}

/** A report's one list. Loading, failed and empty show in its place. */
export function ReportList<T>({ q, title, rows, empty, children }: { q: Query; title: string; rows: T[] | undefined; empty: string; children: (row: T) => React.ReactNode }) {
  if (q.isLoading) return <Card><CardSkeleton lines={4} /></Card>;
  if (q.isError || !rows) return <Card><CardError title={title} error={q.error} onRetry={() => void q.refetch()} /></Card>;
  if (!rows.length) return <Card><EmptyLine>{empty}</EmptyLine></Card>;
  return (
    <PhoneMore rows={rows} step={6}>
      {(shown) => <PhoneRowList label={title}>{shown.map(children)}</PhoneRowList>}
    </PhoneMore>
  );
}

/** The charts and the comparison, one row each. */
export function ReportMore({ children }: { children: React.ReactNode }) {
  return (
    <section aria-label="More in this report" className="pt-1">
      <h2 className={cx(r.h3, 'mb-2')}>More in this report</h2>
      <PhoneRowList label="More in this report">{children}</PhoneRowList>
    </section>
  );
}
