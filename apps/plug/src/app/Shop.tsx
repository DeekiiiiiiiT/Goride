import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { publicGet } from '../api';
import { useAuth } from '../auth';
import { countShop } from '../live/count';
import { fromWords } from '../live/holds';
import { photoUrl } from '../live/photo';
import { PhotoView, usePhotoView } from '../live/PhotoView';
import { carQuery, changedLabel, conditionLabel, makerLine, typeLabel, useAsk, type Shop, type StockRow } from '../live/stock';
import { useStockPages, type StockPage } from '../live/stockPages';
import { useCar } from '../live/useCar';
import { farLabel, metresTo, money, openLine, telLink, whatsappLink, type Pack } from './country';
import { AskSheet, askDraft, keepDraft, newDraft } from './Holds';
import { chosenHere, GarageServices } from './GarageServices';
import { lookOf } from './kinds';
import { amount, problemOf, setPick, usePick, type Garage } from './jobs';
import { SizeSheet, useSize } from './Mechanics';
import { MiniMap } from './map';
import { PartPic } from './PartRow';
import { directions, Front, Gone, PlusCode, Wrong } from './Place';
import { share } from './share';
import { Btn, Icon, LinkBtn, Round, Say, Screen, SearchField, Tile, toast, useSheet, Waiting } from './parts';
import { useSaved } from './saved';
import type { Spot } from './spots';
import { useRoad } from './store';

function Part({ row, pack, onPhotos, onAsk }: { row: StockRow; pack: Pack | null; onPhotos: (row: StockRow) => void; /** The shop can be asked to hold it now. */ onAsk?: (row: StockRow) => void }) {
  const navigate = useNavigate();
  const words = <><span className="rp-name">{row.name}</span><span className="rp-sub">{makerLine(row)}</span><span className="rp-sub"><span className="rp-chip">{conditionLabel(row)}</span>{typeLabel(row) ? <span className="rp-chip">{typeLabel(row)}</span> : null}</span></>;
  return (
    <article data-live-row="stock" data-live-name={row.name} className="rp-card rp-part">
      {row.photo ? <button type="button" aria-label={`Photos of ${row.name}`} className="rp-pic" onClick={() => onPhotos(row)}><PartPic photo={row.photo} name={row.name} /></button> : <span className="rp-pic" aria-hidden="true"><PartPic name={row.name} /></span>}
      {/* A part Roam knows opens its own page. */}
      {row.partId ? <button type="button" className="mid" onClick={() => navigate(`/parts/${row.partId}`)}>{words}</button> : <div className="mid">{words}</div>}
      <div className="side">{row.price == null ? <span className="price ask">Ask for the price</span> : <span className="price">{money(row.price, pack)}</span>}
      {onAsk ? <Btn kind="second small" label={`Ask to hold ${row.name}`} onClick={() => onAsk(row)}>Ask to hold</Btn> : null}</div>
    </article>
  );
}

type Tab = 'services' | 'stock' | 'about';
const TAB: Record<Tab, string> = { services: 'Services', stock: 'In stock', about: 'About' };
/** A shop from Roam Plug Partners. Its stock is never shown from an old copy. Plan: docs/plans/roam-plug-revamp.md §7a. */
export function ShopPage({ spot, pack }: { spot: Spot; pack: Pack | null }) {
  const id = spot.id; const [params, setParams] = useSearchParams(); const { fix } = useRoad(); const navigate = useNavigate();
  // A mechanic, a parts store, or both. A link to one of its parts opens on the parts.
  const garage = Boolean(spot.garage), sells = spot.shop; const tabs: Tab[] = [...(garage ? ['services' as const] : []), ...(sells ? ['stock' as const] : []), 'about'];
  const said = params.get('tab') as Tab | null; const tab: Tab = said && tabs.includes(said) ? said : sells && (params.has('item') || params.has('q')) ? 'stock' : tabs[0]; const size = useSize(); const pick = usePick();
  const item = params.get('item'); const [asked] = useState((params.get('q') || '').trim());
  const [text, setText] = useState(params.get('q') || ''); const [q, setQ] = useState(text.trim()); const [finding, setFinding] = useState(Boolean(asked));
  useEffect(() => { const t = window.setTimeout(() => setQ(text.trim()), 500); return () => window.clearTimeout(t); }, [text]);
  const car = useCar(); const saved = useSaved('place', spot); const sheet = useSheet<'wrong' | 'hold' | 'size'>(); const { signedIn, flagOn } = useAuth(); const photos = usePhotoView();
  const stocked = useAsk<{ shop?: Shop }>(sells ? `/shops/${encodeURIComponent(id)}` : null); const works = useAsk<{ garage?: Garage }>(garage ? `/shops/${encodeURIComponent(id)}/services` : null); const does = works.data?.garage;
  // A mechanic that sells no parts has no stock page: what it does says who it is.
  const answer = sells ? stocked : { ...works, data: works.data ? { shop: does ? { ...does, hours: spot.hours, days: null } as Shop : undefined } : null }; const query = carQuery(car);
  // Only the parts for their own vehicle, and the one they tapped to get here.
  const path = car === undefined || !sells ? null : `/shops/${encodeURIComponent(id)}/parts?mine=1&q=${encodeURIComponent(q)}${item && q && q === asked ? `&item=${encodeURIComponent(item)}` : ''}${query ? `&${query}` : ''}`;
  const parts = useAsk<{ rows?: StockRow[]; next?: number | null }>(path);
  const { rows, next, more, busy } = useStockPages(path, parts.data, publicGet<StockPage>);
  const shop = answer.data?.shop; const here = Boolean(shop);
  useEffect(() => { if (here) countShop(id, 'look'); }, [here, id]);
  // The sheet stays while the page behind it is loaded again.
  const known = useRef(shop); if (shop) known.current = shop;
  const stale = useRef(false);
  useEffect(() => { if (sheet.open !== 'hold' && stale.current) { stale.current = false; answer.again(); parts.again(); } }, [sheet.open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back from signing in outside the app: the sheet they filled in opens again.
  useEffect(() => { if (signedIn && flagOn('plug.parts') && !sheet.open && askDraft(id)?.back) sheet.show('hold'); }, [signedIn, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (answer.status === 404 || (answer.data && !shop)) return <Gone shop />;
  /* Parts can be switched off in Settings: then nobody can ask. */ const asks = flagOn('plug.parts') ? shop?.asks : null; const askFor = asks?.now ? (row: StockRow) => { keepDraft(newDraft(id, row)); sheet.show('hold'); } : undefined;
  // Opened from a part's row that has since been sold.
  const sold = Boolean(item && q && q === asked && parts.data && next == null && !rows.some((row) => row.id === item));
  const fits = rows.filter((row) => row.fits), picked = rows.filter((row) => !row.fits && row.id === item), rest = rows.filter((row) => !row.fits && row.id !== item); const looks = Boolean(car?.variant);
  const open = shop ? openLine(shop.hours, pack?.timeZone) : null; const call = telLink(shop?.phone, pack); const chat = whatsappLink(shop?.whatsapp, pack); const fresh = shop ? changedLabel(shop.days) : '';
  const turn = (next: Tab) => { const p = new URLSearchParams(params); if (next === tabs[0] && !p.has('q') && !p.has('item')) p.delete('tab'); else p.set('tab', next); setParams(p, { replace: true }); };
  const name = shop?.name || spot.name; const mine = does && chosenHere(does, pick.services, size.size, problemOf(pick.problem)); const book = Boolean(flagOn('plug.mechanics') && does?.taking && (does.services.length || does.problems)); const some = Boolean(mine?.jobs.length || mine?.problem);
  const booked = () => { if (!mine || !some) { toast('Tick what you need'); return; } setPick({ services: mine.jobs.map((o) => o.service) }); navigate(`/mechanics/order?shop=${encodeURIComponent(id)}`); };
  const clear = () => { setText(''); setQ(''); setFinding(false); };
  return (
    <>
      <Screen name="shop" title={name} back="/home" ready={Boolean((shop || answer.error) && (tab === 'services' ? does || works.error : tab === 'about' || parts.data || parts.error))}
        right={<>{tab === 'stock' ? !looks ? null : <Round icon="search" label="Search this shop" pressed={finding} onClick={() => { if (finding) clear(); else setFinding(true); }} /> : <Round icon="bookmark" fill={saved.on} pressed={saved.on} label={saved.on ? 'Remove from Saved' : 'Save'} onClick={() => { void saved.flip(); }} />}<Round icon="share" label="Share" onClick={() => { void share(name, id, spot.plus_code); }} /></>}
        under={<div className="rp-tabline" role="tablist">{tabs.map((key) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => turn(key)}>{key === 'stock' && garage ? 'Parts' : TAB[key]}</button>)}</div>}
        foot={shop ? <div role="region" aria-label="Reach the shop" style={{ display: 'flex', gap: 12, flex: 1 }}>
          {call ? <a href={call} aria-label="Call" onClick={() => countShop(id, 'call')} className={`rp-btn ${book ? 'second square' : ''}`} style={book ? undefined : { flex: 1 }}><Icon name="call" />{book ? null : 'Call'}</a> : null}
          {chat && !book ? <a href={chat} aria-label="WhatsApp" onClick={() => countShop(id, 'whatsapp')} target="_blank" rel="noopener noreferrer" className={`rp-btn ${call ? 'second square' : ''}`} style={call ? undefined : { flex: 1 }}><Icon name="chat" />{call ? null : 'WhatsApp'}</a> : null}
          <a href={directions(shop, fix)} aria-label="Directions" onClick={() => countShop(id, 'directions')} target="_blank" rel="noopener noreferrer" className={`rp-btn ${call || chat || book ? 'second square' : ''}`} style={call || chat || book ? undefined : { flex: 1 }}><Icon name="directions" />{call || chat || book ? null : 'Directions'}</a>
          {book ? <button type="button" className="rp-btn" style={{ flex: 1 }} onClick={booked}>{!some || !mine!.total ? 'Book' : `Book ${mine!.look && mine!.jobs.some((o) => o.mode === 'look') ? 'from ' : ''}${amount(mine!.total, pack)}`}</button> : null}
        </div> : null}>
        {answer.error ? <Say alert icon="cloud_off" title={answer.error}><Btn kind="second" icon="refresh" onClick={answer.again}>Try again</Btn></Say> : !shop ? <Waiting rows={3} label="Loading the shop" tall={92} /> : (
          <>
            {tab === 'stock' ? <p className="rp-line" style={{ padding: '0 0 12px', alignItems: 'center' }}><Icon name="call" /><span>Call before you drive</span></p> : null}
            {tab === 'stock' && asks && !asks.now && asks.from && rows.length ? <p className="rp-line" style={{ padding: '0 0 12px', alignItems: 'center' }}><Icon name="schedule" /><span>Ask to hold from {fromWords(asks.from, pack?.timeZone || 'UTC', Date.now())}</span></p> : null}
            {tab === 'services' ? does ? <GarageServices garage={does} pack={pack} size={size.size} far={fix ? farLabel(metresTo(fix, does), pack?.distanceUnit) : ''} onSize={() => sheet.show('size')} /> : works.error ? <Say alert icon="cloud_off" title={works.status === 404 ? 'No services listed now' : works.error}>{works.status === 404 ? null : <Btn kind="second" icon="refresh" onClick={works.again}>Try again</Btn>}</Say> : <Waiting rows={4} label="Loading services" tall={72} />
            : tab === 'about' ? (
              <section aria-label="Shop">
                {shop.photo ? <Front src={photoUrl(shop.photo.big)} alt={`The front of ${name}`} /> : null}
                <div className="rp-card rp-list" style={{ paddingBottom: 4 }}>
                  <div style={{ paddingBottom: 12 }}>{shop.business && shop.business !== name ? <p className="rp-name" style={{ marginBottom: 8 }}>{shop.business}</p> : null}<span className="rp-chip good"><Icon name="check_circle" />Checked by Roam</span></div>
                  <div className="rp-line"><Icon name="location_on" /><span>{[shop.address, shop.parish].filter(Boolean).join(', ')}</span></div>
                  <PlusCode code={spot.plus_code} />
                  {open ? <div className="rp-line"><Icon name="schedule" /><span><b style={{ color: `var(--app-${open.open ? 'success' : 'danger'})` }}>{open.open ? 'Open now' : 'Closed'}</b>, {open.more}</span></div> : null}
                  {fix ? <div className="rp-line"><Icon name="directions" /><span>{farLabel(metresTo(fix, shop), pack?.distanceUnit)}</span></div> : null}
                  {sells ? <div className="rp-line"><Icon name="refresh" /><span>{fresh === 'Call first' ? 'Call first, the stock may have changed' : `Stock ${fresh.toLowerCase()}`}</span></div> : null}
                </div>
                {chat && book ? <div style={{ marginTop: 12 }}><LinkBtn kind="second wide" icon="chat" href={chat} onClick={() => countShop(id, 'whatsapp')}>WhatsApp</LinkBtn></div> : null}
                <MiniMap at={shop} type={spot.type} name={name} />
                <Btn kind="second wide" icon="flag" onClick={() => sheet.show('wrong')}>Something's wrong</Btn>
              </section>
            ) : (
              <section aria-label="In stock here" className="rp-stack">
                {finding && looks ? <div style={{ display: 'flex' }}><SearchField label="Search this shop's parts" value={text} onChange={setText} onClose={clear} /></div> : null}
                {sold ? <div role="status"><Say icon="remove_shopping_cart" title="Just sold out"><Btn kind="second" onClick={clear}>See what's in stock</Btn></Say></div> : null}
                {picked.map((row) => <Part key={row.id} row={row} pack={pack} onPhotos={photos.open} onAsk={askFor} />)}
                {fits.length ? <h2 className="rp-line" style={{ alignItems: 'center', padding: '4px 0' }}><Tile look={{ icon: 'automobile', tint: 'blue' }} size="s28" /><b>Fits your car</b><span style={{ marginLeft: 'auto', color: 'var(--app-muted)', font: '400 15px/1.3 var(--app-font-body)', letterSpacing: 0 }}>{car?.label}</span></h2> : null}
                {fits.map((row) => <Part key={row.id} row={row} pack={pack} onPhotos={photos.open} onAsk={askFor} />)}
                {rest.length ? <h2 style={{ fontSize: 17, margin: fits.length || picked.length ? '20px 0 0' : '4px 0 0' }}>Ask the shop if it fits</h2> : null}
                {rest.map((row) => <Part key={row.id} row={row} pack={pack} onPhotos={photos.open} onAsk={askFor} />)}
                {next != null ? <Btn kind="second wide" busy={busy} onClick={() => { void more(); }}>{busy ? 'Loading…' : 'Show more'}</Btn> : null}
                {parts.error && parts.status !== 404 ? <Say alert icon="cloud_off" title={parts.error}><Btn kind="second" icon="refresh" onClick={parts.again}>Try again</Btn></Say> : null}
                {!parts.data ? null : car === null ? <Say look={{ icon: 'automobile', tint: 'blue' }} title="Add your vehicle to see its parts"><Btn icon="add" onClick={() => navigate('/garage/add')}>Add your vehicle</Btn></Say>
                  : car?.again ? <Say alert icon="cloud_off" title="Couldn't load your vehicle"><Btn kind="second" icon="refresh" onClick={car.again}>Try again</Btn></Say>
                    : !rows.length && !sold ? <Say icon="inventory_2" title={!looks ? 'No parts listed for this car yet' : q ? 'Nothing like that for your car' : 'Nothing for your car here right now'} /> : null}
                {!parts.data && !parts.error ? <Waiting rows={3} label="Loading parts" tall={92} /> : null}
              </section>
            )}
          </>
        )}
      </Screen>
      {sheet.open === 'wrong' ? <Wrong spot={spot} pack={pack} onClose={sheet.close} /> : null}
      {sheet.open === 'size' ? <SizeSheet onClose={sheet.close} /> : null}
      {sheet.open === 'hold' && known.current ? <AskSheet shop={known.current} asks={known.current.asks || { now: false, tomorrow: false, from: null }} pack={pack} onClose={sheet.close} onStale={() => { stale.current = true; }} /> : null}
      {photos.row ? <PhotoView key={photos.row.id} row={photos.row} onClose={photos.close} /> : null}
    </>
  );
}
