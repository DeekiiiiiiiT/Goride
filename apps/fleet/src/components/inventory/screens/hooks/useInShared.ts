import { useInventoryShell } from '../../InventoryShellContext';
import { useInventoryLive } from '../../inventoryLive';
import { formatJmd } from '../../inventoryFormat';
import { useGapSubmit } from '../../gap/useGapSubmit';

export function useInScreenBase(onClose?: () => void) {
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const submit = useGapSubmit();
  /** First visit: nothing loaded yet, so tiles and lists show placeholders, never empty messages. */
  const firstLoading = shell.loading && !shell.overview;
  /** Inventory or this tab is still fetching (use with an empty list to show placeholders). */
  const loadingData = shell.loading || shell.tabLoading;

  const finishSuccess = async () => {
    await shell.refresh();
    await shell.refreshTab();
    if (onClose) onClose();
    else shell.closeModal();
  };

  const close = () => {
    if (onClose) onClose();
    else shell.closeModal();
  };

  return {
    shell,
    live,
    submit,
    finishSuccess,
    close,
    formatJmd,
    firstLoading,
    loadingData,
  };
}

export type Row = Record<string, unknown>;

export function parseMoneyInput(raw: string): number {
  const n = Number(String(raw).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}
