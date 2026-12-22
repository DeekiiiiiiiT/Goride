/**
 * Scan service papers on the driver's phone — D2 (pages), D3 (Who paid the shop?), D4 (Sent to the fleet).
 * Ported from the Stitch folder stitch_roam_driver_service_papers (screens 3–10); copy from
 * docs/stitch/service-papers-driver-prompt.txt. Remove exists only before Send; after Send nothing is ever deleted.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, Check, ChevronRight, CircleAlert, CircleCheck, Clock, Gauge, LoaderCircle, Plus, Smartphone, Trash2, TriangleAlert } from 'lucide-react';
import { Chip } from '../../fleet/expenses/ExpenseListParts';
import { VehicleChip } from '../../fleet/expenses/ExpenseStepParts';
import { Screen } from '../../frame/Screen';
import { InfoTip } from '../../cockpit/InfoTip';
import { ChoiceRows, KIT_TEXTAREA } from '../KitSheetParts';
import { PHOTO_STORAGE_FULL_MESSAGE, PhotoStorageFullError } from '../../../services/offlineBlobStore';
import { compressImage, OCR_COMPRESS_OPTS } from '../../../utils/compressImage';
import { checkPhotoSharpness } from './photoSharpness';
import {
  cancelPaperDraft,
  dropPaperPhoto,
  flushPaperDraft,
  getPaperPhoto,
  loadPaperDraft,
  paperDraftRef,
  paperPhotoKey,
  putPaperPhoto,
  savePaperDraft,
} from './servicePaperDraftStore';
import { useOffline } from '../../providers/OfflineProvider';
import {
  ANSWER_WORDS,
  METHOD_WORDS,
  answerRow,
  paidProblem,
  readPaidAmount,
  sentSummary,
  type PaidAnswer,
  type PaidMethod,
} from './servicePapersModel';

/** blurry: the phone's own check said the writing is soft. A warning only: it never stops Send. */
type Shot = { key: string; file: File | null; url: string | null; preparing: boolean; failed: boolean; blurry?: boolean };

const NOTE_MAX = 300;

function newShot(): Shot {
  return { key: crypto.randomUUID(), file: null, url: null, preparing: true, failed: false };
}

export function ScanServicePapers({
  plate,
  vehicleId,
  onBack,
  onSeePapers,
  onSent,
  workOrder = null,
}: {
  plate: string | null;
  vehicleId: string | null;
  onBack: () => void;
  onSeePapers: () => void;
  onSent: () => void;
  /** A service work order's prices ("quote") or final bill; youPay = what he pays the shop, if any. */
  workOrder?: { id: string; role: 'quote' | 'final'; youPay: number | null } | null;
}) {
  const woPays = workOrder?.role === 'final' && workOrder.youPay != null && workOrder.youPay > 0;
  const pageTitle = workOrder?.role === 'quote' ? 'Send the prices' : workOrder ? 'Send the final bill' : 'Scan service papers';
  const { isOnline, addToQueue } = useOffline();
  // One id per paper, made when the screen opens (or kept from the draft): a re-send is the same paper.
  const woId = workOrder?.id ?? null;
  const woRole = workOrder?.role ?? null;
  const draftRef = useMemo(() => paperDraftRef(woId && woRole ? { id: woId, role: woRole } : null), [woId, woRole]);
  const [captureId, setCaptureId] = useState<string>(() => crypto.randomUUID());
  const captureIdRef = useRef(captureId);
  captureIdRef.current = captureId;
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());
  // P1.5: the paper is kept on the phone from the first photo; an app kill brings it back here.
  const [restoring, setRestoring] = useState(true);
  const [restored, setRestored] = useState(false);
  const [pages, setPages] = useState<Shot[]>([]);
  const [mileage, setMileage] = useState<Shot | null>(null);
  const [note, setNote] = useState('');
  const [answer, setAnswer] = useState<PaidAnswer>(woPays ? 'all' : 'fleet');
  const [amountText, setAmountText] = useState(woPays ? String(workOrder?.youPay ?? '') : '');
  const [method, setMethod] = useState<PaidMethod>('cash');
  // Work order final bill: nothing is picked for him; he answers both questions himself.
  const [woPaid, setWoPaid] = useState<null | 'same' | 'different'>(null);
  const [woMethod, setWoMethod] = useState<PaidMethod | null>(null);
  const [askedWhoPaid, setAskedWhoPaid] = useState(false);
  const [view, setView] = useState<'scan' | 'who' | 'sent'>('scan');
  const [sentOffline, setSentOffline] = useState(false);
  const sentRef = useRef(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const pageInput = useRef<HTMLInputElement>(null);
  const mileageInput = useRef<HTMLInputElement>(null);
  const retakeKey = useRef<string | null>(null);

  const urls = useRef(new Set<string>());
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const prepare = async (raw: File, shot: Shot): Promise<Shot> => {
    try {
      const file = await compressImage(raw, OCR_COMPRESS_OPTS);
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      await putPaperPhoto(captureIdRef.current, shot.key, file);
      const blurry = (await checkPhotoSharpness(file)) === 'blurry';
      return { ...shot, file, url, preparing: false, failed: false, blurry };
    } catch (e) {
      // L6: a full phone says so; the page is not kept, and the pages already saved stay.
      if (e instanceof PhotoStorageFullError) toast.error(PHOTO_STORAGE_FULL_MESSAGE);
      return { ...shot, preparing: false, failed: true };
    }
  };

  const onPagePicked = async (raw: File | undefined) => {
    if (pageInput.current) pageInput.current.value = '';
    if (!raw) return;
    const replacing = retakeKey.current;
    retakeKey.current = null;
    const shot = replacing ? { ...newShot(), key: replacing } : newShot();
    setPages((list) => (replacing ? list.map((s) => (s.key === replacing ? shot : s)) : [...list, shot]));
    const done = await prepare(raw, shot);
    setPages((list) => list.map((s) => (s.key === done.key ? done : s)));
    // D3 opens once the first page exists, before Send.
    if (!replacing && !askedWhoPaid && !workOrder) {
      setAskedWhoPaid(true);
      setView('who');
    }
  };

  const onMileagePicked = async (raw: File | undefined) => {
    if (mileageInput.current) mileageInput.current.value = '';
    if (!raw) return;
    const shot = newShot();
    const old = mileage?.key;
    setMileage(shot);
    setMileage(await prepare(raw, shot));
    if (old) void dropPaperPhoto(captureIdRef.current, old);
  };

  // Bring back a paper left half-done (app closed, phone died). Nothing is shown until this has looked.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const d = await loadPaperDraft(draftRef);
      if (d && alive) {
        const toShot = async (key: string): Promise<Shot | null> => {
          const blob = await getPaperPhoto(d.captureId, key);
          if (!blob) return null;
          const file = new File([blob], `${key}.jpg`, { type: blob.type || 'image/jpeg' });
          const url = URL.createObjectURL(file);
          urls.current.add(url);
          return { key, file, url, preparing: false, failed: false };
        };
        const kept = (await Promise.all(d.pageKeys.map(toShot))).filter((x): x is Shot => x !== null);
        const keptMileage = d.mileageKey ? await toShot(d.mileageKey) : null;
        if (!alive) return;
        setCaptureId(d.captureId);
        setOpenedAt(d.openedAt);
        setPages(kept);
        setMileage(keptMileage);
        setNote(d.note);
        setAnswer(d.answer);
        setAmountText(d.amountText);
        setMethod(d.method);
        setWoPaid(d.woPaid);
        setWoMethod(d.woMethod);
        setAskedWhoPaid(d.askedWhoPaid);
        setRestored(kept.length > 0);
      }
      if (alive) setRestoring(false);
    })();
    return () => {
      alive = false;
    };
  }, [draftRef]);

  // Keep the paper on the phone after every change (photos are already stored as they are taken).
  useEffect(() => {
    if (restoring || sentRef.current) return;
    const pageKeys = pages.filter((p) => p.file && !p.preparing).map((p) => p.key);
    const mileageKey = mileage?.file && !mileage.preparing ? mileage.key : null;
    if (!pageKeys.length && !mileageKey) return;
    savePaperDraft(draftRef, { captureId, openedAt, pageKeys, mileageKey, note, answer, amountText, method, woPaid, woMethod, askedWhoPaid });
  }, [restoring, draftRef, captureId, openedAt, pages, mileage, note, answer, amountText, method, woPaid, woMethod, askedWhoPaid]);

  const readyPages = pages.filter((p) => p.file);
  const canSend =
    readyPages.length > 0 &&
    !pages.some((p) => p.preparing) &&
    !mileage?.preparing &&
    !sending &&
    // A work order's final bill: what he paid the shop must be a real amount.
    (!woPays || (woPaid !== null && woMethod !== null && !paidProblem('all', amountText)));
  const woMissing = woPays && (woPaid === null || woMethod === null);
  const paidAmount = answer === 'all' || answer === 'part' ? readPaidAmount(amountText) : null;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setSendError(null);
    // Pages in order, then the mileage photo; each keeps the photo already stored on the phone.
    const stored: Array<{ blobKey: string; fileName: string; mimeType: string; kind: 'page' | 'mileage'; pageNo: number }> = readyPages.map((p, i) => ({
      blobKey: paperPhotoKey(captureId, p.key),
      fileName: `page${i + 1}.jpg`,
      mimeType: (p.file as File).type || 'image/jpeg',
      kind: 'page',
      pageNo: i + 1,
    }));
    if (mileage?.file) {
      stored.push({ blobKey: paperPhotoKey(captureId, mileage.key), fileName: 'mileage.jpg', mimeType: mileage.file.type || 'image/jpeg', kind: 'mileage', pageNo: stored.length + 1 });
    }
    try {
      await flushPaperDraft();
      // P1.5: always through the phone's waiting list (it sends at once with signal). Same capture id = same paper.
      await addToQueue(
        {
          type: 'SUBMIT_SERVICE_PAPER',
          payload: {
            captureId,
            vehicleId,
            vehiclePlate: plate,
            capturedAt: openedAt,
            note: note.trim() || null,
            answer,
            paidAmount,
            paidMethod: paidAmount != null ? (woPays ? woMethod : method) : null,
            workOrderId: workOrder?.id ?? null,
            paperRole: workOrder?.role ?? null,
            pages: stored,
            label: 'Service papers',
          },
        },
        { id: captureId, capturedAt: Date.parse(openedAt), releaseDraft: draftRef },
      );
      sentRef.current = true;
      setSentOffline(!isOnline);
      setView('sent');
      onSent();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "The paper didn't save on your phone. Try again.");
    } finally {
      setSending(false);
    }
  };

  /** Cancel before Send: nothing was sent, so the pages on this phone go. */
  const cancel = async () => {
    const keys = [...pages.map((p) => p.key), ...(mileage ? [mileage.key] : [])];
    await cancelPaperDraft(draftRef, captureId, keys).catch(() => undefined);
    onBack();
  };

  // ------------------------------------------------------------------ D4 Sent to the fleet
  if (view === 'sent') {
    return (
      <Screen
        title={sentOffline ? 'Saved on this phone' : 'Sent to the fleet'}
        nav={false}
        onBack={onBack}
        testId="paper-sent"
        bodyClassName="justify-center ck-text"
        footer={
          <>
            <button type="button" onClick={onSeePapers} className="ck-btn ck-btn-secondary w-full">
              See my papers
            </button>
            <button type="button" onClick={onBack} className="ck-btn ck-btn-primary w-full">
              {workOrder ? 'Back to the work order' : 'Back to My car kit'}
            </button>
          </>
        }
      >
        <div className="flex flex-col items-center text-center">
          <span
            className={`flex h-24 w-24 items-center justify-center rounded-full border-2 ${
              sentOffline ? 'border-[var(--ck-gold)] ck-gold' : 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent'
            }`}
          >
            {sentOffline ? <Smartphone className="h-11 w-11" aria-hidden /> : <CircleCheck className="h-12 w-12" aria-hidden />}
          </span>
          <p className="mt-5 text-[17px] ck-text" role="status">
            {workOrder
              ? `${readyPages.length === 1 ? '1 page' : `${readyPages.length} pages`}${workOrder.role === 'quote' ? " · the shop's prices" : ' · the final bill'}`
              : sentSummary(readyPages.length, answer)}
          </p>
          <div className="mt-4">
            {sentOffline ? (
              <Chip tone="gold" icon={Smartphone}>Sends when you have signal</Chip>
            ) : (
              <Chip tone="gold" icon={Clock}>{workOrder?.role === 'quote' ? "Don't start work yet" : 'Fleet is checking'}</Chip>
            )}
          </div>
        </div>
      </Screen>
    );
  }

  // ------------------------------------------------------------------ D3 Who paid the shop?
  if (view === 'who') {
    return (
      <WhoPaidScreen
        answer={answer}
        amountText={amountText}
        method={method}
        onAnswer={setAnswer}
        onAmount={setAmountText}
        onMethod={setMethod}
        onDone={() => setView('scan')}
        onBack={() => setView('scan')}
      />
    );
  }

  // ------------------------------------------------------------------ D2 Scan service papers
  const tile = (s: Shot, label: string, onRetake: () => void, onRemove: () => void, mileageTile = false) => (
    <div key={s.key} className="ck-glass overflow-hidden rounded-3xl" data-testid={mileageTile ? 'paper-mileage-tile' : 'paper-page-tile'}>
      <div className="flex items-center gap-4 p-3">
        <div className="relative flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
          {s.preparing ? (
            <LoaderCircle className="h-6 w-6 animate-spin ck-muted" aria-hidden />
          ) : s.failed ? (
            <CircleAlert className="h-6 w-6 text-[var(--ck-danger)]" aria-hidden />
          ) : s.url ? (
            <img src={s.url} alt={label} className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-medium ck-text">{label}</p>
          {s.preparing ? (
            <p className="text-[14px] ck-muted">Preparing…</p>
          ) : s.failed ? (
            <p className="text-[14px] text-[var(--ck-danger)]">The photo didn't save on your phone. Try again.</p>
          ) : null}
        </div>
      </div>
      {!s.preparing && !s.failed && s.blurry ? (
        <p role="status" className="mx-3 mb-3 flex items-start gap-2 rounded-2xl border border-[var(--ck-gold)] px-4 py-3 text-[15px] ck-gold" data-testid="paper-blurry">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <span>{mileageTile ? 'This photo looks blurry — retake it?' : 'This page looks blurry — retake it?'} Hold the phone still, in good light.</span>
        </p>
      ) : null}
      {s.preparing ? null : (
        <div className="grid grid-cols-2 gap-3 px-3 pb-3">
          <button type="button" onClick={onRetake} className={`ck-btn !min-h-12 w-full gap-2 ${s.blurry ? 'ck-btn-primary' : 'ck-btn-secondary'}`}>
            <Camera className="h-5 w-5" aria-hidden />
            Retake
          </button>
          <button type="button" onClick={onRemove} className="ck-btn ck-btn-secondary !min-h-12 w-full gap-2 !text-[var(--ck-danger)]">
            <Trash2 className="h-5 w-5" aria-hidden />
            Remove
          </button>
        </div>
      )}
    </div>
  );

  if (restoring) {
    return <Screen title={pageTitle} nav={false} onBack={onBack} testId="scan-service-papers" />;
  }

  return (
    <Screen
      title={pageTitle}
      nav={false}
      onBack={onBack}
      testId="scan-service-papers"
      bodyClassName="ck-text"
      more={[{ label: 'Cancel scan', onClick: () => void cancel(), danger: true, disabled: sending }]}
      footer={
        <>
          {sendError ? (
            <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
              {sendError}
            </p>
          ) : null}
          {woMissing && readyPages.length ? <p className="text-center text-[14px] ck-muted">Answer how you paid the shop, then send.</p> : null}
          <button type="button" disabled={!canSend} onClick={() => void send()} className="ck-btn ck-btn-primary w-full gap-2" data-testid="paper-send">
            {sending ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden /> : null}
            Send to fleet
          </button>
        </>
      }
    >
      {plate ? (
        <div className="mb-3">
          <VehicleChip plate={plate} />
        </div>
      ) : null}
      {restored ? (
        <p role="status" className="mb-4 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 py-3 text-[15px]" data-testid="paper-restored">
          We kept the pages you took before. Carry on, or cancel to start again.
        </p>
      ) : null}
      <div className="flex flex-col gap-4">
        {pages.map((s, i) =>
          tile(
            s,
            `Page ${i + 1}`,
            () => {
              retakeKey.current = s.key;
              pageInput.current?.click();
            },
            () => {
              setPages((list) => list.filter((p) => p.key !== s.key));
              void dropPaperPhoto(captureId, s.key);
            },
          ),
        )}
        <button
          type="button"
          onClick={() => {
            retakeKey.current = null;
            pageInput.current?.click();
          }}
          className="ck-btn ck-btn-secondary w-full gap-2 border-dashed"
          data-testid="paper-add-page"
        >
          <Plus className="h-5 w-5 ck-accent" aria-hidden />
          {pages.length ? 'Add another page' : 'Take a photo of a page'}
        </button>

        {mileage ? (
          tile(
            mileage,
            'Odometer photo',
            () => mileageInput.current?.click(),
            () => {
              setMileage(null);
              void dropPaperPhoto(captureId, mileage.key);
            },
            true,
          )
        ) : (
          <button type="button" onClick={() => mileageInput.current?.click()} className="ck-btn ck-btn-secondary w-full gap-2">
            <Gauge className="h-5 w-5 ck-accent" aria-hidden />
            Add odometer photo (optional)
          </button>
        )}

        <div className="space-y-2">
          <label htmlFor="paper-note" className="block text-[16px] font-medium">
            {workOrder?.role === 'quote' ? 'Anything the mechanic said? (optional)' : 'Note (optional)'}
          </label>
          <textarea
            id="paper-note"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note"
            rows={3}
            className={KIT_TEXTAREA}
          />
          {note.length > NOTE_MAX - 50 ? (
            <p className="text-right text-[13px] ck-muted">
              {note.length}/{NOTE_MAX}
            </p>
          ) : null}
        </div>

        {woPays ? (
          <WorkOrderPaidBox
            amountText={amountText}
            onAmount={setAmountText}
            paid={woPaid}
            onPaid={(p) => {
              setWoPaid(p);
              if (p === 'same') setAmountText(String(workOrder?.youPay ?? ''));
            }}
            method={woMethod}
            onMethod={setWoMethod}
            expected={workOrder?.youPay ?? 0}
          />
        ) : null}
        {readyPages.length && !workOrder ? (
          <button
            type="button"
            onClick={() => setView('who')}
            className="flex min-h-[64px] w-full items-center gap-3 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 text-left"
            data-testid="paper-answer-row"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] ck-muted">Who paid the shop?</span>
              <span className="block text-[16px] font-medium">{answerRow(answer, paidAmount)}</span>
            </span>
            <ChevronRight className="h-5 w-5 ck-muted" aria-hidden />
          </button>
        ) : null}

      </div>
      <input ref={pageInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onPagePicked(e.target.files?.[0])} />
      <input ref={mileageInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onMileagePicked(e.target.files?.[0])} />
    </Screen>
  );
}

const pill = (on: boolean) =>
  `inline-flex min-h-12 items-center gap-2 rounded-full border px-5 text-[16px] ${
    on ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] font-medium ck-accent' : 'border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text'
  }`;

function MethodChips({ method, onMethod }: { method: PaidMethod | null; onMethod: (m: PaidMethod) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {(Object.keys(METHOD_WORDS) as PaidMethod[]).map((m) => (
        <button key={m} type="button" onClick={() => onMethod(m)} aria-pressed={method === m} className={pill(method === m)}>
          {method === m ? <Check className="h-4 w-4" aria-hidden /> : null}
          {METHOD_WORDS[m]}
        </button>
      ))}
    </div>
  );
}

function AmountBox({ id, value, onChange, bad, placeholder }: { id: string; value: string; onChange: (t: string) => void; bad: boolean; placeholder?: string }) {
  return (
    <div className={`flex min-h-14 items-center gap-3 rounded-2xl border bg-[var(--ck-raised)] px-4 ${bad ? 'border-[var(--ck-danger-border)]' : 'border-[var(--ck-raised-border)]'}`}>
      <span className="text-[16px] ck-muted">J$</span>
      <input
        id={id}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="ck-num min-w-0 flex-1 bg-transparent text-right text-[24px] font-semibold ck-text outline-none placeholder:text-[var(--ck-helper)]"
      />
    </div>
  );
}

/** Work order final bill (D9): "Did you pay the shop J$X?" — filled with what the fleet agreed; he fixes it if different. */
function WorkOrderPaidBox({
  amountText,
  onAmount,
  paid,
  onPaid,
  method,
  onMethod,
  expected,
}: {
  amountText: string;
  onAmount: (t: string) => void;
  paid: null | 'same' | 'different';
  onPaid: (p: 'same' | 'different') => void;
  method: PaidMethod | null;
  onMethod: (m: PaidMethod) => void;
  expected: number;
}) {
  const problem = paid === 'different' ? paidProblem('all', amountText) : null;
  const words = `J$${expected.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <div className="ck-glass space-y-4 rounded-3xl p-5" data-testid="wo-paid-box">
      <p className="text-[16px] font-medium">Did you pay the shop {words}?</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={paid === 'same'} onClick={() => onPaid('same')} className={pill(paid === 'same')}>
          {paid === 'same' ? <Check className="h-4 w-4" aria-hidden /> : null}
          Yes, {words}
        </button>
        <button type="button" aria-pressed={paid === 'different'} onClick={() => onPaid('different')} className={pill(paid === 'different')}>
          {paid === 'different' ? <Check className="h-4 w-4" aria-hidden /> : null}
          A different amount
        </button>
      </div>
      {paid === 'different' ? (
        <div className="space-y-2">
          <label htmlFor="wo-paid" className="block text-[15px] ck-muted">
            Amount paid
          </label>
          <AmountBox id="wo-paid" value={amountText} onChange={onAmount} bad={!!problem} />
          {problem ? <p className="text-[14px] text-[var(--ck-danger)]">{problem}</p> : null}
        </div>
      ) : null}
      <p className="text-[16px] font-medium">How did you pay?</p>
      <MethodChips method={method} onMethod={onMethod} />
    </div>
  );
}

/** D3 — also opened from "Fix what I paid" on My service papers. */
export function WhoPaidScreen({
  answer,
  amountText,
  method,
  onAnswer,
  onAmount,
  onMethod,
  onDone,
  onBack,
  busy = false,
  error = null,
}: {
  answer: PaidAnswer;
  amountText: string;
  method: PaidMethod;
  onAnswer: (a: PaidAnswer) => void;
  onAmount: (t: string) => void;
  onMethod: (m: PaidMethod) => void;
  onDone: () => void;
  onBack: () => void;
  busy?: boolean;
  error?: string | null;
}) {
  const [showPaidError, setShowPaidError] = useState(false);
  const problem = paidProblem(answer, amountText);
  const done = () => {
    if (problem) {
      setShowPaidError(true);
      return;
    }
    setShowPaidError(false);
    onDone();
  };
  const options = (Object.keys(ANSWER_WORDS) as PaidAnswer[]).map((a) => ({ value: a, label: ANSWER_WORDS[a] }));
  return (
    <Screen
      title="Who paid the shop?"
      nav={false}
      onBack={onBack}
      testId="paper-who-paid"
      bodyClassName="ck-text"
      footer={
        <>
          {error ? (
            <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" disabled={busy} onClick={done} className="ck-btn ck-btn-primary w-full">
            Done
          </button>
        </>
      }
    >
      <div className="mb-1 flex items-center gap-1">
        <p className="text-[16px] ck-muted">Pick one</p>
        <InfoTip label="About who paid" text="The fleet pays for repairs. If you paid any of it yourself, they pay you back." />
      </div>
      <ChoiceRows
        label="Who paid the shop?"
        options={options}
        value={answer}
        onChange={(a) => {
          onAnswer(a);
          setShowPaidError(false);
        }}
      />
      {answer === 'all' || answer === 'part' ? (
        <div className="mt-5 space-y-4">
          <div className="space-y-2">
            <label htmlFor="paper-paid" className="block text-[16px] font-medium">
              Amount paid
            </label>
            <AmountBox
              id="paper-paid"
              value={amountText}
              placeholder="0.00"
              bad={showPaidError && !!problem}
              onChange={(t) => {
                onAmount(t);
                setShowPaidError(false);
              }}
            />
            {showPaidError && problem ? <p className="text-[14px] text-[var(--ck-danger)]">{problem}</p> : null}
          </div>
          <div className="space-y-2">
            <p className="text-[16px] font-medium">How did you pay?</p>
            <MethodChips method={method} onMethod={onMethod} />
          </div>
        </div>
      ) : null}
    </Screen>
  );
}
