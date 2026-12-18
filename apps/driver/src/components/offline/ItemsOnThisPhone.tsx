import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Car,
  Eye,
  Fuel,
  ImageOff,
  Loader2,
  Package,
  Plus,
  Receipt,
  Route,
  Send,
  Smartphone,
  Wrench,
} from 'lucide-react';
import { useOffline } from '../providers/OfflineProvider';
import { offlineBlobStore } from '../../services/offlineBlobStore';
import { NEEDS_LOOK_TEXT, rowStatus, type RowStatus } from '../../services/offline/outboxRules';
import type { OfflineAction } from '../../types/offline';

/**
 * Items on this phone — the one list (docs/driver-offline-plan.md 4.4; Stitch
 * items_on_this_phone_one_shared_list, needs_a_look_photo_missing_from_this_phone,
 * needs_a_look_saved_item_changed_after_first_send).
 * Waiting to send / Sending… / Sent / Sent — your fleet will check it / Needs a look (two cases).
 * Send now is the only action on waiting work. There is no Delete and no Clear all.
 */

const TZ = 'America/Jamaica';

function money(n: number) {
  return `J$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function capturedLabel(ts: number) {
  const d = new Date(ts);
  const day = d.toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
  return `${day}, ${time}`;
}

type Described = { Icon: typeof Fuel; title: string; right?: string; detail?: string };

export function describeItem(item: OfflineAction): Described {
  if (item.type === 'SUBMIT_FUEL_EXPENSE') {
    const tx = item.payload.transaction || {};
    const amount = Number(tx.amount);
    return { Icon: Fuel, title: 'Fuel', right: amount ? money(amount) : 'Amount coming', detail: 'Fuel · Cash' };
  }
  if (item.type === 'SUBMIT_GAS_CARD_ANCHOR') return { Icon: Fuel, title: 'Fuel', right: 'Amount coming', detail: 'Fuel · Gas Card' };
  if (item.type === 'SUBMIT_SPLIT_FUEL_FILL') return { Icon: Fuel, title: 'Fuel', right: 'Amount coming', detail: 'Gas Card + Cash' };
  if (item.type === 'SUBMIT_CASH_TOLL') {
    const p = item.payload;
    return { Icon: Receipt, title: 'Cash toll', right: Number(p.amountMinor) ? money(Number(p.amountMinor) / 100) : undefined, detail: p.plazaName || p.merchant || undefined };
  }
  if (item.type === 'SUBMIT_TRIP') return { Icon: Route, title: 'Trip' };
  if (item.type === 'SUBMIT_MANUAL_TRIP') {
    const t = item.payload.trip as { amount?: unknown; pickupLocation?: unknown };
    const amount = Number(t.amount);
    return { Icon: Route, title: 'Trip', right: amount ? money(amount) : undefined, detail: typeof t.pickupLocation === 'string' && t.pickupLocation ? t.pickupLocation : undefined };
  }
  if (item.type === 'SUBMIT_SERVICE_PAPER') {
    const n = item.payload.pages.filter((p) => p.kind === 'page').length;
    return { Icon: Wrench, title: 'Service paper', right: n === 1 ? '1 page' : `${n} pages` };
  }
  if (item.type === 'SUBMIT_SERVICE_PAPER_PAGE') return { Icon: Wrench, title: 'Service paper', right: `Page ${item.payload.pageNo}`, detail: 'Another page' };
  if (item.type === 'SUBMIT_DRIVER_REPORT_UPDATE') return { Icon: Package, title: item.payload.label || 'Car kit update' };
  if (item.type === 'SUBMIT_KIT_REPORT') return { Icon: Package, title: 'Kit report', detail: `${item.payload.itemLabel} · ${item.payload.issueType}` };
  if (item.type === 'SUBMIT_SERVICE_REPORT') {
    return { Icon: Package, title: 'Car problem', detail: [item.payload.vehiclePlate, item.payload.category, item.payload.urgency].filter(Boolean).join(' · ') };
  }
  if (item.type === 'SUBMIT_HANDOVER') {
    const k = item.payload.kit;
    return { Icon: Car, title: 'Vehicle hand-over', right: item.payload.vehiclePlate || undefined, detail: k ? (k.allPresent ? 'Kit checked — all there' : `Kit checked — ${k.missingItemIds.length} missing`) : undefined };
  }
  if (item.type === 'SUBMIT_KIT_CHECK') {
    const p = item.payload;
    return { Icon: Package, title: 'Kit check', right: p.vehiclePlate || undefined, detail: p.allPresent ? 'All there' : `${p.missingItemIds.length} missing or broken` };
  }
  return { Icon: Car, title: 'Item' };
}

/** The photo keys an item owns, in the order the driver took them. */
export function photoKeysOf(item: OfflineAction): Array<{ key: string; label: string }> {
  const p = item.payload as Record<string, any>;
  const out: Array<{ key: string; label: string }> = [];
  if (p.odometerBlobKey) out.push({ key: p.odometerBlobKey, label: 'odometer photo' });
  if (p.receiptBlobKey) out.push({ key: p.receiptBlobKey, label: item.type === 'SUBMIT_CASH_TOLL' ? 'receipt photo' : 'pump photo' });
  if (p.photoBlobKey) out.push({ key: p.photoBlobKey, label: 'photo' });
  return out;
}

function StatusChip({ status }: { status: RowStatus }) {
  const base = 'inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold';
  switch (status.kind) {
    case 'sent':
      return (
        <span className={`${base} bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300`}>
          <CheckCircle2 className="h-4 w-4" aria-hidden /> Sent
        </span>
      );
    case 'review':
      return (
        <span className={`${base} border border-emerald-600/60 text-emerald-700 dark:border-emerald-400/60 dark:text-emerald-300`}>
          <Eye className="h-4 w-4" aria-hidden /> Sent — your fleet will check it
        </span>
      );
    case 'needs_look':
      return (
        <span className={`${base} border border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/70 dark:text-red-300`}>
          <AlertCircle className="h-4 w-4" aria-hidden /> Needs a look
        </span>
      );
    case 'sending':
      return (
        <span className={`${base} border border-slate-300 text-slate-700 dark:border-slate-600 dark:text-slate-200`}>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Sending…
        </span>
      );
    default:
      return (
        <span className={`${base} border border-slate-300 text-slate-700 dark:border-slate-600 dark:text-slate-200`}>
          <Smartphone className="h-4 w-4" aria-hidden /> Waiting to send
        </span>
      );
  }
}

function ItemCard({ item, status, onOpen }: { item: OfflineAction; status: RowStatus; onOpen: () => void }) {
  const d = describeItem(item);
  const look = status.kind === 'needs_look';
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700/70 dark:bg-slate-900/80">
      <div className="flex items-start gap-3">
        <span
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
            look ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300' : 'bg-emerald-50 text-emerald-700 dark:bg-slate-800 dark:text-emerald-300'
          }`}
        >
          <d.Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[17px] font-semibold text-slate-900 dark:text-white">{d.title}</p>
            {d.right && <p className="shrink-0 text-[15px] font-semibold tabular-nums text-slate-800 dark:text-slate-100">{d.right}</p>}
          </div>
          <p className="text-[14px] text-slate-600 dark:text-slate-300">{capturedLabel(item.timestamp)}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <StatusChip status={status} />
        {status.kind === 'sent' && <span className="text-[14px] text-slate-600 dark:text-slate-300">{status.line}</span>}
        {(status.kind === 'waiting' || status.kind === 'waiting_for_parent') && (
          <span className="text-[14px] text-slate-600 dark:text-slate-300">{status.line}</span>
        )}
        {status.kind === 'sending' && d.detail && <span className="text-[14px] text-slate-600 dark:text-slate-300">{d.detail}</span>}
      </div>
      {status.kind === 'review' && <p className="mt-2 text-[14px] leading-snug text-slate-600 dark:text-slate-300">{status.line}</p>}
      {look && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-[14px] leading-snug text-slate-700 dark:text-slate-200">
            {status.reason === 'photo_missing' ? 'The photo is missing from this phone' : 'Changed after it was first sent'}
          </p>
          <button
            type="button"
            onClick={onOpen}
            className="min-h-[48px] shrink-0 rounded-xl border border-slate-300 px-5 text-[15px] font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:text-white dark:hover:bg-slate-800"
          >
            Open
          </button>
        </div>
      )}
    </li>
  );
}

function announcement(items: OfflineAction[]): string {
  const sent = items.filter((i) => i.outboxState === 'sent' && !i.replacedBy).length;
  const review = items.filter((i) => i.outboxState === 'review').length;
  const look = items.filter((i) => i.needsLook).length;
  return [sent ? 'Sent' : '', review ? 'Sent — your fleet will check it' : '', look ? 'Needs a look' : ''].filter(Boolean).join('. ');
}

export function ItemsOnThisPhone({ onClose }: { onClose: () => void }) {
  const { items = [], queue, syncStatus, processQueue, sendingId = null, isOnline } = useOffline();
  const [openId, setOpenId] = useState<string | null>(null);
  const sorted = useMemo(() => [...items].sort((a, b) => b.timestamp - a.timestamp), [items]);
  const waiting = queue.filter((i) => !i.needsLook).length;
  const needsLook = queue.filter((i) => i.needsLook).length;
  const busy = syncStatus === 'SYNCING';
  const open = openId ? items.find((i) => i.id === openId && i.needsLook) : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (open ? setOpenId(null) : onClose());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (open) return <NeedsALookScreen item={open} onBack={() => setOpenId(null)} />;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="items-on-phone-title" className="fixed inset-0 z-[70] overflow-y-auto bg-slate-50 dark:bg-[#0b1512]">
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-4 pb-8 pt-[calc(env(safe-area-inset-top)+12px)]">
        <header className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-300 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-white dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h1 id="items-on-phone-title" className="flex-1 text-[24px] font-bold tracking-[-0.01em] text-slate-900 dark:text-white">
            Items on this phone
          </h1>
          {queue.length > 0 && (
            <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-slate-200 px-2 text-[14px] font-bold text-slate-900 dark:bg-slate-700 dark:text-white" aria-label={`${queue.length} on this phone`}>
              {queue.length}
            </span>
          )}
        </header>

        <p className="mt-4 text-[16px] leading-snug text-slate-700 dark:text-slate-200">
          Saved on this phone. They leave only when your fleet receives them.
        </p>

        {(waiting > 0 || needsLook > 0) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {waiting > 0 && (
              <span className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-slate-300 px-3 text-[14px] font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-100">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden /> Waiting to send {waiting}
              </span>
            )}
            {needsLook > 0 && (
              <span className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-red-300 bg-red-50 px-3 text-[14px] font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/70 dark:text-red-300">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden /> Needs a look {needsLook}
              </span>
            )}
          </div>
        )}

        {waiting > 0 && (
          <>
            <p className="mt-2 text-right text-[14px] text-slate-600 dark:text-slate-300">Safe to close the app</p>
            <button
              type="button"
              onClick={() => void processQueue(true)}
              disabled={busy}
              className="mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-[17px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-70 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-5 w-5" aria-hidden />}
              {busy ? 'Sending…' : 'Send now'}
            </button>
            {!isOnline && !busy && (
              <p className="mt-2 text-center text-[14px] text-slate-600 dark:text-slate-300">No signal — will try again</p>
            )}
          </>
        )}

        {sorted.length === 0 ? (
          <div className="mt-10 flex flex-col items-center text-center text-slate-600 dark:text-slate-300">
            <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <p className="text-[16px] font-semibold text-slate-900 dark:text-white">Nothing on this phone</p>
            <p className="mt-1 text-[14px]">Everything you saved has reached your fleet.</p>
          </div>
        ) : (
          <ul className="mt-5 space-y-3">
            {sorted.map((item) => (
              <ItemCard key={item.id} item={item} status={rowStatus(item, items, sendingId)} onOpen={() => setOpenId(item.id)} />
            ))}
          </ul>
        )}

        {waiting > 0 && <p className="mt-6 text-center text-[14px] text-slate-600 dark:text-slate-300">Safe to close the app.</p>}
        <p className="sr-only" aria-live="polite">{announcement(items)}</p>
      </div>
    </div>
  );
}

/** Needs a look — one of the two phone-fix cases. Nothing here deletes the item. */
function NeedsALookScreen({ item, onBack }: { item: OfflineAction; onBack: () => void }) {
  const { retakePhoto, saveAsNewItem } = useOffline();
  const d = describeItem(item);
  const fileRef = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState<{ key: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reason = item.needsLook ?? 'photo_missing';

  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of photoKeysOf(item)) {
        if (!(await offlineBlobStore.get(p.key))) {
          if (live) setMissing(p);
          return;
        }
      }
      if (live) setMissing(photoKeysOf(item)[0] ?? null);
    })();
    return () => {
      live = false;
    };
  }, [item]);

  const day = new Date(item.timestamp).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });

  const onPhoto = async (file: File | undefined) => {
    if (!file || !missing || !retakePhoto) return;
    setBusy(true);
    setError(null);
    try {
      await retakePhoto(item.id, missing.key, file);
      onBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the photo on this phone. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const onSaveNew = async () => {
    if (!saveAsNewItem) return;
    setBusy(true);
    setError(null);
    try {
      await saveAsNewItem(item.id);
      onBack();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save it on this phone. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="needs-look-title" className="fixed inset-0 z-[70] overflow-y-auto bg-slate-50 dark:bg-[#0b1512]">
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-4 pb-6 pt-[calc(env(safe-area-inset-top)+12px)]">
        <header className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-300 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-white dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h1 id="needs-look-title" className="text-[24px] font-bold text-slate-900 dark:text-white">Needs a look</h1>
        </header>

        <p className="mt-5 text-[22px] font-bold text-slate-900 dark:text-white">{d.title} · {day}</p>
        <div className="mt-2"><StatusChip status={{ kind: 'needs_look', reason, line: '' }} /></div>

        {reason === 'photo_missing' ? (
          <>
            <div className="mt-5 flex h-48 flex-col items-center justify-center gap-3 rounded-2xl bg-slate-200 text-slate-700 dark:bg-emerald-50/90 dark:text-slate-800">
              <ImageOff className="h-9 w-9" aria-hidden />
              <p className="text-[15px]">Photo missing from this phone</p>
            </div>
            <p className="mt-5 text-[17px] leading-snug text-slate-900 dark:text-white">{NEEDS_LOOK_TEXT.photo_missing}</p>
            <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-300">The other details are still saved.</p>
          </>
        ) : (
          <>
            <div className="mt-5 flex gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-800 dark:border-red-800 dark:bg-red-950/70 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p className="text-[16px] leading-snug">{NEEDS_LOOK_TEXT.key_reused}</p>
            </div>
            <p className="mt-2 text-[14px] text-slate-600 dark:text-slate-300">The first version is safe.</p>
          </>
        )}

        <dl className="mt-5 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900/80">
          <div className="flex items-center justify-between gap-3 py-4">
            <dt className="text-[15px] text-slate-600 dark:text-slate-300">Captured</dt>
            <dd className="text-[15px] font-semibold text-slate-900 dark:text-white">{capturedLabel(item.timestamp)}</dd>
          </div>
          {d.right && (
            <div className="flex items-center justify-between gap-3 py-4">
              <dt className="text-[15px] text-slate-600 dark:text-slate-300">{d.right.startsWith('J$') ? 'Amount' : 'Details'}</dt>
              <dd className="text-[15px] font-semibold text-slate-900 dark:text-white">{d.right}</dd>
            </div>
          )}
        </dl>

        {error && <p role="alert" className="mt-4 text-[14px] text-red-700 dark:text-red-300">{error}</p>}

        <div className="mt-auto pt-8">
          {reason === 'photo_missing' ? (
            <>
              <p className="text-center text-[14px] text-slate-600 dark:text-slate-300">Nothing is sent twice.</p>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void onPhoto(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={busy || !missing}
                onClick={() => fileRef.current?.click()}
                className="mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-[17px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-70 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}
                {missing ? `Take the ${missing.label} again` : 'Take photo again'}
              </button>
              <button
                type="button"
                onClick={onBack}
                className="mt-3 min-h-[56px] w-full rounded-xl border border-slate-300 text-[17px] font-semibold text-slate-900 hover:bg-slate-100 dark:border-slate-600 dark:text-white dark:hover:bg-slate-800"
              >
                Keep the details
              </button>
            </>
          ) : (
            <>
              <p className="text-center text-[14px] text-slate-600 dark:text-slate-300">The original stays where it is.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveNew()}
                className="mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-[17px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-70 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Plus className="h-5 w-5" aria-hidden />}
                Save as a new item
              </button>
              <button
                type="button"
                onClick={onBack}
                className="mt-3 min-h-[56px] w-full rounded-xl border border-slate-300 text-[17px] font-semibold text-slate-900 hover:bg-slate-100 dark:border-slate-600 dark:text-white dark:hover:bg-slate-800"
              >
                Back to my items
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
