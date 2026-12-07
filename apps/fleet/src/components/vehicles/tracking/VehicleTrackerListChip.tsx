/** Vehicles list: the small tracker chip next to a tracked car's plate (plan W-14, Stitch Screen 5). */
import React from 'react';
import { TrackerStateChip } from './TrackerStateChip';
import { clockLabel, dayClockLabel, listChipLabel, type VehicleNow } from './trackingNow';

export function VehicleTrackerListChip({ now, nowMs = Date.now() }: { now: VehicleNow | undefined; nowMs?: number }) {
  if (!now) return null;
  const title = now.lastFixAt
    ? `Tracker last reported at ${now.state === 'offline' ? dayClockLabel(now.lastFixAt) : clockLabel(now.lastFixAt)}`
    : 'This tracker hasn’t sent anything yet';
  return <TrackerStateChip tone={now.state} label={listChipLabel(now, nowMs)} title={title} />;
}
