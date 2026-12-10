/** Shared bits of the Trackers screen (Fleet Admin revamp look): state chip and plate box. */
import React from 'react';
import type { TrackerRowState } from './trackersService';
import { Chip, type Tone } from '../revamp/ui';

export { PlateBox } from '../revamp/ui';

export const STATE_CHIP: Record<TrackerRowState | 'not_on_car', { label: string; tone: Tone }> = {
  online: { label: 'Online', tone: 'emerald' },
  last_seen: { label: 'Last seen', tone: 'amber' },
  offline: { label: 'Offline', tone: 'rose' },
  never: { label: 'Never sent anything', tone: 'neutral' },
  not_connected: { label: 'Not connected', tone: 'neutral' },
  cant_reach: { label: 'Can’t reach', tone: 'neutral' },
  not_on_car: { label: 'Not on a car', tone: 'indigo' },
};

export function StateChip({ state }: { state: keyof typeof STATE_CHIP }) {
  const s = STATE_CHIP[state];
  return <Chip tone={s.tone}>{s.label}</Chip>;
}
