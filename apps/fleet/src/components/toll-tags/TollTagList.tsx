import React, { useState } from 'react';
import { ChevronRight, Link as LinkIcon, MoreHorizontal, Pencil, RefreshCw, Tag, Trash2, UserMinus } from 'lucide-react';
import type { TtagStatusTag } from "../../services/ttagPullApi";
import { dayLabel, effectiveTagBalance, isTtag, jmd, stampLabel } from "./ttagPull/ttagPullFormat";
import { TollTag } from "../../types/vehicle";
import { formatJMD } from "../../utils/formatJMD";
import { classifyTagBalance, isLowBalance, resolveLowBalanceThreshold } from "../../utils/tollTagBurnRate";
import { useIsMobile } from "../ui/use-mobile";
import { cn } from "../ui/utils";
import { PhoneActionSheet } from "../drivers/look/PhoneActionSheet";
import { btn, CarLabel, Chip, MaskedTag, tagLast4 } from "./tollLook";

interface TollTagListProps {
  tags: TollTag[];
  isLoading: boolean;
  onDelete: (id: string) => void;
  onAssign: (tag: TollTag) => void;
  onUnassign: (tag: TollTag) => void;
  onViewHistory: (tag: TollTag) => void;
  onEdit: (tag: TollTag) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Empty-state button (Add tag) when the fleet has no tags at all. */
  emptyAction?: React.ReactNode;
  /** Pull from T-Tag status per tag id (balance snapshot + pulled up to). */
  pulled?: Map<string, TtagStatusTag>;
}

const statusTone: Record<string, 'emerald' | 'amber' | 'rose' | 'neutral'> = {
  Active: 'emerald',
  Inactive: 'rose',
  Lost: 'rose',
  Damaged: 'amber',
  Retired: 'neutral',
};

function addedLabel(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

/** Status chip plus the balance chip (Low balance / Empty / Unknown balance) when there is one. */
function TagChips({ tag }: { tag: TollTag }) {
  const threshold = resolveLowBalanceThreshold(tag.lowBalanceThreshold, tag.resolvedLowBalanceThreshold);
  const balance = effectiveTagBalance(tag);
  const attention = classifyTagBalance(balance, threshold);
  const low = isLowBalance(balance, threshold);
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
      <Chip tone={statusTone[tag.status] ?? 'neutral'}>{tag.status}</Chip>
      {attention === 'unknown' ? <Chip tone="neutral">Unknown balance</Chip> : null}
      {attention !== 'unknown' && low ? (
        <span title={`Balance ${formatJMD(balance ?? 0, 2)}, below the ${formatJMD(threshold)} alert`}>
          <Chip tone={attention === 'empty' ? 'rose' : 'amber'}>{attention === 'empty' ? 'Empty' : 'Low balance'}</Chip>
        </span>
      ) : null}
    </span>
  );
}

function ManualCheck({ tag }: { tag: TollTag }) {
  if (isTtag(tag)) return null; // T-Tag balances now come from pulls (own column / line).
  if (tag.providerBalance === undefined || tag.providerBalance === null) return null;
  const when = addedLabel(tag.providerBalanceDate);
  return (
    <p className="text-[13px] text-[#64748b] dark:text-slate-400">
      Last checked in the {tag.provider} app: {formatJMD(tag.providerBalance, 2)}
      {when ? ` on ${when}` : ''} — not a live balance.
    </p>
  );
}

/** Phone card line: "T-Tag J$2,179 · pulled up to Sun 14 Dec" / "T-Tag — · not pulled yet". */
function TtagLine({ tag, pulled }: { tag: TollTag; pulled?: TtagStatusTag }) {
  if (!isTtag(tag)) return null;
  const bal = pulled?.providerBalance ?? tag.providerBalance ?? null;
  const upTo = pulled?.pulledUpTo ?? null;
  return (
    <p className="mt-1 flex items-center gap-1.5 text-[13px] text-[#64748b] dark:text-slate-400">
      <RefreshCw className="h-3.5 w-3.5 text-[#4f46e5]" aria-hidden />
      T-Tag {bal != null ? jmd(bal) : '—'} · {upTo ? `pulled up to ${dayLabel(upTo)}` : 'not pulled yet'}
    </p>
  );
}

function Unassigned() {
  return <Chip tone="neutral">Unassigned</Chip>;
}

function Shimmer({ className }: { className?: string }) {
  return <span aria-hidden className={cn('block animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800', className)} />;
}

export function TollTagList({
  tags,
  isLoading,
  onDelete,
  onAssign,
  onUnassign,
  onViewHistory,
  onEdit,
  emptyTitle = 'No tags found',
  emptyDescription = 'Get started by adding your first toll tag.',
  emptyAction,
  pulled,
}: TollTagListProps) {
  const isMobile = useIsMobile();
  const [sheetTag, setSheetTag] = useState<TollTag | null>(null);

  if (isLoading) {
    return (
      <div aria-busy="true" role="status" aria-label="Loading toll tags…">
        <p className="mb-3 flex items-center gap-2 text-[13px] font-medium text-[#4f46e5]">
          Loading toll tags…
          <span aria-hidden className="inline-flex gap-1">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4f46e5]" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </span>
        </p>
        <div className="space-y-4">
          {Array.from({ length: isMobile ? 5 : 6 }).map((_, i) =>
            isMobile ? (
              <div key={i} className="space-y-3 rounded-[24px] border border-[#eef0f6] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <Shimmer className="h-3 w-16" />
                <Shimmer className="h-5 w-[140px]" />
                <Shimmer className="h-6 w-24" />
                <Shimmer className="h-3 w-[90px]" />
                <div className="flex gap-3">
                  <Shimmer className="h-[52px] flex-1 rounded-[14px]" />
                  <Shimmer className="h-[52px] w-[52px] rounded-[14px]" />
                </div>
              </div>
            ) : (
              <div key={i} className="flex items-center gap-6 rounded-2xl bg-[#f5f6fe] px-4 py-4 dark:bg-slate-800/60">
                <Shimmer className="h-3 w-12" />
                <Shimmer className="h-4 w-24" />
                <Shimmer className="h-6 w-20" />
                <Shimmer className="h-6 w-40" />
                <Shimmer className="ml-auto h-11 w-32 rounded-[14px]" />
              </div>
            ),
          )}
        </div>
      </div>
    );
  }

  if (tags.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl bg-[#f5f6fe] px-6 py-12 text-center dark:bg-slate-800/60">
        <span aria-hidden className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
          <Tag className="h-6 w-6" />
        </span>
        <h3 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">{emptyTitle}</h3>
        <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">{emptyDescription}</p>
        {emptyAction ? <div className="mt-5">{emptyAction}</div> : null}
      </div>
    );
  }

  if (isMobile) {
    return (
      <>
        <ul className="space-y-4" aria-label="Toll tags">
          {tags.map((tag) => {
            const added = addedLabel(tag.dateAdded);
            const linked = Boolean(tag.assignedVehicleId);
            return (
              <li
                key={tag.id}
                className="rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="pt-0.5 text-[13px] text-[#64748b] dark:text-slate-400">{tag.provider}</span>
                  <TagChips tag={tag} />
                </div>
                <MaskedTag tagNumber={tag.tagNumber} className="mt-1 block text-[20px] font-extrabold text-[#0b1026] dark:text-slate-50" />
                <div className="mt-2">{linked ? <CarLabel name={tag.assignedVehicleName} /> : <Unassigned />}</div>
                {added ? <p className="mt-2 text-[13px] text-[#64748b] dark:text-slate-400">Added {added}</p> : null}
                <ManualCheck tag={tag} />
                <TtagLine tag={tag} pulled={pulled?.get(tag.id)} />
                <div className="mt-4 flex gap-3">
                  <button type="button" className={cn(btn.secondary, 'flex-1')} onClick={() => onViewHistory(tag)} aria-label={`Open tag ending ${tagLast4(tag.tagNumber)}`}>
                    <ChevronRight className="h-4 w-4" aria-hidden />
                    Open
                  </button>
                  {!linked ? (
                    <button type="button" className={cn(btn.secondary, 'flex-1')} onClick={() => onAssign(tag)}>
                      <LinkIcon className="h-4 w-4" aria-hidden />
                      Assign
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={cn(btn.secondary, 'w-[52px] px-0')}
                    aria-label={`More actions for tag ending ${tagLast4(tag.tagNumber)}`}
                    onClick={() => setSheetTag(tag)}
                  >
                    <MoreHorizontal className="h-5 w-5" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <PhoneActionSheet
          open={!!sheetTag}
          onOpenChange={(open) => { if (!open) setSheetTag(null); }}
          title={sheetTag ? `Tag ending ${tagLast4(sheetTag.tagNumber)}` : 'Tag'}
          actions={
            sheetTag
              ? [
                  { key: 'open', label: 'Open tag', icon: <ChevronRight className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => onViewHistory(sheetTag) },
                  ...(sheetTag.assignedVehicleId
                    ? [
                        { key: 'unassign', label: 'Unassign from car', icon: <UserMinus className="h-5 w-5" />, tint: 'bg-amber-100 text-amber-700', onSelect: () => onUnassign(sheetTag) },
                      ]
                    : [{ key: 'assign', label: 'Assign to a car', icon: <LinkIcon className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', onSelect: () => onAssign(sheetTag) }]),
                  { key: 'edit', label: 'Edit tag', icon: <Pencil className="h-5 w-5" />, tint: 'bg-violet-100 text-violet-700', onSelect: () => onEdit(sheetTag) },
                  { key: 'retire', label: 'Retire tag', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true, onSelect: () => onDelete(sheetTag.id) },
                ]
              : []
          }
        />
      </>
    );
  }

  const iconBtn = cn(btn.secondary, 'h-11 w-11 px-0 md:h-11');
  return (
    <div className="overflow-hidden rounded-2xl border border-[#eef0f6] dark:border-slate-800">
      <table className="w-full text-left">
        <thead className="bg-[#f5f6fe] text-[13px] font-semibold text-[#475569] dark:bg-slate-800/60 dark:text-slate-300">
          <tr>
            <th scope="col" className="px-4 py-3">Provider</th>
            <th scope="col" className="px-4 py-3">Tag number</th>
            <th scope="col" className="px-4 py-3">Status</th>
            <th scope="col" className="px-4 py-3">Assigned car</th>
            <th scope="col" className="px-4 py-3 text-right">T-Tag balance</th>
            <th scope="col" className="px-4 py-3">Pulled up to</th>
            <th scope="col" className="px-4 py-3">Added on</th>
            <th scope="col" className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#e9ecf5] text-[15px] text-[#0b1026] dark:divide-slate-800 dark:text-slate-100">
          {tags.map((tag) => {
            const last4 = tagLast4(tag.tagNumber);
            const linked = Boolean(tag.assignedVehicleId);
            const pulledRow = pulled?.get(tag.id);
            return (
              <tr
                key={tag.id}
                className="cursor-pointer align-middle hover:bg-[#f8f9fe] dark:hover:bg-slate-800/40"
                onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, input')) onViewHistory(tag); }}
              >
                <td className="px-4 py-4 font-semibold">{tag.provider}</td>
                <td className="px-4 py-4">
                  <MaskedTag tagNumber={tag.tagNumber} className="text-[15px] font-semibold" />
                  <ManualCheck tag={tag} />
                </td>
                <td className="px-4 py-4"><TagChips tag={tag} /></td>
                <td className="px-4 py-4">{linked ? <CarLabel name={tag.assignedVehicleName} /> : <Unassigned />}</td>
                <td className="px-4 py-4 text-right tabular-nums">
                  {isTtag(tag) && (pulledRow?.providerBalance ?? tag.providerBalance) != null ? (
                    <>
                      <span className={cn('block font-semibold', (pulledRow?.providerBalance ?? tag.providerBalance ?? 0) <= 0 && 'text-[#be123c]')}>
                        {jmd(pulledRow?.providerBalance ?? tag.providerBalance ?? 0)}
                      </span>
                      <span className="block text-[12px] text-[#64748b]">{stampLabel(pulledRow?.providerBalanceDate ?? tag.providerBalanceDate)}</span>
                    </>
                  ) : <span className="text-[#64748b]">—</span>}
                </td>
                <td className="px-4 py-4 text-[#475569] dark:text-slate-300">
                  {isTtag(tag) && pulledRow?.pulledUpTo ? dayLabel(pulledRow.pulledUpTo) : <span className="text-[#64748b]">—</span>}
                </td>
                <td className="px-4 py-4 tabular-nums text-[#475569] dark:text-slate-300">{addedLabel(tag.dateAdded) ?? '—'}</td>
                <td className="px-4 py-4">
                  <div className="flex items-center justify-end gap-2">
                    <button type="button" className={cn(btn.secondary, 'h-11 md:h-11')} aria-label={`Open tag ending ${last4}`} onClick={() => onViewHistory(tag)}>
                      Open
                    </button>
                    {linked ? (
                      <>
                        <button type="button" className={cn(btn.secondary, 'h-11 md:h-11')} aria-label={`Unassign tag ending ${last4}`} onClick={() => onUnassign(tag)}>
                          Unassign
                        </button>
                      </>
                    ) : (
                      <button type="button" className={cn(btn.secondary, 'h-11 md:h-11')} aria-label={`Assign tag ending ${last4}`} onClick={() => onAssign(tag)}>
                        Assign
                      </button>
                    )}
                    <button type="button" className={iconBtn} aria-label={`Edit tag ending ${last4}`} title="Edit" onClick={() => onEdit(tag)}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </button>
                    <button type="button" className={cn(btn.danger, 'h-11 w-11 px-0 md:h-11')} aria-label={`Retire tag ending ${last4}`} title="Retire" onClick={() => onDelete(tag.id)}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
