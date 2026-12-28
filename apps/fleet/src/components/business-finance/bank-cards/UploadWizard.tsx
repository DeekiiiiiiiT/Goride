/**
 * Bank & Cards — upload a statement (Stitch phone screens 53–56: full-screen steps with a sticky bottom bar). The file is read in the
 * browser (PDF text / CSV) and is never uploaded or kept; the server checks the lines again, skips
 * ones already saved, sorts, and keeps only the ones for the fleet.
 * After saving, Uber/InDrive payouts are matched to waiting deposit weeks with the same
 * matcher the old Bank Deposits import used (utils/bankStatementMatch.suggestBankMatches).
 */
import React from 'react';
import { toast } from 'sonner';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { AlertTriangle, Check, FileText, FileUp, Plus, XCircle } from 'lucide-react';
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
import { cn } from '../../ui/utils';
import { dayLabel, rangeLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { useDepositWeeks } from './bankCardsData';
import { DriverResultsBody, type DriverResultsNav } from './DriverResults';
import { SignedMoney, accountKindLabel, accountLong, errText } from './bcParts';
import { BcStep, InfoPanel, SelectBox, StepFooter, bc, btn, choiceCls, headingFont, labelCls, rowBtn } from './bcLook';

type Step = 'pick' | 'columns' | 'check' | 'cant_read' | 'deposits' | 'drivers';
const MAX_BYTES = 10 * 1024 * 1024;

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
  nav,
}: {
  accounts: MoneyAccount[];
  initialAccountId?: string;
  onClose: () => void;
  onSaved: () => void;
  onAddAccount: () => void;
  /** Where the driver payments of the saved statement lead. */
  nav: DriverResultsNav;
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
  /** Bring back payments of this file that were left out before. */
  const [again, setAgain] = React.useState(false);
  const [skippedRows, setSkippedRows] = React.useState(0);
  const [checkError, setCheckError] = React.useState('');
  const [savedPeriod, setSavedPeriod] = React.useState<{ from: string; to: string } | null>(null);
  /** The saved statement, when it says something about driver payments. */
  const [driversOf, setDriversOf] = React.useState<string | null>(null);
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

  const checkWithServer = async (st: ParsedStatement, fmt: string, hash = sha, includeLeftOut = false) => {
    setAgain(includeLeftOut);
    setBusy(true);
    setCheckError('');
    try {
      const r = await bankCardsService.saveStatement({ ...statementBody(st, fmt), fileSha256: hash, dryRun: true, ...(includeLeftOut ? { includeLeftOut } : {}) });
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
      const saved = await bankCardsService.saveStatement({ ...statementBody(st, parsed ? st.format : 'csv'), saveAnyway, ...(again ? { includeLeftOut: true } : {}) });
      toast.success('Statement saved');
      onSaved();
      const from = st.periodFrom || st.lines.map((l) => l.postedOn).sort()[0];
      const to = st.periodTo || st.lines.map((l) => l.postedOn).sort().slice(-1)[0];
      setSavedPeriod(from && to ? { from, to } : null);
      const uploadId = account?.kind === 'bank' ? saved.uploadId ?? null : null;
      // The statement is saved: if this can't be read now, it is still under Statements.
      const drivers = uploadId
        ? await Promise.all([bankCardsService.driverResults(uploadId), bankCardsService.notSeen()])
            .then(([r, n]) => r.data.items.length > 0 || n.data.fromDrivers > 0)
            .catch(() => true)
        : false;
      setDriversOf(drivers ? uploadId : null);
      if (from && to && (preview?.found.payouts ?? 0) > 0) setStep('deposits');
      else if (drivers) setStep('drivers');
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

  const title =
    step === 'columns'
      ? 'Tell Roam how to read this file'
      : step === 'check'
        ? 'Check and save'
        : step === 'cant_read'
          ? "We couldn't read this file"
          : step === 'deposits'
            ? 'Confirm deposits'
            : step === 'drivers'
              ? 'Driver payments'
            : 'Upload a statement';
  const stepLine =
    step === 'pick' ? 'Step 1 of 3 · Account and file' : step === 'columns' ? 'Step 2 of 3 · Columns' : step === 'check' ? 'Step 3 of 3 · Check' : undefined;

  return (
    <BcStep title={title} titleId="bc-up-title" subtitle={stepLine} onClose={onClose} locked={busy} size="lg" testId="bc-upload-wizard">
      {step === 'pick' ? (
        <div className="space-y-6">
          <fieldset>
            <legend className={cn(labelCls, 'text-[16px]')}>Which account is this statement for?</legend>
            {active.length === 0 ? (
              <p className={cn(bc.text, bc.body)}>Add the bank account or card first.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {active.map((a) => {
                  const on = accountId === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setAccountId(a.id)}
                      className={cn(
                        'flex min-h-[56px] items-center gap-3 rounded-[16px] border-[1.5px] px-4 py-3 text-left transition',
                        on
                          ? 'border-[#4f46e5] bg-[#eef2ff] dark:border-indigo-400 dark:bg-indigo-950/50'
                          : 'border-[#d7dbe8] bg-white hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-[15px] font-semibold', bc.ink)}>{a.nickname}</span>
                        <span className={cn('block', bc.small, bc.muted)}>
                          {accountKindLabel(a)}
                          {a.last4 ? ` · ••${a.last4}` : ''}
                        </span>
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px]',
                          on ? 'border-[#4f46e5] bg-[#4f46e5] text-white' : 'border-[#c7cde0] dark:border-slate-600',
                        )}
                      >
                        {on ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <button type="button" className={cn(btn.secondary, 'mt-3 w-full sm:w-auto')} onClick={onAddAccount}>
              <Plus className="h-[18px] w-[18px]" aria-hidden />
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
            className={cn(
              'rounded-[24px] border-2 border-dashed px-6 py-8 text-center',
              dragOver ? 'border-[#4f46e5] bg-[#eef2ff]' : 'border-[#d7dbe8] bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-800/40',
            )}
          >
            <span aria-hidden className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
              <FileUp className="h-6 w-6" />
            </span>
            <p className={cn('mt-3 text-[18px] font-bold', bc.ink)} style={headingFont}>Drop your statement here</p>
            <p className={cn(bc.small, bc.muted, 'mt-1')}>PDF from Sagicor online banking, or a CSV file from any bank or card</p>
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
            <button type="button" className={cn(btn.secondary, 'mt-4 w-full sm:w-auto')} onClick={() => inputRef.current?.click()}>
              Choose file
            </button>
          </div>
          {file ? (
            <div className={cn(bc.panel, 'flex items-center gap-3 px-4 py-3')}>
              <FileText className={cn('h-5 w-5 shrink-0', bc.indigo)} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className={cn('truncate text-[15px] font-semibold', bc.ink)}>{file.name}</p>
                <p className={cn(bc.small, bc.muted)}>{Math.max(1, Math.round(file.size / 1024))} KB</p>
              </div>
              <button type="button" className={cn(rowBtn.danger, '!h-11 shrink-0')} onClick={() => setFile(null)}>
                Remove
              </button>
            </div>
          ) : null}
          {!busy && (!accountId || !file) ? (
            <p className={cn(bc.small, bc.muted)}>{!accountId ? 'Pick the account first.' : 'Choose the statement file to go on.'}</p>
          ) : null}
          <Footer>
            <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className={btn.primary} disabled={busy || !file || !accountId} onClick={() => void readFile()}>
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
          again={again}
          onAgain={(on) => {
            const st = parsed || csvStatement;
            if (st) void checkWithServer(st, parsed ? st.format : 'csv', sha, on);
          }}
        />
      ) : null}

      {step === 'cant_read' ? (
        <div className="space-y-5">
          <InfoPanel tone="rose" icon={<XCircle className="h-[18px] w-[18px]" />}>
            {cantRead}
          </InfoPanel>
          <div>
            <p className={labelCls}>Roam can read:</p>
            <ul className={cn('mt-1 list-disc space-y-1 pl-5', bc.text, bc.body)}>
              <li>PDF statements from Sagicor online banking</li>
              <li>CSV files from any bank or card (download "CSV" or "Excel CSV" from online banking)</li>
            </ul>
          </div>
          <Footer>
            <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>
            <button
              type="button"
              className={btn.primary}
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
        <DepositsStep accountId={accountId} period={savedPeriod} fileName={file?.name || ''} onDone={() => (driversOf ? setStep('drivers') : onClose())} onChanged={onSaved} />
      ) : null}

      {step === 'drivers' && driversOf ? (
        <>
          <DriverResultsBody uploadId={driversOf} nav={nav} />
          <Footer>
            <button type="button" className={btn.primary} onClick={onClose}>Done</button>
          </Footer>
        </>
      ) : null}
    </BcStep>
  );
}

/** Each step's bottom buttons: stuck to the bottom of the step while it scrolls. */
function Footer({ children }: { children: React.ReactNode }) {
  return <StepFooter>{children}</StepFooter>;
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
      <label htmlFor={id} className={labelCls}>{label}</label>
      <SelectBox id={id} value={value == null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        {optional ? <option value="">None</option> : null}
        {names.map((n, i) => (
          <option key={i} value={i}>{n}</option>
        ))}
      </SelectBox>
    </div>
  );
  const sample = (statement?.lines || []).slice(0, 3);
  return (
    <div className="space-y-5">
      <p className={cn(bc.text, bc.muted, 'break-all')}>
        {fileName} · {accountLong(account)}
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
        className={cn(btn.secondary, 'w-full sm:w-auto')}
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
        <legend className={labelCls}>Date looks like</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
              className={choiceCls(dateOrder === id, '!text-[14px]')}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className={cn('flex min-h-[44px] items-center gap-3', bc.text, bc.ink)}>
        <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} className="h-5 w-5 accent-[#4f46e5]" />
        The first row is the column names
      </label>
      <div className={cn(bc.panel, 'p-4')}>
        <p className={bc.section} style={headingFont}>How Roam reads it</p>
        {sample.length ? (
          <ul className="mt-3 space-y-2">
            {sample.map((l, i) => (
              <li key={i} className="flex items-center justify-between gap-3 text-[14px]">
                <span className={cn('min-w-0 truncate', bc.ink)}>
                  {dayLabel(l.postedOn)} · {l.description}
                </span>
                <SignedMoney amount={l.amount} />
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('mt-3', bc.text, bc.bad)}>No payments found with these columns. Check the date and amount columns.</p>
        )}
        {statement && statement.skippedRows > 0 ? (
          <p className={cn('mt-3', bc.small, bc.muted)}>{statement.skippedRows} rows had no date or amount and will be left out.</p>
        ) : null}
      </div>
      <Footer>
        <button type="button" className={btn.secondary} onClick={onBack} disabled={busy}>Back</button>
        <button type="button" className={btn.primary} disabled={busy || !sample.length} onClick={onNext}>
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
  again,
  onAgain,
}: {
  account?: MoneyAccount;
  preview: StatementPreview | null;
  error: string;
  skippedRows: number;
  busy: boolean;
  onBack: () => void;
  onSave: (saveAnyway: boolean) => void;
  again: boolean;
  onAgain: (on: boolean) => void;
}) {
  if (!preview) {
    return (
      <div className="space-y-5">
        <InfoPanel tone="rose" icon={<XCircle className="h-[18px] w-[18px]" />}>
          {error || "Roam couldn't check this statement."}
        </InfoPanel>
        <Footer>
          <button type="button" className={btn.secondary} onClick={onBack}>Back</button>
        </Footer>
      </div>
    );
  }
  const offBy = preview.balance.state === 'off_by';
  const f = preview.found;
  const leftOut = preview.leftOut || 0;
  const nothingNew = preview.lineCount - preview.skipped - (again ? 0 : leftOut) <= 0;
  const rows: Array<[string, string]> = [
    [`${f.payouts} platform payout${f.payouts === 1 ? '' : 's'}`, f.linked ? 'Some match deposit weeks' : 'Confirm deposit weeks next'],
    [`${f.linked} already in your books`, 'Fuel, tolls, bills and weeks'],
    [`${f.suggested} Roam has a rule or match for`, 'Suggested'],
    [`${f.transfers} transfer${f.transfers === 1 ? '' : 's'}`, 'Card payments'],
    [`${f.toReview} to review`, 'Needs category'],
  ];
  if (f.driverLinked || f.driverToConfirm) rows.push(['Driver payments', `${f.driverLinked || 0} linked, ${f.driverToConfirm || 0} to confirm`]);
  if (f.notBusiness) rows.push([`${f.notBusiness} not for the fleet`, 'Not saved']);
  if (f.income) rows.push([`${f.income} other business income`, 'Marked by you (bank interest is not business)']);
  return (
    <div className="space-y-5">
      <dl className={cn(bc.panel, 'divide-y divide-[#e9ecf5] px-4 dark:divide-slate-700')}>
        <Fact label="Account" value={accountLong(account)} />
        <Fact label="Dates" value={preview.periodFrom && preview.periodTo ? rangeLabel(preview.periodFrom, preview.periodTo) : '—'} />
        <Fact label="Payments found" value={String(preview.lineCount)} />
        <Fact label="Money in" value={jd(preview.moneyIn)} />
        <Fact label="Money out" value={jd(preview.moneyOut)} />
      </dl>
      {preview.balance.state === 'ok' ? (
        <InfoPanel tone="emerald" icon={<Check className="h-[18px] w-[18px]" />}>
          Adds up. Opening balance {jd(preview.openingBalance)} + these payments = closing balance {jd(preview.closingBalance)}.
        </InfoPanel>
      ) : offBy ? (
        <InfoPanel tone="amber" icon={<AlertTriangle className="h-[18px] w-[18px]" />}>
          Off by {jd(preview.balance.offBy)}. The payments Roam read don't add up to the closing balance, so a line may be missing. Save anyway only if you're sure.
        </InfoPanel>
      ) : (
        <p className={cn(bc.text, bc.muted)}>This file has no opening and closing balance, so Roam can't check the total.</p>
      )}
      {preview.skipped > 0 ? (
        <p className={cn(bc.text, bc.muted)}>
          {preview.skipped} payment{preview.skipped === 1 ? ' is' : 's are'} already saved from another statement and will be skipped.
        </p>
      ) : null}
      {skippedRows > 0 ? <p className={cn(bc.text, bc.muted)}>{skippedRows} rows had no date or amount and were left out.</p> : null}
      <div className={cn(bc.card, 'overflow-hidden')}>
        <p className={cn(bc.section, 'px-4 pt-4')} style={headingFont}>What Roam found</p>
        <ul className={cn(bc.rows, 'mt-2')}>
          {rows.map(([a, b]) => (
            <li key={a} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className={cn('text-[15px] font-semibold', bc.ink)}>{a}</span>
              <span className={cn(bc.small, bc.muted)}>{b}</span>
            </li>
          ))}
        </ul>
      </div>
      {leftOut ? (
        <div className={cn(bc.panel, 'flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between')}>
          <p className={cn(bc.text, bc.ink)}>
            {again
              ? `${leftOut} payment${leftOut === 1 ? '' : 's'} you removed before will come back to To review.`
              : `You removed ${leftOut} payment${leftOut === 1 ? '' : 's'} of this file before. ${leftOut === 1 ? 'It stays' : 'They stay'} out.`}
          </p>
          <button type="button" className={cn(rowBtn.secondary, 'shrink-0')} disabled={busy} onClick={() => onAgain(!again)}>
            {again ? 'Leave out' : 'Bring back'}
          </button>
        </div>
      ) : null}
      {nothingNew ? <p className={cn(bc.text, bc.muted)}>Nothing new to add from this file.</p> : null}
      <Footer>
        <button type="button" className={btn.secondary} onClick={onBack} disabled={busy}>{offBy ? 'Cancel' : 'Back'}</button>
        {nothingNew ? null : (
          <button type="button" className={btn.primary} disabled={busy} onClick={() => onSave(offBy)}>
            {busy ? 'Saving…' : offBy ? 'Save anyway' : 'Save statement'}
          </button>
        )}
      </Footer>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <dt className={cn(bc.text, bc.muted)}>{label}</dt>
      <dd className={cn('text-right text-[15px] font-semibold tabular-nums', bc.ink)}>{value}</dd>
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
    <div className="space-y-5">
      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading the payouts…">
          <div className={cn(bc.skeleton, 'h-16 w-full')} />
          <div className={cn(bc.skeleton, 'h-16 w-full')} />
        </div>
      ) : loadError || weeks.error ? (
        <InfoPanel tone="rose">{loadError || "Couldn't load the deposit weeks."} You can confirm them on the Deposits tab.</InfoPanel>
      ) : matches.length === 0 ? (
        <p className={cn(bc.text, bc.body)}>No payout matched a waiting week exactly. You can confirm them on the Deposits tab.</p>
      ) : (
        <>
          <p className={cn(bc.text, bc.body)}>These payouts match the amount Roam expected for a week. Tick off any that are wrong.</p>
          <ul className="space-y-3">
            {matches.map((m, i) => {
              const out = skip.has(i);
              return (
                <li key={i} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center', out && 'opacity-50')}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className={cn('text-[15px] font-semibold', bc.ink)}>
                        {fleetBankPlatformLabel(m.target.platform)} · week of {dayLabel(m.target.weekStartYmd)}
                      </p>
                      <SignedMoney amount={m.line.amount} className="text-[15px]" />
                    </div>
                    <p className={cn(bc.small, bc.muted)}>
                      Paid in {dayLabel(m.line.dateYmd)} · expected {jd(m.target.expected)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={cn(rowBtn.secondary, 'shrink-0 self-end sm:self-auto')}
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
        <button type="button" className={btn.secondary} onClick={onDone} disabled={busy}>
          {matches.length ? 'Not now' : 'Done'}
        </button>
        {matches.length ? (
          <button type="button" className={btn.primary} disabled={busy || skip.size >= matches.length} onClick={() => void confirm()}>
            {busy ? 'Confirming…' : `Confirm ${matches.length - skip.size}`}
          </button>
        ) : null}
      </Footer>
    </div>
  );
}
