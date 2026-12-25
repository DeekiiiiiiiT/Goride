import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { buildFitMessage } from '@roam/types/partsResolution';
import { card, Chip, Failed, go, Icon, openParts, Rows, Say, Second, StockPage, Waiting } from '../live/stockParts';
import { carQuery, nearestFirst, partIcon, useAsk, useCar, usePin, type StockRow } from '../live/stock';
import { wantedPart } from '../live/count';
import { getPlugRuntime } from '../shell/click';

export type CatalogPart = {
  part_id?: string; id?: string; part_name?: string; name?: string; category?: string; tier?: number; /** "live", or "needs_checking" while the fit isn't sure. */ match_status?: string | null; oem_part_number?: string | null; manufacturer?: string | null;
  fit_scope?: string | null; sister_names?: string | null; source_make?: string | null; reference_oem?: string | null; also_known_as?: string[] | null;
  confirmed_installs?: number | null; position?: string | null; description?: string | null;
};
export const partId = (part: CatalogPart) => String(part.part_id || part.id || '');
export const partName = (part: CatalogPart) => String(part.part_name || part.name || '').trim();
const fitFor = (part: CatalogPart) => buildFitMessage({
  tier: Number(part.tier) || 4, fitScope: part.fit_scope || null, sisterNames: part.sister_names || null, sourceMake: part.source_make || null,
  manufacturer: part.manufacturer || null, referenceOem: part.reference_oem || null, confirmedInstalls: Number(part.confirmed_installs) || 0,
});

/** One part, and the shops that have it. Opened from the car's list, a search, or a shared link. */
export function PartScreen() {
  const id = useParams().partId || '';
  const car = useCar();
  const pin = usePin();
  const [info, setInfo] = useState(false);
  const query = carQuery(car);
  const list = useAsk<{ parts?: CatalogPart[] }>(query ? `/parts?${query}` : null);
  // A part can be listed twice, for the front and the rear. A sure fit speaks for it.
  const places = (list.data?.parts || []).filter((row) => partId(row) === id);
  const listed = places.find((row) => row.match_status === 'live') || places[0];
  const alone = useAsk<{ part?: CatalogPart }>(car !== undefined && !listed && (!query || list.data || list.error) ? `/parts/${encodeURIComponent(id)}` : null);
  const shops = useAsk<{ shops?: StockRow[]; swaps?: StockRow[] }>(car === undefined ? null : `/parts/${encodeURIComponent(id)}/shops${query ? `?${query}` : ''}`);
  const part = listed || alone.data?.part;
  const missing = !part && (alone.status === 404 || Boolean(alone.data));
  const name = part ? partName(part) : '';
  const have = nearestFirst(shops.data?.shops || [], pin);
  const swaps = nearestFirst(shops.data?.swaps || [], pin);
  // No shop has it and nothing goes in its place: what a store can learn from most.
  const nobody = Boolean(shops.data) && !have.length && !swaps.length;
  const variant = car?.variant || null;
  useEffect(() => {
    if (!nobody) return undefined;
    const timer = window.setTimeout(() => wantedPart(id, variant), 2500);
    return () => window.clearTimeout(timer);
  }, [nobody, id, variant]);
  // The server knows a part only once it's checked. An unchecked one, or an unsure fit, is never said to fit.
  const sure = listed?.match_status === 'live';
  const fits = sure && shops.data, unsure = Boolean(part) && (!sure || shops.status === 404);
  const fit = fits && listed ? fitFor(listed) : null;
  const also = (listed?.also_known_as || []).map((value) => String(value).trim()).filter(Boolean);
  const number = part?.oem_part_number?.trim();
  const details: [string, string][] = [['Fit', fit?.matchReason || ''], ['Position', [...new Set(places.map((row) => row.position?.trim()).filter(Boolean))].join(', ')], ['Also known as', also.join(', ')], ['About', part?.description?.trim() || '']].filter((row): row is [string, string] => Boolean(row[1]));
  const copy = async () => {
    try { await navigator.clipboard.writeText(number || ''); getPlugRuntime().toast('Part number copied'); } catch { getPlugRuntime().toast(number || ''); }
  };
  if (missing) {
    return (
      <StockPage screen="40-part-detail.html" title="Part" ready>
        <Say icon="search_off" title="This part isn't listed yet"><Second icon="search" onClick={() => go('/parts/find')}>Search other parts</Second></Say>
      </StockPage>
    );
  }
  return (
    <StockPage screen="40-part-detail.html" title={name || 'Part'} ready={Boolean((part || alone.error) && (shops.data || shops.error))}>
      <div className="space-y-6">
        {part ? (
          <section aria-label="Part" className={`${card} p-4`}>
            <div className="flex items-start gap-4">
              <span className="w-16 h-16 rounded-lg bg-surface-container-low border border-outline-variant/40 flex items-center justify-center text-primary shrink-0"><Icon name={partIcon(name)} className="text-[32px]" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-headline-sm text-headline-sm [overflow-wrap:anywhere]" data-live-row="part" data-live-name={name}>{name}</h2>
                {part.manufacturer?.trim() ? <p className="font-body-md text-body-md text-on-surface-variant">{part.manufacturer.trim()}</p> : null}
                {car?.variant ? <div className="mt-2 flex flex-wrap items-center gap-2">{fits ? <Chip tone="good">Fits your car</Chip> : unsure ? <Chip>Ask the shop if it fits</Chip> : null}<span className="font-body-sm text-body-sm text-on-surface-variant">{car.label}</span></div> : null}
              </div>
            </div>
            {number ? (
              <div className="mt-3 pl-3 rounded-lg bg-surface-container-low flex items-center justify-between gap-2">
                <span className="min-w-0 py-2"><span className="block font-body-sm text-body-sm text-on-surface-variant">Part number</span><span className="block font-bold select-all [overflow-wrap:anywhere]" data-slot="part-number">{number}</span></span>
                <button type="button" aria-label="Copy part number" className="w-12 h-12 flex items-center justify-center text-primary" onClick={() => void copy()}><Icon name="content_copy" className="text-[20px]" /></button>
              </div>
            ) : null}
            {car === null ? <div className="mt-3"><Second icon="directions_car" onClick={() => go('/garage/add')}>Add your car</Second></div> : null}
          </section>
        ) : alone.error ? <Failed ask={{ error: "Couldn't load this part", again: alone.again }} /> : <Waiting rows={1} label="Loading the part" />}

        <section aria-label="Shops that have it" className="space-y-3">
          <div>
            <div className="flex items-center"><h2 className="font-headline-md text-headline-md">Shops that have it</h2><button type="button" aria-label="About these shops" aria-expanded={info} className="w-12 h-12 flex items-center justify-center text-on-surface-variant" onClick={() => setInfo((on) => !on)}><Icon name="info" className="text-[20px]" /></button></div>
            {have.length ? <p className="font-body-md text-body-md text-on-surface-variant">Call before you drive</p> : null}
            {info ? <p className="mt-2 p-3 rounded-lg bg-surface-container-low font-body-sm text-body-sm text-on-surface-variant">The shops keep their own stock and prices. “Call first” means nothing changed there for two weeks.</p> : null}
          </div>
          {have.length ? <Rows rows={have} pin={pin} from="part" /> : shops.error && shops.status !== 404 ? <Failed ask={shops} /> : shops.data || shops.status === 404 ? (
            <Say icon="storefront" title="No shop has this right now"><Second icon="search" onClick={() => go('/parts/find')}>Search other parts</Second></Say>
          ) : <Waiting label="Loading shops" />}
        </section>

        {swaps.length ? (
          <section aria-label="These fit in its place" className="space-y-3">
            <div className="flex items-center gap-2"><Icon name="swap_horiz" className="text-[22px] text-on-surface-variant" /><h2 className="font-headline-md text-headline-md">These fit in its place</h2></div>
            <Rows rows={swaps} pin={pin} from="swap" />
          </section>
        ) : null}

        {details.length ? (
          <section aria-label="Details" className={`${card} px-4 divide-y divide-outline-variant/40`}>
            {details.map(([label, text]) => <div key={label} className="py-3"><h3 className="font-label-md text-label-md text-on-surface-variant">{label}</h3><p className="mt-0.5 font-body-md text-body-md [overflow-wrap:anywhere]">{text}</p></div>)}
          </section>
        ) : null}
        {have.length || swaps.length ? null : <Second icon="storefront" onClick={openParts}>Parts stores</Second>}
      </div>
    </StockPage>
  );
}
