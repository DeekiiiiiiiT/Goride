/**
 * Receipt upload (Stitch Screen 12): drop area + "Choose file". PNG, JPG or PDF up to 10 MB,
 * checked in the browser before upload. Files go to Cloudflare R2 through api.uploadFile.
 */
import React from 'react';
import { FileText, FileUp, Loader2 } from 'lucide-react';
import { api } from '../../../../services/api';
import { bf } from '../bfUi';
import { RECEIPT_ACCEPT, receiptFileProblem } from './hubUi';

export type ReceiptItem = {
  key: string;
  fileName: string;
  status: 'uploading' | 'done' | 'failed';
  url?: string;
  uploadedAt?: string;
  error?: string;
};

export const MAX_RECEIPTS = 10;

export function ReceiptUpload({
  items,
  onChange,
}: {
  items: ReceiptItem[];
  onChange: (update: (prev: ReceiptItem[]) => ReceiptItem[]) => void;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [problems, setProblems] = React.useState<string[]>([]);
  const [over, setOver] = React.useState(false);

  const add = (list: FileList | File[]) => {
    const files = Array.from(list);
    const issues: string[] = [];
    let room = MAX_RECEIPTS - items.length;
    for (const file of files) {
      const problem = receiptFileProblem(file);
      if (problem) {
        issues.push(problem);
        continue;
      }
      if (room <= 0) {
        issues.push(`You can add up to ${MAX_RECEIPTS} receipts.`);
        break;
      }
      room -= 1;
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      onChange((prev) => [...prev, { key, fileName: file.name, status: 'uploading' }]);
      void api
        .uploadFile(file)
        .then((res: { url?: string }) => {
          if (!res?.url) throw new Error('The upload did not return a link.');
          onChange((prev) =>
            prev.map((r) => (r.key === key ? { ...r, status: 'done', url: res.url, uploadedAt: new Date().toISOString() } : r)),
          );
        })
        .catch((e: unknown) => {
          onChange((prev) =>
            prev.map((r) =>
              r.key === key ? { ...r, status: 'failed', error: e instanceof Error ? e.message : 'Upload failed' } : r,
            ),
          );
        });
    }
    setProblems(issues);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer.files?.length) add(e.dataTransfer.files);
      }}
      className={`rounded-xl border-2 border-dashed p-4 sm:p-5 transition-colors ${
        over ? 'border-[#4f46e5] bg-[#e2dfff]/40' : 'border-[#c7c4d8] bg-[#f7f9fb] dark:border-[#2a2a35] dark:bg-[#0b0b14]'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <div className="w-12 h-12 rounded-lg border border-[#c7c4d8] bg-[#ffffff] flex items-center justify-center shrink-0 dark:bg-[#16161f] dark:border-[#2a2a35]">
            <FileUp className={`w-5 h-5 ${bf.text}`} aria-hidden />
          </div>
          <div>
            <p className={`text-[16px] ${bf.text}`}>Drop a photo or PDF here</p>
            <p className={`${bf.small} ${bf.muted}`}>PNG, JPG, or PDF up to 10 MB</p>
          </div>
        </div>
        <button type="button" className={`${bf.btn} sm:min-h-[44px] px-5`} onClick={() => inputRef.current?.click()}>
          Choose file
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={RECEIPT_ACCEPT}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            if (e.target.files?.length) add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {items.length ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {items.map((r) => (
            <span
              key={r.key}
              className={`inline-flex items-center gap-2 pl-3 rounded-lg border bg-[#ffffff] dark:bg-[#16161f] ${
                r.status === 'failed' ? 'border-[#ba1a1a]' : 'border-[#c7c4d8] dark:border-[#2a2a35]'
              }`}
            >
              {r.status === 'uploading' ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#4f46e5]" aria-hidden />
              ) : (
                <FileText className={`w-4 h-4 ${r.status === 'failed' ? bf.red : 'text-[#4f46e5]'}`} aria-hidden />
              )}
              <span className={`${bf.body} ${bf.text} max-w-[220px] truncate`}>{r.fileName}</span>
              {r.status === 'failed' ? <span className={`${bf.small} ${bf.red}`}>Upload failed</span> : null}
              <button
                type="button"
                className={`min-h-[44px] sm:min-h-[36px] px-3 border-l border-[#c7c4d8] dark:border-[#2a2a35] ${bf.body} ${bf.text} hover:bg-[#f2f4f6] dark:hover:bg-[#1f1f2a] rounded-r-lg`}
                onClick={() => onChange((prev) => prev.filter((x) => x.key !== r.key))}
              >
                Remove
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {problems.length ? (
        <ul className={`mt-3 space-y-1 ${bf.small} ${bf.red}`} role="alert">
          {problems.map((p, i) => (
            <li key={`${p}-${i}`}>{p}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
