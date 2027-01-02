import { Fragment, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { wantedWords } from '../live/count';
import { AREAS, partKind } from '../live/partKinds';
import { carQuery, enough, money, useAsk } from '../live/stock';
import { useCar } from '../live/useCar';
import { Toggle } from './Me';
import { partId, partName, type CatalogPart } from './Part';
import { Btn, Icon, Pill, Round, Say, Screen, SearchField, Tile, Waiting } from './parts';

const CAR = { icon: 'automobile', tint: 'blue' } as const;
/** The words typed are all in its name, its other names, its maker or its number. Spaces and dashes don't matter in a number. */
const told = (part: CatalogPart) => [partName(part), part.manufacturer, part.oem_part_number, ...(part.also_known_as || [])].filter(Boolean).join(' ').toLowerCase();
export const matches = (part: CatalogPart, q: string) => {
  const has = told(part), bare = (s: string) => s.toLowerCase().replace(/[\s\-./]/g, ''), words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => has.includes(w) || (w.length > 3 && w.endsWith('s') && has.includes(w.slice(0, -1)))) || (bare(q).length > 2 && bare(part.oem_part_number || '').includes(bare(q)));
};
/** What a job or a shop calls something is rarely its name: the parts that share the most words with it. */
const SMALL = ['and', 'the', 'for', 'with', 'new', 'used', 'change', 'check', 'inspect', 'replace', 'clean', 'rotate'];
export function closest<T>(rows: T[], part: (row: T) => CatalogPart, q: string): T[] {
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !SMALL.includes(w)).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));
  const scored = rows.map((row) => { const has = told(part(row)); return { row, n: words.filter((w) => has.includes(w)).length }; }), most = Math.max(0, ...scored.map((s) => s.n));
  return most ? scored.filter((s) => s.n === most).map((s) => s.row) : [];
}

type Stock = { partId: string; shops: number; price: number | null };
/** The parts for the person's own vehicle, and how many shops have each. Nobody looks through anything else. */
export function FindPartScreen() {
  const car = useCar(); const navigate = useNavigate(); const [params, setParams] = useSearchParams(); const query = carQuery(car);
  const q = (params.get('q') || '').trim(), /* Sent here with a name, not typed. */ near = params.has('near'); const [text, setText] = useState(params.get('q') || ''); const [finding, setFinding] = useState(Boolean(q)); const typing = useRef(!q);
  // Kept in the address, so Back from a part finds the same search.
  useEffect(() => {
    if (text.trim() === q) return undefined;
    const timer = window.setTimeout(() => setParams((now) => { const next = new URLSearchParams(now); if (text.trim()) next.set('q', text.trim()); else next.delete('q'); next.delete('near'); return next; }, { replace: true }), 300);
    return () => window.clearTimeout(timer);
  }, [text, q, setParams]);
  const clear = () => { setText(''); setFinding(false); };
  const list = useAsk<{ parts?: CatalogPart[] }>(query ? `/parts?${query}` : null); const stock = useAsk<{ parts?: Stock[] }>(query ? `/car-stock?${query}` : null);
  const [only, setOnly] = useState(sessionStorage.getItem('plug-in-stock') === '1');
  const turn = () => { setOnly(!only); if (only) sessionStorage.removeItem('plug-in-stock'); else sessionStorage.setItem('plug-in-stock', '1'); };
  const has = new Map((stock.data?.parts || []).filter((row) => row.partId).map((row) => [row.partId, row])); const seen = new Set<string>();
  // Listed for the front and the rear, it's still one part. What a shop has comes first, then the surest fit.
  const all = (list.data?.parts || []).filter((part) => { const id = partId(part); if (seen.has(id) || !partName(part)) return false; seen.add(id); return true; })
    .map((part, n) => ({ part, id: partId(part), look: partKind(partName(part), part.category), hit: has.get(partId(part)), n })).sort((a, b) => Number(Boolean(b.hit)) - Number(Boolean(a.hit)) || (Number(a.part.tier) || 4) - (Number(b.part.tier) || 4) || a.n - b.n);
  const exact = q ? all.filter((row) => matches(row.part, q)) : all, found = near && !exact.length ? closest(all, (row) => row.part, q) : exact; const areas = AREAS.filter((a) => found.some((row) => row.look.group === a.id)); const cat = (params.get('cat') || '').toLowerCase(); const area = areas.find((a) => a.id === cat || a.label.toLowerCase() === cat);
  const pick = (id: string | null) => setParams((now) => { const next = new URLSearchParams(now); if (id) next.set('cat', id); else next.delete('cat'); return next; }, { replace: true });
  // Only when we know what's in stock: a failed look never empties the list.
  const rows = found.filter((row) => (!area || row.look.group === area.id) && (!only || !stock.data || row.hit));
  const came = Boolean((list.data || list.error) && (stock.data || stock.error)); const none = Boolean(q && list.data && car?.variant && !found.length);
  // Told to Roam once the person has stopped typing: what to stock is the most useful thing a store can learn.
  useEffect(() => { if (!none || near || !enough(q)) return undefined; const timer = window.setTimeout(() => wantedWords(q, car?.variant || null), 2500); return () => window.clearTimeout(timer); }, [none, near, q, car?.variant]);
  const ready = car === null || Boolean(car && (!query || came));
  const searches = finding && all.length > 0;
  return (
    <Screen name="find-part" title="Find a part" back="/home" ready={ready} top={searches ? <><h1 className="sr">Find a part</h1><SearchField label="Part name or number" value={text} onChange={setText} onClose={clear} focus={typing.current} /></> : undefined}
      right={all.length && !searches ? <Round icon="search" label="Search your car's parts" onClick={() => { typing.current = true; setFinding(true); }} /> : null}>
      {car === null ? <Say look={CAR} title="Add your vehicle to see its parts"><Btn icon="add" onClick={() => navigate('/garage/add')}>Add your vehicle</Btn></Say> : car?.again ? <Say alert icon="cloud_off" title="Couldn't load your vehicle"><Btn kind="second" icon="refresh" onClick={car.again}>Try again</Btn></Say> : !ready || !car ? <Waiting rows={5} label="Loading parts" tall={84} /> : (
        <>
          <div className="rp-card rp-mycar"><Tile look={CAR} /><span className="mid"><span className="rp-name">{car.label}</span>{car.line && car.line !== car.label ? <span className="rp-sub">{car.line}</span> : null}</span>
            {all.length && stock.data ? <span className="only"><span aria-hidden="true">In stock only</span><Toggle on={only} label="In stock only" onClick={turn} /></span> : null}</div>
          {areas.length > 1 ? <div className="rp-side" role="group" aria-label="Part of the car"><Pill on={!area} onClick={() => pick(null)}>All</Pill>{areas.map((a) => <Pill key={a.id} on={area === a} look={a} onClick={() => pick(area === a ? null : a.id)}>{a.label}</Pill>)}</div> : null}
          <div className="rp-stack">
            {stock.error && all.length ? <Say alert icon="cloud_off" title={stock.error}><Btn kind="second" icon="refresh" onClick={stock.again}>Try again</Btn></Say> : null}
            {rows.map(({ part, id, look, hit }, n) => <Fragment key={id}>
              {/* Said once, over the first one no shop has. */}
              {stock.data && !hit && (!n || rows[n - 1].hit) ? <h2 className="rp-group">Not in a shop right now</h2> : null}
              <button type="button" data-live-row="part" data-live-name={partName(part)} className="rp-card rp-fit" onClick={() => navigate(`/parts/${id}`)}>
                <Tile look={look} size="s56" />
                <span className="mid"><span className="rp-name">{partName(part)}</span>{part.manufacturer?.trim() || part.oem_part_number?.trim() ? <span className="rp-sub">{[part.manufacturer?.trim(), part.oem_part_number?.trim()].filter(Boolean).join(' · ')}</span> : null}
                  {hit ? <span className="rp-sub has">{`In ${hit.shops} shop${hit.shops === 1 ? '' : 's'} · ${hit.shops > 1 && hit.price != null ? 'from ' : ''}${money(hit.price)}`}</span> : null}
                  {part.match_status === 'live' ? null : <span className="rp-sub"><span className="rp-chip">Ask the shop if it fits</span></span>}</span>
                <Icon name="chevron_right" />
              </button>
            </Fragment>)}
            {list.error ? <Say alert icon="cloud_off" title="Couldn't load parts"><Btn kind="second" icon="refresh" onClick={list.again}>Try again</Btn></Say>
              : !rows.length ? <Say icon="search" title={none && all.length ? 'Nothing like that for your car' : all.length ? 'No shop has any of these right now' : 'No parts listed for this car yet'}>{q && all.length ? <Btn kind="second" onClick={clear}>See all parts</Btn> : null}</Say> : null}
            <Btn kind="second wide" icon="storefront" onClick={() => navigate('/nearby?show=parts')}>Parts stores</Btn>
          </div>
        </>
      )}
    </Screen>
  );
}
