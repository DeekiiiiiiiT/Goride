import React from 'react';
import { ArrowLeft, Car, Clock, History, Info, Link as LinkIcon } from "lucide-react";
import { TollTag } from "../../types/vehicle";
import { cn } from "../ui/utils";
import { btn, CardHead, Chip, headingFont, MaskedTag, PlateBox, SCard, splitCarName } from "./tollLook";

/**
 * One toll tag: what it is, which car has it, and its assignment history.
 * The tag's balance, tolls and top-ups now live in the new toll system (Week Reconciliation step 4, Tag account);
 * the old toll ledger views and manual top-up logging were removed with the old toll system.
 */
interface TollTagDetailProps {
  tag: TollTag;
  onBack: () => void;
  onRequestAssign?: () => void;
}

const statusTone: Record<string, 'emerald' | 'amber' | 'rose' | 'neutral'> = {
  Active: 'emerald',
  Inactive: 'rose',
  Lost: 'rose',
  Damaged: 'amber',
  Retired: 'neutral',
};

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  return `${day} · ${time}`;
}

function When({ iso }: { iso: string }) {
  return (
    <p className="mt-1 flex items-center gap-1.5 text-[14px] text-[#475569] dark:text-slate-300">
      <Clock className="h-4 w-4" aria-hidden />
      {when(iso)}
    </p>
  );
}

export function TollTagDetail({ tag, onBack, onRequestAssign }: TollTagDetailProps) {
  const history = [...(tag.assignmentHistory ?? [])].sort(
    (a, b) => new Date(b.assignedAt).getTime() - new Date(a.assignedAt).getTime(),
  );
  const { plate, car } = splitCarName(tag.assignedVehicleName);

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-4">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Tag Inventory"
          className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[#eef0f6] bg-white text-[#0b1026] shadow-[0_10px_24px_-12px_rgba(79,70,229,0.35)] hover:bg-[#f8f9fe] md:rounded-[16px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-[#0b1026] md:text-[36px] dark:text-white" style={headingFont}>
            {tag.provider} / <MaskedTag tagNumber={tag.tagNumber} />
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-[#0b1026] dark:text-slate-100">
            <Chip tone={statusTone[tag.status] ?? 'neutral'}>{tag.status}</Chip>
            {tag.assignedVehicleId ? (
              <>
                <Car className="h-4 w-4 text-[#475569]" aria-hidden />
                {plate ? <PlateBox plate={plate} /> : null}
                {car || !plate ? <span className="basis-full md:basis-auto">{car || 'Linked car'}</span> : null}
              </>
            ) : (
              <Chip tone="neutral">Not in a car</Chip>
            )}
          </div>
        </div>
        {!tag.assignedVehicleId && onRequestAssign ? (
          <button type="button" className={cn(btn.primary, 'hidden md:inline-flex')} onClick={onRequestAssign}>
            <LinkIcon className="h-4 w-4" aria-hidden />
            Assign to a car
          </button>
        ) : null}
      </div>

      {!tag.assignedVehicleId && onRequestAssign ? (
        <button type="button" className={cn(btn.primary, 'w-full md:hidden')} onClick={onRequestAssign}>
          <LinkIcon className="h-4 w-4" aria-hidden />
          Assign to a car
        </button>
      ) : null}

      <p className="flex items-start gap-3 rounded-2xl bg-[#e0e7ff] px-5 py-4 text-[15px] text-[#0b1026] dark:bg-indigo-950/50 dark:text-slate-100">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
        Balance, tolls and top-ups for this tag are in Week Reconciliation, under Tag account.
      </p>

      <SCard>
        <CardHead title="Assignment history">When this tag was assigned to or unassigned from a car.</CardHead>
        {history.length > 0 ? (
          <ol className="relative mt-2 space-y-6 pl-9">
            <span aria-hidden className="absolute bottom-2 left-[9px] top-2 w-px bg-[#e9ecf5] dark:bg-slate-700" />
            {history.map((entry) => {
              const isCurrent = !entry.unassignedAt;
              return (
                <li key={`${entry.vehicleId}-${entry.assignedAt}`} className="relative">
                  <span
                    aria-hidden
                    className={cn(
                      'absolute -left-9 top-1 h-5 w-5 rounded-full border-2',
                      isCurrent ? 'border-[#059669] bg-[#059669]' : 'border-[#cbd5e1] bg-white dark:bg-slate-900',
                    )}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-semibold text-[#0b1026] dark:text-slate-50">Assigned to {entry.vehicleName}</span>
                    {isCurrent ? <Chip tone="emerald">Current</Chip> : null}
                  </div>
                  <When iso={entry.assignedAt} />
                  {entry.unassignedAt ? (
                    <div className="mt-3">
                      <p className="text-[16px] font-medium text-[#e11d48]">Unassigned from {entry.vehicleName}</p>
                      <When iso={entry.unassignedAt} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="flex flex-col items-center rounded-2xl bg-[#f5f6fe] px-6 py-10 text-center dark:bg-slate-800/60">
            <span aria-hidden className="mb-3 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
              <History className="h-6 w-6" />
            </span>
            <p className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50">No history yet</p>
            <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">This tag hasn&apos;t been in a car yet.</p>
          </div>
        )}
      </SCard>
    </div>
  );
}
