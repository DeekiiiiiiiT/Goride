/**
 * Scan service papers on the driver's phone — D2 (pages), D3 (Who paid the shop?), D4 (Sent to the fleet).
 * Ported from the Stitch folder stitch_roam_driver_service_papers (screens 3–10); copy from
 * docs/stitch/service-papers-driver-prompt.txt. Remove exists only before Send; after Send nothing is ever deleted.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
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
const ANSWER_ICON: Record<PaidAnswer, string> = {
  fleet: 'local_shipping',
  all: 'account_balance_wallet',
  part: 'payments',
  unsure: 'help',
};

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

  const header = (title: string, back: () => void) => (
    <div className="flex items-start gap-3">
      <button type="button" onClick={back} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-900 dark:text-white">
        <span className="material-symbols-outlined text-[24px]">arrow_back</span>
      </button>
      <h1 className="min-w-0 flex-1 pt-1 text-[30px] font-bold leading-tight text-slate-900 dark:text-white">{title}</h1>
      {plate && title === pageTitle ? (
        <span className="mt-2 rounded-md bg-[#eaedff] dark:bg-slate-800 px-2 py-1 font-mono text-[14px] text-slate-900 dark:text-white">{plate}</span>
      ) : null}
    </div>
  );

  // ------------------------------------------------------------------ D4 Sent to the fleet
  if (view === 'sent') {
    return (
      <div className="mx-auto flex min-h-[70vh] w-full max-w-lg flex-col px-4 pb-6 pt-10 text-slate-900 dark:text-white" data-testid="paper-sent">
        <div className="flex flex-col items-center text-center">
          <span
            className={`flex h-20 w-20 items-center justify-center rounded-full shadow-md ${sentOffline ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200' : 'bg-[#006948] text-white'}`}
          >
            <span className="material-symbols-outlined text-[40px]">{sentOffline ? 'cloud_off' : 'check'}</span>
          </span>
          <h1 className="mt-6 text-[26px] font-bold">{sentOffline ? 'Saved on this phone' : 'Sent to the fleet'}</h1>
          <p className="mt-2 text-[15px] text-slate-600 dark:text-slate-300">{workOrder ? `${readyPages.length === 1 ? '1 page' : `${readyPages.length} pages`}${workOrder.role === 'quote' ? ' · the shop\'s prices' : ' · the final bill'}` : sentSummary(readyPages.length, answer)}</p>
        </div>
        <div className={`mt-8 flex gap-3 rounded-2xl p-4 text-[15px] ${sentOffline ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100' : 'bg-[#eaedff] dark:bg-slate-800 text-slate-800 dark:text-slate-100'}`}>
          <span className="material-symbols-outlined text-[22px]">{sentOffline ? 'cloud_off' : 'schedule'}</span>
          <p>
            {sentOffline
              ? 'Saved on your phone. It will send when you have signal.'
              : workOrder?.role === 'quote'
                ? "The fleet will check the prices and tell you what the mechanic can do. Don't let work start until they answer."
                : workOrder
                  ? 'The fleet will check the bill against what they approved.'
                  : "The fleet will check the papers and log the service. If you paid, they'll add it to your settlement."}
          </p>
        </div>
        <div className="mt-auto flex flex-col items-center gap-3 pt-10">
          <button
            type="button"
            onClick={onBack}
            className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#006948] text-[16px] font-semibold text-white"
          >
            {workOrder ? 'Back to the work order' : 'Back to My car kit'}
          </button>
          <button type="button" onClick={onSeePapers} className="flex min-h-[52px] w-full items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[16px] font-semibold text-slate-900 dark:text-white">
            See my papers
          </button>
        </div>
      </div>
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
    <div key={s.key} className="overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-sm" data-testid={mileageTile ? 'paper-mileage-tile' : 'paper-page-tile'}>
      <div className="relative flex h-[180px] items-center justify-center bg-slate-100 dark:bg-slate-800">
        {s.preparing ? (
          <p className="flex items-center gap-2 text-[15px] text-slate-600 dark:text-slate-300">
            <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
            Preparing…
          </p>
        ) : s.failed ? (
          <p className="px-6 text-center text-[15px] text-red-700 dark:text-red-300">The photo didn't save on your phone. Try again.</p>
        ) : s.url ? (
          <img src={s.url} alt={label} className="h-full w-full object-cover" />
        ) : null}
        <span className={`absolute left-3 top-3 flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-[13px] font-semibold text-white ${mileageTile ? 'bg-slate-900/80' : 'bg-slate-900'}`}>
          {label}
        </span>
      </div>
      {!s.preparing && !s.failed && s.blurry ? (
        <p
          role="status"
          className="flex items-start gap-2 border-b border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-[15px] text-amber-900 dark:text-amber-100"
          data-testid="paper-blurry"
        >
          <span className="material-symbols-outlined mt-0.5 text-[20px]" aria-hidden>
            blur_on
          </span>
          <span>{mileageTile ? 'This photo looks blurry — retake it?' : 'This page looks blurry — retake it?'} Hold the phone still, in good light.</span>
        </p>
      ) : null}
      {s.preparing ? null : (
        <div className="grid grid-cols-2 gap-3 p-3">
          <button
            type="button"
            onClick={onRetake}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-[15px] font-medium ${s.blurry ? 'bg-[#006948] text-white' : 'bg-[#eaedff] dark:bg-slate-800'}`}
          >
            <span className="material-symbols-outlined text-[20px]">photo_camera</span>
            Retake
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-red-700 bg-white dark:bg-slate-900 text-[15px] font-medium text-red-700 dark:text-red-300"
          >
            <span className="material-symbols-outlined text-[20px]">delete</span>
            Remove
          </button>
        </div>
      )}
    </div>
  );

  if (restoring) {
    return <div className="mx-auto h-[60vh] w-full max-w-lg" aria-busy="true" data-testid="scan-service-papers" />;
  }

  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-slate-900 dark:text-white" data-testid="scan-service-papers">
      {header(pageTitle, onBack)}
      {restored ? (
        <p role="status" className="mt-3 rounded-xl bg-[#eaedff] dark:bg-slate-800 px-4 py-3 text-[15px]" data-testid="paper-restored">
          We kept the pages you took before. Carry on, or tap Cancel to start again.
        </p>
      ) : null}
      <div className="mt-4 flex flex-col gap-4">
        {pages.map((s, i) =>
          tile(
            s,
            String(i + 1),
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
          className="flex min-h-[64px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#006948] dark:border-emerald-500 bg-white dark:bg-slate-900 text-[16px] font-semibold text-[#006948] dark:text-emerald-400"
          data-testid="paper-add-page"
        >
          {pages.length ? '＋ Add another page' : '＋ Take a photo of a page'}
        </button>

        {mileage ? (
          tile(
            mileage,
            'Mileage',
            () => mileageInput.current?.click(),
            () => {
              setMileage(null);
              void dropPaperPhoto(captureId, mileage.key);
            },
            true,
          )
        ) : (
          <button
            type="button"
            onClick={() => mileageInput.current?.click()}
            className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-white dark:bg-slate-900 px-4 py-3 text-left shadow-sm"
          >
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eaedff] dark:bg-slate-800">
              <span className="material-symbols-outlined text-[22px]">speed</span>
              <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-amber-500" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[16px] font-semibold">Photo of the mileage</span>
              <span className="block text-[14px] text-slate-600 dark:text-slate-300">The number on the dashboard. It keeps the service history right.</span>
            </span>
          </button>
        )}

        <div className="rounded-2xl bg-white dark:bg-slate-900 p-4 shadow-sm">
          <label htmlFor="paper-note" className="text-[16px] font-semibold">
            {workOrder?.role === 'quote' ? 'Anything the mechanic said?' : 'Add a note for the fleet'}
          </label>
          <textarea
            id="paper-note"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. the mechanic said come back in 2 weeks"
            rows={3}
            className="mt-3 w-full rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-[15px] outline-none focus:border-[#006948]"
          />
          <p className="text-right text-[12px] text-slate-500 dark:text-slate-400">
            {note.length}/{NOTE_MAX}
          </p>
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
            className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-left"
            data-testid="paper-answer-row"
          >
            <span className="text-[15px] text-slate-600 dark:text-slate-300">Who paid the shop?</span>
            <span className="min-w-0 flex-1 text-right text-[15px] font-semibold">{answerRow(answer, paidAmount)}</span>
            <span className="material-symbols-outlined text-[20px]">chevron_right</span>
          </button>
        ) : null}

        {sendError ? <p className="text-[14px] text-red-700 dark:text-red-300">{sendError}</p> : null}
        {woMissing && readyPages.length ? (
          <p className="text-center text-[14px] text-slate-600 dark:text-slate-300">Answer how you paid the shop, then send.</p>
        ) : null}
        <button
          type="button"
          disabled={!canSend}
          onClick={() => void send()}
          className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-[#006948] text-[16px] font-semibold text-white disabled:opacity-40"
          data-testid="paper-send"
        >
          {sending ? <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span> : null}
          Send to the fleet
        </button>
        <button type="button" onClick={() => void cancel()} className="min-h-[52px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] font-semibold">
          Cancel
        </button>
      </div>
      <input ref={pageInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onPagePicked(e.target.files?.[0])} />
      <input ref={mileageInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onMileagePicked(e.target.files?.[0])} />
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
  const choice = (on: boolean) =>
    `flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 px-3 text-[15px] font-semibold ${
      on
        ? 'border-[#006948] bg-[#006948] text-white dark:border-emerald-500 dark:bg-emerald-600'
        : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white'
    }`;
  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 p-4 shadow-sm" data-testid="wo-paid-box">
      <p className="text-[16px] font-semibold">1. Did you pay the shop {words}?</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button type="button" aria-pressed={paid === 'same'} onClick={() => onPaid('same')} className={choice(paid === 'same')}>
          {paid === 'same' ? <span className="material-symbols-outlined text-[20px]">check</span> : null}
          Yes, {words}
        </button>
        <button type="button" aria-pressed={paid === 'different'} onClick={() => onPaid('different')} className={choice(paid === 'different')}>
          {paid === 'different' ? <span className="material-symbols-outlined text-[20px]">check</span> : null}
          A different amount
        </button>
      </div>
      {paid === 'different' ? (
        <div className="mt-3">
          <label htmlFor="wo-paid" className="text-[15px] text-slate-600 dark:text-slate-300">
            How much did you pay the shop? (J$)
          </label>
          <div className={`mt-2 flex min-h-[56px] items-center gap-3 rounded-xl border px-4 ${problem ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'}`}>
            <span className="text-[15px] text-slate-600 dark:text-slate-300">J$</span>
            <input
              id="wo-paid"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => onAmount(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-right text-[24px] font-semibold outline-none"
            />
          </div>
          {problem ? <p className="mt-2 text-[14px] text-red-700 dark:text-red-300">{problem}</p> : null}
        </div>
      ) : null}
      <p className="mt-5 text-[16px] font-semibold">2. How did you pay?</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {(Object.keys(METHOD_WORDS) as PaidMethod[]).map((m) => (
          <button key={m} type="button" onClick={() => onMethod(m)} aria-pressed={method === m} className={choice(method === m)}>
            {METHOD_WORDS[m]}
          </button>
        ))}
      </div>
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
  return (
      <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-slate-900 dark:text-white" data-testid="paper-who-paid">
        <button type="button" onClick={() => onBack()} aria-label="Back" className="flex h-11 w-11 items-center justify-center">
          <span className="material-symbols-outlined text-[24px]">arrow_back</span>
        </button>
        <h1 className="mt-2 text-[30px] font-bold leading-tight">Who paid the shop?</h1>
        <p className="mt-2 text-[16px] text-slate-600 dark:text-slate-300">
          The fleet always pays for repairs. Tell us if you paid any of it from your own pocket, so we can pay you back.
        </p>
        <div className="mt-5 flex flex-col gap-3" role="radiogroup">
          {(Object.keys(ANSWER_WORDS) as PaidAnswer[]).map((a) => (
            <div key={a}>
              <button
                type="button"
                role="radio"
                aria-checked={answer === a}
                onClick={() => {
                  onAnswer(a);
                  setShowPaidError(false);
                }}
                className={`flex min-h-[56px] w-full items-center gap-4 rounded-2xl border px-4 text-left ${answer === a ? 'border-[#006948] dark:border-emerald-500 bg-[#e3f6ee] dark:bg-emerald-950/50' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'}`}
              >
                <span className={`material-symbols-outlined text-[24px] ${answer === a ? 'text-[#006948] dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'}`}>{ANSWER_ICON[a]}</span>
                <span className="flex-1 text-[16px] font-medium">{ANSWER_WORDS[a]}</span>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${answer === a ? 'border-[#006948] dark:border-emerald-500' : 'border-slate-400 dark:border-slate-500'}`}>
                  {answer === a ? <span className="h-3 w-3 rounded-full bg-[#006948]" /> : null}
                </span>
              </button>
              {a === 'part' && answer === 'part' ? <p className="mt-2 px-6 text-[14px] text-slate-600 dark:text-slate-300">The rest was paid by the fleet.</p> : null}
            </div>
          ))}
        </div>
        {answer === 'all' || answer === 'part' ? (
          <>
            <div className="mt-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
              <label htmlFor="paper-paid" className="text-[16px] font-semibold">
                How much did you pay? (J$)
              </label>
              <div className={`mt-3 flex min-h-[56px] items-center gap-3 rounded-xl border px-4 ${showPaidError && problem ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'}`}>
                <span className="text-[15px] text-slate-600 dark:text-slate-300">J$</span>
                <input
                  id="paper-paid"
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => {
                    onAmount(e.target.value);
                    setShowPaidError(false);
                  }}
                  placeholder="0.00"
                  className="min-w-0 flex-1 bg-transparent text-right text-[24px] font-semibold outline-none"
                />
              </div>
              {showPaidError && problem ? <p className="mt-2 text-[14px] text-red-700 dark:text-red-300">{problem}</p> : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(Object.keys(METHOD_WORDS) as PaidMethod[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onMethod(m)}
                  aria-pressed={method === m}
                  className={`min-h-[44px] rounded-full border px-5 text-[15px] font-medium ${method === m ? 'border-[#006948] dark:border-emerald-500 bg-[#006948] text-white' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white'}`}
                >
                  {METHOD_WORDS[m]}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <div className="mt-8 flex flex-col gap-3">
          {error ? <p className="text-[14px] text-red-700 dark:text-red-300">{error}</p> : null}
          <button type="button" disabled={busy} onClick={done} className="min-h-[52px] rounded-xl bg-[#006948] text-[16px] font-semibold text-white disabled:opacity-50">
            Done
          </button>
          <button type="button" onClick={() => onBack()} className="min-h-[52px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] font-semibold">
            Back
          </button>
        </div>
      </div>
  );
}
