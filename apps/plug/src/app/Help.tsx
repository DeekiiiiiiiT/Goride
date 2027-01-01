import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { TabPage } from './BottomBar';
import { farLabel, inBox, metresTo, openLine, telLink, type Pack, type Pin } from './country';
import { goAsk } from './Go';
import { lookOf, TYPE_LOOK, type Look } from './kinds';
import { MiniMap } from './map';
import { useParts } from './homeStore';
import { NoPoint, OpenChip } from './Nearby';
import { Btn, Face, Failed, Icon, LinkBtn, Round, Say, Screen, Sheet, Tile, toast, useSheet, Waiting } from './parts';
import { directions } from './Place';
import { shareSpot } from './share';
import { useServer, type Seen, type Spot } from './spots';
import { centreOf, locate, usePackOf, useRoad } from './store';

/** Help: something is wrong, and who can help. The numbers and the last list are kept on the phone, so it works with no signal. */
type HelpKind = 'hospital' | 'police' | 'pharmacy' | 'tow' | 'tyre' | 'mechanic' | 'fuel';
const LOOK: Record<HelpKind, Look & { search: string }> = {
  hospital: { ...TYPE_LOOK.hospital, search: 'hospital' }, police: { ...TYPE_LOOK.police_station, search: 'police station' }, pharmacy: { ...TYPE_LOOK.pharmacy, search: 'pharmacy' },
  tow: { label: 'Tow truck', icon: 'articulated-lorry', tint: 'orange', search: 'tow truck' }, tyre: { label: 'Tyre repair', icon: 'wheel', tint: 'slate', search: 'tyre repair' },
  mechanic: { ...TYPE_LOOK.mechanic_garage, search: 'mechanic' }, fuel: { label: 'Out of gas', icon: 'fuel-pump', tint: 'red', search: 'gas station' },
};
const SIGNS = { police: ['Police', 'police-car', 'blue'], ambulance: ['Ambulance', 'ambulance', 'red'], fire: ['Fire', 'fire-engine', 'orange'] } as const;

function useHelp() {
  const road = useRoad(); const { code, pack, fixState } = road; const at = centreOf(road);
  useEffect(() => { if (fixState === 'idle') void locate(); }, [fixState]);
  const ask = useServer<{ help: Partial<Record<HelpKind, Spot[]>> }>(code && at ? `/help?country=${code}&lat=${at.lat.toFixed(2)}&lng=${at.lng.toFixed(2)}` : null, 'plug-help-last', true);
  const lists = useMemo(() => {
    if (!ask.data || !at) return null;
    // Open first, then the ones to ask, then the closed ones; the nearest first in each.
    const rank = (s: Seen) => (s.open ? (s.open.open ? 0 : 2) : 1);
    return Object.fromEntries(Object.entries(ask.data.help).map(([kind, rows]) => [kind, (rows || []).map((s) => ({ ...s, metres: metresTo(at, s), open: openLine(s.hours, pack?.timeZone) })).sort((a, b) => rank(a) - rank(b) || a.metres - b.metres)])) as Partial<Record<HelpKind, Seen[]>>;
  }, [ask.data, at?.lat, at?.lng, pack]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...road, at, ask, lists };
}
/** The nearest one that isn't known to be closed. */
const best = (rows: Seen[] | undefined) => (rows?.length ? [...rows].sort((a, b) => Number(a.open?.open === false) - Number(b.open?.open === false) || a.metres - b.metres)[0] : null);

function HelpRow({ spot, look, pack }: { spot: Seen; look: Look; pack: Pack | null }) {
  const navigate = useNavigate(); const { fix } = useRoad(); const call = telLink(spot.phone, pack);
  return (
    <div className="rp-card rp-helprow" data-live-row="help" data-live-name={spot.name}>
      <button type="button" className="rp-row" onClick={() => navigate(`/places/${encodeURIComponent(spot.id)}`)}><Tile look={look} /><span className="mid"><span className="rp-name">{spot.name}</span><span className="rp-sub">{spot.open ? <OpenChip open={spot.open} /> : null}<b>{farLabel(spot.metres, pack?.distanceUnit)}</b></span></span></button>
      {call && spot.open?.open !== false ? <a className="rp-round main" href={call} aria-label={`Call ${spot.name}`}><Icon name="call" /></a> : <a className="rp-round main" href={directions(spot, fix)} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${spot.name}`}><Icon name="directions" /></a>}
    </div>
  );
}

/** The numbers of the country the phone is in, when that isn't the one being looked at. */
function useNumbers() {
  const { pack, fix, countries } = useRoad(); const there = fix ? countries?.find((c) => inBox(fix, c)) : null;
  const other = usePackOf(there?.code); const mine = (there && other) || pack;
  return { mine, abroad: Boolean(fix && mine && !inBox(fix, mine)) };
}

export function HelpScreen() {
  const { at, ask, lists, pack, code } = useHelp(); const { car } = useParts(); const { mine, abroad } = useNumbers(); const navigate = useNavigate(); const sheet = useSheet<'where'>();
  const near = (car ? ['hospital', 'police'] : ['hospital', 'police', 'pharmacy'] as HelpKind[]) as HelpKind[];
  const rows = near.map((kind) => [kind, best(lists?.[kind])] as const).filter((r): r is [HelpKind, Seen] => Boolean(r[1]));
  // For everyone: a walker can be in a car that broke down. Drivers see it first.
  const wrong = <><h2 className="rp-group">What's wrong?</h2><div className="rp-grid2">{(['tow', 'tyre', 'mechanic', 'fuel'] as HelpKind[]).map((kind) => { const one = best(lists?.[kind]); return <button key={kind} type="button" className="rp-pick flat" style={{ minHeight: 124 }} onClick={() => navigate(`/sos/${kind}`)}><Tile look={LOOK[kind]} /><span><span className="rp-name">{LOOK[kind].label}</span><span className="rp-sub">{one ? farLabel(one.metres, pack?.distanceUnit) : '\u00a0'}</span></span></button>; })}</div></>;
  return (
    <>
      <TabPage tab="help" name="help" title="Help" ready={Boolean(!at || lists || ask.failed)}>
        {mine?.emergency?.length ? <>{abroad ? <h2 className="rp-group">Numbers for {mine.name}</h2> : null}<div className={`rp-sos ${car ? 'three' : ''}`}>{mine.emergency.map((e) => { const [label, icon, tint] = SIGNS[e.kind]; return <a key={e.kind} href={`tel:${e.number}`} className={e.kind} aria-label={`Call ${label}, ${e.number}`}><Tile look={{ icon, tint }} size="s56" /><span><b>{label}</b><strong>{e.number}</strong></span><i aria-hidden="true"><Icon name="call" fill /></i></a>; })}</div></>
          : code ? null : <Btn kind="wide" onClick={() => navigate('/country')}>Choose your country</Btn>}
        <div style={{ margin: '12px 0 0' }}><button type="button" className="rp-btn second wide" onClick={() => sheet.show('where')}><Tile look={{ icon: 'round-pushpin', tint: 'red' }} size="s28" />Share where I am</button></div>
        {!at ? <NoPoint /> : (
          <>
            {car ? wrong : null}
            {ask.failed ? <div style={{ marginTop: 12 }}><Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load help near you"} again={ask.again} /></div>
              : !lists ? <><h2 className="rp-group">Nearest to you</h2><Waiting rows={near.length} tall={76} label="Loading help near you" /></>
                : rows.length ? <><h2 className="rp-group">Nearest to you</h2><div className="rp-stack">{rows.map(([kind, spot]) => <HelpRow key={kind} spot={spot} look={LOOK[kind]} pack={pack} />)}</div></>
                  : car ? null : <div style={{ marginTop: 12 }}><OnTheMap at={at} what="hospital" /></div>}
            {car ? null : wrong}
          </>
        )}
      </TabPage>
      {sheet.open === 'where' ? <WhereIAm onClose={sheet.close} /> : null}
    </>
  );
}

const OnTheMap = ({ at, what, solid }: { at: Pin; what: string; solid?: boolean }) => <LinkBtn kind={solid ? 'wide' : 'second wide'} icon="map" href={`https://www.google.com/maps/search/${encodeURIComponent(what)}/@${at.lat},${at.lng},14z`}>Find a {what} on the map</LinkBtn>;

export function HelpNearScreen() {
  const kind = (useParams().kind || '') as HelpKind; const look = LOOK[kind]; const { at, ask, lists, pack, fix } = useHelp(); const navigate = useNavigate(); const rows = lists?.[kind];
  useEffect(() => { if (!look) navigate('/sos', { replace: true }); }, [look, navigate]);
  if (!look) return null;
  return (
    <Screen name="help-near" title={look.label} back="/sos" ready={Boolean(!at || lists || ask.failed)}>
      {!at ? <NoPoint /> : ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load help near you"} again={ask.again} /> : !lists ? <Waiting rows={3} tall={132} label="Loading help near you" /> : !rows?.length ? <Say look={look} title="Look on the map"><OnTheMap at={at} what={look.search} solid /><Btn kind="second" icon="add" onClick={() => navigate('/add')}>Add a place</Btn></Say> : (
        <div className="rp-stack">{rows.map((s) => {
          const call = telLink(s.phone, pack); const shut = s.open?.open === false; const way = <LinkBtn key="way" kind={call && !shut ? 'second' : ''} icon="directions" label={`Directions to ${s.name}`} href={directions(s, fix)}>Directions</LinkBtn>;
          return <article key={s.id} className="rp-card" data-live-row="help" data-live-name={s.name}><button type="button" className="rp-row" style={{ minHeight: 56, padding: '0 0 12px' }} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)}><Face look={kind === 'tow' ? look : lookOf(s.type)} logo={s.logo} /><span className="mid"><span className="rp-name">{s.name}</span><span className="rp-sub">{s.open ? <><OpenChip open={s.open} /><span>{s.open.more}</span></> : call ? <span className="rp-chip">Call to check</span> : null}</span></span><span className="rp-far">{farLabel(s.metres, pack?.distanceUnit)}</span></button>
            <div className={call ? 'rp-grid2' : 'rp-one'}>{call ? <LinkBtn kind={shut ? 'second' : ''} icon="call" label={`Call ${s.name}`} href={call}>Call</LinkBtn> : null}{way}</div></article>;
        })}</div>
      )}
    </Screen>
  );
}

/** Where the phone is, in words and on a map. It goes only where the person sends it. */
function WhereIAm({ onClose }: { onClose: () => void }) {
  const { fix: last, countries, pack } = useRoad(); const [found, setFound] = useState<boolean | null>(null);
  const look = () => { setFound(null); void locate().then(setFound); };
  useEffect(look, []);
  // Only a place found now: someone may be on the way to it.
  const fix = found ? last : null;
  const there = fix ? countries?.find((c) => inBox(fix, c)) : null;
  const ask = useServer<{ near: { name: string; area: string | null } | null }>(fix && there ? goAsk(there.code, null, fix) : null); const near = ask.data?.near ? [ask.data.near.name, ask.data.near.area].filter(Boolean).join(', ') : null;
  const spot = fix ? `${fix.lat.toFixed(5)}, ${fix.lng.toFixed(5)}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(spot); toast('Copied'); } catch { toast("Couldn't copy it"); } };
  return (
    <Sheet title="Where I am" onClose={onClose} foot={fix ? <Btn icon="share" onClick={() => { void shareSpot(fix, near); }}>Share</Btn> : null}>
      {!fix ? (found === false ? <Say look={{ icon: 'round-pushpin', tint: 'blue' }} title="Couldn't find where you are"><Btn icon="my_location" onClick={look}>Use my location</Btn></Say> : <Waiting rows={2} tall={90} label="Finding where you are" />) : (
        <>
          <MiniMap at={fix} type="other_place" name="where I am" />
          {near ? <h3 style={{ margin: 0 }}>Near {near}</h3> : null}
          <p className="rp-sub">Within {farLabel(fix.accuracy, pack?.distanceUnit)}</p>
          <div className="rp-usual" style={{ marginTop: 12 }}><b>{spot}</b><Round icon="content_copy" label="Copy" onClick={() => { void copy(); }} /></div>
          <p className="rp-sub" style={{ marginTop: 12 }}><Icon name="lock" />Roam doesn't keep this</p>
        </>
      )}
    </Sheet>
  );
}
