import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { publicGet } from '../api';
import { countShop } from '../live/count';
import { photoUrl } from '../live/photo';
import { PhotoView, usePhotoView } from '../live/PhotoView';
import { carQuery, changedLabel, conditionLabel, makerLine, typeLabel, useAsk, useCar, type Shop, type StockRow } from '../live/stock';
import { useStockPages } from '../live/stockParts';
import { farLabel, metresTo, money, openLine, telLink, whatsappLink, type Pack } from './country';
import { lookOf } from './kinds';
import { MiniMap } from './map';
import { directions, Gone, Wrong } from './Place';
import { share } from './share';
import { Btn, Icon, Picture, Round, Say, Screen, SearchField, Tile, useSheet, Waiting } from './parts';
import { useSaved } from './saved';
import type { Spot } from './spots';
import { useRoad } from './store';

/** What a part looks like when the shop has no photo of it. */
function partLook(name: string): string {
  const n = name.toLowerCase();
  if (/tyre|tire|wheel|rim/.test(n)) return 'wheel';
  if (/oil|fluid|coolant|grease|water/.test(n)) return 'droplet';
  if (/batter|bulb|light|lamp|spark|plug|coil|alternator|starter|fuse/.test(n)) return 'electric-plug';
  return 'nut-and-bolt';
}
function Pic({ photo, name }: { photo?: string | null; name: string }) {
  const [bad, setBad] = useState('');
  return <><Picture icon={partLook(name)} />{photo && bad !== photo ? <img key={photo} className="shot" src={photoUrl(photo)} alt="" loading="lazy" decoding="async" onError={() => setBad(photo)} /> : null}</>;
}
function Part({ row, pack, onPhotos }: { row: StockRow; pack: Pack | null; onPhotos: (row: StockRow) => void }) {
  const navigate = useNavigate();
  const words = <><span className="rp-name">{row.name}</span><span className="rp-sub">{makerLine(row)}</span><span className="rp-sub"><span className="rp-chip">{conditionLabel(row)}</span>{typeLabel(row) ? <span className="rp-chip">{typeLabel(row)}</span> : null}</span></>;
  return (
    <article data-live-row="stock" data-live-name={row.name} className="rp-card rp-part">
      {row.photo ? <button type="button" aria-label={`Photos of ${row.name}`} className="rp-pic" onClick={() => onPhotos(row)}><Pic photo={row.photo} name={row.name} /></button> : <span className="rp-pic" aria-hidden="true"><Pic name={row.name} /></span>}
      {/* A part Roam knows opens its own page. */}
      {row.partId ? <button type="button" className="mid" onClick={() => navigate(`/parts/${row.partId}`)}>{words}</button> : <div className="mid">{words}</div>}
      {row.price == null ? <span className="price ask">Ask for the price</span> : <span className="price">{money(row.price, pack)}</span>}
    </article>
  );
}

type Tab = 'stock' | 'about';
/** A shop from Roam Plug Partners. Its stock is never shown from an old copy. Plan: docs/plans/roam-plug-revamp.md §7a. */
export function ShopPage({ spot, pack }: { spot: Spot; pack: Pack | null }) {
  const id = spot.id; const [params, setParams] = useSearchParams(); const { fix, driving } = useRoad(); const tab: Tab = params.get('tab') === 'about' ? 'about' : 'stock';
  const item = params.get('item'); const [asked] = useState((params.get('q') || '').trim());
  const [text, setText] = useState(params.get('q') || ''); const [q, setQ] = useState(text.trim()); const [finding, setFinding] = useState(Boolean(asked));
  useEffect(() => { const t = window.setTimeout(() => setQ(text.trim()), 500); return () => window.clearTimeout(t); }, [text]);
  const car = useCar(); const saved = useSaved('place', spot); const sheet = useSheet<'wrong'>(); const photos = usePhotoView();
  const answer = useAsk<{ shop?: Shop }>(`/shops/${encodeURIComponent(id)}`); const query = carQuery(car);
  const path = car === undefined ? null : `/shops/${encodeURIComponent(id)}/parts?q=${encodeURIComponent(q)}${query ? `&${query}` : ''}`;
  const parts = useAsk<{ rows?: StockRow[]; next?: number | null }>(path);
  const { rows, next, more, busy } = useStockPages(path, parts.data, publicGet<{ rows: StockRow[]; next: number | null }>);
  const shop = answer.data?.shop; const here = Boolean(shop);
  useEffect(() => { if (here) countShop(id, 'look'); }, [here, id]);
  if (answer.status === 404 || (answer.data && !shop)) return <Gone shop />;
  // Opened from a part's row that has since been sold.
  const sold = Boolean(item && q && q === asked && parts.data && next == null && !rows.some((row) => row.id === item));
  const fits = rows.filter((row) => row.fits), rest = rows.filter((row) => !row.fits);
  const open = shop ? openLine(shop.hours, pack?.timeZone) : null; const call = telLink(shop?.phone, pack); const chat = whatsappLink(shop?.whatsapp, pack); const fresh = shop ? changedLabel(shop.days) : '';
  const turn = (next: Tab) => { const p = new URLSearchParams(params); if (next === 'about') p.set('tab', 'about'); else p.delete('tab'); setParams(p, { replace: true }); };
  const name = shop?.name || spot.name;
  const clear = () => { setText(''); setQ(''); setFinding(false); };
  return (
    <>
      <Screen name="shop" title={name} back="/nearby" ready={Boolean((shop || answer.error) && (parts.data || parts.error))}
        right={<>{tab === 'stock' ? <Round icon="search" label="Search this shop" pressed={finding} onClick={() => { if (finding) clear(); else setFinding(true); }} /> : <Round icon="bookmark" fill={saved.on} pressed={saved.on} label={saved.on ? 'Remove from Saved' : 'Save'} onClick={() => { void saved.flip(); }} />}<Round icon="share" label="Share" onClick={() => { void share(name, id); }} /></>}
        under={<div className="rp-tabline" role="tablist">{([['stock', 'In stock'], ['about', 'About']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => turn(key)}>{label}</button>)}</div>}
        foot={shop ? <div role="region" aria-label="Reach the shop" style={{ display: 'flex', gap: 12, flex: 1 }}>
          {call ? <a href={call} aria-label="Call" onClick={() => countShop(id, 'call')} className="rp-btn" style={{ flex: 1 }}><Icon name="call" />Call</a> : null}
          {chat ? <a href={chat} aria-label="WhatsApp" onClick={() => countShop(id, 'whatsapp')} target="_blank" rel="noopener noreferrer" className={`rp-btn ${call ? 'second square' : ''}`} style={call ? undefined : { flex: 1 }}><Icon name="chat" />{call ? null : 'WhatsApp'}</a> : null}
          <a href={directions(shop, !driving)} aria-label="Directions" onClick={() => countShop(id, 'directions')} target="_blank" rel="noopener noreferrer" className={`rp-btn ${call || chat ? 'second square' : ''}`} style={call || chat ? undefined : { flex: 1 }}><Icon name="directions" />{call || chat ? null : 'Directions'}</a>
        </div> : null}>
        {answer.error ? <Say alert icon="cloud_off" title={answer.error}><Btn kind="second" icon="refresh" onClick={answer.again}>Try again</Btn></Say> : !shop ? <Waiting rows={3} label="Loading the shop" tall={92} /> : (
          <>
            <p className="rp-line" style={{ padding: '0 0 12px', alignItems: 'center' }}><Icon name="call" /><span>Call before you drive</span></p>
            {tab === 'about' ? (
              <section aria-label="Shop">
                <div className={`rp-hero ${shop.photo ? 'photo' : ''}`}><Tile look={lookOf(spot.type)} />{shop.photo ? <img src={photoUrl(shop.photo.big)} alt={`The front of ${name}`} decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}</div>
                <div className="rp-card rp-list" style={{ paddingBottom: 4 }}>
                  <div style={{ paddingBottom: 12 }}>{shop.business && shop.business !== name ? <p className="rp-name" style={{ marginBottom: 8 }}>{shop.business}</p> : null}<span className="rp-chip good"><Icon name="check_circle" />Checked by Roam</span></div>
                  <div className="rp-line"><Icon name="location_on" /><span>{[shop.address, shop.parish].filter(Boolean).join(', ')}</span></div>
                  {open ? <div className="rp-line"><Icon name="schedule" /><span><b style={{ color: `var(--app-${open.open ? 'success' : 'danger'})` }}>{open.open ? 'Open now' : 'Closed'}</b>, {open.more}</span></div> : null}
                  {fix ? <div className="rp-line"><Icon name="directions" /><span>{farLabel(metresTo(fix, shop), pack?.distanceUnit)}</span></div> : null}
                  <div className="rp-line"><Icon name="refresh" /><span>{fresh === 'Call first' ? 'Call first, the stock may have changed' : `Stock ${fresh.toLowerCase()}`}</span></div>
                </div>
                <MiniMap at={shop} type={spot.type} name={name} />
                <Btn kind="second wide" icon="flag" onClick={() => sheet.show('wrong')}>Something's wrong</Btn>
              </section>
            ) : (
              <section aria-label="In stock here" className="rp-stack">
                {finding ? <div style={{ display: 'flex' }}><SearchField label="Search this shop's parts" value={text} onChange={setText} onClose={clear} /></div> : null}
                {sold ? <div role="status"><Say icon="remove_shopping_cart" title="Just sold out"><Btn kind="second" onClick={clear}>See what's in stock</Btn></Say></div> : null}
                {fits.length ? <h2 className="rp-line" style={{ alignItems: 'center', padding: '4px 0' }}><Tile look={{ icon: 'automobile', tint: 'blue' }} size="s28" /><b>Fits your car</b><span style={{ marginLeft: 'auto', color: 'var(--app-muted)', font: '400 15px/1.3 var(--app-font-body)', letterSpacing: 0 }}>{car?.label}</span></h2> : null}
                {fits.map((row) => <Part key={row.id} row={row} pack={pack} onPhotos={photos.open} />)}
                {fits.length && rest.length ? <h2 style={{ fontSize: 17, margin: '20px 0 0' }}>Everything else</h2> : null}
                {rest.map((row) => <Part key={row.id} row={row} pack={pack} onPhotos={photos.open} />)}
                {next != null ? <Btn kind="second wide" busy={busy} onClick={() => { void more(); }}>{busy ? 'Loading…' : 'Show more'}</Btn> : null}
                {parts.error && parts.status !== 404 ? <Say alert icon="cloud_off" title={parts.error}><Btn kind="second" icon="refresh" onClick={parts.again}>Try again</Btn></Say> : null}
                {parts.data && !rows.length && !sold ? <Say icon="inventory_2" title={q ? 'Not in stock here' : 'Nothing listed right now'} /> : null}
                {!parts.data && !parts.error ? <Waiting rows={3} label="Loading parts" tall={92} /> : null}
              </section>
            )}
          </>
        )}
      </Screen>
      {sheet.open === 'wrong' ? <Wrong spot={spot} pack={pack} onClose={sheet.close} /> : null}
      {photos.row ? <PhotoView key={photos.row.id} row={photos.row} onClose={photos.close} /> : null}
    </>
  );
}
