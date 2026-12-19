/**
 * Step 6 "Activity vs trips" — per-day hours from the Uber app activity timeline
 * (docs/week-recon-activity-timeline-audit.md UI3). Read only; never stops Close.
 */
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Info } from 'lucide-react';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import { btn } from './reconLook';
import type { ReconWeekTimeline, ReconTimelineDay } from '../../../services/reconApi';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-10-27" → "Tue 27 Oct" (a calendar date, no time zone involved). */
export function timelineDayLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAY_NAMES[dow]} ${d} ${MONTHS[m - 1]}`;
}

export function hoursCell(h: number): string {
  if (!Number.isFinite(h) || h <= 0) return '—';
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  if (mins === 60) return `${whole + 1}h`;
  if (whole === 0) return `${mins}m`;
  return mins ? `${whole}h ${String(mins).padStart(2, '0')}m` : `${whole}h`;
}

function worked(d: ReconTimelineDay): boolean {
  return d.onlineHours > 0 || d.tripsCompleted > 0 || d.tripsInUberFile > 0 || d.roamOnlineHours > 0;
}

export function ReconActivityTimelineCard({
  timeline,
  roamNames,
}: {
  timeline: Extract<ReconWeekTimeline, { status: 'ok' }>;
  roamNames: Map<string, string>;
}) {
  const isMobile = useIsMobile();
  const [openDays, setOpenDays] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpenDays((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <div className="space-y-4" data-testid="recon-activity-timeline">
      {timeline.drivers.map((drv) => {
        const fileUploaded = drv.week.tripsInUberFile > 0;
        const tripsDiffer = fileUploaded && drv.days.some((d) => d.tripsCompleted !== d.tripsInUberFile);
        const showRoam = drv.week.roamOnlineHours > 0;
        const daysOpen = !isMobile || openDays.has(drv.driverId);
        const tripsText = (d: ReconTimelineDay) => {
          const differ = fileUploaded && d.tripsCompleted !== d.tripsInUberFile;
          return { differ, text: fileUploaded && differ ? `${d.tripsCompleted} (file ${d.tripsInUberFile})` : d.tripsCompleted || '—' };
        };
        return (
          <div
            key={drv.driverId}
            className="overflow-hidden rounded-[20px] border border-[#eef0f6] bg-white dark:border-slate-800 dark:bg-slate-900"
            data-testid="recon-activity-timeline-driver"
          >
            <div className="p-4 md:p-5">
              <p className="text-[17px] font-semibold text-[#0b1026] dark:text-slate-50">{roamNames.get(drv.driverId) || drv.name}</p>
              <p className="mt-1 text-[15px] tabular-nums text-[#475569] dark:text-slate-300">
                {hoursCell(drv.week.onlineHours)} online · {hoursCell(drv.week.onTripHours)} on trips ·{' '}
                {drv.week.tripsCompleted} trips · {drv.week.driverCancels} driver cancels
              </p>
              {!fileUploaded ? (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#f1f5f9] px-3 py-1 text-[13px] text-[#475569] dark:bg-slate-800 dark:text-slate-300" data-testid="recon-activity-timeline-no-trip-file">
                  <Info className="h-4 w-4 shrink-0" aria-hidden /> Uber trip file not uploaded for this week, so trips can&apos;t be compared yet.
                </p>
              ) : tripsDiffer ? (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#fef3c7] px-3 py-1 text-[13px] font-semibold text-[#92400e]" data-testid="recon-activity-timeline-trips-differ">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> Trip counts differ from Uber&apos;s trip file on the days marked below.
                </p>
              ) : (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#ecfdf5] px-3 py-1 text-[13px] font-semibold text-[#047857] dark:bg-emerald-950/30 dark:text-emerald-300" data-testid="recon-activity-timeline-trips-match">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> Trips match Uber&apos;s trip file every day.
                </p>
              )}
              {isMobile ? (
                <button
                  type="button"
                  aria-expanded={daysOpen}
                  onClick={() => toggle(drv.driverId)}
                  className={cn(btn.secondary, 'mt-3 !h-11 !px-4 !text-[14px]')}
                >
                  {daysOpen ? 'Hide days' : `View ${drv.days.length} days`}
                  <ChevronDown className={cn('h-4 w-4 transition', daysOpen && 'rotate-180')} aria-hidden />
                </button>
              ) : null}
            </div>
            {daysOpen && isMobile ? (
              <ul className="space-y-2 border-t border-[#eef0f6] bg-[#f8f9fe] p-3 dark:border-slate-800 dark:bg-slate-800/40">
                {drv.days.map((d) => {
                  const t = tripsText(d);
                  return (
                    <li
                      key={d.day}
                      className={cn('rounded-2xl bg-white p-3 text-[14px] dark:bg-slate-900', !worked(d) && 'text-[#94a3b8]')}
                      data-testid={`recon-activity-timeline-day-${d.day}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{timelineDayLabel(d.day)}</span>
                        <span
                          className={cn('tabular-nums', t.differ && 'font-semibold text-[#92400e]')}
                          data-testid={t.differ ? 'recon-activity-timeline-trips-cell-differ' : undefined}
                        >
                          {t.text}
                        </span>
                      </div>
                      <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums text-[#475569] dark:text-slate-300">
                        <div className="flex justify-between"><dt>Online</dt><dd className="font-semibold">{hoursCell(d.onlineHours)}</dd></div>
                        <div className="flex justify-between"><dt>Waiting</dt><dd>{hoursCell(d.waitingHours)}</dd></div>
                        <div className="flex justify-between"><dt>To pickup</dt><dd>{hoursCell(d.enrouteHours)}</dd></div>
                        <div className="flex justify-between"><dt>On trip</dt><dd>{hoursCell(d.onTripHours)}</dd></div>
                        <div className="flex justify-between"><dt>Cancels</dt><dd>{d.driverCancels || '—'}</dd></div>
                        {showRoam ? <div className="flex justify-between"><dt>Roam online</dt><dd>{hoursCell(d.roamOnlineHours)}</dd></div> : null}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            ) : daysOpen ? (
              <div className="overflow-x-auto border-t border-[#eef0f6] dark:border-slate-800">
                <table className="w-full min-w-[640px] text-[14px]">
                  <thead className="bg-[#f8f9fe] dark:bg-slate-800/60">
                    <tr className="text-left text-[13px] text-[#475569] dark:text-slate-300">
                      <th className="h-12 px-4 font-semibold">Day</th>
                      <th className="px-3 text-right font-semibold">Online</th>
                      <th className="px-3 text-right font-semibold">Waiting</th>
                      <th className="px-3 text-right font-semibold">Driving to pickup</th>
                      <th className="px-3 text-right font-semibold">On trip</th>
                      <th className="px-3 text-right font-semibold">Trips</th>
                      <th className="px-4 text-right font-semibold">Driver cancels</th>
                      {showRoam ? <th className="px-4 text-right font-semibold">Roam online</th> : null}
                    </tr>
                  </thead>
                  <tbody className="tabular-nums text-[#0b1026] dark:text-slate-100">
                    {drv.days.map((d) => {
                      const t = tripsText(d);
                      return (
                        <tr
                          key={d.day}
                          className={cn('border-t border-[#eef0f6] dark:border-slate-800', !worked(d) && 'text-[#94a3b8]')}
                          data-testid={`recon-activity-timeline-day-${d.day}`}
                        >
                          <td className="h-12 px-4">{timelineDayLabel(d.day)}</td>
                          <td className="px-3 text-right">{hoursCell(d.onlineHours)}</td>
                          <td className="px-3 text-right">{hoursCell(d.waitingHours)}</td>
                          <td className="px-3 text-right">{hoursCell(d.enrouteHours)}</td>
                          <td className="px-3 text-right">{hoursCell(d.onTripHours)}</td>
                          <td
                            className={cn('px-3 text-right font-semibold', t.differ && 'text-[#92400e]')}
                            data-testid={t.differ ? 'recon-activity-timeline-trips-cell-differ' : undefined}
                          >
                            {t.text}
                          </td>
                          <td className="px-4 text-right">{d.driverCancels || '—'}</td>
                          {showRoam ? <td className="px-4 text-right">{hoursCell(d.roamOnlineHours)}</td> : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
