/**
 * Receipt upload (Stitch file 13 phone screen 31): drop area + "Choose file". PNG, JPG or PDF up to 10 MB,
 * checked in the browser before upload. Files go to Cloudflare R2 through api.uploadFile.
 */
import React from 'react';
import { FileText, FileUp, Loader2 } from 'lucide-react';
import { api } from '../../../../services/api';
import { btn } from '../../bfLook';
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
      className={`rounded-2xl border-2 border-dashed p-4 sm:p-5 transition-colors ${
        over ? 'border-[#4f46e5] bg-[#eef2ff]' : 'border-[#d7dbe8] bg-[#f5f6fe] dark:border-slate-600 dark:bg-slate-800/60'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <div className="w-12 h-12 rounded-full bg-[#e0e7ff] text-[#4f46e5] flex items-center justify-center shrink-0 dark:bg-indigo-950/60 dark:text-indigo-300">
            <FileUp className="w-5 h-5" aria-hidden />
          </div>
          <div>
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Drop a photo or PDF here</p>
            <p className="text-[13px] text-[#64748b] dark:text-slate-400">PNG, JPG, or PDF up to 10 MB</p>
          </div>
        </div>
        <button type="button" className={`${btn.secondary} w-full sm:w-auto`} onClick={() => inputRef.current?.click()}>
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
              className={`inline-flex max-w-full items-center gap-2 pl-3 rounded-[14px] border-[1.5px] bg-white dark:bg-slate-900 ${
                r.status === 'failed' ? 'border-[#f43f5e]' : 'border-[#d7dbe8] dark:border-slate-600'
              }`}
            >
              {r.status === 'uploading' ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#4f46e5]" aria-hidden />
              ) : (
                <FileText className={`w-4 h-4 shrink-0 ${r.status === 'failed' ? 'text-[#e11d48]' : 'text-[#4f46e5]'}`} aria-hidden />
              )}
              <span className="min-w-0 max-w-[200px] truncate text-[14px] text-[#0b1026] dark:text-slate-100">{r.fileName}</span>
              {r.status === 'failed' ? <span className="text-[13px] text-[#be123c]">Upload failed</span> : null}
              <button
                type="button"
                className="min-h-[44px] shrink-0 px-3 border-l border-[#d7dbe8] text-[14px] font-semibold text-[#be123c] hover:bg-[#fff1f2] rounded-r-[14px] dark:border-slate-600 dark:text-rose-300 dark:hover:bg-rose-950/40"
                onClick={() => onChange((prev) => prev.filter((x) => x.key !== r.key))}
              >
                Remove
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {problems.length ? (
        <ul className="mt-3 space-y-1 text-[13px] font-medium text-[#be123c] dark:text-rose-300" role="alert">
          {problems.map((p, i) => (
            <li key={`${p}-${i}`}>{p}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
