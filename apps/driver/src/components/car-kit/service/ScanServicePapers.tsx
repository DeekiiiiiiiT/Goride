/**
 * Scan service papers on the driver's phone — D2 (pages), D3 (Who paid the shop?), D4 (Sent to the fleet).
 * Ported from the Stitch folder stitch_roam_driver_service_papers (screens 3–10); copy from
 * docs/stitch/service-papers-driver-prompt.txt. Remove exists only before Send; after Send nothing is ever deleted.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { compressImage, OCR_COMPRESS_OPTS } from '../../../utils/compressImage';
import { checkPhotoSharpness } from './photoSharpness';
import { offlineBlobStore } from '../../../services/offlineBlobStore';
import { servicePapersApi, type PaperPageFile } from '../../../services/servicePapersApi';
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
}: {
  plate: string | null;
  vehicleId: string | null;
  onBack: () => void;
  onSeePapers: () => void;
  onSent: () => void;
}) {
  const { isOnline, addToQueue } = useOffline();
  // One id per paper, made when the screen opens: a re-send (outbox or a second tap) is the same paper.
  const captureId = useMemo(() => crypto.randomUUID(), []);
  const [pages, setPages] = useState<Shot[]>([]);
  const [mileage, setMileage] = useState<Shot | null>(null);
  const [note, setNote] = useState('');
  const [answer, setAnswer] = useState<PaidAnswer>('fleet');
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<PaidMethod>('cash');
  const [askedWhoPaid, setAskedWhoPaid] = useState(false);
  const [view, setView] = useState<'scan' | 'who' | 'sent'>('scan');
  const [sentOffline, setSentOffline] = useState(false);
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
      const blurry = (await checkPhotoSharpness(file)) === 'blurry';
      return { ...shot, file, url, preparing: false, failed: false, blurry };
    } catch {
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
    if (!replacing && !askedWhoPaid) {
      setAskedWhoPaid(true);
      setView('who');
    }
  };

  const onMileagePicked = async (raw: File | undefined) => {
    if (mileageInput.current) mileageInput.current.value = '';
    if (!raw) return;
    const shot = newShot();
    setMileage(shot);
    setMileage(await prepare(raw, shot));
  };

  const readyPages = pages.filter((p) => p.file);
  const canSend = readyPages.length > 0 && !pages.some((p) => p.preparing) && !mileage?.preparing && !sending;
  const paidAmount = answer === 'all' || answer === 'part' ? readPaidAmount(amountText) : null;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setSendError(null);
    const files: PaperPageFile[] = readyPages.map((p, i) => ({ file: p.file as File, kind: 'page', pageNo: i + 1 }));
    if (mileage?.file) files.push({ file: mileage.file, kind: 'mileage', pageNo: files.length + 1 });
    const draft = {
      captureId,
      vehicleId,
      note: note.trim() || null,
      answer,
      paidAmount,
      paidMethod: paidAmount != null ? method : null,
    };
    const queue = async () => {
      const stored: Array<{ blobKey: string; fileName: string; mimeType: string; kind: 'page' | 'mileage'; pageNo: number }> = [];
      for (const f of files) {
        const blobKey = `service-paper-${captureId}-${f.kind === 'mileage' ? 'mileage' : `page${f.pageNo}`}`;
        await offlineBlobStore.put(blobKey, f.file);
        stored.push({ blobKey, fileName: f.file.name, mimeType: f.file.type, kind: f.kind, pageNo: f.pageNo });
      }
      addToQueue({ type: 'SUBMIT_SERVICE_PAPER', payload: { ...draft, pages: stored, label: 'Service papers' } });
      setSentOffline(true);
    };
    try {
      if (!isOnline) await queue();
      else {
        try {
          await servicePapersApi.send(draft, files);
        } catch (e) {
          // No signal mid-send: keep it on the phone; the outbox sends the same paper later.
          if (!navigator.onLine || (e instanceof TypeError)) await queue();
          else throw e;
        }
      }
      setView('sent');
      onSent();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "The paper didn't send. Try again.");
    } finally {
      setSending(false);
    }
  };

  const header = (title: string, back: () => void) => (
    <div className="flex items-start gap-3">
      <button type="button" onClick={back} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-900">
        <span className="material-symbols-outlined text-[24px]">arrow_back</span>
      </button>
      <h1 className="min-w-0 flex-1 pt-1 text-[30px] font-bold leading-tight text-slate-900">{title}</h1>
      {plate && title === 'Scan service papers' ? (
        <span className="mt-2 rounded-md bg-[#eaedff] px-2 py-1 font-mono text-[14px] text-slate-900">{plate}</span>
      ) : null}
    </div>
  );

  // ------------------------------------------------------------------ D4 Sent to the fleet
  if (view === 'sent') {
    return (
      <div className="mx-auto flex min-h-[70vh] w-full max-w-lg flex-col px-4 pb-6 pt-10 text-slate-900" data-testid="paper-sent">
        <div className="flex flex-col items-center text-center">
          <span
            className={`flex h-20 w-20 items-center justify-center rounded-full shadow-md ${sentOffline ? 'bg-amber-100 text-amber-800' : 'bg-[#006948] text-white'}`}
          >
            <span className="material-symbols-outlined text-[40px]">{sentOffline ? 'cloud_off' : 'check'}</span>
          </span>
          <h1 className="mt-6 text-[26px] font-bold">Sent to the fleet</h1>
          <p className="mt-2 text-[15px] text-slate-600">{sentSummary(readyPages.length, answer)}</p>
        </div>
        <div className={`mt-8 flex gap-3 rounded-2xl p-4 text-[15px] ${sentOffline ? 'bg-amber-50 text-amber-900' : 'bg-[#eaedff] text-slate-800'}`}>
          <span className="material-symbols-outlined text-[22px]">{sentOffline ? 'cloud_off' : 'schedule'}</span>
          <p>
            {sentOffline
              ? 'Saved on your phone. It will send when you have signal.'
              : "The fleet will check the papers and log the service. If you paid, they'll add it to your settlement."}
          </p>
        </div>
        <div className="mt-auto flex flex-col items-center gap-3 pt-10">
          <button
            type="button"
            onClick={onBack}
            className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#006948] text-[16px] font-semibold text-white"
          >
            Back to My car kit
          </button>
          <button type="button" onClick={onSeePapers} className="min-h-[44px] px-4 text-[15px] text-slate-700">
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
    <div key={s.key} className="overflow-hidden rounded-2xl bg-white shadow-sm" data-testid={mileageTile ? 'paper-mileage-tile' : 'paper-page-tile'}>
      <div className="relative flex h-[180px] items-center justify-center bg-slate-100">
        {s.preparing ? (
          <p className="flex items-center gap-2 text-[15px] text-slate-600">
            <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
            Preparing…
          </p>
        ) : s.failed ? (
          <p className="px-6 text-center text-[15px] text-red-700">The photo didn't save on your phone. Try again.</p>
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
          className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3 text-[15px] text-amber-900"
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
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-[15px] font-medium ${s.blurry ? 'bg-[#006948] text-white' : 'bg-[#eaedff]'}`}
          >
            <span className="material-symbols-outlined text-[20px]">photo_camera</span>
            Retake
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-red-700 bg-white text-[15px] font-medium text-red-700"
          >
            <span className="material-symbols-outlined text-[20px]">delete</span>
            Remove
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-slate-900" data-testid="scan-service-papers">
      {header('Scan service papers', onBack)}
      <div className="mt-4 flex flex-col gap-4">
        {pages.map((s, i) =>
          tile(
            s,
            String(i + 1),
            () => {
              retakeKey.current = s.key;
              pageInput.current?.click();
            },
            () => setPages((list) => list.filter((p) => p.key !== s.key)),
          ),
        )}
        <button
          type="button"
          onClick={() => {
            retakeKey.current = null;
            pageInput.current?.click();
          }}
          className="flex min-h-[64px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#006948] bg-white text-[16px] font-semibold text-[#006948]"
          data-testid="paper-add-page"
        >
          ＋ Take a photo of a page
        </button>

        {mileage ? (
          tile(mileage, 'Mileage', () => mileageInput.current?.click(), () => setMileage(null), true)
        ) : (
          <button
            type="button"
            onClick={() => mileageInput.current?.click()}
            className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm"
          >
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eaedff]">
              <span className="material-symbols-outlined text-[22px]">speed</span>
              <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-amber-500" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[16px] font-semibold">Photo of the mileage</span>
              <span className="block text-[14px] text-slate-600">The number on the dashboard. It keeps the service history right.</span>
            </span>
          </button>
        )}

        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <label htmlFor="paper-note" className="text-[16px] font-semibold">
            Add a note for the fleet
          </label>
          <textarea
            id="paper-note"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. the mechanic said come back in 2 weeks"
            rows={3}
            className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-[15px] outline-none focus:border-[#006948]"
          />
          <p className="text-right text-[12px] text-slate-500">
            {note.length}/{NOTE_MAX}
          </p>
        </div>

        {readyPages.length ? (
          <button
            type="button"
            onClick={() => setView('who')}
            className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 text-left"
            data-testid="paper-answer-row"
          >
            <span className="text-[15px] text-slate-600">Who paid the shop?</span>
            <span className="min-w-0 flex-1 text-right text-[15px] font-semibold">{answerRow(answer, paidAmount)}</span>
            <span className="material-symbols-outlined text-[20px]">chevron_right</span>
          </button>
        ) : null}

        {sendError ? <p className="text-[14px] text-red-700">{sendError}</p> : null}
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
        <button type="button" onClick={onBack} className="min-h-[52px] rounded-xl border border-slate-200 bg-white text-[16px] font-semibold">
          Cancel
        </button>
      </div>
      <input ref={pageInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onPagePicked(e.target.files?.[0])} />
      <input ref={mileageInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void onMileagePicked(e.target.files?.[0])} />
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
      <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-slate-900" data-testid="paper-who-paid">
        <button type="button" onClick={() => onBack()} aria-label="Back" className="flex h-11 w-11 items-center justify-center">
          <span className="material-symbols-outlined text-[24px]">arrow_back</span>
        </button>
        <h1 className="mt-2 text-[30px] font-bold leading-tight">Who paid the shop?</h1>
        <p className="mt-2 text-[16px] text-slate-600">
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
                className={`flex min-h-[56px] w-full items-center gap-4 rounded-2xl border px-4 text-left ${answer === a ? 'border-[#006948] bg-[#e3f6ee]' : 'border-slate-200 bg-white'}`}
              >
                <span className={`material-symbols-outlined text-[24px] ${answer === a ? 'text-[#006948]' : 'text-slate-700'}`}>{ANSWER_ICON[a]}</span>
                <span className="flex-1 text-[16px] font-medium">{ANSWER_WORDS[a]}</span>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${answer === a ? 'border-[#006948]' : 'border-slate-400'}`}>
                  {answer === a ? <span className="h-3 w-3 rounded-full bg-[#006948]" /> : null}
                </span>
              </button>
              {a === 'part' && answer === 'part' ? <p className="mt-2 px-6 text-[14px] text-slate-600">The rest was paid by the fleet.</p> : null}
            </div>
          ))}
        </div>
        {answer === 'all' || answer === 'part' ? (
          <>
            <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
              <label htmlFor="paper-paid" className="text-[16px] font-semibold">
                How much did you pay? (J$)
              </label>
              <div className={`mt-3 flex min-h-[56px] items-center gap-3 rounded-xl border px-4 ${showPaidError && problem ? 'border-red-500' : 'border-slate-200'}`}>
                <span className="text-[15px] text-slate-600">J$</span>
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
              {showPaidError && problem ? <p className="mt-2 text-[14px] text-red-700">{problem}</p> : null}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(Object.keys(METHOD_WORDS) as PaidMethod[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onMethod(m)}
                  aria-pressed={method === m}
                  className={`min-h-[44px] rounded-full border px-5 text-[15px] font-medium ${method === m ? 'border-[#006948] bg-[#006948] text-white' : 'border-slate-200 bg-white text-slate-900'}`}
                >
                  {METHOD_WORDS[m]}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <div className="mt-8 flex flex-col gap-3">
          {error ? <p className="text-[14px] text-red-700">{error}</p> : null}
          <button type="button" disabled={busy} onClick={done} className="min-h-[52px] rounded-xl bg-[#006948] text-[16px] font-semibold text-white disabled:opacity-50">
            Done
          </button>
          <button type="button" onClick={() => onBack()} className="min-h-[52px] rounded-xl border border-slate-200 bg-white text-[16px] font-semibold">
            Back
          </button>
        </div>
      </div>
  );
}
