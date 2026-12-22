/**
 * D5 My service papers — what the driver sent and where it got to.
 * Section 06 (Stitch P2 my_service_papers / service_paper_details): Cockpit cards and a paper detail.
 * Papers still on the phone (the outbox) show first as "Waiting for signal". No delete, no filters, no tabs.
 */
import { useMemo, useRef, useState } from 'react';
import { Ban, Camera, CircleCheck, Copy, Eye, LoaderCircle, ReceiptText, Send, Smartphone, Wallet, type LucideIcon } from 'lucide-react';
import { compressImage, OCR_COMPRESS_OPTS } from '../../../utils/compressImage';
import { servicePapersApi } from '../../../services/servicePapersApi';
import { useOffline } from '../../providers/OfflineProvider';
import { WhoPaidScreen } from './ScanServicePapers';
import { queuePaperPage } from './queuePaperPage';
import { useNeedsSignal } from '../../offline/NeedsSignal';
import { useSavedPapers } from './savedServiceCopies';
import { hasFigures, SavedCopyNote } from '../../offline/SavedCopyNote';
import { Chip } from '../../fleet/expenses/ExpenseListParts';
import { VehicleChip } from '../../fleet/expenses/ExpenseStepParts';
import { Screen } from '../../frame/Screen';
import { CockpitEmpty } from '../../cockpit/CockpitState';
import {
  CHIP_WORDS,
  longDay,
  pagesWord,
  paybackLine,
  type MyPaper,
  type PaidAnswer,
  type PaidMethod,
  readPaidAmount,
} from './servicePapersModel';

const CHIP_LOOK: Record<MyPaper['chip'], { tone: 'mint' | 'gold' | 'danger' | 'neutral'; icon: LucideIcon }> = {
  sent: { tone: 'neutral', icon: Send },
  checking: { tone: 'gold', icon: Eye },
  logged: { tone: 'mint', icon: CircleCheck },
  needs_page: { tone: 'gold', icon: Camera },
  rejected: { tone: 'danger', icon: Ban },
  joined: { tone: 'neutral', icon: Copy },
  waiting_signal: { tone: 'gold', icon: Smartphone },
};

function money(n: number | null | undefined) {
  return n == null ? null : `J$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function PaperChip({ chip }: { chip: MyPaper['chip'] }) {
  const look = CHIP_LOOK[chip];
  return (
    <Chip tone={look.tone} icon={look.icon}>
      {CHIP_WORDS[chip]}
    </Chip>
  );
}

function Thumb({ url, big = false }: { url?: string | null; big?: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ${
        big ? 'h-28 w-24' : 'h-12 w-12'
      }`}
    >
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <ReceiptText className="h-6 w-6 ck-accent" aria-hidden />}
    </span>
  );
}

export function MyServicePapers({ onBack, onGoToKit, onOpenSettlement }: { onBack: () => void; onGoToKit: () => void; onOpenSettlement?: () => void }) {
  const { queue } = useOffline();
  // Driver offline L4 (G2-12): the papers list is a saved copy (14 days, no page photos); papers still
  // on this phone show on top even when there is no copy and no signal.
  const block = useSavedPapers();
  const papers: MyPaper[] | null = block.data;
  const error = block.state === 'none' || block.state === 'too_old';
  const [openId, setOpenId] = useState<string | null>(null);
  // Back from one paper returns to the same place in the list.
  const place = useRef(0);
  const load = block.refresh;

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
    <ul className="flex flex-col gap-3" aria-label="Service papers">
      {rows.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            disabled={p.local}
            onClick={() => setOpenId(p.id)}
            aria-label={p.local ? undefined : `${p.shop ?? 'Service paper'}, ${longDay(p.serviceDate ?? p.sentAt)}. View paper`}
            className="ck-glass block w-full rounded-3xl p-4 text-left disabled:cursor-default"
            data-testid="my-paper-row"
          >
            <span className="flex items-start gap-4">
              <Thumb url={p.firstPageUrl} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[18px] font-semibold ck-text">{p.shop ?? 'Service paper'}</span>
                <span className="mt-0.5 block text-[14px] ck-muted">
                  {longDay(p.serviceDate ?? p.sentAt)} · {pagesWord(p.pages)}
                </span>
                {money(p.total) ? <span className="ck-num mt-1 block text-[20px] font-bold ck-text">{money(p.total)}</span> : null}
              </span>
            </span>
            <span className="mt-3 flex flex-wrap items-center gap-2">
              <PaperChip chip={p.chip} />
              {p.plate ? <span className="ck-plate">{p.plate}</span> : null}
            </span>
            {p.reason ? (
              <span className={`mt-2 block text-[14px] ${p.chip === 'rejected' ? 'text-[var(--ck-danger)]' : p.chip === 'needs_page' ? 'ck-gold' : 'ck-muted'}`}>
                {p.reason}
              </span>
            ) : null}
            {p.local ? null : (
              <span className="mt-3 flex min-h-12 w-full items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] text-[16px] font-semibold ck-text">
                View paper
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );

  const open = all.find((p) => p.id === openId) ?? null;
  if (open) return <PaperOpen paper={open} onBack={() => setOpenId(null)} onChanged={load} onOpenSettlement={onOpenSettlement} />;

  return (
    <Screen title="My service papers" onBack={onBack} testId="my-service-papers" place={place} bodyClassName="ck-text">
      {hasFigures(block) ? <SavedCopyNote blocks={[block]} /> : null}

      {error && !papers ? (
        <>
          {/* Papers still on this phone show even when the list can't load (P1.5). */}
          {waiting.length ? list(waiting) : null}
          <SavedCopyNote blocks={[block]} />
        </>
      ) : papers === null ? (
        <>
          {waiting.length ? <div className="mb-4">{list(waiting)}</div> : null}
          <div className="flex flex-col gap-4" role="status" aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <div key={i} className="ck-glass h-[150px] animate-pulse rounded-3xl" />
            ))}
          </div>
        </>
      ) : all.length === 0 ? (
        <CockpitEmpty
          title="Nothing sent yet. Scan a bill from My car kit."
          icon={ReceiptText}
          action={{ label: 'Go to My car kit', onClick: onGoToKit }}
        />
      ) : (
        list(all)
      )}
    </Screen>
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
    <Screen
      title="Service paper"
      onBack={onBack}
      testId="my-paper-open"
      bodyClassName="ck-text"
      footer={
        paper.canAddPage || paper.canFixPaid ? (
          <>
            {paper.canAddPage ? (
              <button type="button" disabled={busy} onClick={() => input.current?.click()} className="ck-btn ck-btn-primary w-full gap-2">
                {busy ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}
                Add another page
              </button>
            ) : null}
            {paper.canFixPaid ? (
              // Changing who paid moves money between the driver and the fleet: only with signal.
              <button type="button" disabled={busy || needsSignal} onClick={() => setFixing(true)} className="ck-btn ck-btn-secondary w-full flex-col">
                Fix what I paid
                {needsSignal ? <span className="text-[13px] font-normal ck-muted">Needs signal</span> : null}
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      {paper.plate ? (
        <div className="mb-3">
          <VehicleChip plate={paper.plate} />
        </div>
      ) : null}

      <div className="ck-glass rounded-3xl p-5">
        <div className="flex gap-4">
          <Thumb url={paper.firstPageUrl} big />
          <div className="min-w-0 flex-1">
            {paper.shop ? <p className="text-[18px] font-semibold">{paper.shop}</p> : null}
            <p className="text-[14px] ck-muted">
              {longDay(paper.serviceDate ?? paper.sentAt)} · {pagesWord(paper.pages)}
            </p>
            {money(paper.total) ? <p className="ck-num mt-2 text-[28px] font-extrabold leading-9">{money(paper.total)}</p> : null}
            <div className="mt-2">
              <PaperChip chip={paper.chip} />
            </div>
          </div>
        </div>
        {paper.reason ? (
          <p className={`mt-4 text-[15px] ${paper.chip === 'rejected' ? 'text-[var(--ck-danger)]' : paper.chip === 'needs_page' ? 'ck-gold' : 'ck-text'}`}>
            {paper.reason}
          </p>
        ) : null}
        {logged && (paper.jobs?.length || paper.serviceDate) ? (
          <dl className="mt-4 divide-y divide-[var(--ck-raised-border)] border-t border-[var(--ck-raised-border)] text-[15px]">
            {paper.serviceDate ? (
              <div className="flex justify-between gap-4 py-3">
                <dt className="ck-muted">Date</dt>
                <dd>{longDay(paper.serviceDate)}</dd>
              </div>
            ) : null}
            {paper.jobs?.length ? (
              <div className="flex justify-between gap-4 py-3">
                <dt className="ck-muted">Jobs</dt>
                <dd className="text-right">
                  {paper.jobs.map((j) => (
                    <span key={j} className="block">
                      {j}
                    </span>
                  ))}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </div>

      {payback ? (
        <div className="mt-4 rounded-3xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] p-4">
          <p className="flex items-start gap-3 text-[15px]">
            <Wallet className="mt-0.5 h-5 w-5 shrink-0 ck-accent" aria-hidden />
            {payback}
          </p>
          {onOpenSettlement ? (
            <button type="button" onClick={onOpenSettlement} className="ck-btn ck-btn-secondary mt-3 w-full !min-h-12">
              Open my settlement
            </button>
          ) : null}
        </div>
      ) : null}

      {added ? (
        <p className="mt-4 text-[15px] ck-accent" role="status">
          {isOnline ? 'Page sending. The fleet will look again.' : 'Page saved on this phone. It sends when you have signal.'}
        </p>
      ) : null}
      {err ? (
        <p className="mt-4 rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
          {err}
        </p>
      ) : null}
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void addPage(e.target.files?.[0])} />
    </Screen>
  );
}
