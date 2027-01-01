import { Fragment, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { publicGet } from '../api';
import { wantedWords } from '../live/count';
import { AREAS, partKind } from '../live/partKinds';
import { carQuery, enough, money, useAsk, usePin, type Car } from '../live/stock';
import { useStockPages, type StockPage } from '../live/stockPages';
import { useCar } from '../live/useCar';
import { Toggle } from './Me';
import { partId, partName, type CatalogPart } from './Part';
import { CallFirst, PartRow } from './PartRow';
import { Btn, Icon, Pill, Round, Say, Screen, SearchField, Tile, Waiting } from './parts';

const CAR = { icon: 'automobile', tint: 'blue' } as const;
/** `/parts/find` is every shop, `/parts` is what fits the person's vehicle. Plan: docs/plans/roam-plug-revamp.md §7a. */
export function FindPartScreen() {
  const mine = !useLocation().pathname.endsWith('/find'); const car = useCar();
  return mine ? <FitsMyCar car={car} /> : <AllShops car={car} />;
}
/** Changing tab is not a step: Back leaves the page. What was typed or picked goes along. */
function Tabs({ mine }: { mine: boolean }) {
  const navigate = useNavigate(); const { search } = useLocation();
  return <div className="rp-tabline" role="tablist">{([[false, 'All shops'], [true, 'Fits my car']] as const).map(([is, label]) => <button key={label} type="button" role="tab" aria-selected={mine === is} onClick={() => { if (mine !== is) navigate({ pathname: is ? '/parts' : '/parts/find', search }, { replace: true }); }}>{label}</button>)}</div>;
}
const AddCar = ({ kind = '' }: { kind?: string }) => { const navigate = useNavigate(); return <Btn kind={kind} icon="add" onClick={() => navigate('/garage/add')}>Add your vehicle</Btn>; };

/** Every shop's stock, by name or part number. Works without a vehicle, and signed out. */
function AllShops({ car }: { car: Car | null | undefined }) {
  const [params, setParams] = useSearchParams(); const at = useLocation(); const q = (params.get('q') || '').trim(); const pin = usePin();
  const [text, setText] = useState(params.get('q') || ''); const typing = useRef(!text || Boolean((at.state as { type?: boolean } | null)?.type));
  // Kept in the address, so Back from a shop finds the same search.
  useEffect(() => {
    if (text.trim() === q) return undefined;
    const timer = window.setTimeout(() => setParams((now) => { const next = new URLSearchParams(now); if (text.trim()) next.set('q', text.trim()); else next.delete('q'); return next; }, { replace: true }), 500);
    return () => window.clearTimeout(timer);
  }, [text, q, setParams]);
  const ready = enough(q); const query = carQuery(car); const variant = car?.variant || null;
  const path = ready && car !== undefined ? `/find-parts?q=${encodeURIComponent(q)}${query ? `&${query}` : ''}` : null;
  const found = useAsk<StockPage>(path); const { rows, next, more, busy } = useStockPages(path, found.data, publicGet<StockPage>);
  const none = Boolean(found.data) && !rows.length;
  // Told to Roam once the person has stopped typing: what to stock is the most useful thing a store can learn.
  useEffect(() => { if (!none) return undefined; const timer = window.setTimeout(() => wantedWords(q, variant), 2500); return () => window.clearTimeout(timer); }, [none, q, variant]);
  return (
    <Screen name="find-part" back="/home" ready={(car !== undefined && !path) || Boolean(found.data || found.error)} under={<Tabs mine={false} />}
      top={<><h1 className="sr">Find a part</h1><SearchField label="Part name or number" value={text} onChange={setText} focus={typing.current} /></>}>
      <div className="rp-stack">
        {rows.length ? <CallFirst /> : null}
        {rows.map((row) => <PartRow key={row.id} row={row} pin={pin} from="find" asks={Boolean(variant)} />)}
        {next != null ? <Btn kind="second wide" busy={busy} onClick={() => { void more(); }}>{busy ? 'Loading…' : 'Show more'}</Btn> : null}
        {found.error ? <Say alert icon="cloud_off" title={found.error}><Btn kind="second" icon="refresh" onClick={found.again}>Try again</Btn></Say> : null}
        {none ? <div role="status"><Say icon="search_off" title="No shop has this right now"><p>Try fewer words, or the part number</p></Say></div> : null}
        {ready && !found.data && !found.error ? <Waiting rows={3} label="Searching" tall={120} /> : null}
        {!ready ? <Say icon="search" title={text.trim() ? 'Type 3 letters or more' : 'Search every shop on Roam Plug'} /> : null}
        {car === null ? <AddCar kind="second wide" /> : null}
      </div>
    </Screen>
  );
}

type Stock = { partId: string; shops: number; price: number | null };
/** The parts listed for the person's vehicle, and how many shops have each. */
function FitsMyCar({ car }: { car: Car | null | undefined }) {
  const navigate = useNavigate(); const [params, setParams] = useSearchParams(); const query = carQuery(car);
  const list = useAsk<{ parts?: CatalogPart[] }>(query ? `/parts?${query}` : null); const stock = useAsk<{ parts?: Stock[] }>(query ? `/car-stock?${query}` : null);
  const [only, setOnly] = useState(sessionStorage.getItem('plug-in-stock') === '1');
  const turn = () => { setOnly(!only); if (only) sessionStorage.removeItem('plug-in-stock'); else sessionStorage.setItem('plug-in-stock', '1'); };
  const has = new Map((stock.data?.parts || []).filter((row) => row.partId).map((row) => [row.partId, row])); const seen = new Set<string>();
  // Listed for the front and the rear, it's still one part. What a shop has comes first, then the surest fit.
  const all = (list.data?.parts || []).filter((part) => { const id = partId(part); if (seen.has(id) || !partName(part)) return false; seen.add(id); return true; })
    .map((part, n) => ({ part, id: partId(part), look: partKind(partName(part), part.category), hit: has.get(partId(part)), n })).sort((a, b) => Number(Boolean(b.hit)) - Number(Boolean(a.hit)) || (Number(a.part.tier) || 4) - (Number(b.part.tier) || 4) || a.n - b.n);
  const areas = AREAS.filter((a) => all.some((row) => row.look.group === a.id)); const cat = (params.get('cat') || '').toLowerCase(); const area = areas.find((a) => a.id === cat || a.label.toLowerCase() === cat);
  const pick = (id: string | null) => setParams((now) => { const next = new URLSearchParams(now); if (id) next.set('cat', id); else next.delete('cat'); return next; }, { replace: true });
  // Only when we know what's in stock: a failed look never empties the list.
  const rows = all.filter((row) => (!area || row.look.group === area.id) && (!only || !stock.data || row.hit));
  const came = Boolean((list.data || list.error) && (stock.data || stock.error)); const ready = car === null || Boolean(car && (!query || came));
  const search = () => navigate('/parts/find', { replace: true, state: { type: true } }); const toShops = <Btn kind="second" icon="search" onClick={search}>Search all shops</Btn>;
  return (
    <Screen name="fits-my-car" title="Find a part" back="/home" ready={ready} right={<Round icon="search" label="Search all shops" onClick={search} />} under={<Tabs mine />}>
      {car === null ? <Say look={CAR} title="Add your vehicle to see its parts"><AddCar />{toShops}</Say> : car?.again ? <Say alert icon="cloud_off" title="Couldn't load your vehicle"><Btn kind="second" icon="refresh" onClick={car.again}>Try again</Btn></Say> : !ready || !car ? <Waiting rows={5} label="Loading parts" tall={84} /> : (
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
              : !rows.length ? <Say icon="search" title={all.length ? 'No shop has any of these right now' : 'No parts listed for this car yet'}>{toShops}</Say> : null}
            <Btn kind="second wide" icon="storefront" onClick={() => navigate('/nearby?show=parts')}>Parts stores</Btn>
          </div>
        </>
      )}
    </Screen>
  );
}
