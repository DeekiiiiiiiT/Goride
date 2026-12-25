import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PART_MATCH_TIERS } from '@roam/types/partsResolution';
import { card, Failed, go, Icon, openParts, Primary, RoundButton, Say, Second, StockPage, Waiting } from '../live/stockParts';
import { carQuery, money, partIcon, useAsk, useCar } from '../live/stock';
import { partId, partName, type CatalogPart } from './PartScreen';

type Stock = { partId: string; shops: number; price: number | null };

/** The parts for the open car, and which of them a shop has. */
export function PartsListScreen() {
  const cat = useSearchParams()[0].get('cat') || '';
  const car = useCar();
  const query = carQuery(car);
  const list = useAsk<{ parts?: CatalogPart[] }>(query ? `/parts?${query}` : null);
  const stock = useAsk<{ parts?: Stock[] }>(query ? `/car-stock?${query}` : null);
  const [only, setOnly] = useState(sessionStorage.getItem('plug-in-stock') === '1');
  const at = new Map((stock.data?.parts || []).filter((row) => row.partId).map((row) => [row.partId, row]));
  const seen = new Set<string>();
  const all = (list.data?.parts || []).filter((part) => {
    // Listed for the front and the rear, it's still one part.
    if (seen.has(partId(part))) return false;
    seen.add(partId(part));
    const kind = String(part.category || '').trim().toLowerCase();
    return partName(part) && (!cat || !kind || kind === cat.toLowerCase());
  });
  // Only when we know what's in stock: a failed look never empties the list.
  const rows = only && stock.data ? all.filter((part) => at.has(partId(part))) : all;
  const turn = () => { setOnly(!only); if (only) sessionStorage.removeItem('plug-in-stock'); else sessionStorage.setItem('plug-in-stock', '1'); };
  const line = (part: CatalogPart) => {
    const hit = at.get(partId(part));
    if (hit) return <span className="flex items-center gap-1.5 font-label-md text-label-md"><span className="w-2 h-2 rounded-full shrink-0 bg-success" />{`In ${hit.shops} shop${hit.shops === 1 ? '' : 's'} · ${hit.shops > 1 && hit.price != null ? 'from ' : ''}${money(hit.price)}`}</span>;
    return stock.data ? <span className="block font-body-sm text-body-sm text-on-surface-variant">No shop has it right now</span> : <span className="block h-4" />;
  };
  const ready = car === null || (car !== undefined && !query) || Boolean((list.data || list.error) && (stock.data || stock.error));
  const groups = PART_MATCH_TIERS.map((tier) => ({ ...tier, parts: rows.filter((part) => Math.min(5, Math.max(1, Number(part.tier) || 4)) === tier.tier) })).filter((group) => group.parts.length);
  return (
    <StockPage screen="39-parts-results.html" title={cat || 'Parts'} sub={car?.label} ready={ready} right={<RoundButton icon="search" label="Find a part" onClick={() => go('/parts/find')} />}>
      <div className="space-y-4 pb-20">
        {all.length ? (
          <div className={`${card} pl-4 pr-2 min-h-14 flex items-center gap-3`}>
            <Icon name="storefront" className="text-[22px] text-on-surface-variant" />
            <span id="in-stock" className="flex-1 font-label-lg text-label-lg">In stock only</span>
            <button type="button" role="switch" aria-checked={only} aria-labelledby="in-stock" disabled={!stock.data} className="w-14 h-12 flex items-center justify-center disabled:opacity-50" onClick={turn}>
              <span className={`w-12 h-7 rounded-full p-0.5 transition-colors ${only ? 'bg-primary-container' : 'bg-outline'}`}><span className={`block w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${only ? 'translate-x-5' : ''}`} /></span>
            </button>
          </div>
        ) : null}
        {stock.error && all.length ? <Failed ask={stock} /> : null}
        {groups.map((group) => (
          <section key={group.tier} aria-label={group.label} className="space-y-3">
            <h2 className="font-label-lg text-label-lg text-on-surface-variant">{group.label}</h2>
            {group.parts.map((part) => (
              <button key={partId(part)} type="button" data-live-row="part" data-live-name={partName(part)} className={`${card} w-full !min-h-[88px] px-3.5 py-3 flex items-center gap-3.5 text-left active:scale-[0.99] transition-transform`} onClick={() => go(`/parts/${partId(part)}`)}>
                <span className="w-12 h-12 rounded-lg bg-surface-container-low border border-outline-variant/40 flex items-center justify-center text-primary shrink-0"><Icon name={partIcon(partName(part))} className="text-[24px]" /></span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block font-label-lg text-label-lg line-clamp-2">{partName(part)}</span>
                  <span className="block font-body-sm text-body-sm text-on-surface-variant truncate">{[part.manufacturer?.trim(), part.oem_part_number?.trim()].filter(Boolean).join(' · ')}</span>
                  {line(part)}
                </span>
              </button>
            ))}
          </section>
        ))}
        {!ready && !all.length ? <Waiting rows={5} label="Loading parts" /> : null}
        {list.error ? <Failed ask={{ error: "Couldn't load parts", again: list.again }} /> : null}
        {ready && !list.error && !rows.length ? (
          <Say icon="search" title={!car ? 'Add your car to see its parts' : all.length ? 'No shop has any of these right now' : 'No parts listed for this car yet'}>
            {!car ? <Primary icon="directions_car" onClick={() => go('/garage/add')}>Add your car</Primary> : null}
            <Second icon="search" onClick={() => go('/parts/find')}>Find a part</Second>
          </Say>
        ) : null}
      </div>
      <div className="fixed bottom-0 inset-x-0 z-30 px-4 pt-3 pb-safe bg-surface"><div className="pb-4"><Primary icon="storefront" onClick={openParts}>Parts stores</Primary></div></div>
    </StockPage>
  );
}
