import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useOnline } from '../lib/device';
import { useNeeds } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useFilters } from '../lib/url';
import { Page } from '../frame';
import { Button, Choice, Icon, Problem, RoundButton, Tag, TextField, Thing } from '../ui/kit';
import { ShopMap } from '../ui/map';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading, State } from '../ui/states';

type ToCheck = {
  shopId: string; name: string; address: string | null; parish: string; phone: string | null; lat: number; lng: number; businessId: string; business: string; /** Mechanics is one of the things it does. */ garage?: boolean; /** What was looked at: an answer for anything else is refused. */ seen: string;
  /** Places of the same kind on the map already, within 60 metres. */ near: { place: string; name: string; address: string | null; lat: number; lng: number; metres: number }[];
  /** What customers see until this is checked. */ showing: { name: string; business: string | null; lat: number; lng: number } | null;
};
const far = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_200, (a.lng - b.lng) * 105_700);

/** Roam looks at a shop's name and pin before customers see them. One at a time. */
export function CheckShops() {
  const [p, put] = useFilters(); /** From a business's page: its own shops only. The long list holds the oldest 100. */ const business = p.get('business'); const others = useNeeds().data?.shops;
  const q = useQuery({ queryKey: ['admin', 'to-check', business], queryFn: ({ signal }) => api<{ shops: ToCheck[] }>(`/partners/admin/shops-to-check${qs({ business })}`, { signal }) }); const list = q.data?.shops ?? [];
  const found = list.findIndex((s) => s.shopId === p.get('shop')); const at = found < 0 ? 0 : found; const s = list[at]; const go = (n: number) => put({ shop: list[n].shopId });
  if (!s) return <Page title="Check a shop" back="/businesses">{q.isPending ? <Loading rows={3} /> : q.isError ? <LoadFailed what="the shops" error={q.error} retry={() => void q.refetch()} /> : <State thing="good" title="No shops to check">{business && others ? <Button look="primary" onClick={() => put({ business: null, shop: null })}>Check other shops</Button> : null}</State>}</Page>;
  return <One key={s.shopId + s.seen} s={s} place={list.length > 1 ? <span className="flex items-center gap-1"><RoundButton icon="chevron_left" label="The shop before" disabled={at === 0} onClick={() => go(at - 1)} /><span className="num min-w-16 text-center font-bold">{at + 1} of {list.length > 99 ? '100+' : list.length}</span><RoundButton icon="chevron_right" label="The next shop" disabled={at === list.length - 1} onClick={() => go(at + 1)} /></span> : null} next={() => put({ shop: list[at + 1]?.shopId ?? list[at - 1]?.shopId ?? null })} />;
}
function One({ s, place, next }: { s: ToCheck; place: React.ReactNode; next: () => void }) {
  const { canAct } = useMe(); const online = useOnline(); const toast = useToast(); const [pick, setPick] = useState<string | null>(null); const [tried, setTried] = useState(false); const [no, setNo] = useState(false);
  const save = useSave<{ answer: 'ok' | 'same' | 'no'; place?: string; reason?: string }>((a, key) => api('/partners/admin/shops-to-check', { method: 'POST', key, body: { shopId: s.shopId, seen: s.seen, ...a } }), (_r, a) => { setNo(false); toast(a.answer === 'no' ? 'Refused. The store sees why.' : `${s.name} is on Roam Plug`); next(); });
  // Someone else checked it, or the store changed it: the list is fresh by now, so say it where it lasts.
  useEffect(() => { if (save.error && ['changed', 'already_checked', 'place_taken', 'not_open'].includes(save.error.code)) { setNo(false); toast(save.error.message, true); } }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const old = s.showing; const moved = old ? far(old, s) : 0;
  const changes = old ? [old.name !== s.name ? `Name was “${old.name}”` : null, old.business !== s.business ? `Business was “${old.business ?? ''}”` : null, moved >= 1 ? `Pin moved ${moved < 1000 ? `${Math.round(moved)} m` : `${(moved / 1000).toFixed(1)} km`}` : null].filter(Boolean) as string[] : [];
  const yes = () => { if (s.near.length && !pick) { setTried(true); return; } void save.run(pick && pick !== 'new' ? { answer: 'same', place: pick } : { answer: 'ok' }); };
  const buttons = canAct ? <><Button look="danger" disabled={!online || save.busy} onClick={() => { save.setError(null); setNo(true); }}>Refuse</Button><Button look="primary" busy={save.busy && !no} disabled={!online || save.busy} onClick={yes}>Approve</Button></> : null;
  return (
    <Page title="Check a shop" back="/businesses" tag={place} foot={buttons}>
      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="card overflow-hidden"><ShopMap move zoom={17} lat={s.lat} lng={s.lng} label={`Map of ${s.name}`} className="h-[260px] w-full md:h-[380px] lg:h-[560px]" others={[...s.near.map((n) => ({ lat: n.lat, lng: n.lng, name: `${n.name}, ${n.metres} m` })), ...(old && moved >= 1 ? [{ lat: old.lat, lng: old.lng, name: 'Old pin' }] : [])]} /></div>
        <section aria-label={s.name} className="card overflow-hidden !rounded-[28px]"><header className="ticket-strip flex items-center gap-3 !rounded-none px-5 py-4"><Thing name="shop" size={40} /><h2 className="min-w-0 text-white">{s.name}</h2></header>
          <div className="flex flex-col gap-4 p-5"><div><div className="flex flex-wrap items-center gap-2"><p className="font-heading text-[18px] font-bold">{s.business}</p>{s.garage ? <Tag icon="build">Mechanic</Tag> : null}</div><p className="text-[14px] text-muted">{[s.address, s.parish].filter(Boolean).join(', ')}</p>{s.phone ? <p className="text-[14px] text-muted">{s.phone}</p> : null}</div>
            {changes.length ? <ul className="flex flex-col gap-2">{changes.map((c) => <li key={c}><Tag look="low" icon="edit"><span className="whitespace-normal">{c}</span></Tag></li>)}</ul> : null}
            {s.near.length ? <fieldset disabled={!canAct} className="flex flex-col gap-3 border-t border-line pt-4"><legend className="sr-only">Is it on the map already?</legend><p aria-hidden="true" className="font-semibold">{s.near.length === 1 ? `Is it the same as ${s.near[0].name}, ${s.near[0].metres} m away?` : 'Is it one of these?'}</p>
              {s.near.map((n) => <Choice key={n.place} group={`near-${s.shopId}`} icon="join" on={pick === n.place} onPick={() => setPick(n.place)} title="Same shop" detail={[n.name, `${n.metres} m away`, n.address].filter(Boolean).join(', ')} />)}<Choice group={`near-${s.shopId}`} icon="call_split" on={pick === 'new'} onPick={() => setPick('new')} title="Different shop" />
              {tried && !pick ? <p role="alert" className="flex items-center gap-1.5 text-[14px] text-danger"><Icon name="error" size={18} />Pick one.</p> : null}</fieldset> : null}
            {save.error && !no ? <Problem>{save.error.message}</Problem> : null}</div></section>
      </div>
      {no ? <Refuse name={s.name} busy={save.busy} error={save.error?.message} onClose={() => setNo(false)} onSend={(reason) => void save.run({ answer: 'no', reason })} /> : null}
    </Page>
  );
}
function Refuse({ name, busy, error, onClose, onSend }: { name: string; busy: boolean; error?: string; onClose: () => void; onSend: (reason: string) => void }) {
  const [reason, setReason] = useState(''); const [tried, setTried] = useState(false);
  return <Sheet title={`Refuse ${name}?`} thing="stop" onClose={onClose} onSubmit={() => { setTried(true); if (reason.trim()) onSend(reason.trim()); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={busy}>Refuse</Button></>}><TextField data-autofocus label="Reason (the store sees this)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />{error ? <Problem>{error}</Problem> : null}</Sheet>;
}
