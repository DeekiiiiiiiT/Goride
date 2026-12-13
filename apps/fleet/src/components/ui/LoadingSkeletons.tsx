/**
 * Shared loading placeholders (skeletons). House rule:
 * - A placeholder sits where its content will appear, in the same shape (rows in the table,
 *   tiles where the tiles go). Headers, tabs, filters and buttons stay visible.
 * - Only the part that is still loading shows a placeholder.
 * - Never show an empty message ("No … found", 0, J$0) while the first load is still running.
 */
import React from 'react';
import { Skeleton } from './skeleton';
import { TableCell, TableRow } from './table';
import { TabLoadingSkeleton } from './TabLoadingSkeleton';
import { cn } from './utils';

/** Placeholder rows for a shadcn <TableBody>. */
export function TableSkeletonRows({
  rows = 6,
  colSpan,
  rowClassName = 'h-10',
}: {
  rows?: number;
  colSpan: number;
  rowClassName?: string;
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <TableRow key={`skeleton-${i}`} aria-hidden data-loading-row>
          <TableCell colSpan={colSpan} className="py-2">
            <Skeleton className={cn('w-full rounded-md', rowClassName)} />
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}

/** Placeholder rows for a plain <tbody> (non-shadcn tables). */
export function PlainTableSkeletonRows({ rows = 6, colSpan }: { rows?: number; colSpan: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={`skeleton-${i}`} aria-hidden data-loading-row>
          <td colSpan={colSpan} className="py-2">
            <Skeleton className="h-10 w-full rounded-md" />
          </td>
        </tr>
      ))}
    </>
  );
}

/** A stack of placeholder lines or cards for a list (mobile lists, card lists, steps). */
export function ListSkeleton({
  rows = 4,
  itemClassName = 'h-14',
  className,
}: {
  rows?: number;
  itemClassName?: string;
  className?: string;
}) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cn('w-full rounded-lg', itemClassName)} />
      ))}
    </div>
  );
}

/** Placeholder for one number inside a tile (keeps the tile's label and frame). */
export function ValueSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn('inline-block h-7 w-24 align-middle', className)} />;
}

/** A row of placeholder number tiles, for a KPI strip that is not drawn yet. */
export function KpiRowSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  const cols =
    count >= 5 ? 'md:grid-cols-5' : count === 4 ? 'md:grid-cols-4' : count === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2';
  return (
    <div className={cn('grid grid-cols-1 gap-4', cols, className)} aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <Skeleton className="mb-3 h-3 w-24" />
          <Skeleton className="mb-2 h-7 w-28" />
          <Skeleton className="h-3 w-36" />
        </div>
      ))}
    </div>
  );
}

/**
 * Whole-page placeholder for a page whose code is still downloading (route Suspense fallback):
 * a title bar shape and the standard tab body. Used only before the page itself exists.
 */
export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('space-y-6 p-4 md:p-6', className)} aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <TabLoadingSkeleton />
    </div>
  );
}
