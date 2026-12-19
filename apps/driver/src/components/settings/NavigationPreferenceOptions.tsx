// Section 09 (Stitch P2 navigation_drive_mode_sheet): Google Maps / Waze as Cockpit choice rows.
import React from 'react';
import { useNavigationPreference } from '../../contexts/NavigationPreferenceContext';
import { NAVIGATION_PROVIDER_LABELS, type NavigationProvider } from '../../utils/navigationPreference';
import { ChoiceRows } from '../car-kit/KitSheetParts';

const PROVIDERS: NavigationProvider[] = ['google_maps', 'waze'];
const OPTIONS = PROVIDERS.map((p) => ({ value: p, label: NAVIGATION_PROVIDER_LABELS[p] }));

type Props = {
  /** Kept for callers; both drivers now get the same Cockpit look. */
  variant?: 'independent' | 'fleet';
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function NavigationPreferenceOptions(_props: Props) {
  const { provider, setProvider } = useNavigationPreference();
  return <ChoiceRows label="Navigation app" options={OPTIONS} value={provider} onChange={setProvider} />;
}
