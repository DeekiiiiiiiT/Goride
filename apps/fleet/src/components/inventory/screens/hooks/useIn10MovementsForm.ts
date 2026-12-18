import { useMemo, useRef, useState } from 'react';
import { inventoryApi } from '../../inventoryApi';
import { strField } from '../../inventoryData';
import { downloadInventoryExportCsv } from '../../inventoryDownload';
import { newInventoryIdempotencyKey } from '../../inventoryIdempotency';
import { useInScreenBase } from './useInShared';

export function useIn10MovementsForm(pageSize = 25) {
  const base = useInScreenBase();
  const { shell, submit } = base;
  const [typeFilter, setTypeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(0);
  const [selectedMovementId, setSelectedMovementId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  /** One key per movement being reversed, so a retry after a lost reply never reverses twice. */
  const reverseKeys = useRef(new Map<string, string>());
  const reverseKeyFor = (id: string) => {
    let k = reverseKeys.current.get(id);
    if (!k) {
      k = newInventoryIdempotencyKey('reverse');
      reverseKeys.current.set(id, k);
    }
    return k;
  };

  const rows = shell.movements;
  const filtered = useMemo(() => {
    let list = rows;
    if (typeFilter) list = list.filter((r) => strField(r, 'type', '') === typeFilter);
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        const hay = [
          strField(r, 'ref_no', ''),
          Array.isArray(r.item_names) ? (r.item_names as string[]).join(' ') : '',
          strField(r, 'from_label', ''),
          strField(r, 'to_label', ''),
          strField(r, 'reason', ''),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }
    return list;
  }, [rows, typeFilter, searchQuery]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const paged = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const clearFilters = () => {
    setTypeFilter('');
    setSearchQuery('');
    setPage(0);
  };

  const exportCsv = () => void downloadInventoryExportCsv();

  const recordMovement = () => shell.openModal('receive');

  const confirmReversal = () =>
    submit.run(async () => {
      if (!selectedMovementId) throw new Error('Select a movement to reverse');
      if (!reverseReason.trim()) throw new Error('Reason is required');
      await inventoryApi.reverseMovement(
        { movement_id: selectedMovementId, reason: reverseReason.trim() },
        reverseKeyFor(selectedMovementId),
      );
      setSelectedMovementId(null);
      setReverseReason('');
      await shell.refresh();
      await shell.refreshTab();
    });

  return {
    ...base,
    shell,
    submit,
    typeFilter,
    setTypeFilter,
    searchQuery,
    setSearchQuery,
    page: safePage,
    setPage,
    pageCount,
    paged,
    total: filtered.length,
    clearFilters,
    exportCsv,
    recordMovement,
    selectedMovementId,
    setSelectedMovementId,
    reverseReason,
    setReverseReason,
    confirmReversal,
    strField,
  };
}
