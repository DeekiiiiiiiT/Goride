import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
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
import { Screen } from '../frame/Screen';
import { Chip } from '../fleet/expenses/ExpenseListParts';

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
  switch (status.kind) {
    case 'sent':
      return <Chip tone="mint" icon={CheckCircle2}>Sent</Chip>;
    case 'review':
      return <Chip tone="mint" icon={Eye}>Sent — your fleet will check it</Chip>;
    case 'needs_look':
      return <Chip tone="danger" icon={AlertCircle}>Needs a look</Chip>;
    case 'sending':
      return <Chip tone="neutral" icon={Send}>Sending…</Chip>;
    default:
      return <Chip tone="gold" icon={Smartphone}>Waiting to send</Chip>;
  }
}

function ItemCard({ item, status, onOpen }: { item: OfflineAction; status: RowStatus; onOpen: () => void }) {
  const d = describeItem(item);
  const look = status.kind === 'needs_look';
  return (
    <li className="ck-glass p-4">
      <div className="flex items-start gap-3">
        <span
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
            look ? 'border border-[var(--ck-danger-border)] text-[var(--ck-danger)]' : 'bg-[var(--ck-chip-active-bg)] ck-accent'
          }`}
        >
          <d.Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[17px] font-semibold ck-text">{d.title}</p>
            {d.right && <p className="shrink-0 text-[15px] font-semibold tabular-nums ck-text">{d.right}</p>}
          </div>
          <p className="text-[14px] ck-muted">{capturedLabel(item.timestamp)}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <StatusChip status={status} />
        {status.kind === 'sent' && <span className="text-[14px] ck-muted">{status.line}</span>}
        {(status.kind === 'waiting' || status.kind === 'waiting_for_parent') && (
          <span className="text-[14px] ck-muted">{status.line}</span>
        )}
        {status.kind === 'sending' && d.detail && <span className="text-[14px] ck-muted">{d.detail}</span>}
      </div>
      {status.kind === 'review' && <p className="mt-2 text-[14px] leading-snug ck-muted">{status.line}</p>}
      {look && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-[14px] leading-snug ck-text">
            {status.reason === 'photo_missing' ? 'The photo is missing from this phone' : 'Changed after it was first sent'}
          </p>
          <button
            type="button"
            onClick={onOpen}
            className="ck-btn ck-btn-secondary !min-h-12 shrink-0 px-5"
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

export function ItemsOnThisPhone({ onClose, layer = 70 }: { onClose: () => void; /** Above the page that opened it. */ layer?: number }) {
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

  if (open) return <NeedsALookScreen layer={layer} item={open} onBack={() => setOpenId(null)} />;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="items-on-phone-title" className="ck-canvas fixed inset-0 flex flex-col" style={{ zIndex: layer }}>
      <Screen
        standalone
        bell={false}
        title="Items on this phone"
        titleId="items-on-phone-title"
        onBack={onClose}
        actions={
          queue.length > 0 ? (
            <span
              className="ck-num mr-2 flex h-8 min-w-8 items-center justify-center rounded-full border border-[var(--ck-raised-border)] px-2 text-[14px] font-bold ck-text"
              role="img"
              aria-label={`${queue.length} on this phone`}
            >
              {queue.length}
            </span>
          ) : null
        }
        fixed={
          waiting > 0 || needsLook > 0 ? (
            <div className="flex flex-wrap gap-2">
              {waiting > 0 ? <Chip tone="gold">Waiting to send {waiting}</Chip> : null}
              {needsLook > 0 ? <Chip tone="danger">Needs a look {needsLook}</Chip> : null}
            </div>
          ) : null
        }
        footer={
          waiting > 0 ? (
            <>
              <p className="text-center text-[14px] ck-muted">
                {!isOnline && !busy ? 'No signal — will try again. Safe to close the app.' : 'Safe to close the app'}
              </p>
              <button type="button" onClick={() => void processQueue(true)} disabled={busy} className="ck-btn ck-btn-primary w-full gap-2">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-5 w-5" aria-hidden />}
                {busy ? 'Sending…' : 'Send now'}
              </button>
            </>
          ) : null
        }
      >
        {sorted.length > 0 ? (
          <p className="mb-3 px-1 text-[14px] leading-snug ck-muted">Saved on this phone. They leave only when your fleet receives them.</p>
        ) : null}

        {sorted.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center ck-muted">
            <CheckCircle2 className="mb-3 h-10 w-10 ck-accent" aria-hidden />
            <p className="text-[16px] font-semibold ck-text">Nothing on this phone</p>
            <p className="mt-1 text-[14px]">Everything you saved has reached your fleet.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {sorted.map((item) => (
              <ItemCard key={item.id} item={item} status={rowStatus(item, items, sendingId)} onOpen={() => setOpenId(item.id)} />
            ))}
          </ul>
        )}

        <p className="sr-only" aria-live="polite">{announcement(items)}</p>
      </Screen>
    </div>
  );
}

/** Needs a look — one of the two phone-fix cases. Nothing here deletes the item. */
function NeedsALookScreen({ item, onBack, layer }: { item: OfflineAction; onBack: () => void; layer: number }) {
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

  const footer = reason === 'photo_missing' ? (
            <>
              <p className="text-center text-[14px] ck-muted">Nothing is sent twice.</p>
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
                className="ck-btn ck-btn-primary w-full gap-2"
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}
                {missing ? `Take the ${missing.label} again` : 'Take photo again'}
              </button>
              <button
                type="button"
                onClick={onBack}
                className="ck-btn ck-btn-secondary w-full"
              >
                Keep the details
              </button>
            </>
          ) : (
            <>
              <p className="text-center text-[14px] ck-muted">The original stays where it is.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveNew()}
                className="ck-btn ck-btn-primary w-full gap-2"
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Plus className="h-5 w-5" aria-hidden />}
                Save as a new item
              </button>
              <button
                type="button"
                onClick={onBack}
                className="ck-btn ck-btn-secondary w-full"
              >
                Back to my items
              </button>
            </>
          );

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="needs-look-title" className="ck-canvas fixed inset-0 flex flex-col" style={{ zIndex: layer }}>
      <Screen standalone bell={false} title="Needs a look" titleId="needs-look-title" onBack={onBack} footer={footer}>
        <p className="text-[20px] font-bold ck-text">{d.title} · {day}</p>
        <div className="mt-2"><StatusChip status={{ kind: 'needs_look', reason, line: '' }} /></div>

        {reason === 'photo_missing' ? (
          <>
            <div className="mt-5 flex h-48 flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-muted">
              <ImageOff className="h-9 w-9" aria-hidden />
              <p className="text-[15px]">Photo missing from this phone</p>
            </div>
            <p className="mt-5 text-[17px] leading-snug ck-text">{NEEDS_LOOK_TEXT.photo_missing}</p>
            <p className="mt-1 text-[14px] ck-muted">The other details are still saved.</p>
          </>
        ) : (
          <>
            <div className="mt-5 flex gap-3 rounded-2xl border border-[var(--ck-danger-border)] p-4 text-[var(--ck-danger)]">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p className="text-[16px] leading-snug">{NEEDS_LOOK_TEXT.key_reused}</p>
            </div>
            <p className="mt-2 text-[14px] ck-muted">The first version is safe.</p>
          </>
        )}

        <dl className="mt-5 ck-glass divide-y divide-[var(--ck-raised-border)] px-4">
          <div className="flex items-center justify-between gap-3 py-4">
            <dt className="text-[15px] ck-muted">Captured</dt>
            <dd className="text-[15px] font-semibold ck-text">{capturedLabel(item.timestamp)}</dd>
          </div>
          {d.right && (
            <div className="flex items-center justify-between gap-3 py-4">
              <dt className="text-[15px] ck-muted">{d.right.startsWith('J$') ? 'Amount' : 'Details'}</dt>
              <dd className="text-[15px] font-semibold ck-text">{d.right}</dd>
            </div>
          )}
        </dl>

        {error && <p role="alert" className="mt-4 text-[14px] text-[var(--ck-danger)]">{error}</p>}

      </Screen>
    </div>
  );
}
