/**
 * D5 My service papers — what the driver sent and where it got to (Stitch screens 11–16).
 * Papers still on the phone (the outbox) show first as "Waiting for signal". No delete, no filters, no tabs.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compressImage, OCR_COMPRESS_OPTS } from '../../../utils/compressImage';
import { servicePapersApi } from '../../../services/servicePapersApi';
import { useOffline } from '../../providers/OfflineProvider';
import { WhoPaidScreen } from './ScanServicePapers';
import { queuePaperPage } from './queuePaperPage';
import { useNeedsSignal } from '../../offline/NeedsSignal';
import {
  CHIP_CLASS,
  CHIP_WORDS,
  asMyPaper,
  longDay,
  pagesWord,
  paybackLine,
  type MyPaper,
  type PaidAnswer,
  type PaidMethod,
  readPaidAmount,
} from './servicePapersModel';

const CHIP_ICON: Record<MyPaper['chip'], string> = {
  sent: 'send',
  checking: 'visibility',
  logged: 'check_circle',
  needs_page: 'photo_camera',
  rejected: 'block',
  joined: 'content_copy',
  waiting_signal: 'cloud_off',
};

function money(n: number | null | undefined) {
  return n == null ? null : `J$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Chip({ chip }: { chip: MyPaper['chip'] }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold ${CHIP_CLASS[chip]}`}>
      <span className="material-symbols-outlined text-[16px]">{CHIP_ICON[chip]}</span>
      {CHIP_WORDS[chip]}
    </span>
  );
}

function Thumb({ url }: { url?: string | null }) {
  return (
    <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <span className="material-symbols-outlined text-[26px] text-slate-500 dark:text-slate-400">receipt_long</span>}
    </span>
  );
}

export function MyServicePapers({ onBack, onGoToKit, onOpenSettlement }: { onBack: () => void; onGoToKit: () => void; onOpenSettlement?: () => void }) {
  const { queue } = useOffline();
  const [papers, setPapers] = useState<MyPaper[] | null>(null);
  const [error, setError] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      setPapers((await servicePapersApi.mine()).map(asMyPaper));
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // Papers still on the phone, newest first, above the sent ones.
  const waiting: MyPaper[] = useMemo(
    () =>
      queue
        .filter((q) => q.type === 'SUBMIT_SERVICE_PAPER')
        .map((q) => {
          const p = (q as Extract<typeof q, { type: 'SUBMIT_SERVICE_PAPER' }>).payload;
          return {
            id: `local-${p.captureId}`,
            captureId: p.captureId,
            sentAt: new Date(q.timestamp).toISOString(),
            plate: p.vehiclePlate ?? null,
            shop: null,
            serviceDate: null,
            pages: p.pages.filter((x) => x.kind === 'page').length,
            chip: 'waiting_signal' as const,
            // A refusal (not just no signal) is shown as it is, so the driver isn't told it will send by itself.
            reason: q.lastError && q.retryCount > 0 ? q.lastError : 'It sends by itself.',
            answer: p.answer,
            paidAmount: p.paidAmount,
            canFixPaid: false,
            canAddPage: false,
            paybackState: 'none',
            paybackAmount: null,
            local: true,
          };
        })
        .sort((a, b) => b.sentAt.localeCompare(a.sentAt)),
    [queue],
  );
  // A queued paper that already reached the server shows once (the server's copy).
  const all = useMemo(() => {
    const sentIds = new Set((papers ?? []).map((p) => p.captureId));
    return [...waiting.filter((w) => !sentIds.has(w.captureId)), ...(papers ?? [])];
  }, [papers, waiting]);

  const list = (rows: MyPaper[]) => (
    <ul className="mt-5 flex flex-col gap-4">
      {rows.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            disabled={p.local}
            onClick={() => setOpenId(p.id)}
            className="flex w-full items-center gap-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-left shadow-sm"
            data-testid="my-paper-row"
          >
            <Thumb url={p.firstPageUrl} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-[14px] text-slate-700 dark:text-slate-200">{longDay(p.serviceDate ?? p.sentAt)}</span>
                {money(p.total) ? <span className="text-[16px] font-semibold">{money(p.total)}</span> : null}
              </span>
              {p.shop ? <span className="mt-0.5 block truncate text-[18px] font-semibold">{p.shop}</span> : null}
              <span className="mt-1 flex items-center gap-2 text-[14px] text-slate-600 dark:text-slate-300">
                {pagesWord(p.pages)}
                {p.plate ? <span className="rounded-md bg-[#eaedff] dark:bg-slate-800 px-2 py-0.5 font-mono text-[13px] text-slate-900 dark:text-white">{p.plate}</span> : null}
              </span>
              <span className="mt-2 block">
                <Chip chip={p.chip} />
              </span>
              {p.reason ? (
                <span className={`mt-2 block text-[14px] ${p.chip === 'rejected' || p.chip === 'needs_page' ? 'text-red-800 dark:text-red-300' : 'text-slate-600 dark:text-slate-300'}`}>{p.reason}</span>
              ) : null}
            </span>
            {p.local ? null : <span className="material-symbols-outlined text-[22px] text-slate-500 dark:text-slate-400">chevron_right</span>}
          </button>
        </li>
      ))}
    </ul>
  );

  const open = all.find((p) => p.id === openId) ?? null;
  if (open) return <PaperOpen paper={open} onBack={() => setOpenId(null)} onChanged={load} onOpenSettlement={onOpenSettlement} />;

  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-slate-900 dark:text-white" data-testid="my-service-papers">
      <button type="button" onClick={onBack} aria-label="Back" className="flex h-11 w-11 items-center justify-center">
        <span className="material-symbols-outlined text-[24px]">arrow_back</span>
      </button>
      <h1 className="mt-1 text-[30px] font-bold leading-tight">My service papers</h1>
      <p className="mt-1 text-[16px] text-slate-600 dark:text-slate-300">What you sent and where it got to.</p>

      {error && !papers ? (
        <>
        {/* Papers still on this phone show even when the list can't load (P1.5). */}
        {waiting.length ? list(waiting) : null}
        <div className="mt-10 flex flex-col items-center gap-4 text-center">
          <span className="material-symbols-outlined text-[40px] text-red-700 dark:text-red-300">cloud_off</span>
          <p className="text-[16px] font-semibold">{waiting.length ? "Couldn't load the papers you sent." : "Couldn't load your papers."}</p>
          <button type="button" onClick={() => void load()} className="min-h-[48px] rounded-xl bg-[#006948] px-6 text-[16px] font-semibold text-white">
            Try again
          </button>
        </div>
        </>
      ) : papers === null ? (
        <>
        {waiting.length ? list(waiting) : null}
        <div className="mt-5 flex flex-col gap-4" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[120px] animate-pulse rounded-2xl bg-white dark:bg-slate-900 shadow-sm" />
          ))}
        </div>
        </>
      ) : all.length === 0 ? (
        <div className="mt-12 flex flex-col items-center gap-4 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#eaedff] dark:bg-slate-800">
            <span className="material-symbols-outlined text-[30px]">receipt_long</span>
          </span>
          <p className="text-[16px] text-slate-700 dark:text-slate-200">Nothing sent yet. Scan a bill from My car kit.</p>
          <button type="button" onClick={onGoToKit} className="min-h-[48px] rounded-xl bg-[#006948] px-6 text-[16px] font-semibold text-white">
            Go to My car kit
          </button>
        </div>
      ) : (
        list(all)
      )}
    </div>
  );
}

function PaperOpen({
  paper,
  onBack,
  onChanged,
  onOpenSettlement,
}: {
  paper: MyPaper;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onOpenSettlement?: () => void;
}) {
  const { isOnline, addToQueue, queue } = useOffline();
  const needsSignal = useNeedsSignal();
  const [fixing, setFixing] = useState(false);
  const [answer, setAnswer] = useState<PaidAnswer>(paper.answer);
  const [amountText, setAmountText] = useState(paper.paidAmount != null ? String(paper.paidAmount) : '');
  const [method, setMethod] = useState<PaidMethod>('cash');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const addPage = async (raw: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!raw) return;
    setBusy(true);
    setErr(null);
    try {
      const file = await compressImage(raw, OCR_COMPRESS_OPTS);
      await queuePaperPage(addToQueue, queue, { paperId: paper.id, captureId: paper.captureId ?? null, serverPages: paper.pages }, file);
      setAdded(true);
      if (isOnline) void onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The page didn't send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (fixing) {
    return (
      <WhoPaidScreen
        answer={answer}
        amountText={amountText}
        method={method}
        onAnswer={setAnswer}
        onAmount={setAmountText}
        onMethod={setMethod}
        busy={busy}
        error={err}
        onBack={() => setFixing(false)}
        onDone={async () => {
          setBusy(true);
          setErr(null);
          try {
            const amount = answer === 'all' || answer === 'part' ? readPaidAmount(amountText) : null;
            await servicePapersApi.fixPaid(paper.id, { answer, paidAmount: amount, paidMethod: amount != null ? method : null });
            await onChanged();
            setFixing(false);
          } catch (e) {
            setErr(e instanceof Error ? e.message : "Couldn't save. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  const payback = paybackLine(paper);
  const logged = paper.chip === 'logged';
  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-slate-900 dark:text-white" data-testid="my-paper-open">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back" className="flex h-11 w-11 items-center justify-center">
          <span className="material-symbols-outlined text-[24px]">arrow_back</span>
        </button>
        <h1 className="text-[28px] font-bold leading-tight">My service papers</h1>
      </div>

      <div className="mt-4 flex gap-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm">
        <Thumb url={paper.firstPageUrl} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[14px] text-slate-600 dark:text-slate-300">
            {longDay(paper.serviceDate ?? paper.sentAt)} · {pagesWord(paper.pages)}
            {paper.plate ? <span className="rounded-md bg-[#eaedff] dark:bg-slate-800 px-2 py-0.5 font-mono text-[13px] text-slate-900 dark:text-white">{paper.plate}</span> : null}
          </p>
          {paper.shop ? <p className="mt-1 text-[18px] font-semibold">{paper.shop}</p> : null}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {money(paper.total) ? <span className="text-[24px] font-bold">{money(paper.total)}</span> : <span />}
            <Chip chip={paper.chip} />
          </div>
          {paper.reason ? <p className="mt-2 text-[14px] text-slate-700 dark:text-slate-200">{paper.reason}</p> : null}
        </div>
      </div>

      {paper.chip === 'needs_page' || paper.chip === 'rejected' ? (
        <div className={`mt-4 flex gap-3 rounded-2xl p-4 text-[15px] ${paper.chip === 'rejected' ? 'bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200' : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100'}`}>
          <span className="material-symbols-outlined text-[22px]">{paper.chip === 'rejected' ? 'block' : 'photo_camera'}</span>
          <p>{paper.reason}</p>
        </div>
      ) : null}

      {logged ? (
        <div className="mt-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <h2 className="text-[20px] font-semibold">What the fleet found</h2>
          <dl className="mt-2 divide-y divide-slate-100 dark:divide-slate-800 text-[15px]">
            {paper.serviceDate ? (
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-600 dark:text-slate-300">Date</dt>
                <dd>{longDay(paper.serviceDate)}</dd>
              </div>
            ) : null}
            {paper.shop ? (
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-600 dark:text-slate-300">Shop</dt>
                <dd className="text-right">{paper.shop}</dd>
              </div>
            ) : null}
            {paper.jobs?.length ? (
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-600 dark:text-slate-300">Jobs</dt>
                <dd className="text-right">
                  {paper.jobs.map((j) => (
                    <span key={j} className="block">
                      {j}
                    </span>
                  ))}
                </dd>
              </div>
            ) : null}
            {money(paper.total) ? (
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-slate-600 dark:text-slate-300">Total</dt>
                <dd className="font-semibold">{money(paper.total)}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      ) : null}

      {payback ? (
        <div className="mt-4 flex gap-3 rounded-2xl bg-[#d9f5e8] p-4 text-[15px] text-slate-900 dark:text-white">
          <span className="material-symbols-outlined text-[22px] text-[#006948] dark:text-emerald-400">account_balance_wallet</span>
          <div>
            <p>{payback}</p>
            {onOpenSettlement ? (
              <button type="button" onClick={onOpenSettlement} className="mt-2 min-h-[44px] font-semibold text-[#006948] dark:text-emerald-400">
                Open my settlement
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {added ? (
        <p className="mt-4 text-[14px] text-emerald-800 dark:text-emerald-200" role="status">
          {isOnline ? 'Page sending. The fleet will look again.' : 'Page saved on this phone. It sends when you have signal.'}
        </p>
      ) : null}
      {err ? <p className="mt-4 text-[14px] text-red-700 dark:text-red-300">{err}</p> : null}
      <div className="mt-5 flex flex-col gap-3">
        {paper.canAddPage ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#006948] text-[16px] font-semibold text-white disabled:opacity-50"
          >
            {busy ? <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span> : null}
            Add another page
          </button>
        ) : null}
        {paper.canFixPaid ? (
          // Changing who paid moves money between the driver and the fleet: only with signal.
          <button
            type="button"
            disabled={busy || needsSignal}
            onClick={() => setFixing(true)}
            className="flex min-h-[52px] flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] font-semibold disabled:opacity-60"
          >
            Fix what I paid
            {needsSignal ? <span className="text-[13px] font-normal text-slate-600 dark:text-slate-300">Needs signal</span> : null}
          </button>
        ) : null}
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void addPage(e.target.files?.[0])} />
    </div>
  );
}
