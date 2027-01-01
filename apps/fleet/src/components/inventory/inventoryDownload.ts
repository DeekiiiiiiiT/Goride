import { saveFile } from '../../utils/saveFile';
export function downloadText(filename: string, text: string) {
  void saveFile(filename, text, 'text/csv;charset=utf-8');
}

export function downloadBlob(filename: string, blob: Blob) {
  void saveFile(filename, blob);
}

export async function downloadInventoryExportCsv() {
  const { inventoryApi } = await import('./inventoryApi');
  const text = await inventoryApi.exportCsv();
  downloadText('inventory-export.csv', text);
}
