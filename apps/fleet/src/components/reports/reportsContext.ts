import type { ReportPeriod } from '@roam/finance-core';
import type { CompareMode } from './reportsApi';

export type ReportTabKey = 'business' | 'cars' | 'drivers' | 'fuel' | 'tolls' | 'maintenance' | 'year';

export const TABS: Array<{ key: ReportTabKey; label: string }> = [
  { key: 'business', label: 'Business' },
  { key: 'cars', label: 'Cars' },
  { key: 'drivers', label: 'Drivers' },
  { key: 'fuel', label: 'Fuel' },
  { key: 'tolls', label: 'Tolls' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'year', label: 'Year end' },
];

/** The parts a plan covers. */
export const tabsIn = (has: (feature: string) => boolean) => TABS.filter((t) => !['fuel', 'tolls', 'maintenance'].includes(t.key) || has(t.key));

/** What every tab needs to know. */
export type ReportCtx = {
  period: ReportPeriod;
  compare: CompareMode;
  /** "Oct", "Nov 2025", "Wk 16 Nov" — for "vs J$… in Oct". */
  vsLabel: string;
  showCompare: boolean;
  onNavigate: (page: string) => void;
  openTab: (tab: ReportTabKey) => void;
  openCar: (vehicleId: string) => void;
  openExport: () => void;
};
