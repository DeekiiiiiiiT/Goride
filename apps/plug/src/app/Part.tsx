import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { buildFitMessage } from '@roam/types/partsResolution';
import { wantedPart } from '../live/count';
import { partKind } from '../live/partKinds';
import { carQuery, nearestFirst, useAsk, usePin, type StockRow } from '../live/stock';
import { useCar } from '../live/useCar';
import { CallFirst, PartRows } from './PartRow';
import { LABEL } from './Label';
import { Btn, Icon, Round, Say, Screen, Tile, toast, Waiting } from './parts';
import { shareLink } from './share';

export type CatalogPart = {
  part_id?: string; id?: string; part_name?: string; name?: string; /** Which of Roam's part areas it's in. */ category?: string | null; tier?: number; /** "live", or "needs_checking" while the fit isn't sure. */ match_status?: string | null; oem_part_number?: string | null; manufacturer?: string | null;
  fit_scope?: string | null; sister_names?: string | null; source_make?: string | null; reference_oem?: string | null; also_known_as?: string[] | null;
  confirmed_installs?: number | null; position?: string | null; description?: string | null;
};
export const partId = (part: CatalogPart) => String(part.part_id || part.id || '');
export const partName = (part: CatalogPart) => String(part.part_name || part.name || '').trim();
const fitFor = (part: CatalogPart) => buildFitMessage({
  tier: Number(part.tier) || 4, fitScope: part.fit_scope || null, sisterNames: part.sister_names || null, sourceMake: part.source_make || null,
  manufacturer: part.manufacturer || null, referenceOem: part.reference_oem || null, confirmedInstalls: Number(part.confirmed_installs) || 0,
});

/** One part, and the shops that have it. Opened from the vehicle's list, a search, or a shared link. */
export function PartScreen() { const id = useParams().id || ''; return <Part key={id} id={id} />; }
function Part({ id }: { id: string }) {
  const navigate = useNavigate(); const [params, setParams] = useSearchParams(); const car = useCar(); const pin = usePin(); const [info, setInfo] = useState(false); const query = carQuery(car);
  const list = useAsk<{ parts?: CatalogPart[] }>(query ? `/parts?${query}` : null);
  // A part can be listed twice, for the front and the rear. A sure fit speaks for it.
  const places = (list.data?.parts || []).filter((row) => partId(row) === id); const listed = places.find((row) => row.match_status === 'live') || places[0];
  const alone = useAsk<{ part?: CatalogPart }>(car !== undefined && !listed && (!query || list.data || list.error) ? `/parts/${encodeURIComponent(id)}` : null);
  const shops = useAsk<{ shops?: StockRow[]; swaps?: StockRow[] }>(car === undefined ? null : `/parts/${encodeURIComponent(id)}/shops${query ? `?${query}` : ''}`);
  const part = listed || alone.data?.part; const name = part ? partName(part) : ''; const have = nearestFirst(shops.data?.shops || [], pin), swaps = nearestFirst(shops.data?.swaps || [], pin);
  // No shop has it and nothing goes in its place: what a store can learn from most.
  const nobody = Boolean(shops.data) && !have.length && !swaps.length; const variant = car?.variant || null;
  useEffect(() => { if (!nobody) return undefined; const timer = window.setTimeout(() => wantedPart(id, variant), 2500); return () => window.clearTimeout(timer); }, [nobody, id, variant]);
  const toSearch = () => navigate('/parts/find');
  if (!part && (alone.status === 404 || alone.data)) return <Screen name="part" title="Part" back="/parts/find"><Say icon="search_off" title="This part isn't listed yet"><Btn kind="second" icon="search" onClick={toSearch}>Search other parts</Btn></Say></Screen>;
  // The server knows a part only once it's checked. An unchecked one, or an unsure fit, is never said to fit.
  const sure = listed?.match_status === 'live', fits = sure && Boolean(shops.data), unsure = Boolean(part) && (!sure || shops.status === 404), ask = Boolean(car?.finish) && unsure; const fit = fits && listed ? fitFor(listed) : null;
  const also = (listed?.also_known_as || []).map((value) => String(value).trim()).filter(Boolean); const number = part?.oem_part_number?.trim();
  const details = [['Fit', fit?.matchReason || ''], ['Position', [...new Set(places.map((row) => row.position?.trim()).filter(Boolean))].join(', ')], ['Also known as', also.join(', ')], ['About', part?.description?.trim() || '']].filter((row) => row[1]);
  const copy = async () => { try { await navigator.clipboard.writeText(number || ''); toast('Part number copied'); } catch { toast(number || ''); } };
  const swapTab = swaps.length > 0 && params.get('tab') === 'swap'; const turn = (swap: boolean) => setParams(swap ? { tab: 'swap' } : {}, { replace: true });
  const inShops = new Set(have.map((row) => row.shop.place)).size; const count = have.length ? `In ${inShops} shop${inShops === 1 ? '' : 's'}` : 'In no shop';
  return (
    <Screen name="part" title={name || 'Part'} back="/parts/find" ready={Boolean((part || alone.error) && (shops.data || shops.error))} right={part ? <Round icon="share" label="Share" onClick={() => { void shareLink(name, `/parts/${encodeURIComponent(id)}`); }} /> : null}>
      {part ? (
        <section aria-label="Part" className="rp-card rp-parthead" data-live-row="part" data-live-name={name}>
          <div className="who"><Tile look={partKind(name, part.category)} size="s64" /><div>{part.manufacturer?.trim() ? <p>{part.manufacturer.trim()}</p> : null}
            {variant || ask ? <div className="rp-sub">{fits ? <span className="rp-chip good">Fits your car</span> : ask ? <span className="rp-chip wait"><Icon name="help" />Not checked for your car</span> : unsure ? <span className="rp-chip">Ask the shop if it fits</span> : null}<span>{car?.line || car?.label}</span></div> : null}</div></div>
          {number ? <div className="number"><span><small>Part number</small><b data-slot="part-number">{number}</b></span><Round icon="content_copy" label="Copy part number" onClick={() => { void copy(); }} /></div> : null}
          {car === null ? <Btn kind="second wide" icon="add" onClick={() => navigate('/garage/add')}>Add your vehicle</Btn> : null}
        </section>
      ) : alone.error ? <Say alert icon="cloud_off" title="Couldn't load this part"><Btn kind="second" icon="refresh" onClick={alone.again}>Try again</Btn></Say> : <Waiting rows={1} label="Loading the part" tall={180} />}

      {part && ask ? <section className="rp-asklabel" aria-label="ID label"><div><Tile look={LABEL} /><b className="rp-name">Add your car's ID label to check this fits</b></div><Btn icon="photo_camera" onClick={() => navigate('/garage/label')}>Take a photo</Btn></section> : null}
      {swaps.length ? <div className="rp-tabline inpage" role="tablist">{([[false, count], [true, 'Fits in its place']] as const).map(([is, label]) => <button key={String(is)} type="button" role="tab" aria-selected={swapTab === is} onClick={() => turn(is)}>{label}</button>)}</div> : have.length ? <h2 className="rp-group">{count}</h2> : <div style={{ height: 12 }} />}
      {swapTab ? (
        <section aria-label="These fit in its place"><p className="rp-line rp-callfirst"><Icon name="swap_horiz" /><span>Checked by Roam to fit the same way</span></p><PartRows key="swap" rows={swaps} pin={pin} from="swap" /></section>
      ) : (
        <section aria-label="Shops that have it">
          {have.length ? <><div className="rp-between rp-callrow"><CallFirst /><Round icon="info" label="About these shops" pressed={info} onClick={() => setInfo(!info)} /></div>
            {info ? <p className="rp-note">The shops keep their own stock and prices. “Call first” means nothing changed there for two weeks.</p> : null}<PartRows key="part" rows={have} pin={pin} from="part" /></>
            : shops.error && shops.status !== 404 ? <Say alert icon="cloud_off" title={shops.error}><Btn kind="second" icon="refresh" onClick={shops.again}>Try again</Btn></Say>
              : shops.data || shops.status === 404 ? <Say icon="storefront" title="No shop has this right now">{swaps.length ? <Btn icon="swap_horiz" onClick={() => turn(true)}>See what fits in its place</Btn> : null}<Btn kind="second" icon="search" onClick={toSearch}>Search other parts</Btn>{swaps.length ? null : <Btn kind="second" icon="storefront" onClick={() => navigate('/nearby?show=parts&go=driving')}>Parts stores</Btn>}</Say>
                : <Waiting rows={3} label="Loading shops" tall={100} />}
        </section>
      )}
      {details.length ? <section aria-label="Details" className="rp-card rp-about">{details.map(([label, text]) => <div key={label}><h3>{label}</h3><p>{text}</p></div>)}</section> : null}
    </Screen>
  );
}
