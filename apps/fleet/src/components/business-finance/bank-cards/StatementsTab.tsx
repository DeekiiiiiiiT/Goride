/**
 * Bank & Cards → Statements (Stitch screen 13) with an in-app file viewer (plan §10 Add).
 */
import React from 'react';
import { ChevronDown, FileText } from 'lucide-react';
import { splitCsv } from '@roam/finance-core';
import type { MoneyAccount, StatementUpload } from '../../../services/bankCardsService';
import { bf, dayLabel, jmd, rangeLabel } from '../simple/bfUi';
import { CloseButton, ListError, RowsSkeleton, hub } from '../simple/hub/hubParts';
import { useStatements } from './bankCardsData';
import { accountLong, errText } from './bcParts';

export function StatementsTab({ accounts, canEdit, onUpload }: { accounts: MoneyAccount[]; canEdit: boolean; onUpload: () => void }) {
  const q = useStatements();
  const [account, setAccount] = React.useState('');
  const [viewing, setViewing] = React.useState<StatementUpload | null>(null);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const items = (q.data?.items || []).filter((u) => !account || u.accountId === account);
  const older = q.data?.older || [];

  return (
    <div className="space-y-6">
      <section className={`${bf.card} overflow-hidden`}>
        <div className={`px-4 sm:px-6 py-4 border-b ${bf.divider} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
          <h2 className={`${bf.h2} ${bf.text}`}>Uploaded statements</h2>
          <div className="relative sm:w-[280px]">
            <label htmlFor="bc-st-account" className="sr-only">Account</label>
            <select id="bc-st-account" value={account} onChange={(e) => setAccount(e.target.value)} className={`${hub.input} appearance-none pr-10`}>
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{accountLong(a)}</option>
              ))}
            </select>
            <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
          </div>
        </div>
        {q.isLoading ? (
          <RowsSkeleton rows={3} />
        ) : q.isError ? (
          <ListError message={errText(q.error, "Couldn't load statements.")} onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className={`${bf.body} ${bf.muted}`}>No statements uploaded yet.</p>
            {canEdit ? (
              <button type="button" className={bf.btnPrimary} onClick={onUpload}>
                Upload statement
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {items.map((u) => (
              <li key={u.id} className="px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className={`text-[15px] font-semibold ${bf.text}`}>{accountLong(byId.get(u.accountId))}</p>
                  <p className={`${bf.small} ${bf.muted}`}>
                    {u.periodFrom && u.periodTo ? rangeLabel(u.periodFrom, u.periodTo) : u.fileName} · {u.lineCount} payment{u.lineCount === 1 ? '' : 's'}
                    {u.linesSkipped ? ` · ${u.linesSkipped} already saved` : ''}
                  </p>
                </div>
                <div className={`${bf.small} tabular-nums flex gap-4`}>
                  <span className={bf.indigo}>in {jmd(u.moneyIn, true)}</span>
                  <span className={bf.text}>out {jmd(u.moneyOut, true)}</span>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-[13px] font-medium whitespace-nowrap self-start lg:self-auto ${
                    u.balanceCheck === 'ok'
                      ? 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]'
                      : u.balanceCheck === 'off_by'
                        ? 'bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d]'
                        : 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]'
                  }`}
                >
                  {u.balanceCheck === 'ok' ? 'Adds up' : u.balanceCheck === 'off_by' ? `Off by ${jmd(u.offBy, true)}` : 'No balance printed'}
                </span>
                <span className={`${bf.small} ${bf.muted} whitespace-nowrap`}>Uploaded {dayLabel(u.uploadedAt.slice(0, 10))}</span>
                <button type="button" className={`${bf.btn} shrink-0`} disabled={!u.fileUrl} title={u.fileUrl ? undefined : 'The file itself was not kept'} onClick={() => setViewing(u)}>
                  View file
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {older.length ? (
        <section className={`${bf.card} overflow-hidden`}>
          <div className={`px-4 sm:px-6 py-4 border-b ${bf.divider}`}>
            <h2 className={`${bf.h2} ${bf.text}`}>Older uploads — deposits only</h2>
            <p className={`${bf.small} ${bf.muted} mt-1`}>
              Uploaded before Bank &amp; Cards: only the Uber payouts were kept. Upload these months again to see every payment. Each
              one leaves this list once it's uploaded.
            </p>
          </div>
          <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {older.map((o) => (
              <li key={o.id} className={`px-4 sm:px-6 py-3 flex flex-wrap items-center gap-2 ${bf.body} ${bf.text}`}>
                <FileText className={`w-4 h-4 ${bf.muted}`} aria-hidden />
                <span className="font-medium">{o.firstDay ? monthName(o.firstDay) : o.fileName}</span>
                {o.firstDay ? (
                  <>
                    <span className={bf.muted}>·</span>
                    <span className={bf.muted}>{o.fileName}</span>
                  </>
                ) : null}
                <span className={bf.muted}>·</span>
                <span className={bf.muted}>{o.payouts} Uber payout{o.payouts === 1 ? '' : 's'}</span>
                <span className={bf.muted}>·</span>
                <span className={bf.muted}>{o.uploadedAt ? dayLabel(String(o.uploadedAt).slice(0, 10)) : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {viewing?.fileUrl && /^https:\/\//i.test(viewing.fileUrl) ? <FileViewer name={viewing.fileName} url={viewing.fileUrl} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

/** "December 2025" from a YYYY-MM-DD day. */
function monthName(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return names[m - 1] ? `${names[m - 1]} ${y}` : ymd;
}

/** In-app viewer: PDFs in a frame, CSV files as a table. Never a browser pop-up. */
function FileViewer({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const isCsv = /\.csv$/i.test(name);
  const [rows, setRows] = React.useState<string[][] | null>(null);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  React.useEffect(() => {
    if (!isCsv) return;
    let live = true;
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`Could not open the file (${r.status})`))))
      .then((t) => live && setRows(splitCsv(t).slice(0, 500)))
      .catch((e) => live && setError(errText(e, 'Could not open the file.')));
    return () => {
      live = false;
    };
  }, [isCsv, url]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#191c1e]/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="bc-file-title" className={`${bf.card} w-full max-w-[1000px] h-[85vh] flex flex-col`}>
        <div className={`px-5 py-4 border-b ${bf.divider} flex items-center justify-between gap-3`}>
          <h2 id="bc-file-title" className={`text-[16px] font-semibold truncate ${bf.text}`}>{name}</h2>
          <CloseButton onClick={onClose} />
        </div>
        <div className="flex-1 overflow-auto">
          {!isCsv ? (
            <iframe title={name} src={url} className="w-full h-full border-0" />
          ) : error ? (
            <p className={`p-6 ${bf.body} ${bf.red}`}>{error}</p>
          ) : !rows ? (
            <RowsSkeleton rows={6} />
          ) : (
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
                {rows.map((r, i) => (
                  <tr key={i} className={i === 0 ? 'font-semibold' : ''}>
                    {r.map((c, j) => (
                      <td key={j} className={`px-3 py-2 whitespace-nowrap ${bf.text}`}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
