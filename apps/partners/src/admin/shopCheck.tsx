import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useOnline } from '../lib/device';
import { plural } from '../lib/format';
import { useSave } from '../lib/session';
import { Button, cx, Icon, Notice, OptionCard, TextField } from '../ui/kit';
import { ShopMap } from '../ui/map';
import { Sheet, useToast } from '../ui/overlay';

export type ToCheck = {
  shopId: string; name: string; address: string | null; parish: string; phone: string | null; lat: number; lng: number; businessId: string; business: string; /** What was looked at: an answer for anything else is refused. */ seen: string;
  /** Parts stores on the map already, within 60 metres. */ near: { place: string; name: string; address: string | null; lat: number; lng: number; metres: number }[];
  /** What customers see until this is checked. */ showing: { name: string; business: string | null; lat: number; lng: number } | null;
};
/** Shops whose name or pin waits for Roam. 100 at a time: the rest come up as these are done. */
export const useToCheck = (business?: string) => useQuery({ queryKey: ['admin', 'to-check', business ?? null], queryFn: ({ signal }) => api<{ shops: ToCheck[] }>(`/admin/shops-to-check${qs({ business })}`, { signal }) });

const far = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_200, (a.lng - b.lng) * 105_700);

/** Roam looks at a shop's name and pin before customers see them. */
export function ShopCheck({ s, canAct, inside }: { s: ToCheck; canAct: boolean; /** On the business's page, which says whose shop it is already. */ inside?: boolean }) {
  const online = useOnline(); const toast = useToast(); const [pick, setPick] = useState<string | null>(null); const [tried, setTried] = useState(false); const [no, setNo] = useState(false);
  const save = useSave<{ answer: 'ok' | 'same' | 'no'; place?: string; reason?: string }>((a, key) => api('/admin/shops-to-check', { method: 'POST', key, body: { shopId: s.shopId, seen: s.seen, ...a } }), (_r, a) => { setNo(false); toast(a.answer === 'no' ? 'The store sees why' : `${s.name} is on Roam Plug`); });
  // Someone else checked it, or the store changed it: the list is fresh by now, so say it where it lasts.
  useEffect(() => { if (save.error && ['changed', 'already_checked', 'place_taken', 'not_open'].includes(save.error.code)) { setNo(false); toast(save.error.message, true); } }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const old = s.showing; const moved = old ? far(old, s) : 0;
  const changes = old ? [old.name !== s.name ? `Name was “${old.name}”` : null, old.business !== s.business ? `Business was “${old.business ?? ''}”` : null, moved >= 1 ? `Pin moved ${moved < 1000 ? `${Math.round(moved)} m` : `${(moved / 1000).toFixed(1)} km`}` : null].filter(Boolean) as string[] : [];
  const yes = () => { if (s.near.length && !pick) { setTried(true); return; } void save.run(pick && pick !== 'new' ? { answer: 'same', place: pick } : { answer: 'ok' }); };
  return (
    <section aria-label={`Check ${s.name}`} className={cx('flex h-fit flex-col gap-3', !inside && 'card p-4 md:p-6')}>
      {inside ? null : <div><p className="text-[16px] font-semibold">{s.name}</p><p className="text-[13px] text-muted">{[s.business, s.address, s.parish, s.phone].filter(Boolean).join(' · ')}</p></div>}
      {changes.length ? <ul className="flex flex-col gap-1">{changes.map((c) => <li key={c} className="flex items-center gap-2 text-[14px]"><Icon name="edit" size={18} className="text-accent" />{c}</li>)}</ul> : null}
      <ShopMap lat={s.lat} lng={s.lng} height={220} zoom={18} label={`Map of ${s.name}`} others={[...s.near.map((n) => ({ lat: n.lat, lng: n.lng, name: n.name })), ...(old && moved >= 1 ? [{ lat: old.lat, lng: old.lng, name: 'Old pin' }] : [])]} />
      {s.near.length ? <fieldset className="flex flex-col gap-2"><legend className="mb-2 text-[14px] font-medium">{plural(s.near.length, 'parts store')} already on the map here</legend>
        {s.near.map((n) => <OptionCard key={n.place} group={`near-${s.shopId}`} on={pick === n.place} onPick={() => setPick(n.place)} title={`Same shop: ${n.name}`} detail={[`${n.metres} m away`, n.address].filter(Boolean).join(' · ')} />)}
        <OptionCard group={`near-${s.shopId}`} on={pick === 'new'} onPick={() => setPick('new')} title="Different shop" />{tried && !pick ? <p role="alert" className="text-[13px] text-danger">Pick one.</p> : null}</fieldset> : null}
      {save.error && !no ? <Notice look="out">{save.error.message}</Notice> : null}
      {canAct ? <div className="flex flex-col gap-3 md:flex-row"><Button look="primary" icon="verified_user" busy={save.busy && !no} disabled={!online || save.busy} onClick={yes}>Looks right</Button><Button look="danger" icon="close" disabled={!online || save.busy} onClick={() => { save.setError(null); setNo(true); }}>Say no</Button></div> : null}
      {no ? <SayNo name={s.name} busy={save.busy} error={save.error?.message} onClose={() => setNo(false)} onSend={(reason) => void save.run({ answer: 'no', reason })} /> : null}
    </section>
  );
}
function SayNo({ name, busy, error, onClose, onSend }: { name: string; busy: boolean; error?: string; onClose: () => void; onSend: (reason: string) => void }) {
  const [reason, setReason] = useState(''); const [tried, setTried] = useState(false);
  return <Sheet title={`Say no to ${name}?`} icon="close" danger onClose={onClose} onSubmit={() => { setTried(true); if (reason.trim()) onSend(reason.trim()); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={busy}>Say no</Button></>}>
    <TextField data-autofocus label="Reason (the store sees this)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />{error ? <Notice look="out">{error}</Notice> : null}</Sheet>;
}
