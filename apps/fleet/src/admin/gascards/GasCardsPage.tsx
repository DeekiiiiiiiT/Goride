/**
 * Fleet Admin › Gas cards (docs/plans/jaa-pull-plan.md; Stitch "Roam Fleet Gas cards" WEB + PHONE).
 * Pull from Advance Fleet Card through the Roam staff reader, or upload a statement; both feed the
 * same import on the server. Desktop has four tabs (Overview, History, By hand, Settings); the phone opens Imports,
 * Pull settings, Pull log, Upload and the last summary as their own screens (/admin/gas-cards/<view>).
 * The money at the top is kept up to date with a saved JAA login (docs/plans/fleet-gas-card-daily.md).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, Icon, LoadingRows, PageHeader, PillTabs } from '../revamp/ui';
import { useAdminData } from '../revamp/adminData';
import { companyName, companyId } from '../revamp/adminApi';
import type { AdminRoute, GasCardsView, GasTab } from '../revamp/adminRoute';
import { useIsPhone, usePhoneBar } from '../revamp/phoneBar';
import { gasCardsApi, GasCardsError, type ImportRecord, type ImportResult, type JaaProgram, type LogRow, type OpenUnmatched, type Preview, type PullSettings } from './gasCardsApi';
import { FileProblem, readStatementFile, saveDetailsStatement } from './gasCardsFiles';
import { jmd, plural, timeOnly, whenFull, type ProblemAction } from './gasCardsFormat';
import { CardFeeCard, FleetsMoney, HomeRow, JaaLoginCard, LineDialog, MoneyCard, PaymentsCard, runLine, updateBlocked, UpdatesCard } from './GasCardsMoney';
import { useJaaAuto } from './useJaaAuto';
import { browserKind, useJaaPull } from './useJaaPull';
import {
  AccountChip, BottomBar, ImportsList, ProblemPanel, ProgressPanel, PullLog, SectionCard, StatusCard, SummaryPanel, UnmatchedList,
} from './GasCardsParts';
import { AddCardDialog, HowToDialog, MoreSheet, RemoveImportDialog, SettingsCard, UploadCheck, UploadPicker, type UploadPick } from './GasCardsDialogs';

const UPLOAD_KIND_LABEL = { raw_csv: 'Transactions', statement_details: 'Statement details', statement_summary: 'Statement summary' } as const;

type Tab = 'overview' | GasTab;
/** Which desktop tab holds each part, so every old link still opens the right place. */
const TAB_OF: Partial<Record<GasCardsView, Tab>> = {
  history: 'history', updates: 'history', imports: 'history',
  'by-hand': 'by-hand', upload: 'by-hand', settings: 'by-hand', log: 'by-hand', summary: 'by-hand',
  setup: 'setup', login: 'setup', fee: 'setup',
};
const PHONE_VIEW: Partial<Record<GasCardsView, GasCardsView>> = { history: 'updates', 'by-hand': 'log', setup: 'login' };

export function GasCardsPage({ token, view: asked, go }: { token: string; view?: GasCardsView; go: (r: AdminRoute) => void }) {
  const phone = useIsPhone();
  const view = phone && asked ? PHONE_VIEW[asked] ?? asked : asked;
  const tab: Tab = (view && TAB_OF[view]) || 'overview';
  // Settings and By hand stay on the page once opened, so a tab change never wipes what is being typed.
  const [opened, setOpened] = useState<Tab[]>([]);
  useEffect(() => setOpened((o) => (o.includes(tab) ? o : [...o, tab])), [tab]);
  const openTab = (t: Tab) => go(t === 'overview' ? { page: 'gas-cards' } : { page: 'gas-cards', view: t });
  const { customers } = useAdminData();
  const [imports, setImports] = useState<ImportRecord[] | null>(null);
  const [unmatched, setUnmatched] = useState<OpenUnmatched[]>([]);
  const [programs, setPrograms] = useState<JaaProgram[]>([]);
  const [listsError, setListsError] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const loadLists = useCallback(async () => {
    try {
      const [imp, un, prog] = await Promise.all([gasCardsApi.imports(token), gasCardsApi.unmatched(token), gasCardsApi.programs(token)]);
      const jaaOnly = imp.filter((r) => r && r.id);
      jaaOnly.sort((a, b) => String(b.uploadedAt || b.createdAt || '').localeCompare(String(a.uploadedAt || a.createdAt || '')));
      setImports(jaaOnly);
      setUnmatched(un);
      setPrograms(prog);
      setListsError(null);
    } catch (e) {
      setListsError(e instanceof Error ? e.message : "Couldn't load gas cards.");
    }
  }, [token]);

  const money = useJaaAuto({
    token,
    onUpdated: (run) => {
      void loadLists();
      if (run.outcome === 'done') setNote({ tone: 'ok', text: `Updated: ${runLine(run)}.` });
    },
  });
  const { auto, load: loadMoney } = money;
  const pull = useJaaPull({ token, onChanged: () => { void loadLists(); void loadMoney(); } });
  const { status, statusError, panel, setPanel, ext } = pull;

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  // "Next pull at …": read the status again when the wait is over, so the button comes back by itself.
  const nextAllowedAt = status?.nextAllowedAt ?? null;
  const { loadStatus } = pull;
  useEffect(() => {
    const at = nextAllowedAt ? Date.parse(nextAllowedAt) : NaN;
    if (!Number.isFinite(at) || at <= Date.now()) return;
    const timer = setTimeout(() => void loadStatus(), Math.min(at - Date.now() + 1500, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [nextAllowedAt, loadStatus]);

  // Log (paged with a cursor; page n starts at cursors[n]).
  const [log, setLog] = useState<{ rows: LogRow[]; next: string | null; page: number; cursors: Array<string | null>; loading: boolean }>({ rows: [], next: null, page: 0, cursors: [null], loading: true });
  const loadLog = useCallback(
    async (page: number, cursors: Array<string | null>, append = false) => {
      setLog((l) => ({ ...l, loading: true }));
      try {
        const res = await gasCardsApi.log(token, cursors[page]);
        setLog((l) => ({
          rows: append ? [...l.rows, ...res.rows] : res.rows,
          next: res.nextCursor,
          page,
          cursors: [...cursors.slice(0, page + 1), res.nextCursor],
          loading: false,
        }));
      } catch {
        setLog((l) => ({ ...l, loading: false }));
      }
    },
    [token],
  );
  const lastRunId = status?.lastRun?.runId;
  useEffect(() => {
    void loadLog(0, [null]);
  }, [loadLog, lastRunId]);

  // Names and choices.
  const fleets = useMemo(
    () =>
      (customers.data || [])
        .map((c) => ({ id: companyId(c), name: companyName(c) }))
        .filter((f) => !!f.id)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [customers.data],
  );
  const fleetName = useCallback((orgId: string) => fleets.find((f) => f.id === orgId)?.name || 'A fleet', [fleets]);
  const program = programs.find((p) => p.active !== false) || programs[0];
  const account = program ? `${program.displayName || 'JAA account'} [${program.companyCode}]` : '';

  /* ── Upload ──────────────────────────────────────────────────────────── */
  const [pick, setPick] = useState<UploadPick>({ kind: 'raw_csv', file: null, week: '' });
  const [check, setCheck] = useState<{ preview: Preview; fileText: string; statement: Record<string, unknown> | null } | null>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const showUpload = phone ? view === 'upload' : uploadOpen || view === 'upload';
  const openUpload = () => {
    setUploadError(null);
    setCheck(null);
    setPick({ kind: 'raw_csv', file: null, week: '' });
    if (phone) go({ page: 'gas-cards', view: 'upload' });
    else setUploadOpen(true);
  };
  const closeUpload = () => {
    setUploadOpen(false);
    setCheck(null);
    if (view === 'upload') go(phone ? { page: 'gas-cards' } : { page: 'gas-cards', view: 'by-hand' });
  };

  const checkFile = async () => {
    if (!pick.file) return;
    setUploadBusy(true);
    setUploadError(null);
    try {
      const read = await readStatementFile(pick.file, pick.kind);
      if (read.kind === 'summary_saved') {
        closeUpload();
        setNote({ tone: 'ok', text: read.message });
        void pull.loadStatus();
        return;
      }
      const preview = await gasCardsApi.preview(token, read.fileText);
      setCheck({ preview, fileText: read.fileText, statement: read.statement ?? null });
      setKeep(new Set(preview.lines.filter((l) => l.state === 'unmatched').map((l) => l.key)));
      setUploadOpen(false);
    } catch (e) {
      setUploadError(e instanceof FileProblem || e instanceof GasCardsError ? e.message : "Couldn't read this file. Check it's the right kind and try again.");
    } finally {
      setUploadBusy(false);
    }
  };

  const saveUpload = async () => {
    if (!check || !pick.file) return;
    setUploadBusy(true);
    setUploadError(null);
    try {
      const skipKeys = check.preview.lines.filter((l) => l.state === 'unmatched' && !keep.has(l.key)).map((l) => l.key);
      const result: ImportResult = await gasCardsApi.upload(token, { fileText: check.fileText, fileName: pick.file.name, skipKeys, statementWeek: pick.week || null });
      if (check.statement) {
        try {
          await saveDetailsStatement(check.statement);
        } catch {
          /* the fills are saved; the statement totals can be uploaded again */
        }
      }
      const dates = result.dates || [];
      setCheck(null);
      setPanel({ kind: 'summary', source: 'upload', result, late: result.late || [], from: dates[0] || null, to: dates[dates.length - 1] || null, finishedAt: new Date().toISOString() });
      if (phone) go({ page: 'gas-cards', view: 'summary' });
      else if (view === 'upload') openTab('by-hand');
      void pull.loadStatus();
      void loadLists();
      void loadMoney();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Couldn't save. Nothing was saved; try again.");
    } finally {
      setUploadBusy(false);
    }
  };

  /* ── Add card / Retry / Remove import / Settings ─────────────────────── */
  const [addFor, setAddFor] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [retryId, setRetryId] = useState<string | null>(null);
  const [removeRec, setRemoveRec] = useState<ImportRecord | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [howTo, setHowTo] = useState<null | 'add' | 'update'>(null);
  const [more, setMore] = useState(false);

  const bringIn = async (rows: OpenUnmatched[]) => {
    let saved = 0;
    let why = '';
    for (const r of rows) {
      try {
        const res = await gasCardsApi.resolve(token, r.id);
        if (res.saved) saved += 1;
      } catch (e) {
        // Stays waiting; Retry tries again.
        if (e instanceof GasCardsError && e.code === 'JAA_NO_FLEET') why = e.message;
      }
    }
    void loadMoney();
    return { saved, why };
  };

  // A line only staff can judge: fuel, or not ours.
  const [held, setHeld] = useState<{ row: OpenUnmatched; action: 'fuel' | 'leave' } | null>(null);
  const [heldBusy, setHeldBusy] = useState(false);
  const settleHeld = async () => {
    if (!held) return;
    setHeldBusy(true);
    try {
      if (held.action === 'fuel') await gasCardsApi.resolve(token, held.row.id, true);
      else await gasCardsApi.leaveOut(token, held.row.id);
      setNote({ tone: 'ok', text: held.action === 'fuel' ? 'Saved as fuel.' : 'Line left out.' });
    } catch (e) {
      const missing = e instanceof GasCardsError && e.code === 'JAA_CARD_STILL_MISSING';
      setNote({ tone: 'bad', text: missing ? 'No fleet has this card. Add the card first.' : e instanceof Error ? e.message : "Couldn't save. Try again." });
    } finally {
      setHeldBusy(false);
      setHeld(null);
      void loadLists();
      void loadMoney();
    }
  };

  const addCard = async (orgId: string, vehicleId: string) => {
    if (!addFor) return;
    const rows = unmatched.filter((u) => u.cardCode === addFor);
    setAddBusy(true);
    try {
      await gasCardsApi.addCard(token, { cardNumber: addFor, organizationId: orgId, assignedVehicleId: vehicleId, jaaCompanyCode: program?.companyCode || rows[0]?.companyCode || '' });
      const { saved, why } = await bringIn(rows);
      setNote({ tone: 'ok', text: `Card added. ${plural(saved, 'fill')} brought in.${why ? ` ${why}` : ''}` });
      setAddFor(null);
    } catch (e) {
      setNote({ tone: 'bad', text: e instanceof Error ? e.message : "Couldn't add the card." });
    } finally {
      setAddBusy(false);
      void loadLists();
    }
  };

  const retry = async (row: OpenUnmatched) => {
    setRetryId(row.id);
    const { saved, why } = await bringIn([row]);
    setRetryId(null);
    setNote(saved ? { tone: 'ok', text: 'Fill brought in.' } : { tone: 'bad', text: why || `Card ${row.cardCode} still isn't in Roam. Add the card first.` });
    void loadLists();
  };

  const removeImport = async () => {
    if (!removeRec) return;
    setRemoveBusy(true);
    try {
      await gasCardsApi.removeImport(token, removeRec.id);
      setNote({ tone: 'ok', text: 'Import removed.' });
      void loadMoney();
      setRemoveRec(null);
    } catch (e) {
      setNote({ tone: 'bad', text: e instanceof Error ? e.message : "Couldn't remove the import." });
    } finally {
      setRemoveBusy(false);
      void loadLists();
      void pull.loadStatus();
    }
  };

  const saveSettings = async (patch: Partial<PullSettings>): Promise<Record<string, string> | null> => {
    try {
      await gasCardsApi.saveSettings(token, patch);
      setNote({ tone: 'ok', text: 'Pull settings saved.' });
      await pull.loadStatus();
      return null;
    } catch (e) {
      if (e instanceof GasCardsError && e.body.fieldErrors && typeof e.body.fieldErrors === 'object') return e.body.fieldErrors as Record<string, string>;
      setNote({ tone: 'bad', text: e instanceof Error ? e.message : "Couldn't save the settings." });
      return {};
    }
  };

  const problemAction = (a: ProblemAction) => {
    if (a === 'upload') {
      setPanel(null);
      openUpload();
    } else if (a === 'retry') {
      setPanel(null);
      void pull.startPull();
    } else if (a === 'update') setHowTo('update');
    else if (a === 'reload') window.location.reload();
    else setPanel(null);
  };

  /* ── Why the pull button is greyed ───────────────────────────────────── */
  const running = panel?.kind === 'progress' || !!status?.running;
  const now = Date.now();
  const waitUntil = status?.nextAllowedAt && Date.parse(status.nextAllowedAt) > now ? status.nextAllowedAt : null;
  const extMissing = !phone && browserKind() !== 'other' && ext === null;
  let pullReason: string | null = null;
  if (!status) pullReason = null;
  else if (running) pullReason = 'A pull is running.';
  else if (!status.settings.enabled) pullReason = 'Pulls from Advance Fleet Card are paused.';
  else if (waitUntil) pullReason = `Next pull at ${timeOnly(waitUntil)}.`;
  else if (status.pullsToday >= status.settings.maxPerDay) pullReason = `All ${status.settings.maxPerDay} pulls used today.`;
  else if (!phone && browserKind() === 'other') pullReason = 'Needs Chrome or Edge on a computer.';
  else if (extMissing) pullReason = 'Add the Roam staff reader first.';
  const pullDisabled = phone || !status || pullReason != null;

  const lastResult = status?.lastRun?.summary?.result;
  const tiles = {
    newFills: (lastResult?.fleets || []).reduce((s, f) => s + f.fills, 0),
    waiting: unmatched.length,
    weeks: (lastResult?.weeks || []).length,
  };

  /* ── Phone top bar ───────────────────────────────────────────────────── */
  const backHome = () => go({ page: 'gas-cards' });
  const phoneTitle = view === 'imports' ? 'Imports' : view === 'settings' ? 'Pull settings' : view === 'log' ? 'Pull log' : view === 'upload' ? (check ? 'Check before saving' : 'Upload statement') : view === 'summary' ? 'Last pull'
    : view === 'fleets' ? "Fleets' money" : view === 'payments' ? 'Payments to JAA' : view === 'login' ? 'JAA login' : view === 'fee' ? 'Card fee' : view === 'updates' ? 'Updates' : 'Gas cards';
  usePhoneBar(
    phone
      ? {
          title: phoneTitle,
          onBack: view ? () => (view === 'upload' && check ? setCheck(null) : backHome()) : undefined,
          action: view ? undefined : (
            <button type="button" aria-label="More" onClick={() => setMore(true)} className="flex h-12 w-12 items-center justify-center rounded-full border border-[#e2e8f0] bg-white text-[#0f172a]" data-testid="jaa-more">
              <Icon name="more_horiz" className="text-[22px]" />
            </button>
          ),
        }
      : null,
    [phone, phoneTitle, view, check],
  );

  /* ── Render ──────────────────────────────────────────────────────────── */
  const noteBar = note ? (
    <div role="status" className={`mb-4 flex items-center justify-between gap-3 rounded-[16px] px-4 py-3 text-[15px] font-medium ${note.tone === 'ok' ? 'bg-[#ccfbf1] text-[#115e59]' : 'bg-[#ffe4e6] text-[#9f1239]'}`} data-testid="jaa-note">
      <span>{note.text}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setNote(null)} className="flex h-11 w-11 items-center justify-center"><Icon name="close" className="text-[18px]" /></button>
    </div>
  ) : null;

  if (statusError && !status) {
    return (
      <div data-testid="jaa-page">
        {!phone ? <PageHeader title="Gas cards" subtitle="Advance Fleet Card fills for every fleet with a Roam card." /> : null}
        <ErrorState title="Couldn't load gas cards" onRetry={() => { void pull.loadStatus(); void loadLists(); }} />
      </div>
    );
  }
  if (!status) {
    return (
      <div data-testid="jaa-page">
        {!phone ? <PageHeader title="Gas cards" subtitle="Advance Fleet Card fills for every fleet with a Roam card." /> : null}
        <LoadingRows rows={4} />
      </div>
    );
  }

  const panelNode =
    panel?.kind === 'progress' ? (
      <ProgressPanel panel={panel} phone={phone} onOpenAgain={pull.reopenJaa} onCancel={() => void pull.cancelPull()} />
    ) : panel?.kind === 'summary' && !(phone && view === 'summary') ? (
      <SummaryPanel {...panel} fleetName={fleetName} phone={phone} onAddCard={setAddFor} onDone={() => setPanel(null)} />
    ) : panel?.kind === 'problem' ? (
      <ProblemPanel {...panel} phone={phone} onAction={problemAction} onClose={() => setPanel(null)} />
    ) : null;

  const updateNow = async () => {
    const problem = await money.updateNow();
    if (problem) setNote({ tone: 'bad', text: problem });
  };
  const say = (t: string) => setNote({ tone: 'ok', text: t });
  /** The money parts: loading, couldn't load, or the part itself. */
  const withMoney = (draw: (a: NonNullable<typeof auto>) => React.ReactNode) =>
    auto ? draw(auto) : money.error ? <ErrorState title="Couldn't load the JAA money" onRetry={() => void loadMoney()} /> : <LoadingRows rows={2} />;
  const toLogin = () => {
    if (phone) go({ page: 'gas-cards', view: 'login' });
    else openTab('setup');
  };

  const dialogs = (
    <>
      {held ? <LineDialog phone={phone} action={held.action} amount={held.row.amount} busy={heldBusy} onClose={() => setHeld(null)} onConfirm={() => void settleHeld()} /> : null}
      {showUpload && !phone && !check ? (
        <UploadPicker phone={false} pick={pick} setPick={setPick} busy={uploadBusy} error={uploadError} onCheck={() => void checkFile()} onClose={closeUpload} />
      ) : null}
      {addFor ? (
        <AddCardDialog phone={phone} token={token} cardCode={addFor} rows={unmatched.filter((u) => u.cardCode === addFor)} fleets={fleets} busy={addBusy} onClose={() => setAddFor(null)} onSave={(o, v) => void addCard(o, v)} />
      ) : null}
      {removeRec ? <RemoveImportDialog phone={phone} record={removeRec} busy={removeBusy} onClose={() => setRemoveRec(null)} onConfirm={() => void removeImport()} /> : null}
      {howTo ? <HowToDialog phone={phone} update={howTo === 'update'} onClose={() => setHowTo(null)} onCheck={() => { setHowTo(null); void pull.checkExtension(); }} /> : null}
      {more ? (
        <MoreSheet
          imports={(imports || []).length}
          settings={status.settings}
          lastPullAt={status.lastRun?.finishedAt || status.lastRun?.startedAt || null}
          onClose={() => setMore(false)}
          onPick={(v) => { setMore(false); if (v === 'upload') openUpload(); else go({ page: 'gas-cards', view: v }); }}
        />
      ) : null}
    </>
  );

  const last = status.lastRun;

  /* Phone sub-screens */
  if (phone && view) {
    let body: React.ReactNode = null;
    if (view === 'imports') body = imports ? <ImportsList rows={imports} phone onRemove={setRemoveRec} /> : <LoadingRows rows={3} />;
    else if (view === 'settings') body = <SettingsCard phone settings={status.settings} onSave={saveSettings} />;
    else if (view === 'fleets') body = withMoney((a) => <FleetsMoney phone auto={a} fleetName={fleetName} />);
    else if (view === 'payments') body = withMoney((a) => <PaymentsCard phone auto={a} fleetName={fleetName} change={money.change} say={say} />);
    else if (view === 'login') body = withMoney((a) => <JaaLoginCard phone auto={a} change={money.change} say={say} />);
    else if (view === 'fee') body = withMoney((a) => <CardFeeCard phone auto={a} change={money.change} say={say} />);
    else if (view === 'updates') body = withMoney((a) => <UpdatesCard phone auto={a} />);
    else if (view === 'log')
      body = <div className="space-y-4"><StatusCard phone status={status} account={account} pullReason={pullReason} pullDisabled starting={false} extMissing={false} onPull={() => {}} onUpload={openUpload} onHowTo={() => setHowTo('add')} tiles={tiles} />{last ? <LastPull last={last} onOpen={() => go({ page: 'gas-cards', view: 'summary' })} /> : null}<PullLog rows={log.rows} phone page={log.page} hasMore={!!log.next} loading={log.loading} onPrev={() => {}} onNext={() => void loadLog(log.page + 1, log.cursors, true)} /></div>;
    else if (view === 'upload')
      body = check ? (
        <UploadCheck phone preview={check.preview} fileName={pick.file?.name || ''} week={pick.week} kindLabel={UPLOAD_KIND_LABEL[pick.kind]} keep={keep} setKeep={setKeep} busy={uploadBusy} fleetName={fleetName} onBack={() => setCheck(null)} onSave={() => void saveUpload()} />
      ) : (
        <UploadPicker phone pick={pick} setPick={setPick} busy={uploadBusy} error={uploadError} onCheck={() => void checkFile()} onClose={closeUpload} />
      );
    else if (view === 'summary') {
      const s = panel?.kind === 'summary'
        ? panel
        : status.lastRun?.summary?.result
          ? { source: 'pull' as const, result: status.lastRun.summary.result, late: status.lastRun.summary.late || [], from: status.lastRun.fromDate, to: status.lastRun.toDate, finishedAt: status.lastRun.finishedAt || status.lastRun.startedAt }
          : null;
      body = s ? (
        <SummaryPanel {...s} fleetName={fleetName} phone onAddCard={setAddFor} onDone={() => { setPanel(null); backHome(); }} asScreen />
      ) : (
        <SectionCard><p className="text-center text-[15px] text-[#64748b]">No pull yet.</p></SectionCard>
      );
    }
    return (
      <div data-testid="jaa-page" data-view={view}>
        {noteBar}
        {uploadError && view === 'upload' && check ? <p className="mb-3 rounded-[12px] bg-[#fff1f2] p-3 text-[14px] text-[#be123c]" role="alert">{uploadError}</p> : null}
        {body}
        {dialogs}
      </div>
    );
  }

  /* Phone home */
  if (phone) {
    const toShare = auto?.check?.waitingCount ?? 0;
    return (
      <div data-testid="jaa-page" className="space-y-4">
        {noteBar}
        {withMoney((a) => (
          <>
            <MoneyCard phone auto={a} linesWaiting={unmatched.length} starting={money.starting} onUpdate={() => void updateNow()} onSetUp={toLogin} />
            <div className="fa-card overflow-hidden">
              <HomeRow icon="account_balance_wallet" tone="teal" title="Fleets' money" sub={plural(a.fleets.length, 'fleet')} onClick={() => go({ page: 'gas-cards', view: 'fleets' })} testId="gc-go-fleets" />
              <HomeRow icon="payments" tone={toShare ? 'amber' : 'sky'} title="Payments to JAA" sub={toShare ? `${toShare} to share · ${jmd(a.check?.waiting ?? 0)}` : 'All shared'} onClick={() => go({ page: 'gas-cards', view: 'payments' })} testId="gc-go-payments" />
              <HomeRow icon="history" tone="indigo" title="Updates" sub={a.runs[0] ? runLine(a.runs[0], a.retryAt) : 'None yet'} onClick={() => go({ page: 'gas-cards', view: 'updates' })} testId="gc-go-updates" />
            </div>
          </>
        ))}
        {panel?.kind === 'progress' || panel?.kind === 'problem' ? panelNode : null}
        {listsError ? <ErrorState title="Couldn't load gas cards" onRetry={() => void loadLists()} /> : <UnmatchedList rows={unmatched} phone busyId={retryId} onAddCard={setAddFor} onRetry={(r) => void retry(r)} onHeld={(row, action) => setHeld({ row, action })} />}
        {auto ? (
          <BottomBar>
            {auto.loginState === 'none' || auto.loginState === 'refused'
              ? <Button change kind="primary" icon="key" className="w-full" onClick={toLogin} data-testid="gc-set-up">{auto.loginState === 'none' ? 'Add JAA login' : 'Save login again'}</Button>
              : <Button kind="primary" icon="sync" className="w-full" disabled={!!updateBlocked(auto) || money.starting} onClick={() => void updateNow()} data-testid="gc-update" change>{auto.running || money.starting ? 'Updating…' : 'Update now'}</Button>}
          </BottomBar>
        ) : null}
        {dialogs}
      </div>
    );
  }

  /* Desktop and tablet */
  const elsewhere = check ? (uploadError ? "The upload wasn't saved." : uploadBusy ? 'The upload is being saved.' : 'An upload is waiting to be saved.')
    : !panel ? null
      : panel.kind === 'progress' ? 'A pull is running.'
        : panel.kind === 'problem' ? 'The last pull stopped.'
          : panel.source === 'upload' ? 'The upload is saved.' : 'The pull is done.';
  return (
    <div data-testid="jaa-page">
      <PageHeader title="Gas cards" subtitle="Advance Fleet Card fills for every fleet with a Roam card." actions={account ? <AccountChip label={account} /> : undefined} />
      <div className="mb-6" data-testid="gc-tabs">
        <PillTabs<Tab>
          tabs={[
            { id: 'overview', label: 'Overview', count: unmatched.length + (auto?.check?.waitingCount ?? 0) || undefined },
            { id: 'history', label: 'History' },
            { id: 'by-hand', label: 'By hand' },
            { id: 'setup', label: 'Settings' },
          ]}
          value={tab}
          onChange={openTab}
        />
      </div>
      {noteBar}
      {elsewhere && tab !== 'by-hand' ? (
        <div className="mb-6 flex items-center justify-between gap-3 rounded-[16px] bg-[#eef2ff] px-4 py-3 text-[15px] font-semibold text-[#3730a3]" data-testid="gc-pull-elsewhere">
          <span>{elsewhere}</span>
          <Button size="sm" onClick={() => openTab('by-hand')}>See it</Button>
        </div>
      ) : null}
      <div className="space-y-6" data-testid={`gc-tab-${tab}`}>
        {tab === 'overview' ? (
          <>
            {withMoney((a) => (
              <MoneyCard phone={false} auto={a} linesWaiting={unmatched.length} starting={money.starting} onUpdate={() => void updateNow()} onSetUp={toLogin} />
            ))}
            {listsError ? (
              <ErrorState title="Couldn't load the waiting lines" onRetry={() => void loadLists()} />
            ) : unmatched.length ? (
              <UnmatchedList rows={unmatched} phone={false} busyId={retryId} onAddCard={setAddFor} onRetry={(r) => void retry(r)} onHeld={(row, action) => setHeld({ row, action })} />
            ) : null}
            {auto ? (
              <div className="grid items-start gap-6 lg:grid-cols-2">
                <FleetsMoney phone={false} auto={auto} fleetName={fleetName} />
                <PaymentsCard phone={false} auto={auto} fleetName={fleetName} change={money.change} say={say} />
              </div>
            ) : null}
          </>
        ) : tab === 'history' ? (
          <>
            {withMoney((a) => <UpdatesCard phone={false} auto={a} />)}
            {listsError ? <ErrorState title="Couldn't load the imports" onRetry={() => void loadLists()} />
              : imports ? <ImportsList rows={imports} phone={false} onRemove={setRemoveRec} /> : <LoadingRows rows={3} />}
          </>
        ) : null}
        {tab === 'setup' || (auto && opened.includes('setup')) ? (
          <div hidden={tab !== 'setup'}>
            {withMoney((a) => (
              <div className="grid items-start gap-6 lg:grid-cols-2">
                <JaaLoginCard phone={false} auto={a} change={money.change} say={say} />
                <CardFeeCard phone={false} auto={a} change={money.change} say={say} />
              </div>
            ))}
          </div>
        ) : null}
        {tab === 'by-hand' || opened.includes('by-hand') ? (
          <div hidden={tab !== 'by-hand'} className="space-y-6">
            <StatusCard
              phone={false}
              status={status}
              account={account}
              pullReason={pullReason}
              pullDisabled={pullDisabled}
              starting={pull.starting}
              extMissing={extMissing}
              onPull={() => void pull.startPull()}
              onUpload={openUpload}
              onHowTo={() => setHowTo('add')}
              tiles={tiles}
            />
            {panelNode}
            {check ? (
              <UploadCheck phone={false} preview={check.preview} fileName={pick.file?.name || ''} week={pick.week} kindLabel={UPLOAD_KIND_LABEL[pick.kind]} keep={keep} setKeep={setKeep} busy={uploadBusy} fleetName={fleetName} onBack={() => { setCheck(null); setUploadOpen(true); }} onSave={() => void saveUpload()} />
            ) : null}
            {check && uploadError ? <p className="rounded-[12px] bg-[#fff1f2] p-3 text-[14px] text-[#be123c]" role="alert">{uploadError}</p> : null}
            <PullLog
              rows={log.rows}
              phone={false}
              page={log.page}
              hasMore={!!log.next}
              loading={log.loading}
              onPrev={() => void loadLog(Math.max(0, log.page - 1), log.cursors)}
              onNext={() => void loadLog(log.page + 1, log.cursors)}
            />
            <SettingsCard phone={false} settings={status.settings} onSave={saveSettings} />
          </div>
        ) : null}
      </div>
      {dialogs}
    </div>
  );
}

function LastPull({ last, onOpen }: { last: { finishedAt?: string | null; startedAt: string; startedByName?: string | null }; onOpen: () => void }) {
  return (
    <SectionCard className="p-5" testId="jaa-last-pull">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">Last pull</h2>
          <p className="text-[14px] text-[#475569]">{whenFull(last.finishedAt || last.startedAt)}{last.startedByName ? ` · ${last.startedByName}` : ''}</p>
        </div>
        <Button size="sm" onClick={onOpen}>See summary</Button>
      </div>
    </SectionCard>
  );
}
