import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { publicGet } from '../api';
import { photoUrl } from '../live/photo';
import { TOO_FAST, useAsk } from '../live/stock';
import { useStockPages } from '../live/stockPages';
import { farLabel, metresTo, type Pack } from './country';
import { lookOf } from './kinds';
import { areaOf, bookable, dueServices, flipJob, flipProblem, MOST_JOBS, openWords, PROBLEM, problemOf, serviceLook, setPick, shopsPath, SIZES, sizeName, sizeOf, sumLine, usePick, whenLine, type GarageRow, type Offered, type Size } from './jobs';
import { Btn, Failed, Icon, Pill, Round, Say, Screen, Sheet, Tick, Tile, toast, useSheet, Waiting } from './parts';
import { useServer } from './spots';
import { centreOf, locate, useRoad } from './store';
import { useVehicle } from './Vehicle';

/** Ordering a service from a mechanic: pick it, then pick a shop. Plan: docs/plans/plug-mechanics.md §9.1, M1 and M3. */
const MECHANIC = lookOf('mechanic_garage');
const useOffered = () => { const { code } = useRoad(); return useServer<Offered>(code ? `/mechanics/services?country=${code}` : null, 'plug-mechanic-services'); };
/** What size to show prices for: what they said, else their car's papers. `known`: nobody has to be asked. */
export function useSize(): { size: Size; known: boolean } {
  const { size } = usePick(); const got = useVehicle(); const car = got.data?.vehicle as { body?: string | null } | null | undefined; const own = size || sizeOf(car?.body);
  return { size: own || 'car', known: Boolean(own) };
}
export function SizeSheet({ onClose }: { onClose: () => void }) {
  const { size } = useSize();
  return <Sheet title="How big is it?" onClose={onClose}><div className="rp-grid3" role="group" aria-label="How big is it?">{SIZES.map((s) => <button key={s.id} type="button" aria-pressed={size === s.id} className="rp-pick" onClick={() => { setPick({ size: s.id }); onClose(); }}><Tile look={s.look} size="s56" />{s.label}{size === s.id ? <Tick /> : null}</button>)}</div></Sheet>;
}
export const SizePill = ({ size, onClick }: { size: Size; onClick: () => void }) => <button type="button" className="rp-pill pic" aria-label={`Prices for: ${sizeName(size)}`} style={{ paddingLeft: 10 }} onClick={onClick}><Tile look={SIZES.find((s) => s.id === size)!.look} size="s28" />{sizeName(size)}<Icon name="expand_more" /></button>;
const full = () => toast(`Up to ${MOST_JOBS} at a time`);

/** How many tiles before "More". */
const FIRST = 11;
export function MechanicsScreen() {
  const navigate = useNavigate(); const [params, setParams] = useSearchParams(); const road = useRoad(); const pick = usePick(); const ask = useOffered(); const got = useVehicle(); const [all, setAll] = useState(false);
  const plan = (got.data as { plan?: Parameters<typeof dueServices>[0] } | null)?.plan; const due = useMemo(() => dueServices(plan || []), [plan]);
  const list = ask.data?.services; const first = params.get('pick');
  // "Book this" on a service that's due: already picked. Once, so taking it off again works.
  const done = useRef(false);
  useEffect(() => {
    if (!list || done.current) return; done.current = true;
    const code = first && bookable(first); const keepOnly = pick.services.filter((s) => list.some((x) => x.code === s));
    if (code && list.some((x) => x.code === code)) setPick({ services: [...new Set([code, ...keepOnly])].slice(0, MOST_JOBS), not: null }); else if (keepOnly.length !== pick.services.length || pick.not) setPick({ services: keepOnly, not: null });
    if (first) setParams({}, { replace: true });
  }, [list, first]); // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = [...(list || [])].sort((a, b) => Number(due.includes(b.code)) - Number(due.includes(a.code)));
  // What's picked is never hidden behind More.
  const many = sorted.length > FIRST + 1 && !all; const shown = many ? sorted.filter((s, i) => i < FIRST || pick.services.includes(s.code)) : sorted;
  const wrong = ask.data?.problems ? problemOf(pick.problem) : null; const n = pick.services.length + (wrong ? 1 : 0); const map = () => navigate('/nearby?show=mechanic');
  const none = ask.data && !list!.length && !ask.data.problems;
  return (
    <Screen name="mechanics" title="Mechanics" back="/home" ready={Boolean(ask.data || ask.failed)} right={<Round icon="map" label="Mechanics on the map" onClick={map} />}
      foot={ask.data && (list!.length || ask.data.problems) ? <Btn onClick={() => { if (n) navigate('/mechanics/shops'); else toast('Pick what you need first'); }}>{n ? <b className="rp-n">{n}</b> : null}Find a shop</Btn> : undefined}>
      {!road.code || (!ask.data && !ask.failed) ? <Waiting rows={4} tall={96} label="Loading services" />
        : ask.failed ? <Failed title={ask.status === 429 ? TOO_FAST : "Couldn't load services"} again={ask.again} />
          : none ? <Say look={MECHANIC} title="No shops here yet"><Btn kind="second" icon="map" onClick={map}>See mechanics on the map</Btn></Say> : (
            <>
              {ask.data!.problems ? <button type="button" className="rp-card rp-wrong" onClick={() => navigate('/mechanics/problem')}><Tile look={PROBLEM} size="s56" /><span className="mid"><b className="rp-name">Something's wrong</b>{wrong ? <span className="rp-sub">{areaOf(wrong.area).label}</span> : null}</span><span className={`go ${wrong ? 'on' : ''}`}><Icon name={wrong ? 'check' : 'arrow_forward'} /></span></button> : null}
              {list!.length ? <><h2 className="rp-ask">Services</h2>
                <div className="rp-grid3 rp-jobs" role="group" aria-label="Services">
                  {shown.map((s) => { const on = pick.services.includes(s.code); return <button key={s.code} type="button" aria-pressed={on} className="rp-pick" onClick={() => { if (!flipJob(s.code)) full(); }}><Tile look={serviceLook(s.code)} size="s56" />{s.name}{due.includes(s.code) ? <span className="rp-chip wait">Due</span> : null}{on ? <Tick /> : null}</button>; })}
                  {many ? <button type="button" className="rp-pick" onClick={() => setAll(true)}><Tile look={{ icon: 'toolbox', tint: 'violet' }} size="s56" />More</button> : null}
                </div></> : null}
            </>)}
    </Screen>
  );
}

const Front = ({ row }: { row: Pick<GarageRow, 'photo'> }) => { const [bad, setBad] = useState(false); return <span className="rp-pic rp-front" aria-hidden="true"><Tile look={MECHANIC} />{row.photo && !bad ? <img className="shot" src={photoUrl(row.photo.small)} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} /> : null}</span>; };
export function GarageCard({ row, pack, onClick }: { row: GarageRow; pack: Pack | null; onClick: () => void }) {
  const { fix } = useRoad(); const open = openWords(row.open, row.timeZone); const sum = sumLine(row.total, row.look, pack); const far = fix ? farLabel(metresTo(fix, row), pack?.distanceUnit) : row.parish;
  return (
    <button type="button" className="rp-card rp-garage" data-live-row="garage" data-live-name={row.name} onClick={onClick}>
      <span className="rp-drive"><Front row={row} /><span className="mid"><span className="rp-name">{row.name}</span><span className="rp-sub chips">{far ? <span>{far}</span> : null}{open ? <span className={`rp-chip ${open.open ? 'good dot' : 'bad'}`}>{open.open ? 'Open' : open.text}</span> : null}{row.fee === 0 ? <span className="rp-chip good">Free check</span> : null}</span></span></span>
      <span className="cost"><span className="mid"><b className={row.total == null ? 'words' : ''}>{sum.big}</b>{sum.small ? <small>{sum.small}</small> : null}</span><span className="at"><Icon name="schedule" />{row.first ? whenLine(row.first, row.timeZone) : 'No free time'}</span></span>
    </button>
  );
}

export function ShopsScreen() {
  const navigate = useNavigate(); const road = useRoad(); const { pack } = road; const pick = usePick(); const { size } = useSize(); const [params, setParams] = useSearchParams(); const sort = params.get('sort') === 'price' ? 'price' as const : 'near' as const; const sheet = useSheet<'size'>(); const offered = useOffered();
  const wrong = problemOf(pick.problem), problem = Boolean(wrong) && offered.data?.problems !== false; const at = centreOf(road); const [asked, setAsked] = useState(road.fixState !== 'idle');
  // Near means near them: the phone is asked where it is, once.
  useEffect(() => { if (!asked) void locate().finally(() => setAsked(true)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const waits = !asked || (road.fixState === 'asking' && !at); const empty = !pick.services.length && !problem;
  const path = road.code && !waits && !empty && !(wrong && !offered.data && !offered.failed) ? shopsPath(road.code, pick, size, at, sort, problem) : null;
  const ask = useAsk<{ rows: GarageRow[]; next: number | null; missing: string[] }>(path); const { rows, next, more, busy } = useStockPages<GarageRow>(path, ask.data, publicGet, (r) => r.place);
  const name = (code: string) => offered.data?.services.find((s) => s.code === code)?.name || code.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const change = () => navigate('/mechanics', { replace: true }); const missing = (ask.data?.missing || []).map(name);
  const drop = (code: string) => { flipJob(code); if (pick.services.length === 1 && !problem) change(); };
  return (
    <Screen name="shops" title="Choose a shop" back="/mechanics" ready={Boolean(ask.data || ask.error || empty)} right={<Round icon="map" label="Mechanics on the map" onClick={() => navigate('/nearby?show=mechanic')} />}>
      {empty ? <Say look={MECHANIC} title="Pick what you need first"><Btn onClick={change}>Services</Btn></Say> : <>
        <div className="rp-pills" role="group" aria-label="What you need" style={{ marginBottom: 12 }}>{wrong && problem ? <button type="button" className="rp-pill rp-drop" aria-label={`Take off ${areaOf(wrong.area).label}`} onClick={() => { flipProblem(); if (!pick.services.length) change(); }}>{areaOf(wrong.area).label}<Icon name="close" /></button> : null}{pick.services.map((s) => <button key={s} type="button" className="rp-pill rp-drop" aria-label={`Take off ${name(s)}`} onClick={() => drop(s)}>{name(s)}<Icon name="close" /></button>)}<SizePill size={size} onClick={() => sheet.show('size')} /></div>
        <div className="rp-when" role="group" aria-label="First in the list">{([['near', 'Near'], ['price', 'Price']] as const).map(([id, label]) => <Pill key={id} on={sort === id} onClick={() => setParams(id === 'price' ? { sort: 'price' } : {}, { replace: true })}>{label}</Pill>)}</div>
        {ask.error ? <Failed title={ask.status === 429 ? TOO_FAST : "Couldn't load shops"} again={ask.again} /> : !ask.data ? <Waiting rows={3} tall={150} label="Finding shops" />
          : rows.length ? <div className="rp-stack">{rows.map((r) => <GarageCard key={r.place} row={r} pack={pack} onClick={() => navigate(`/places/${encodeURIComponent(r.place)}?tab=services`)} />)}{next != null ? <Btn kind="second wide" busy={busy} onClick={() => { void more(); }}>{busy ? 'Loading…' : 'Show more'}</Btn> : null}</div>
            : <Say look={MECHANIC} title={pick.services.length + (problem ? 1 : 0) > 1 ? 'No shop does all of these' : pick.not ? 'No other shop does this' : `No shop does this for ${size === 'car' ? 'a car' : size === 'suv' ? 'an SUV or van' : 'a pickup or bus'} yet`}>{missing.length && pick.services.length + (problem ? 1 : 0) > 1 ? <p>Nobody does {missing.join(' or ')} yet</p> : null}<Btn onClick={change}>Change</Btn></Say>}
      </>}
      {sheet.open === 'size' ? <SizeSheet onClose={sheet.close} /> : null}
    </Screen>
  );
}
