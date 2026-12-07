/**
 * Platform Admin — JAA Gas Cards: programs, org-scoped cards, master CSV fan-out, unmatched queue.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CreditCard, Upload, Building2, AlertCircle, Loader2, CheckCircle2, Trash2, Link2, Clock, Wallet } from 'lucide-react';
import { GasCardsProvidersTab } from './GasCardsProvidersTab';
import { GasCardsFleetsTab } from './GasCardsFleetsTab';
import { parseJaaStatementSummary } from './jaaStatementSummaryXls';
import { ReconExternalQueuePanel } from './ReconExternalQueuePanel';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@roam/ui';
import {
  JaaCsvImportWizard,
  type JaaCsvImportPreview,
  type JaaPreviewUnmatched,
} from './JaaCsvImportWizard';
import {
  fleetCustomerOpsApi,
  type FleetFuelCard,
  type JaaCsvImport,
  type JaaProgram,
  type JaaUnmatchedRow,
} from '../services/fleetCustomerOpsApi';
import type { FuelEntry } from '../types/fuel';
import {
  isJaaRawFuelCsv,
  parseJaaTransDate,
  processJaaRawFuelData,
  type ParsedRow,
} from './jaaRawFuelCsvParser';
import { findFuelCardByCode, normalizeFuelCardCode } from './fuelCardMatch';
import {
  isJaaStatementDetailsSheet,
  isJaaStatementSummarySheet,
  jaaStatementDetailsToRawRows,
} from './jaaStatementDetailsXls';
import {
  buildJaaMatchUpdates,
  collectJaaStatementReceiptNumbers,
  isJaaStatementLedgerRow,
} from '@roam/roam-shared';

/** Monday (yyyy-mm-dd) of a yyyy-mm-dd date. */
function mondayOfYmd(ymd: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** RF-02: the Monday-to-Sunday weeks a statement's dates fall in. */
export function statementWeeksFromYmd(dates: string[]): string[] {
  const weeks = new Set<string>();
  for (const d of dates) {
    const m = mondayOfYmd(String(d || '').slice(0, 10));
    if (m) weeks.add(m);
  }
  return [...weeks].sort();
}

function recentMondays(count: number): string[] {
  const today = new Date().toISOString().slice(0, 10);
  const start = mondayOfYmd(today) ?? today;
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 7);
  }
  return out;
}

function weekLabel(monday: string): string {
  const a = new Date(`${monday}T00:00:00Z`);
  const b = new Date(a);
  b.setUTCDate(b.getUTCDate() + 6);
  const fmt = (x: Date, withYear: boolean) =>
    x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  return `${fmt(a, false)} – ${fmt(b, true)}`;
}

type JaaCardType = 'rental' | 'driver_tied';
type GasCardScope = 'platform' | 'org';

type TabId = 'programs' | 'cards' | 'providers' | 'fleets' | 'matched' | 'unmatched' | 'waiting-roam';

/** The month record a Statement Details upload saves on Roam's JAA account at Submit. */
type PendingStatement = Record<string, unknown>;

/** Which JAA file staff said they are uploading (picked in the upload overlay). */
type StatementKind = 'details' | 'summary' | 'csv';

const STATEMENT_KINDS: Array<{ kind: StatementKind; title: string; file: string; note: string; accept: string }> = [
  {
    kind: 'details',
    title: 'Statement Details',
    file: 'StatementDetails.xls (green Excel file)',
    note: 'Every month. Every fill and card fee. You review it before it saves.',
    accept: '.xls,.xlsx',
  },
  {
    kind: 'summary',
    title: 'Statement Summary',
    file: 'StatementSummary.xls (green Excel file)',
    note: "Optional. Roam's opening and closing balance with JAA. Saves straight away.",
    accept: '.xls,.xlsx',
  },
  {
    kind: 'csv',
    title: 'Weekly JAA Raw CSV',
    file: '.csv file',
    note: 'The weekly file, if JAA sends one. You review it before it saves.',
    accept: '.csv,text/csv',
  },
];

type OrgOption = { id: string; name: string };

type MatchedCardSummary = {
  cardId: string;
  cardCode: string;
  organizationId?: string;
  rowCount: number;
  spend: number;
};

const JAA_PROVIDER = 'Jamaica Automobile Association (JAA) Advance';

function parseCsvText(text: string): { headers: string[]; rows: ParsedRow[] } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { headers: [], rows: [] };
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const rows: ParsedRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    // Simple CSV split (JAA Raw is flat — no nested quotes in practice)
    const cols = lines[i].split(',');
    const row: ParsedRow = {};
    headers.forEach((h, idx) => {
      row[h] = (cols[idx] ?? '').trim().replace(/^"|"$/g, '');
    });
    rows.push(row);
  }
  return { headers, rows };
}

function hintJaaTypeFromCode(cardCode: string): JaaCardType {
  return /RN\d+/i.test(cardCode) ? 'rental' : 'driver_tied';
}

export function GasCardsOrgView({ scope = 'org' }: { scope?: GasCardScope }) {
  const [tab, setTab] = useState<TabId>(scope === 'org' ? 'cards' : 'programs');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [programs, setPrograms] = useState<JaaProgram[]>([]);
  const [cards, setCards] = useState<FleetFuelCard[]>([]);
  const [unmatched, setUnmatched] = useState<JaaUnmatchedRow[]>([]);
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [importing, setImporting] = useState(false);
  const [lastImportSummary, setLastImportSummary] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [matchedCards, setMatchedCards] = useState<MatchedCardSummary[]>([]);
  const [reprocessing, setReprocessing] = useState(false);
  const [csvImports, setCsvImports] = useState<JaaCsvImport[]>([]);
  const [untrackedImport, setUntrackedImport] = useState<{
    entryCount: number;
    unmatchedCount: number;
    hasData: boolean;
  } | null>(null);
  const [deletingImportId, setDeletingImportId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null);
  const [importPreview, setImportPreview] = useState<JaaCsvImportPreview | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [matchingLogs, setMatchingLogs] = useState(false);
  // RF-02: the weeks the statement covers — from the file's dates unless staff pick one.
  const [fileWeeks, setFileWeeks] = useState<string[]>([]);
  const [statementWeekChoice, setStatementWeekChoice] = useState('');
  const [registeringPast, setRegisteringPast] = useState(false);
  const [pendingStatement, setPendingStatement] = useState<PendingStatement | null>(null);
  const [statementsRefreshKey, setStatementsRefreshKey] = useState(0);
  const [uploadPickerOpen, setUploadPickerOpen] = useState(false);
  const uploadKindRef = useRef<StatementKind>('details');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Program form
  const [progCode, setProgCode] = useState('00002920');
  const [progName, setProgName] = useState('Digital Goodys / Roam JAA');
  const [progMode, setProgMode] = useState<'roam_managed' | 'self_serve'>('roam_managed');
  const [progOrgId, setProgOrgId] = useState('');

  // Card form
  const [cardNumber, setCardNumber] = useState('');
  const [jaaType, setJaaType] = useState<JaaCardType>('rental');
  const [jaaCompanyCode, setJaaCompanyCode] = useState('00002920');
  const [savingCard, setSavingCard] = useState(false);

  const refreshMatched = useCallback(async (inventory: FleetFuelCard[]) => {
    const entries = await fleetCustomerOpsApi.getFuelEntriesForJaaMatch(5000);
    const byCard = new Map<string, MatchedCardSummary>();
    for (const e of entries) {
      if (!isJaaStatementLedgerRow(e)) continue;
      const metaCode = normalizeFuelCardCode(String((e.metadata as any)?.jaaCardCode || ''));
      const byId = e.cardId ? inventory.find((c) => c.id === e.cardId) : undefined;
      const byCode = metaCode ? findFuelCardByCode(inventory, metaCode) : undefined;
      const card = byId || byCode;
      if (!card && !metaCode && !e.cardId) continue;
      const key = card?.id || metaCode || e.cardId || 'unknown';
      const prev = byCard.get(key) || {
        cardId: card?.id || e.cardId || key,
        cardCode: card?.cardNumber || metaCode || '—',
        organizationId: card?.organizationId || (e as any).organizationId,
        rowCount: 0,
        spend: 0,
      };
      prev.rowCount += 1;
      const kind = (e.metadata as any)?.jaaRowKind;
      if (kind !== 'fee' && kind !== 'declined' && (Number(e.amount) || 0) > 0) {
        prev.spend += Number(e.amount) || 0;
      }
      byCard.set(key, prev);
    }
    setMatchedCards([...byCard.values()].sort((a, b) => b.rowCount - a.rowCount));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const programsData = await fleetCustomerOpsApi.getJaaPrograms();
      setPrograms(programsData);

      if (scope === 'org') {
        const [unmatchedData, customers] = await Promise.all([
          fleetCustomerOpsApi.getJaaUnmatched('open'),
          fleetCustomerOpsApi.listFleetCustomers().catch(() => []),
        ]);
        setUnmatched(unmatchedData);
        const orgById = new Map<string, { id: string; name: string }>();
        for (const c of customers) {
          const id = c.organizationId || c.id;
          if (!id || orgById.has(id)) continue;
          orgById.set(id, { id, name: c.name || c.email || id });
        }
        setOrgs([...orgById.values()]);

        const allCards = await fleetCustomerOpsApi.getFuelCards(selectedOrgId || undefined);
        setCards(allCards);

        try {
          const healed = await fleetCustomerOpsApi.promoteJaaGateHeld();
          if (healed.promoted > 0) {
            toast.success(
              `Recovered ${healed.promoted} statement row(s) into card transactions (cleared ${healed.deletedDupes} held dupes).`,
            );
          }
        } catch (he) {
          console.warn('[JAA] promote gate-held skipped', he);
        }

        await refreshMatched(await fleetCustomerOpsApi.getFuelCards());
      }

      try {
        const importPayload = await fleetCustomerOpsApi.getJaaCsvImports();
        setCsvImports(importPayload.imports || []);
        setUntrackedImport(importPayload.untracked || null);
      } catch (ie) {
        console.warn('[JAA] csv imports load failed', ie);
        setCsvImports([]);
        setUntrackedImport(null);
      }
    } catch (e: any) {
      console.error(e);
      const msg = e?.message || 'Failed to load JAA gas card data';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId, refreshMatched, scope]);

  useEffect(() => {
    load();
  }, [load]);

  const roamPrograms = useMemo(
    () => programs.filter((p) => p.mode === 'roam_managed'),
    [programs],
  );

  const handleSaveProgram = async () => {
    try {
      const code = progCode.replace(/\D/g, '');
      if (!code) {
        toast.error('Company code required');
        return;
      }
      if (progMode === 'self_serve' && !progOrgId) {
        toast.error('Pick the fleet customer for self-serve');
        return;
      }
      await fleetCustomerOpsApi.saveJaaProgram({
        companyCode: code,
        displayName: progName,
        mode: progMode,
        organizationId: progMode === 'self_serve' ? progOrgId : null,
      });
      toast.success('JAA program saved');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Save failed');
    }
  };

  const handleSaveCard = async () => {
    if (!selectedOrgId) {
      toast.error('Select a customer organization first');
      return;
    }
    if (!cardNumber.trim()) {
      toast.error('Card code required');
      return;
    }
    setSavingCard(true);
    try {
      await fleetCustomerOpsApi.saveFuelCard({
        id: crypto.randomUUID(),
        provider: JAA_PROVIDER,
        cardNumber: cardNumber.trim(),
        status: 'Active',
        organizationId: selectedOrgId,
        jaaCompanyCode: jaaCompanyCode.replace(/\D/g, ''),
        jaaCardType: jaaType,
      });
      toast.success('Card issued to customer');
      setCardNumber('');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save card');
    } finally {
      setSavingCard(false);
    }
  };

  /** Read the monthly Statement Details (Excel) or the JAA Raw CSV — nothing saved until wizard Submit. */
  const handleCsvUpload = async (file: File, kind: StatementKind) => {
    const isExcel = /\.xlsx?$/i.test(file.name);
    const kindTitle = STATEMENT_KINDS.find((k) => k.kind === kind)?.title || 'statement';
    if ((kind === 'csv') === isExcel) {
      const msg = `You picked ${kindTitle}, but ${file.name} is ${isExcel ? 'an Excel file' : 'not an Excel file'}. Press Upload statement and pick the right one.`;
      setImportError(msg);
      toast.error(msg);
      return;
    }
    setImporting(true);
    setLastImportSummary(null);
    setImportError(null);
    setSelectedFileName(file.name);
    try {
      toast.message(`Reading ${file.name}…`);
      let headers: string[];
      let rows: ParsedRow[];
      let statementForSubmit: PendingStatement | null = null;
      setPendingStatement(null);
      if (/.xlsx?$/i.test(file.name)) {
        const XLSX = await import('xlsx');
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const sheetName = wb.SheetNames[0] || '';
        const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
          header: 1,
          raw: true,
          defval: '',
        }) as unknown[][];
        const isSummary = isJaaStatementSummarySheet(sheetName, matrix);
        if (kind === 'details' && isSummary) {
          const msg = 'This file is the Statement Summary. Press Upload statement and pick Statement Summary.';
          setImportError(msg);
          toast.error(msg);
          return;
        }
        if (kind === 'summary' && !isSummary) {
          const msg = isJaaStatementDetailsSheet(sheetName, matrix)
            ? 'This file is the Statement Details. Press Upload statement and pick Statement Details.'
            : 'Not a JAA Statement Summary. Upload StatementSummary.xls from the JAA email.';
          setImportError(msg);
          toast.error(msg);
          return;
        }
        if (isSummary) {
          // Summary = Roam's balance with JAA for the month. No fills, so it saves straight away.
          const sm = parseJaaStatementSummary(matrix);
          await fleetCustomerOpsApi.saveJaaStatement({
            companyCode: sm.companyCode,
            invoiceNo: sm.invoiceNo,
            periodStart: sm.periodStart,
            periodEnd: sm.periodEnd,
            summary: { ...sm, fileName: file.name },
          });
          const msg = `Statement Summary saved: closing balance J$${(sm.closingBalance ?? 0).toFixed(2)}.`;
          setLastImportSummary(msg);
          toast.success(msg);
          setStatementsRefreshKey((k) => k + 1);
          return;
        }
        if (!isJaaStatementDetailsSheet(sheetName, matrix)) {
          const msg = 'Not a JAA Statement Details file. Upload StatementDetails.xls from the JAA email.';
          setImportError(msg);
          toast.error(msg);
          return;
        }
        const details = jaaStatementDetailsToRawRows(matrix);
        rows = details.rows as ParsedRow[];
        const inv = await fleetCustomerOpsApi.getFuelCards();
        const cardsOut = details.cards.map((c) => ({
          ...c,
          organizationId: findFuelCardByCode(inv, c.cardCode)?.organizationId || null,
        }));
        statementForSubmit = {
          companyCode: details.companyCode,
          invoiceNo: details.invoiceNo,
          periodStart: details.periodStart,
          periodEnd: details.periodEnd,
          details: {
            fileName: file.name,
            fuelTotal: details.statementTotals.fuel ?? cardsOut.reduce((s, c) => s + c.fuelAmount, 0),
            feesTotal: cardsOut.reduce((s, c) => s + c.jaaFee, 0),
            paymentsTotal: details.paymentsTotal,
            netCharge: details.statementTotals.netCharge ?? null,
            litres: details.statementTotals.litres ?? null,
            cards: cardsOut,
          },
        };
        headers = ['CARD_CODE', 'COMPANY_CODE', 'RECEIPT_NUMBER', 'TRANS_DATE', 'AMOUNT'];
        const fills = rows.filter((r) => Number(r.DISPLAY_FUEL_QUANTITY) > 0).length;
        const total = rows.reduce((sum, r) => sum + (Number(r.AMOUNT) || 0), 0);
        const net = details.statementTotals.netCharge;
        const money = (n: number) => `J${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (net != null && Math.abs(total - net) > 0.01) {
          toast.warning(`Read ${fills} fills, ${money(total)}, but the statement says ${money(net)}. Check the file before you submit.`);
        } else {
          toast.success(`Read ${fills} fills and ${rows.length - fills} card fee(s): ${money(total)}, same as the statement.`);
        }
        if (details.otherCharges.length) {
          toast.warning(
            `${details.otherCharges.length} charge(s) aren't fuel or a card fee and were left out: ${details.otherCharges
              .map((o) => `${o.date} ${o.vendor} ${money(o.amount)}`)
              .join('; ')}`,
          );
        }
      } else {
        ({ headers, rows } = parseCsvText(await file.text()));
      }
      if (!isJaaRawFuelCsv(headers)) {
        const msg = 'Not a JAA Raw CSV (need CARD_CODE, TRANS_DATE, AMOUNT columns).';
        setImportError(msg);
        toast.error(msg);
        return;
      }

      setFileWeeks(
        statementWeeksFromYmd(
          rows.map((r) => parseJaaTransDate(String(r.TRANS_DATE ?? r['Trans Date'] ?? ''))?.date ?? ''),
        ),
      );

      const knownCodes = new Set(programs.map((p) => p.companyCode.replace(/\D/g, '')));
      const companyCodesInFile = new Set(
        rows
          .map((r) => String(r.COMPANY_CODE || '').replace(/\D/g, ''))
          .filter(Boolean),
      );
      const unknownPrograms = [...companyCodesInFile].filter((c) => !knownCodes.has(c));
      if (unknownPrograms.length) {
        toast.warning(
          `Unknown COMPANY_CODE(s): ${unknownPrograms.join(', ')}. Register programs first — rows still routed by CARD_CODE where possible.`,
        );
      }

      const inventory = await fleetCustomerOpsApi.getFuelCards();
      const existing = await fleetCustomerOpsApi.getFuelEntriesForJaaMatch(5000);
      // Only statement ledger receipts block re-import — matched driver logs keep
      // jaaReceiptNumber but must not hide Card Inventory rows after CSV delete.
      const receiptSet = collectJaaStatementReceiptNumbers(existing);

      const result = processJaaRawFuelData(rows, inventory, receiptSet, {
        requireCardMatch: true,
      });

      for (const entry of result.entries) {
        const code = normalizeFuelCardCode(String((entry.metadata as any)?.jaaCardCode || ''));
        const card =
          (entry.cardId && inventory.find((c) => c.id === entry.cardId)) ||
          findFuelCardByCode(inventory, code);
        if (card) {
          entry.cardId = card.id;
          if (card.organizationId) (entry as any).organizationId = card.organizationId;
        }
      }

      setPendingStatement(statementForSubmit);
      setImportPreview({
        fileName: file.name,
        parsedRows: rows.length,
        skippedDuplicates: result.skippedDuplicates,
        matchedEntries: result.entries,
        unmatchedRows: result.unmatchedRows,
      });
      setWizardOpen(true);
    } catch (e: any) {
      console.error(e);
      const msg = e?.message || 'Failed to read CSV';
      setImportError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  };

  const submitImportFromWizard = async (payload: {
    matchedEntries: JaaCsvImportPreview['matchedEntries'];
    unmatchedRows: JaaPreviewUnmatched[];
  }) => {
    if (!importPreview) return;
    setImporting(true);
    const importId = crypto.randomUUID();
    try {
      await fleetCustomerOpsApi.saveJaaCsvImport({
        id: importId,
        fileName: importPreview.fileName,
        uploadedAt: new Date().toISOString(),
        parsedRows: importPreview.parsedRows,
        savedEntries: 0,
        unmatchedCount: 0,
        skippedDuplicates: importPreview.skippedDuplicates,
        failedSaves: 0,
        status: 'in_progress',
      });
      let saved = 0;
      let failed = 0;
      let lastFail = '';
      const savedEntries: FuelEntry[] = [];
      // JAA's card fee is Roam's cost, never a fleet transaction: keep it on Roam's JAA account.
      const isFeeEntry = (e: FuelEntry) => String((e.metadata as any)?.jaaRowKind || '') === 'fee';
      const feeEntries = payload.matchedEntries.filter(isFeeEntry);
      const fleetEntries = payload.matchedEntries.filter((e) => !isFeeEntry(e));
      const feeUnmatched = payload.unmatchedRows.filter((r) => r.classification === 'fee');
      const queueUnmatched = payload.unmatchedRows.filter((r) => r.classification !== 'fee');
      const cardFees = [
        ...feeEntries.map((e) => {
          const m = (e.metadata || {}) as any;
          return {
            receipt: String(m.jaaReceiptNumber || `ENTRY-${e.id}`),
            companyCode: String(m.jaaCompanyCode || ''),
            cardCode: String(m.jaaCardCode || ''),
            date: String(e.date || '').slice(0, 10),
            amount: Math.abs(Number(e.amount) || 0),
            vendor: String(m.jaaVendorRaw || 'CARD SERVICE FEE'),
          };
        }),
        ...feeUnmatched.map((r) => ({
          receipt: r.receiptNumber || `FEE-${r.cardCode}-${String(r.transDate || '').slice(0, 10)}`,
          companyCode: r.companyCode,
          cardCode: r.cardCode,
          date: String(r.transDate || '').slice(0, 10),
          amount: Math.abs(Number(r.amount) || 0),
          vendor: r.vendor || 'CARD SERVICE FEE',
        })),
      ];
      let feesKept = 0;
      if (cardFees.length) {
        feesKept = await fleetCustomerOpsApi.saveJaaCardFees(cardFees);
      }
      if (pendingStatement) {
        await fleetCustomerOpsApi.saveJaaStatement(pendingStatement);
        setPendingStatement(null);
        setStatementsRefreshKey((k) => k + 1);
      }
      for (const entry of fleetEntries) {
        try {
          entry.metadata = {
            ...(entry.metadata || {}),
            jaaImportId: importId,
          };
          const persisted = await fleetCustomerOpsApi.saveFuelEntry(entry);
          savedEntries.push(persisted);
          saved++;
        } catch (err: any) {
          failed++;
          lastFail = err?.message || 'Save failed';
          console.error('[JAA Import] saveFuelEntry failed', err);
        }
      }

      if (queueUnmatched.length) {
        await fleetCustomerOpsApi.saveJaaUnmatched(
          queueUnmatched.map((r) => ({ ...r, importId })),
        );
      }

      const fuel = payload.matchedEntries.filter(
        (e) => (e.metadata as any)?.jaaRowKind === 'approved_fuel',
      ).length;
      const dropped =
        importPreview.unmatchedRows.length - payload.unmatchedRows.length;

      // Close the wizard as soon as the CSV is in — matching must not trap the overlay.
      setWizardOpen(false);
      setImportPreview(null);
      setImporting(false);
      if (queueUnmatched.length) setTab('unmatched');
      if (failed && !saved) {
        setImportError(lastFail || 'All row saves failed — check console / auth.');
        toast.error(lastFail || 'Import failed to save any rows');
      } else if (saved) {
        toast.success(`Saved ${saved} statement row(s). Matching driver logs…`);
      }

      let matchResult = {
        matched: 0,
        unmatchedStatement: 0,
        ambiguous: 0,
        unmatchedDriver: 0,
      };
      try {
        // Pass saved statement rows so match does not depend on week-scoped re-fetch alone
        matchResult = await runJaaGasCardMatch(savedEntries);
      } catch (matchErr) {
        console.error('[JAA Import] match step failed', matchErr);
        toast.error(matchErr instanceof Error ? matchErr.message : 'Statement saved, but log matching failed');
      }

      const summary =
        `Parsed ${importPreview.parsedRows} rows · saved ${saved}` +
        (failed ? ` · ${failed} failed` : '') +
        ` · fuel ${fuel} · other ${Math.max(0, fleetEntries.length - fuel)}` +
        ` · card fees to Roam's account ${cardFees.length}${feesKept < cardFees.length ? ` (${cardFees.length - feesKept} already there)` : ''}` +
        ` · auto-matched ${matchResult.matched}` +
        ` · unmatched fuel ${matchResult.unmatchedStatement}` +
        (matchResult.ambiguous ? ` · ambiguous ${matchResult.ambiguous}` : '') +
        ` · duplicates skipped ${importPreview.skippedDuplicates}` +
        ` · unmatched queued ${queueUnmatched.length}` +
        (dropped ? ` · unmatched dropped ${dropped}` : '') +
        '.';

      await fleetCustomerOpsApi.saveJaaCsvImport({
        id: importId,
        fileName: importPreview.fileName,
        uploadedAt: new Date().toISOString(),
        parsedRows: importPreview.parsedRows,
        savedEntries: saved,
        unmatchedCount: queueUnmatched.length,
        skippedDuplicates: importPreview.skippedDuplicates,
        failedSaves: failed,
        summary,
        status: failed && !saved && !cardFees.length ? 'failed' : 'completed',
        // RF-01: the server marks these weeks received for every Roam-card fleet.
        statementWeeks: statementWeekChoice ? [statementWeekChoice] : fileWeeks,
      });

      setLastImportSummary(summary);
      if (saved && matchResult.matched > 0) toast.success(summary);
      else if (saved) toast.message(summary);
      await load();
    } catch (e: any) {
      console.error(e);
      const msg = e?.message || 'Import failed';
      setImportError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  };

  /** Enrich driver Gas Card logs from unlinked statement ledger rows. */
  const runJaaGasCardMatch = async (statementScope?: FuelEntry[]) => {
    const [all, inventory] = await Promise.all([
      // Must span past weeks — API defaults to current week when dates omitted
      fleetCustomerOpsApi.getFuelEntriesForJaaMatch(5000),
      fleetCustomerOpsApi.getFuelCards().catch(() => [] as FleetFuelCard[]),
    ]);
    const statements =
      statementScope && statementScope.length
        ? statementScope.filter(isJaaStatementLedgerRow)
        : all.filter(isJaaStatementLedgerRow);
    const { pairs, summary } = buildJaaMatchUpdates(statements, all, inventory as never);
    const toApply = pairs.filter(
      (p) =>
        (p.status === 'matched' || p.status === 'amount_mismatch') &&
        p.notes !== 'Already linked' &&
        p.statementEntry &&
        p.driverEntry,
    );
    if (toApply.length > 0) {
      const applied = await fleetCustomerOpsApi.applyJaaFuelMatches(toApply);
      const sealed = (applied.results || []).filter(
        (r: { ok?: boolean; code?: string }) => r.ok === false && r.code === 'week_sealed',
      ).length;
      if (sealed > 0) {
        toast.warning(`Week is closed — rematch skipped for ${sealed} pair(s)`);
      }
    }
    return summary;
  };

  const matchPendingDriverLogs = async () => {
    setMatchingLogs(true);
    try {
      const summary = await runJaaGasCardMatch();
      const msg =
        `Matched ${summary.matched} · unmatched fuel ${summary.unmatchedStatement}` +
        (summary.ambiguous ? ` · ambiguous ${summary.ambiguous}` : '');
      setLastImportSummary(msg);
      if (summary.matched > 0) toast.success(msg);
      else toast.message(msg || 'No new matches');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Match failed');
    } finally {
      setMatchingLogs(false);
    }
  };

  const deleteCsvImport = async (id: string) => {
    setDeletingImportId(id);
    try {
      const result =
        id === '__untracked__'
          ? await fleetCustomerOpsApi.deleteUntrackedJaaCsvData()
          : await fleetCustomerOpsApi.deleteJaaCsvImport(id);
      toast.success(
        `Removed ${result.entriesDeleted} statement row(s) and ${result.unmatchedDeleted} unmatched item(s). Cards kept.`,
      );
      setLastImportSummary(null);
      setPendingDelete(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Delete failed');
    } finally {
      setDeletingImportId(null);
    }
  };

  /** Import open unmatched rows when those CARD_CODEs already exist in inventory. */
  const reprocessUnmatchedAgainstInventory = async () => {
    setReprocessing(true);
    try {
      const open = await fleetCustomerOpsApi.getJaaUnmatched('open');
      if (!open.length) {
        toast.message('No open unmatched rows');
        return;
      }
      const inventory = await fleetCustomerOpsApi.getFuelCards();
      const existing = await fleetCustomerOpsApi.getFuelEntriesForJaaMatch(5000);
      const receiptSet = collectJaaStatementReceiptNumbers(existing);

      const syntheticRows: ParsedRow[] = open.map((r) => ({
        CARD_CODE: r.cardCode,
        COMPANY_CODE: r.companyCode,
        RECEIPT_NUMBER: r.receiptNumber,
        AMOUNT: String(r.amount),
        TRANS_DATE: r.transDate || '',
        VENDOR_NAME: r.vendor || '',
        FUEL_TYPE: r.fuelType || '',
        DISPLAY_FUEL_AMOUNT: String(r.fuelAmount || 0),
        DISPLAY_FUEL_QUANTITY: String(r.liters || 0),
        RESPONSE: r.response || 'APPROVAL',
      }));

      const processed = processJaaRawFuelData(syntheticRows, inventory, receiptSet, {
        requireCardMatch: true,
      });

      let saved = 0;
      for (const entry of processed.entries) {
        const code = normalizeFuelCardCode(String((entry.metadata as any)?.jaaCardCode || ''));
        const card =
          (entry.cardId && inventory.find((c) => c.id === entry.cardId)) ||
          findFuelCardByCode(inventory, code);
        if (card) {
          entry.cardId = card.id;
          if (card.organizationId) (entry as any).organizationId = card.organizationId;
        }
        // Preserve original upload id from unmatched so CSV delete still rolls back
        const source = open.find(
          (r) =>
            normalizeFuelCardCode(r.cardCode) === code &&
            String(r.receiptNumber || '').toUpperCase() ===
              String((entry.metadata as any)?.jaaReceiptNumber || '').toUpperCase(),
        );
        if (source?.importId) {
          entry.metadata = { ...(entry.metadata || {}), jaaImportId: source.importId };
        }
        await fleetCustomerOpsApi.saveFuelEntry(entry);
        saved++;
      }

      // Close unmatched rows whose code now has an inventory card
      let resolved = 0;
      for (const r of open) {
        const card = findFuelCardByCode(inventory, r.cardCode);
        if (!card) continue;
        await fleetCustomerOpsApi.patchJaaUnmatched(r.id, {
          status: 'resolved',
          resolvedCardId: card.id,
          resolvedOrganizationId: card.organizationId,
        });
        resolved++;
      }

      toast.success(
        `Retry complete: imported ${saved} row(s), closed ${resolved} unmatched.`,
      );
      if (saved) {
        const match = await runJaaGasCardMatch();
        if (match.matched > 0) {
          toast.success(`Auto-matched ${match.matched} driver log(s)`);
        }
        setTab('matched');
      }
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Retry failed');
    } finally {
      setReprocessing(false);
    }
  };

  const createCardFromUnmatched = async (row: JaaUnmatchedRow) => {
    if (!selectedOrgId) {
      toast.error('Select a customer org (Cards tab) before resolving unmatched rows');
      setTab('cards');
      return;
    }
    try {
      const card = await fleetCustomerOpsApi.saveFuelCard({
        id: crypto.randomUUID(),
        provider: JAA_PROVIDER,
        cardNumber: row.cardCode,
        status: 'Active',
        organizationId: selectedOrgId,
        jaaCompanyCode: row.companyCode || jaaCompanyCode.replace(/\D/g, ''),
        jaaCardType: hintJaaTypeFromCode(row.cardCode),
      });

      // Reprocess open unmatched for this card code
      const open = await fleetCustomerOpsApi.getJaaUnmatched('open');
      const sameCode = open.filter(
        (r) => r.cardCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() ===
          row.cardCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
      );
      const syntheticRows: ParsedRow[] = sameCode.map((r) => ({
        CARD_CODE: r.cardCode,
        COMPANY_CODE: r.companyCode,
        RECEIPT_NUMBER: r.receiptNumber,
        AMOUNT: String(r.amount),
        TRANS_DATE: r.transDate || '',
        VENDOR_NAME: r.vendor || '',
        FUEL_TYPE: r.fuelType || '',
        DISPLAY_FUEL_AMOUNT: String(r.fuelAmount || 0),
        DISPLAY_FUEL_QUANTITY: String(r.liters || 0),
        RESPONSE: r.response || 'APPROVAL',
      }));
      const inventory = await fleetCustomerOpsApi.getFuelCards();
      const processed = processJaaRawFuelData(syntheticRows, inventory, new Set(), {
        requireCardMatch: true,
      });
      for (const entry of processed.entries) {
        if (card.organizationId) (entry as any).organizationId = card.organizationId;
        entry.cardId = card.id;
        if (row.importId) {
          entry.metadata = { ...(entry.metadata || {}), jaaImportId: row.importId };
        }
        await fleetCustomerOpsApi.saveFuelEntry(entry);
      }
      for (const r of sameCode) {
        await fleetCustomerOpsApi.patchJaaUnmatched(r.id, {
          status: 'resolved',
          resolvedCardId: card.id,
          resolvedOrganizationId: selectedOrgId,
        });
      }
      toast.success(`Card created and ${processed.entries.length} statement row(s) imported`);
      if (processed.entries.length) {
        const match = await runJaaGasCardMatch();
        if (match.matched > 0) {
          toast.success(`Auto-matched ${match.matched} driver log(s)`);
        }
      }
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Resolve failed');
    }
  };

  const registerPastStatements = async () => {
    setRegisteringPast(true);
    try {
      const res = await fleetCustomerOpsApi.registerPastJaaStatements();
      const r = res.reconRegister;
      const msg = `Marked ${r.weeks.length} statement week(s) received for ${r.fleets} fleet(s).`;
      if (r.failed.length) toast.error(`${msg} ${r.failed.length} failed.`);
      else toast.success(msg);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not register past statements');
    } finally {
      setRegisteringPast(false);
    }
  };

  const allTabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'programs', label: 'Programs', icon: <Building2 className="h-4 w-4" /> },
    { id: 'cards', label: 'Cards', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'providers', label: 'Providers', icon: <Building2 className="h-4 w-4" /> },
    { id: 'fleets', label: 'Fleets', icon: <Wallet className="h-4 w-4" /> },
    {
      id: 'matched',
      label: `Matched (${matchedCards.length})`,
      icon: <CheckCircle2 className="h-4 w-4" />,
    },
    { id: 'unmatched', label: `Unmatched (${unmatched.length})`, icon: <AlertCircle className="h-4 w-4" /> },
    { id: 'waiting-roam', label: 'Waiting on Roam', icon: <Clock className="h-4 w-4" /> },
  ];
  const tabs = allTabs.filter((item) =>
    // RF-04: Roam's statement is uploaded here (Fleet Admin); Dominion keeps programs only.
    scope === 'org'
      ? item.id === 'cards' ||
        item.id === 'providers' ||
        item.id === 'fleets' ||
        item.id === 'matched' ||
        item.id === 'unmatched' ||
        item.id === 'waiting-roam'
      : item.id === 'programs',
  );

  if (loading && !programs.length && !cards.length) {
    return <div className="p-6 text-slate-500">Loading JAA gas cards…</div>;
  }

  if (loadError && !programs.length && !cards.length && !unmatched.length) {
    return (
      <div className="p-6">
        <h1 className="text-xl font-semibold text-slate-900">JAA Gas Cards</h1>
        <p className="mt-2 text-sm text-slate-600">Couldn’t load — retry</p>
        <button type="button" className="mt-4 text-sm font-medium underline" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className={`space-y-6 text-slate-900 ${scope === 'platform' ? 'max-w-6xl w-full p-8' : 'p-6'}`}>
      {scope === 'platform' ? (
        <div className="mb-4 flex items-center justify-between">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <span>Dominion</span>
            <span aria-hidden>›</span>
            <span>Master data</span>
            <span aria-hidden>›</span>
            <span>Fuel</span>
            <span aria-hidden>›</span>
            <span className="font-semibold text-slate-900">JAA card catalogue</span>
          </nav>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-mono text-[10px] text-slate-600">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            REGION: JM-KGN
          </div>
        </div>
      ) : null}

      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <span>Some gas card data didn’t load: {loadError}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-[44px] rounded-md border border-rose-300 bg-white px-3 text-sm font-medium text-rose-700 hover:bg-rose-50"
          >
            Retry
          </button>
        </div>
      )}

      <div className={scope === 'platform' ? 'mb-8' : ''}>
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100">
          {scope === 'org' ? 'Gas cards' : 'JAA card catalogue'}
        </h1>
        <p className="mt-1 text-xs leading-normal text-slate-500">
          {scope === 'org'
            ? "Roam gas cards, Roam's weekly statement, and matching to driver fuel logs."
            : 'Platform gas-card programs.'}
        </p>
      </div>

      {scope === 'platform' && tab === 'programs' ? (
        <div className="mb-6 overflow-hidden rounded-[12px] border border-slate-200/90 bg-white shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-6 py-3.5">Program</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5">Cards in master list</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {programs.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-8 text-center italic text-slate-400">
                    The data is not in yet.
                  </td>
                </tr>
              ) : (
                programs.map((program) => (
                  <tr key={program.id || program.companyCode} className="transition-colors hover:bg-slate-50/50">
                    <td className="px-6 py-4 font-medium text-slate-900">
                      {program.displayName || program.companyCode || 'JAA'}
                      <div className="font-mono text-[11px] text-slate-400">{program.companyCode}</div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Active
                      </span>
                    </td>
                    <td className="px-6 py-4 font-mono text-[11px] italic text-slate-400">
                      The data is not in yet.
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${
              tab === t.id
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'waiting-roam' && <ReconExternalQueuePanel onOpenImport={() => setTab('providers')} />}

      {tab === 'programs' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-slate-200 p-4 bg-white">
            <h2 className="font-medium">Register JAA company code</h2>
            <label className="block text-xs text-slate-500">Company code</label>
            <input
              className="w-full border rounded-md px-3 py-2 text-sm"
              value={progCode}
              onChange={(e) => setProgCode(e.target.value)}
              placeholder="00002920"
            />
            <label className="block text-xs text-slate-500">Display name</label>
            <input
              className="w-full border rounded-md px-3 py-2 text-sm"
              value={progName}
              onChange={(e) => setProgName(e.target.value)}
            />
            <label className="block text-xs text-slate-500">Mode</label>
            <select
              className="w-full border rounded-md px-3 py-2 text-sm"
              value={progMode}
              onChange={(e) => setProgMode(e.target.value as 'roam_managed' | 'self_serve')}
            >
              <option value="roam_managed">Roam-managed (you upload CSV)</option>
              <option value="self_serve">Self-serve (customer uploads CSV)</option>
            </select>
            {progMode === 'self_serve' && (
              <>
                <label className="block text-xs text-slate-500">Fleet customer</label>
                <select
                  className="w-full border rounded-md px-3 py-2 text-sm"
                  value={progOrgId}
                  onChange={(e) => setProgOrgId(e.target.value)}
                >
                  <option value="">Select org…</option>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </>
            )}
            <button
              type="button"
              onClick={handleSaveProgram}
              className="bg-slate-900 text-white text-sm px-4 py-2 rounded-md"
            >
              Save program
            </button>
          </div>
          <div className="rounded-lg border border-slate-200 p-4 bg-white">
            <h2 className="font-medium mb-3">Registered programs</h2>
            {programs.length === 0 ? (
              <p className="text-sm text-slate-500">None yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {programs.map((p) => (
                  <li key={p.id} className="flex justify-between border-b border-slate-100 py-2">
                    <span>
                      <span className="font-mono">{p.companyCode}</span> — {p.displayName}
                    </span>
                    <span className="text-slate-500">
                      {p.mode === 'roam_managed' ? 'Roam-managed' : 'Self-serve'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'cards' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Customer organization</label>
              <select
                className="border rounded-md px-3 py-2 text-sm min-w-[220px]"
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
              >
                <option value="">All / pick to issue…</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            {roamPrograms[0] && (
              <p className="text-xs text-slate-500 pb-2">
                Default Roam program: {roamPrograms[0].companyCode}
              </p>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-4 rounded-lg border border-slate-200 p-4 bg-white">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Card code (CARD_CODE)</label>
              <input
                className="w-full border rounded-md px-3 py-2 text-sm font-mono"
                value={cardNumber}
                onChange={(e) => setCardNumber(e.target.value)}
                placeholder="00002920RN2783"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">JAA company code</label>
              <input
                className="w-full border rounded-md px-3 py-2 text-sm font-mono"
                value={jaaCompanyCode}
                onChange={(e) => setJaaCompanyCode(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Type</label>
              <select
                className="w-full border rounded-md px-3 py-2 text-sm"
                value={jaaType}
                onChange={(e) => setJaaType(e.target.value as JaaCardType)}
              >
                <option value="rental">Rental</option>
                <option value="driver_tied">Driver card</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={savingCard}
                onClick={handleSaveCard}
                className="min-h-[44px] bg-amber-500 text-slate-950 font-semibold hover:bg-amber-400 text-sm px-4 py-2 rounded-md w-full disabled:opacity-50"
              >
                Issue card
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left">
                <tr>
                  <th className="px-3 py-2">Card code</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Company</th>
                  <th className="px-3 py-2">Org</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {cards
                  .filter((c) => !selectedOrgId || c.organizationId === selectedOrgId)
                  .map((c) => (
                    <tr key={c.id} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-mono">{c.cardNumber}</td>
                      <td className="px-3 py-2">{c.jaaCardType || '—'}</td>
                      <td className="px-3 py-2 font-mono">{c.jaaCompanyCode || '—'}</td>
                      <td className="px-3 py-2 text-xs">
                        {orgs.find((o) => o.id === c.organizationId)?.name || c.organizationId || '—'}
                      </td>
                      <td className="px-3 py-2">{c.status}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!cards.length && (
              <p className="p-4 text-slate-500 text-sm">No cards yet.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'fleets' && <GasCardsFleetsTab orgs={orgs} />}

      {tab === 'providers' && (
        <GasCardsProvidersTab
          programs={programs}
          orgs={orgs}
          refreshKey={statementsRefreshKey}
          onProgramSaved={load}
          uploadSection={
        <div className="space-y-4">
          <AlertDialog open={uploadPickerOpen} onOpenChange={setUploadPickerOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Which file are you uploading?</AlertDialogTitle>
                <AlertDialogDescription>
                  Upload one file at a time. For the month, do Statement Details first, then Statement Summary.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-2">
                {STATEMENT_KINDS.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    data-testid={`jaa-upload-kind-${k.kind}`}
                    onClick={() => {
                      uploadKindRef.current = k.kind;
                      setUploadPickerOpen(false);
                      if (fileInputRef.current) {
                        fileInputRef.current.accept = k.accept;
                        fileInputRef.current.click();
                      }
                    }}
                    className="flex w-full min-h-[64px] flex-col items-start justify-center rounded-lg border border-slate-300 bg-white px-4 py-3 text-left hover:border-amber-500 hover:bg-amber-50"
                  >
                    <span className="text-sm font-semibold text-slate-900">{k.title}</span>
                    <span className="text-xs text-slate-600">{k.file}</span>
                    <span className="text-xs text-slate-500">{k.note}</span>
                  </button>
                ))}
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xls,.xlsx,.csv,text/csv"
            className="hidden"
            disabled={importing}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleCsvUpload(f, uploadKindRef.current);
              e.target.value = '';
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={importing}
              onClick={() => setUploadPickerOpen(true)}
              data-testid="jaa-upload-statement"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {importing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {importing && !wizardOpen ? 'Reading…' : 'Upload statement'}
            </button>
            {csvImports.some((i) => i.status === 'completed' && !(i.statementWeeks?.length)) && (
              <button
                type="button"
                disabled={registeringPast || importing}
                onClick={() => void registerPastStatements()}
                className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                data-testid="jaa-register-past"
              >
                {registeringPast ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Register past statements
              </button>
            )}
            {selectedFileName && (
              <span className="text-sm text-slate-500 truncate max-w-[240px]">{selectedFileName}</span>
            )}
          </div>
          {importError && (
            <p className="text-sm bg-rose-50 text-rose-800 border border-rose-200 rounded-md p-3">
              {importError}
            </p>
          )}
          {lastImportSummary && (
            <p className="text-sm bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md p-3">
              {lastImportSummary}
            </p>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50">
              <h2 className="text-sm font-medium text-slate-800">Upload history</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Delete removes statement rows and unmatched queue items from that file. Cards stay.
              </p>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-white text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">File</th>
                  <th className="px-3 py-2">Week</th>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Saved</th>
                  <th className="px-3 py-2">Unmatched</th>
                  <th className="px-3 py-2">Week Reconciliation</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {untrackedImport?.hasData && (
                  <tr className="border-t border-amber-100 bg-amber-50/40">
                    <td className="px-3 py-2">
                      <span className="font-medium">Earlier untracked upload(s)</span>
                      <span className="block text-xs text-amber-800">
                        {untrackedImport.entryCount} statement · {untrackedImport.unmatchedCount} unmatched
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-500">—</td>
                    <td className="px-3 py-2 text-xs text-slate-500">Before tracking</td>
                    <td className="px-3 py-2">{untrackedImport.entryCount}</td>
                    <td className="px-3 py-2">{untrackedImport.unmatchedCount}</td>
                    <td className="px-3 py-2 text-xs text-slate-500">—</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={deletingImportId !== null}
                        onClick={() =>
                          setPendingDelete({
                            id: '__untracked__',
                            label: 'earlier untracked upload(s)',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {deletingImportId === '__untracked__' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Delete data
                      </button>
                    </td>
                  </tr>
                )}
                {csvImports.map((imp) => (
                  <tr key={imp.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 truncate max-w-[200px]" title={imp.fileName}>
                      {imp.fileName}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">
                      {imp.statementWeeks?.length ? imp.statementWeeks.map(weekLabel).join(', ') : '—'}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-500">
                      {imp.uploadedAt
                        ? new Date(imp.uploadedAt).toLocaleString()
                        : '—'}
                    </td>
                    <td className="px-3 py-2">{imp.savedEntries}</td>
                    <td className="px-3 py-2">{imp.unmatchedCount}</td>
                    <td className="px-3 py-2 text-xs">
                      {imp.status === 'completed' && imp.statementWeeks?.length ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Received
                        </span>
                      ) : (
                        <span className="text-amber-700">Not registered</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={deletingImportId !== null}
                        onClick={() =>
                          setPendingDelete({ id: imp.id, label: imp.fileName })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {deletingImportId === imp.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!csvImports.length && !untrackedImport?.hasData && (
              <p className="p-4 text-slate-500 text-sm">No uploads recorded yet.</p>
            )}
          </div>
        </div>
          }
        />
      )}

      {tab === 'matched' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Statement rows that matched an inventory CARD_CODE — these should show on that customer’s Fleet Card Inventory.
          </p>
          <button
            type="button"
            disabled={matchingLogs}
            onClick={() => void matchPendingDriverLogs()}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
          >
            {matchingLogs ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Link2 className="h-4 w-4" />
            )}
            Match pending logs
          </button>
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left">
                <tr>
                  <th className="px-3 py-2">Card code</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">Rows</th>
                  <th className="px-3 py-2">Fuel spend</th>
                </tr>
              </thead>
              <tbody>
                {matchedCards.map((m) => (
                  <tr key={m.cardId} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono">{m.cardCode}</td>
                    <td className="px-3 py-2 text-xs">
                      {orgs.find((o) => o.id === m.organizationId)?.name || m.organizationId || '—'}
                    </td>
                    <td className="px-3 py-2">{m.rowCount}</td>
                    <td className="px-3 py-2">${m.spend.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!matchedCards.length && (
              <p className="p-4 text-slate-500 text-sm">
                No matched statement rows yet. Issue cards that match the CSV CARD_CODE, then re-upload or use Retry on Unmatched.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'unmatched' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            These CARD_CODEs are not in inventory yet. Issue the card on Cards (or Create card &amp; import), then Retry if needed.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <button
              type="button"
              disabled={reprocessing || !unmatched.length}
              onClick={() => void reprocessUnmatchedAgainstInventory()}
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
            >
              {reprocessing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Retry against inventory
            </button>
            {!selectedOrgId && (
              <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5">
                Tip: pick a customer on Cards before using Create card &amp; import.
              </p>
            )}
          </div>
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left">
                <tr>
                  <th className="px-3 py-2">Card code</th>
                  <th className="px-3 py-2">Company</th>
                  <th className="px-3 py-2">Receipt</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {unmatched.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono">{r.cardCode}</td>
                    <td className="px-3 py-2 font-mono">{r.companyCode}</td>
                    <td className="px-3 py-2 text-xs">{r.receiptNumber}</td>
                    <td className="px-3 py-2">${Number(r.amount).toFixed(2)}</td>
                    <td className="px-3 py-2 text-xs">{r.transDate || '—'}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        className="text-xs bg-slate-900 text-white px-2 py-1 rounded"
                        onClick={() => createCardFromUnmatched(r)}
                      >
                        Create card &amp; import
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!unmatched.length && (
              <p className="p-4 text-slate-500 text-sm">No unmatched rows.</p>
            )}
          </div>
        </div>
      )}

      <JaaCsvImportWizard
        open={wizardOpen}
        preview={importPreview}
        submitting={importing && wizardOpen}
        onOpenChange={(open) => {
          if (!open && importing) return;
          setWizardOpen(open);
          if (!open) setImportPreview(null);
        }}
        onSubmit={(payload) => void submitImportFromWizard(payload)}
        statementWeek={{
          value: statementWeekChoice,
          autoLabel: fileWeeks.length
            ? `${fileWeeks.map(weekLabel).join(', ')} (from the file)`
            : "From the file's dates",
          choices: recentMondays(26).map((w) => ({ value: w, label: weekLabel(w) })),
          onChange: setStatementWeekChoice,
        }}
      />

      <AlertDialog
        open={!!pendingDelete}
        onOpenChange={(open) => {
          if (!open && !deletingImportId) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-rose-600" />
              Delete this CSV upload?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes all statement rows and unmatched items from{' '}
              <span className="font-medium text-slate-700">“{pendingDelete?.label}”</span>.
              Issued cards stay in inventory.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!deletingImportId}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={!!deletingImportId || !pendingDelete}
              className="bg-rose-600 hover:bg-rose-700 focus:ring-rose-600"
              onClick={(e) => {
                e.preventDefault();
                if (pendingDelete) void deleteCsvImport(pendingDelete.id);
              }}
            >
              {deletingImportId ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting…
                </>
              ) : (
                'Delete data'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {scope === 'platform' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm">
            <div className="flex items-center gap-2 text-slate-600">
              <CreditCard className="h-4 w-4 text-slate-400" aria-hidden />
              <span>Customer cards stay in Fleet admin.</span>
            </div>
            <span className="font-mono text-[11px] text-slate-400">FLEET-ADMIN-ISO</span>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 shadow-sm">
            <div className="flex items-center gap-2 italic text-slate-500">
              <AlertCircle className="h-4 w-4 not-italic text-slate-400" aria-hidden />
              <span>The data is not in yet.</span>
            </div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              LOC: KINGSTON / PARISH REGISTRY JMD
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
