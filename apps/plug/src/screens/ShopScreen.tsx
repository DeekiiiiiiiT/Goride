import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { googleDirections, publicGet } from '../api';
import { card, Failed, Icon, openParts, Row, RoundButton, Say, SearchBox, Second, StockPage, useStockPages, Waiting } from '../live/stockParts';
import { carQuery, changedLabel, openLine, telLink, useAsk, useCar, usePin, whatsappLink, whereLabel, type Shop, type StockRow } from '../live/stock';
import { countShop } from '../live/count';
import { photoUrl } from '../live/photo';
import { PhotoView, usePhotoView } from '../live/PhotoView';
import { getPlugRuntime } from '../shell/click';
import { PartsStoreScreen } from './generated/PartsStoreScreen';

type Page = { rows?: StockRow[]; next?: number | null };

/** A shop from Roam Plug Partners has its own page. Every other place keeps the one it had. */
export function PlaceGate() {
  const id = useParams().id || '';
  const place = useAsk<{ place?: { name?: string; details?: { partnerShop?: boolean } | null } }>(`/places/${encodeURIComponent(id)}`);
  // Any other place keeps its page when the phone goes offline: there's no stock on it to go stale.
  const [other, setOther] = useState('');
  const partner = place.data?.place?.details?.partnerShop;
  useEffect(() => { if (place.data) setOther(partner ? '' : id); }, [place.data, partner, id]);
  if (other === id && !place.data && place.status !== 404) return <PartsStoreScreen />;
  if (place.data) return partner ? <ShopScreen key={id} id={id} name={place.data.place?.name || ''} /> : <PartsStoreScreen />;
  if (place.status === 404) return <Gone />;
  return <StockPage screen="63-shop.html" title="Shop" ready={Boolean(place.error)}>{place.error ? <Failed ask={{ error: "Couldn't load this place", again: place.again }} /> : <Waiting label="Loading the shop" />}</StockPage>;
}
const Gone = () => <StockPage screen="63-shop.html" title="Shop" ready><Say icon="storefront" title="This shop isn't on Roam Plug"><Second icon="storefront" onClick={openParts}>See parts stores</Second></Say></StockPage>;

const action = '!min-h-[52px] rounded-xl font-label-lg text-label-lg gap-1.5 px-1 active:scale-95 transition-transform';

/** The shop front, once Roam checked it. The room for it is kept, so nothing jumps. */
function Front({ photo, name }: { photo: string; name: string }) {
  const [bad, setBad] = useState(false);
  return <div className="relative aspect-video bg-surface-container-low flex items-center justify-center text-on-surface-variant"><Icon name="storefront" className="text-[44px]" />{bad ? null : <img src={photo} alt={`The front of ${name}`} decoding="async" onError={() => setBad(true)} className="absolute inset-0 w-full h-full object-cover" />}</div>;
}

function ShopScreen({ id, name }: { id: string; name: string }) {
  const [params] = useSearchParams();
  const item = params.get('item');
  const asked = (params.get('q') || '').trim();
  const [text, setText] = useState(params.get('q') || '');
  const [q, setQ] = useState(text.trim());
  const car = useCar();
  const pin = usePin();
  useEffect(() => { const timer = window.setTimeout(() => setQ(text.trim()), 500); return () => window.clearTimeout(timer); }, [text]);
  const answer = useAsk<{ shop?: Shop }>(`/shops/${encodeURIComponent(id)}`);
  const query = carQuery(car);
  const path = car === undefined ? null : `/shops/${encodeURIComponent(id)}/parts?q=${encodeURIComponent(q)}${query ? `&${query}` : ''}`;
  const parts = useAsk<Page>(path);
  const { rows, next, more, busy } = useStockPages(path, parts.data, publicGet<{ rows: StockRow[]; next: number | null }>);
  const shop = answer.data?.shop;
  const photos = usePhotoView();
  const here = Boolean(shop);
  useEffect(() => { if (here) countShop(id, 'look'); }, [here, id]);
  if (answer.status === 404 || (answer.data && !shop)) return <Gone />;
  // Opened from a part's row that has since been sold.
  const sold = Boolean(item && q && q === asked && parts.data && next == null && !rows.some((row) => row.id === item));
  const fits = rows.filter((row) => row.fits);
  const rest = rows.filter((row) => !row.fits);
  const open = shop ? openLine(shop.hours) : null;
  const call = telLink(shop?.phone || null);
  const chat = whatsappLink(shop?.whatsapp || null);
  const share = async () => {
    const site = Capacitor.isNativePlatform() ? 'https://roamplug.app' : window.location.origin;
    const url = `${site}/#/places/${encodeURIComponent(id)}`;
    try {
      if (navigator.share) await navigator.share({ title: shop?.name || name, url });
      else { await navigator.clipboard.writeText(url); getPlugRuntime().toast('Link copied'); }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') getPlugRuntime().toast("Couldn't share the link");
    }
  };
  return (
    <StockPage screen="63-shop.html" title={shop?.name || name || 'Shop'} ready={Boolean((shop || answer.error) && (parts.data || parts.error))} right={<RoundButton icon="share" label="Share" onClick={() => void share()} />}>
      <div className="space-y-6">
        {shop ? (
          <>
            <section aria-label="Shop" className={`${card} overflow-hidden`}>
              {shop.photo ? <Front photo={photoUrl(shop.photo.big)} name={shop.name} /> : null}
              <div className="p-4">
              <div className="flex items-start gap-3.5">
                {shop.photo ? null : <span className="w-12 h-12 rounded-xl bg-primary-fixed text-primary flex items-center justify-center shrink-0"><Icon name="storefront" fill className="text-[26px]" /></span>}
                <div className="min-w-0 flex-1">
                  <h2 className="font-headline-sm text-headline-sm [overflow-wrap:anywhere]" data-live-row="place" data-live-name={shop.name}>{shop.name}</h2>
                  {shop.business && shop.business !== shop.name ? <p className="font-body-md text-body-md text-on-surface-variant [overflow-wrap:anywhere]">{shop.business}</p> : null}
                  <span className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#dcfce7] text-[#166534] font-label-md text-label-md"><Icon name="check_circle" fill className="text-[15px]" />Checked by Roam</span>
                </div>
              </div>
              <div className="mt-4 pt-3.5 border-t border-surface-container space-y-2.5 font-body-md text-body-md">
                <p className="flex gap-2.5"><Icon name="location_on" className="text-[18px] mt-px text-on-surface-variant" /><span className="min-w-0 [overflow-wrap:anywhere]">{[shop.address, shop.parish, pin ? whereLabel(shop, pin) : ''].filter(Boolean).join(' · ')}</span></p>
                {open ? <p className="flex gap-2.5"><Icon name="schedule" className="text-[18px] mt-px text-on-surface-variant" /><span><b className={open.open ? 'text-[#166534]' : 'text-error'}>{open.open ? 'Open now' : 'Closed'}</b> · {open.more}</span></p> : null}
                <p className="flex gap-2.5"><Icon name="refresh" className="text-[18px] mt-px text-on-surface-variant" /><span>{changedLabel(shop.days) === 'Call first' ? 'Call first, the stock may have changed' : `Stock ${changedLabel(shop.days).toLowerCase()}`}</span></p>
              </div>
              </div>
            </section>
            <section aria-label="Reach the shop" className={`grid gap-3 ${call && chat ? 'grid-cols-3' : call || chat ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {call ? <a href={call} onClick={() => countShop(id, 'call')} className={`${action} bg-primary-container text-on-primary shadow-sm`}><Icon name="call" fill className="text-[20px]" />Call</a> : null}
              {chat ? <a href={chat} onClick={() => countShop(id, 'whatsapp')} target="_blank" rel="noopener noreferrer" className={`${action} ${call ? 'bg-surface-container-lowest border border-outline-variant' : 'bg-primary-container text-on-primary'}`}><Icon name="chat" className="text-[20px]" />WhatsApp</a> : null}
              <a href={googleDirections(shop.lat, shop.lng)} onClick={() => countShop(id, 'directions')} target="_blank" rel="noopener noreferrer" className={`${action} ${call || chat ? 'bg-surface-container-lowest border border-outline-variant' : 'bg-primary-container text-on-primary'}`}><Icon name="directions" className="text-[20px]" />Directions</a>
            </section>
          </>
        ) : answer.error ? <Failed ask={answer} /> : <Waiting rows={2} label="Loading the shop" />}

        {answer.error ? null : (
          <section aria-label="In stock here" className="space-y-4">
            <h2 className="font-headline-md text-headline-md">In stock here</h2>
            <div className="flex"><SearchBox label="Search this shop's parts" value={text} onChange={setText} /></div>
            {sold ? <div role="status"><Say icon="remove_shopping_cart" title="Just sold out"><Second onClick={() => { setText(''); setQ(''); }}>See what's in stock</Second></Say></div> : null}
            {fits.length ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2"><Icon name="directions_car" className="text-[18px] text-primary" /><h3 className="font-label-lg text-label-lg shrink-0">Fits your car</h3><span className="ml-auto min-w-0 truncate font-body-sm text-body-sm text-on-surface-variant">{car?.label}</span></div>
                {fits.map((row) => <Row key={row.id} row={row} pin={pin} from="shop" onPhotos={photos.open} />)}
              </div>
            ) : null}
            {rest.length ? (
              <div className="space-y-3">
                {fits.length ? <h3 className="font-label-lg text-label-lg">Everything else</h3> : null}
                {rest.map((row) => <Row key={row.id} row={row} pin={pin} from="shop" onPhotos={photos.open} />)}
              </div>
            ) : null}
            {next != null ? <Second onClick={() => void more()}>{busy ? 'Loading…' : 'Show more'}</Second> : null}
            {parts.error && parts.status !== 404 ? <Failed ask={parts} /> : null}
            {parts.data && !rows.length && !sold ? <Say icon="inventory_2" title={q ? 'Not in stock here' : 'Nothing listed right now'} /> : null}
            {!parts.data && !parts.error ? <Waiting label="Loading parts" /> : null}
          </section>
        )}
      </div>
      {photos.row ? <PhotoView key={photos.row.id} row={photos.row} onClose={photos.close} /> : null}
    </StockPage>
  );
}
