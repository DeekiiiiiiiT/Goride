import { useMemo } from 'react';
import { downloadInventoryExportCsv } from '../../inventoryDownload';
import type { OverflowMenuItem } from '../../InventoryOverflowMenu';
import { useInScreenBase } from './useInShared';

export function useIn1OverviewForm() {
  const base = useInScreenBase();
  const { shell, live } = base;

  const headerMoreMenuItems: OverflowMenuItem[] = useMemo(
    () => [
      { label: 'Export', icon: 'download', onClick: () => void downloadInventoryExportCsv() },
      { label: 'Settings', icon: 'settings', onClick: () => shell.openModal('inventory-settings') },
      { label: 'Locations', icon: 'warehouse', onClick: () => shell.openModal('locations-bins') },
      { label: 'Setup guide', icon: 'menu_book', onClick: () => shell.openModal('first-time-setup') },
    ],
    [shell],
  );

  return {
    ...base,
    shell,
    live,
    headerMoreMenuItems,
    exportOverview: () => void downloadInventoryExportCsv(),
  };
}
