/**
 * Bank & Cards — upload a statement (Stitch screens 7, 8, 9, 10). The file is read in the
 * browser (PDF text / CSV); the server checks it again, skips lines already saved and sorts.
 * After saving, Uber/InDrive payouts are matched to waiting deposit weeks with the same
 * matcher the old Bank Deposits import used (utils/bankStatementMatch.suggestBankMatches).
 */
import React from 'react';
import { toast } from 'sonner';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { AlertTriangle, Check, ChevronDown, FileText, Upload, XCircle } from 'lucide-react';
import {
  csvToStatement,
  guessCsvColumns,
  parseStatementPdfText,
  splitCsv,
  isUberPayout,
  isInDrivePayout,
  type CsvColumns,
  type DateOrder,
  type ParsedStatement,
} from '@roam/finance-core';
import {
  BankCardsError,
  bankCardsService,
  type MoneyAccount,
  type StatementLine,
  type StatementPreview,
} from '../../../services/bankCardsService';
import { api } from '../../../services/api';
import { useAuth } from '../../auth/AuthContext';
import { extractPdfPlainText } from '../../../utils/sagicorBankPdf';
import { suggestBankMatches, type BankMatchSuggestion } from '../../../utils/bankStatementMatch';
import { fleetBankPlatformLabel } from '../../../utils/fleetBankReceive';
import { bf, dayLabel, jmd, rangeLabel } from '../simple/bfUi';
import { CloseButton, HubDialog, StepBar, hub } from '../simple/hub/hubParts';
import { useDepositWeeks } from './bankCardsData';
import { SignedMoney, accountKindLabel, accountLong, errText } from './bcParts';

type Step = 'pick' | 'columns' | 'check' | 'cant_read' | 'deposits';
const MAX_BYTES = 10 * 1024 * 1024;
const select = `${hub.input} appearance-none pr-10`;

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function monday(ymd: string): string {
  return format(startOfWeek(parseISO(ymd), { weekStartsOn: 1 }), 'yyyy-MM-dd');
}

export function UploadWizard({
  accounts,
  initialAccountId,
  onClose,
  onSaved,
  onAddAccount,
}: {
  accounts: MoneyAccount[];
  initialAccountId?: string;
  onClose: () => void;
  onSaved: () => void;
  onAddAccount: () => void;
}) {
  const active = accounts.filter((a) => a.isActive);
  const [step, setStep] = React.useState<Step>('pick');
  const [accountId, setAccountId] = React.useState(initialAccountId || (active.length === 1 ? active[0].id : ''));
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [cantRead, setCantRead] = React.useState('');
  const [sha, setSha] = React.useState('');
  const [parsed, setParsed] = React.useState<ParsedStatement | null>(null);
  const [csvRows, setCsvRows] = React.useState<string[][]>([]);
  const [cols, setCols] = React.useState<CsvColumns | null>(null);
  const [dateOrder, setDateOrder] = React.useState<DateOrder>('dmy');
  const [hasHeader, setHasHeader] = React.useState(true);
  const [preview, setPreview] = React.useState<StatementPreview | null>(null);
  const [skippedRows, setSkippedRows] = React.useState(0);
  const [checkError, setCheckError] = React.useState('');
  const [savedPeriod, setSavedPeriod] = React.useState<{ from: string; to: string } | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const account = accounts.find((a) => a.id === accountId);

  const csvStatement = React.useMemo(() => {
    if (!cols || !csvRows.length) return null;
    return csvToStatement(csvRows, cols, { hasHeader, dateOrder });
  }, [csvRows, cols, hasHeader, dateOrder]);

  const statementBody = (st: ParsedStatement, fmt: string) => ({
    accountId,
    fileName: file?.name || 'statement',
    fileSha256: sha,
    format: fmt,
    periodFrom: st.periodFrom,
    periodTo: st.periodTo,
    openingBalance: st.openingBalance,
    closingBalance: st.closingBalance,
    lines: st.lines.map((l) => ({ postedOn: l.postedOn, description: l.description, amount: l.amount, runningBalance: l.runningBalance })),
  });

  const checkWithServer = async (st: ParsedStatement, fmt: string, hash = sha) => {
    setBusy(true);
    setCheckError('');
    try {
      const r = await bankCardsService.saveStatement({ ...statementBody(st, fmt), fileSha256: hash, dryRun: true });
      setPreview(r.preview);
    } catch (e) {
      if (e instanceof BankCardsError && e.payload.error === 'OFF_BY' && e.payload.preview) {
        setPreview(e.payload.preview as StatementPreview);
      } else {
        setPreview(null);
        setCheckError(errText(e, "Roam couldn't check this statement."));
      }
    } finally {
      setStep('check');
      setBusy(false);
    }
  };

  const readFile = async () => {
    if (!file || !accountId) return;
    setBusy(true);
    try {
      const name = file.name.toLowerCase();
      if (file.size > MAX_BYTES) {
        setCantRead(`"${file.name}" is too big (over 10 MB).`);
        setStep('cant_read');
        return;
      }
      const buf = await file.arrayBuffer();
      const hash = await sha256Hex(buf);
      setSha(hash);
      if (name.endsWith('.pdf') || file.type === 'application/pdf') {
        const text = await extractPdfPlainText(buf);
        const st = parseStatementPdfText(text);
        if (!st.lines.length) {
          setCantRead(
            st.format === 'unknown'
              ? `Roam doesn't know the layout of "${file.name}" yet.`
              : `Roam found no payments in "${file.name}".`,
          );
          setStep('cant_read');
          return;
        }
        setParsed(st);
        setSkippedRows(0);
        await checkWithServer(st, st.format, hash);
        return;
      }
      if (name.endsWith('.csv') || file.type === 'text/csv') {
        const rows = splitCsv(new TextDecoder().decode(buf)).filter((r) => r.some((c) => c.trim()));
        if (rows.length < 2) {
          setCantRead(`"${file.name}" has no rows Roam can read.`);
          setStep('cant_read');
          return;
        }
        setCsvRows(rows);
        setCols(guessCsvColumns(rows[0]));
        setStep('columns');
        return;
      }
      const picture = /\.(jpe?g|png|heic|webp|gif)$/.test(name);
      setCantRead(picture ? `"${file.name}" is a picture. Roam needs the statement file itself.` : `Roam can't read "${file.name}".`);
      setStep('cant_read');
    } catch (e) {
      setCantRead(errText(e, `Roam couldn't open "${file.name}".`));
      setStep('cant_read');
    } finally {
      setBusy(false);
    }
  };

  const save = async (saveAnyway: boolean) => {
    const st = parsed || csvStatement;
    if (!st || !file) return;
    setBusy(true);
    try {
      let fileUrl: string | null = null;
      try {
        const up = (await api.uploadFile(file)) as { url?: string };
        fileUrl = up?.url || null;
      } catch {
        fileUrl = null; // the statement still saves; only the View file button is missing
      }
      await bankCardsService.saveStatement({ ...statementBody(st, parsed ? st.format : 'csv'), fileUrl, saveAnyway });
      toast.success('Statement saved');
      onSaved();
      const from = st.periodFrom || st.lines.map((l) => l.postedOn).sort()[0];
      const to = st.periodTo || st.lines.map((l) => l.postedOn).sort().slice(-1)[0];
      setSavedPeriod(from && to ? { from, to } : null);
      if (from && to && (preview?.found.payouts ?? 0) > 0) setStep('deposits');
      else onClose();
    } catch (e) {
      toast.error(errText(e, "The statement wasn't saved. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = (f: File | null | undefined) => {
    if (f) setFile(f);
  };

  return (
    <HubDialog labelledBy="bc-up-title" onClose={onClose} busy={busy} width="max-w-[720px]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="bc-up-title" className={`${bf.h2} ${bf.text}`}>
            {step === 'columns'
              ? 'Tell Roam how to read this file'
              : step === 'check'
                ? 'Check and save'
                : step === 'cant_read'
                  ? "We couldn't read this file"
                  : step === 'deposits'
                    ? 'Confirm deposits'
                    : 'Upload a statement'}
          </h2>
          {step !== 'cant_read' && step !== 'deposits' ? (
            <div className="mt-2">
              <StepBar step={step === 'pick' ? 1 : step === 'columns' ? 2 : 3} of={3} label={step === 'pick' ? 'Account and file' : step === 'columns' ? 'Columns' : 'Check'} />
            </div>
          ) : null}
        </div>
        <CloseButton onClick={onClose} disabled={busy} />
      </div>

      {step === 'pick' ? (
        <div className="mt-6 space-y-6">
          <fieldset>
            <legend className={hub.fieldLabel}>Which account is this statement for?</legend>
            {active.length === 0 ? (
              <p className={`${bf.body} ${bf.muted}`}>Add the bank account or card first.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {active.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={accountId === a.id}
                    onClick={() => setAccountId(a.id)}
                    className={`min-h-[56px] text-left px-4 py-3 rounded-xl border ${accountId === a.id ? 'border-[#4f46e5] ring-2 ring-[#e2dfff] dark:ring-[#1e1b4b]' : 'border-[#c7c4d8] dark:border-[#2a2a35]'} bg-[#ffffff] dark:bg-[#16161f]`}
                  >
                    <span className={`block text-[15px] font-semibold ${bf.text}`}>{a.nickname}</span>
                    <span className={`block ${bf.small} ${bf.muted}`}>
                      {accountKindLabel(a)}
                      {a.last4 ? ` · ••${a.last4}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <button type="button" className={`${bf.btn} mt-3`} onClick={onAddAccount}>
              Add an account
            </button>
          </fieldset>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pickFile(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-xl border-2 border-dashed px-6 py-8 text-center ${dragOver ? 'border-[#4f46e5] bg-[#e2dfff]/40' : 'border-[#c7c4d8] dark:border-[#2a2a35]'}`}
          >
            <Upload className={`w-8 h-8 mx-auto ${bf.indigo}`} aria-hidden />
            <p className={`mt-3 text-[16px] font-semibold ${bf.text}`}>Drop your statement here</p>
            <p className={`${bf.small} ${bf.muted} mt-1`}>PDF from Sagicor online banking, or a CSV file from any bank or card</p>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.csv,application/pdf,text/csv"
              className="sr-only"
              aria-label="Choose statement file"
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button type="button" className={`${bf.btn} mt-4`} onClick={() => inputRef.current?.click()}>
              Choose file
            </button>
          </div>
          {file ? (
            <div className={`flex items-center gap-3 rounded-xl border ${bf.divider} px-4 py-3`}>
              <FileText className={`w-5 h-5 ${bf.indigo}`} aria-hidden />
              <div className="flex-1 min-w-0">
                <p className={`text-[14px] font-semibold truncate ${bf.text}`}>{file.name}</p>
                <p className={`${bf.small} ${bf.muted}`}>{Math.max(1, Math.round(file.size / 1024))} KB</p>
              </div>
              <button type="button" className={bf.btn} onClick={() => setFile(null)}>
                Remove
              </button>
            </div>
          ) : null}
          <Footer>
            <button type="button" className={bf.btn} onClick={onClose}>Cancel</button>
            <button type="button" className={bf.btnPrimary} disabled={busy || !file || !accountId} onClick={() => void readFile()}>
              {busy ? 'Reading…' : 'Continue'}
            </button>
          </Footer>
        </div>
      ) : null}

      {step === 'columns' && cols ? (
        <ColumnsStep
          fileName={file?.name || ''}
          account={account}
          header={csvRows[0] || []}
          cols={cols}
          setCols={setCols}
          dateOrder={dateOrder}
          setDateOrder={setDateOrder}
          hasHeader={hasHeader}
          setHasHeader={setHasHeader}
          statement={csvStatement}
          busy={busy}
          onBack={() => setStep('pick')}
          onNext={() => {
            if (!csvStatement || !csvStatement.lines.length) return toast.error('Roam found no payments with these columns.');
            setParsed(null);
            setSkippedRows(csvStatement.skippedRows);
            void checkWithServer(csvStatement, 'csv');
          }}
        />
      ) : null}

      {step === 'check' ? (
        <CheckStep
          account={account}
          preview={preview}
          error={checkError}
          skippedRows={skippedRows}
          busy={busy}
          onBack={() => setStep(csvRows.length && !parsed ? 'columns' : 'pick')}
          onSave={(anyway) => void save(anyway)}
        />
      ) : null}

      {step === 'cant_read' ? (
        <div className="mt-6 space-y-5">
          <p className={`flex items-start gap-3 ${bf.body} ${bf.text}`}>
            <XCircle className={`w-5 h-5 mt-0.5 shrink-0 ${bf.red}`} aria-hidden />
            {cantRead}
          </p>
          <div>
            <p className={`${bf.label} ${bf.text}`}>Roam can read:</p>
            <ul className={`mt-2 space-y-1 list-disc pl-5 ${bf.body} ${bf.muted}`}>
              <li>PDF statements from Sagicor online banking</li>
              <li>CSV files from any bank or card (download "CSV" or "Excel CSV" from online banking)</li>
            </ul>
          </div>
          <Footer>
            <button type="button" className={bf.btn} onClick={onClose}>Cancel</button>
            <button
              type="button"
              className={bf.btnPrimary}
              onClick={() => {
                setFile(null);
                setStep('pick');
              }}
            >
              Try another file
            </button>
          </Footer>
        </div>
      ) : null}

      {step === 'deposits' && savedPeriod ? (
        <DepositsStep accountId={accountId} period={savedPeriod} fileName={file?.name || ''} onDone={onClose} onChanged={onSaved} />
      ) : null}
    </HubDialog>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return <div className={`pt-5 border-t ${bf.divider} flex flex-col-reverse sm:flex-row sm:justify-end gap-3`}>{children}</div>;
}

/* ───────────────────────────── CSV columns (screen 8) ───────────────────────────── */

function ColumnsStep({
  fileName,
  account,
  header,
  cols,
  setCols,
  dateOrder,
  setDateOrder,
  hasHeader,
  setHasHeader,
  statement,
  busy,
  onBack,
  onNext,
}: {
  fileName: string;
  account?: MoneyAccount;
  header: string[];
  cols: CsvColumns;
  setCols: (c: CsvColumns) => void;
  dateOrder: DateOrder;
  setDateOrder: (d: DateOrder) => void;
  hasHeader: boolean;
  setHasHeader: (v: boolean) => void;
  statement: (ParsedStatement & { skippedRows: number }) | null;
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const oneAmount = cols.amount != null;
  const names = header.map((h, i) => (hasHeader && h.trim() ? h.trim() : `Column ${i + 1}`));
  const pick = (id: string, label: string, value: number | null, onChange: (v: number | null) => void, optional = false) => (
    <div>
      <label htmlFor={id} className={hub.fieldLabel}>{label}</label>
      <div className="relative">
        <select id={id} value={value == null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} className={select}>
          {optional ? <option value="">None</option> : null}
          {names.map((n, i) => (
            <option key={i} value={i}>{n}</option>
          ))}
        </select>
        <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
      </div>
    </div>
  );
  const sample = (statement?.lines || []).slice(0, 3);
  return (
    <div className="mt-6 space-y-5">
      <p className={`${bf.body} ${bf.muted}`}>
        {fileName} · {accountLong(account)}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {pick('bc-col-date', 'Date', cols.date, (v) => setCols({ ...cols, date: v ?? 0 }))}
        {pick('bc-col-desc', 'Description', cols.description, (v) => setCols({ ...cols, description: v }), true)}
        {oneAmount ? (
          pick('bc-col-amount', 'Amount (money out is minus)', cols.amount, (v) => setCols({ ...cols, amount: v }))
        ) : (
          <>
            {pick('bc-col-out', 'Money out', cols.moneyOut, (v) => setCols({ ...cols, moneyOut: v }), true)}
            {pick('bc-col-in', 'Money in', cols.moneyIn, (v) => setCols({ ...cols, moneyIn: v }), true)}
          </>
        )}
        {pick('bc-col-bal', 'Balance (optional)', cols.balance, (v) => setCols({ ...cols, balance: v }), true)}
      </div>
      <button
        type="button"
        className={bf.btn}
        onClick={() =>
          setCols(
            oneAmount
              ? { ...cols, amount: null, moneyOut: cols.amount, moneyIn: null }
              : { ...cols, amount: cols.moneyOut ?? cols.moneyIn ?? 0, moneyOut: null, moneyIn: null },
          )
        }
      >
        {oneAmount ? 'Use Money out and Money in columns instead' : 'Use one Amount column instead'}
      </button>
      <fieldset>
        <legend className={hub.fieldLabel}>Date looks like</legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              ['dmy', 'Day/Month/Year (31/12/2026)'],
              ['mdy', 'Month/Day/Year (12/31/2026)'],
              ['ymd', 'Year-Month-Day (2026-12-31)'],
            ] as Array<[DateOrder, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={dateOrder === id}
              onClick={() => setDateOrder(id)}
              className={`min-h-[44px] px-3 rounded-lg border text-[13px] font-medium ${dateOrder === id ? 'bg-[#4f46e5] text-[#ffffff] border-[#4f46e5]' : `border-[#c7c4d8] dark:border-[#2a2a35] ${bf.text}`}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className={`flex items-center gap-3 min-h-[44px] ${bf.body} ${bf.text}`}>
        <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} className="w-5 h-5 accent-[#4f46e5]" />
        The first row is the column names
      </label>
      <div className={`rounded-xl border ${bf.divider} p-4`}>
        <p className={hub.sectionHead}>How Roam reads it</p>
        {sample.length ? (
          <ul className="mt-3 space-y-2">
            {sample.map((l, i) => (
              <li key={i} className="flex items-center justify-between gap-3 text-[14px]">
                <span className={`truncate ${bf.text}`}>
                  {dayLabel(l.postedOn)} · {l.description}
                </span>
                <SignedMoney amount={l.amount} />
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-3 ${bf.body} ${bf.red}`}>No payments found with these columns. Check the date and amount columns.</p>
        )}
        {statement && statement.skippedRows > 0 ? (
          <p className={`mt-3 ${bf.small} ${bf.muted}`}>{statement.skippedRows} rows had no date or amount and will be left out.</p>
        ) : null}
      </div>
      <Footer>
        <button type="button" className={bf.btn} onClick={onBack} disabled={busy}>Back</button>
        <button type="button" className={bf.btnPrimary} disabled={busy || !sample.length} onClick={onNext}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </Footer>
    </div>
  );
}

/* ───────────────────────────── check and save (screen 9) ───────────────────────────── */

function CheckStep({
  account,
  preview,
  error,
  skippedRows,
  busy,
  onBack,
  onSave,
}: {
  account?: MoneyAccount;
  preview: StatementPreview | null;
  error: string;
  skippedRows: number;
  busy: boolean;
  onBack: () => void;
  onSave: (saveAnyway: boolean) => void;
}) {
  if (!preview) {
    return (
      <div className="mt-6 space-y-5">
        <p className={`flex items-start gap-3 ${bf.body} ${bf.text}`}>
          <XCircle className={`w-5 h-5 mt-0.5 shrink-0 ${bf.red}`} aria-hidden />
          {error || "Roam couldn't check this statement."}
        </p>
        <Footer>
          <button type="button" className={bf.btn} onClick={onBack}>Back</button>
        </Footer>
      </div>
    );
  }
  const offBy = preview.balance.state === 'off_by';
  const f = preview.found;
  const rows: Array<[string, string]> = [
    [`${f.payouts} platform payout${f.payouts === 1 ? '' : 's'}`, f.linked ? 'Some match deposit weeks' : 'Confirm deposit weeks next'],
    [`${f.linked} already in your books`, 'Fuel, tolls, bills and weeks'],
    [`${f.suggested} Roam has a rule or match for`, 'Suggested'],
    [`${f.transfers} transfer${f.transfers === 1 ? '' : 's'}`, 'Card payments'],
    [`${f.toReview} to review`, 'Needs category'],
  ];
  if (f.notBusiness) rows.push([`${f.notBusiness} not business`, 'From your rules']);
  if (f.income) rows.push([`${f.income} other business income`, 'Marked by you (bank interest is not business)']);
  return (
    <div className="mt-6 space-y-5">
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <Fact label="Account" value={accountLong(account)} wide />
        <Fact label="Dates" value={preview.periodFrom && preview.periodTo ? rangeLabel(preview.periodFrom, preview.periodTo) : '—'} wide />
        <Fact label="Payments found" value={String(preview.lineCount)} />
        <Fact label="Money in" value={jmd(preview.moneyIn, true)} />
        <Fact label="Money out" value={jmd(preview.moneyOut, true)} />
      </dl>
      {preview.balance.state === 'ok' ? (
        <p className="flex items-start gap-3 rounded-xl px-4 py-3 bg-[#85f8c4]/40 text-[#191c1e] dark:bg-[#003d29] dark:text-[#f8fafc] text-[14px]">
          <Check className={`w-[18px] h-[18px] mt-0.5 shrink-0 ${bf.green}`} aria-hidden />
          Adds up. Opening balance {jmd(preview.openingBalance, true)} + these payments = closing balance {jmd(preview.closingBalance, true)}.
        </p>
      ) : offBy ? (
        <p className="flex items-start gap-3 rounded-xl px-4 py-3 bg-[#fef3c7] text-[#92400e] dark:bg-[#3a2a0a] dark:text-[#fcd34d] text-[14px]">
          <AlertTriangle className="w-[18px] h-[18px] mt-0.5 shrink-0" aria-hidden />
          Off by {jmd(preview.balance.offBy, true)}. The payments Roam read don't add up to the closing balance, so a line may be missing. Save anyway only if you're sure.
        </p>
      ) : (
        <p className={`${bf.body} ${bf.muted}`}>This file has no opening and closing balance, so Roam can't check the total.</p>
      )}
      {preview.skipped > 0 ? (
        <p className={`${bf.body} ${bf.muted}`}>
          {preview.skipped} payment{preview.skipped === 1 ? ' is' : 's are'} already saved from another statement and will be skipped.
        </p>
      ) : null}
      {skippedRows > 0 ? <p className={`${bf.body} ${bf.muted}`}>{skippedRows} rows had no date or amount and were left out.</p> : null}
      <div className={`rounded-xl border ${bf.divider}`}>
        <p className={`${hub.sectionHead} px-4 pt-4`}>What Roam found</p>
        <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35] mt-2">
          {rows.map(([a, b]) => (
            <li key={a} className="px-4 py-3 flex items-center justify-between gap-3">
              <span className={`text-[14px] font-semibold ${bf.text}`}>{a}</span>
              <span className={`${bf.small} ${bf.muted}`}>{b}</span>
            </li>
          ))}
        </ul>
      </div>
      <Footer>
        <button type="button" className={bf.btn} onClick={onBack} disabled={busy}>{offBy ? 'Cancel' : 'Back'}</button>
        {preview.lineCount - preview.skipped <= 0 ? null : (
          <button type="button" className={bf.btnPrimary} disabled={busy} onClick={() => onSave(offBy)}>
            {busy ? 'Saving…' : offBy ? 'Save anyway' : 'Save statement'}
          </button>
        )}
      </Footer>
      {preview.lineCount - preview.skipped <= 0 ? <p className={`${bf.body} ${bf.muted}`}>Every payment in this file is already saved. Nothing new to add.</p> : null}
    </div>
  );
}

function Fact({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2 sm:col-span-3' : ''}>
      <dt className={`${bf.small} ${bf.muted}`}>{label}</dt>
      <dd className={`text-[15px] font-semibold tabular-nums ${bf.text}`}>{value}</dd>
    </div>
  );
}

/* ───────────────────────────── confirm deposits (after save) ───────────────────────────── */

function DepositsStep({
  accountId,
  period,
  fileName,
  onDone,
  onChanged,
}: {
  accountId: string;
  period: { from: string; to: string };
  fileName: string;
  onDone: () => void;
  onChanged: () => void;
}) {
  const { organizationId } = useAuth();
  const fromMonday = monday(format(addDays(parseISO(period.from), -14), 'yyyy-MM-dd'));
  const toMonday = monday(period.to);
  const weeks = useDepositWeeks(fromMonday, toMonday);
  const [payouts, setPayouts] = React.useState<StatementLine[] | null>(null);
  const [loadError, setLoadError] = React.useState('');
  const [skip, setSkip] = React.useState<Set<number>>(new Set());
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    bankCardsService
      .lines({ from: period.from, to: period.to, account: accountId, status: 'to_review', limit: 100 })
      .then((r) => live && setPayouts(r.items.filter((l) => l.amount > 0 && (l.kind === 'payout' || isUberPayout(l.description) || isInDrivePayout(l.description)))))
      .catch((e) => live && setLoadError(errText(e, "Couldn't load the payouts.")));
    return () => {
      live = false;
    };
  }, [accountId, period.from, period.to]);

  const matches: BankMatchSuggestion[] = React.useMemo(() => {
    if (!payouts?.length || weeks.isLoading) return [];
    return suggestBankMatches(
      payouts.map((l, i) => ({ lineIndex: i, dateYmd: l.postedOn, amount: l.amount, description: l.description, raw: [] })),
      weeks.rows,
    );
  }, [payouts, weeks.rows, weeks.isLoading]);

  const confirm = async () => {
    setBusy(true);
    let ok = 0;
    let failed = 0;
    let unlinked = 0;
    for (let i = 0; i < matches.length; i++) {
      if (skip.has(i)) continue;
      const m = matches[i];
      const line = payouts![m.line.lineIndex];
      try {
        await api.upsertFleetBankConfirm({
          organizationId: organizationId || undefined,
          weekStartYmd: m.target.weekStartYmd,
          amountReceived: line.amount,
          expectedAmount: m.target.expected,
          confirmMethod: 'statement',
          bankDateYmd: line.postedOn,
          statementFileName: fileName || undefined,
          platform: m.target.platform,
        });
      } catch {
        failed++;
        continue;
      }
      ok++;
      try {
        await bankCardsService.link(line.id, 'deposit_week', `${m.target.weekStartYmd}|${m.target.platform}`);
      } catch {
        unlinked++;
      }
    }
    setBusy(false);
    if (ok) toast.success(`${ok} deposit week${ok === 1 ? '' : 's'} confirmed`);
    if (failed) toast.error(`${failed} could not be confirmed. Do them on the Deposits tab.`);
    if (unlinked) toast.message(`${unlinked} payout${unlinked === 1 ? '' : 's'} stayed in To review. Link them from the payment panel.`);
    onChanged();
    onDone();
  };

  const loading = payouts == null && !loadError ? true : weeks.isLoading;
  return (
    <div className="mt-6 space-y-5">
      {loading ? (
        <div className="space-y-3" aria-hidden>
          <div className={`${bf.skeleton} h-12 w-full`} />
          <div className={`${bf.skeleton} h-12 w-full`} />
        </div>
      ) : loadError || weeks.error ? (
        <p className={`${bf.body} ${bf.red}`}>{loadError || "Couldn't load the deposit weeks."} You can confirm them on the Deposits tab.</p>
      ) : matches.length === 0 ? (
        <p className={`${bf.body} ${bf.muted}`}>No payout matched a waiting week exactly. You can confirm them on the Deposits tab.</p>
      ) : (
        <>
          <p className={`${bf.body} ${bf.muted}`}>These payouts match the amount Roam expected for a week. Tick off any that are wrong.</p>
          <ul className={`rounded-xl border ${bf.divider} divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]`}>
            {matches.map((m, i) => {
              const out = skip.has(i);
              return (
                <li key={i} className={`px-4 py-3 flex items-center gap-3 ${out ? 'opacity-50' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <p className={`text-[14px] font-semibold ${bf.text}`}>
                      {fleetBankPlatformLabel(m.target.platform)} · week of {dayLabel(m.target.weekStartYmd)}
                    </p>
                    <p className={`${bf.small} ${bf.muted}`}>
                      Paid in {dayLabel(m.line.dateYmd)} · expected {jmd(m.target.expected, true)}
                    </p>
                  </div>
                  <SignedMoney amount={m.line.amount} className="text-[14px]" />
                  <button
                    type="button"
                    className={`${bf.btn} shrink-0`}
                    onClick={() =>
                      setSkip((prev) => {
                        const n = new Set(prev);
                        if (n.has(i)) n.delete(i);
                        else n.add(i);
                        return n;
                      })
                    }
                  >
                    {out ? 'Put back' : 'Leave out'}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Footer>
        <button type="button" className={bf.btn} onClick={onDone} disabled={busy}>
          {matches.length ? 'Not now' : 'Done'}
        </button>
        {matches.length ? (
          <button type="button" className={bf.btnPrimary} disabled={busy || skip.size >= matches.length} onClick={() => void confirm()}>
            {busy ? 'Confirming…' : `Confirm ${matches.length - skip.size}`}
          </button>
        ) : null}
      </Footer>
    </div>
  );
}
