import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { countShop } from '../live/count';
import { partKind } from '../live/partKinds';
import { photoUrl } from '../live/photo';
import { changedLabel, conditionLabel, makerLine, money, telLink, typeLabel, whereLabel, type Pin, type StockRow } from '../live/stock';
import { Btn, Icon, Picture } from './parts';
import { useRoad } from './store';

/** The shop's own photo over a picture of the part. The picture stays when there is none, or it doesn't load. */
export function PartPic({ photo, name }: { photo?: string | null; name: string }) {
  const [bad, setBad] = useState(''); const { icon, tint } = partKind(name);
  return <><span className="under" style={{ background: `var(--${tint})` }}><Picture icon={icon} /></span>{photo && bad !== photo ? <img key={photo} className="shot" src={photoUrl(photo)} alt="" loading="lazy" decoding="async" onError={() => setBad(photo)} /> : null}</>;
}

/** One shop's stock of a part. `from`: a search of every shop, the shops that have a part, or the ones with a part that goes in its place. */
export function PartRow({ row, pin, from, asks }: { row: StockRow; pin: Pin | null; from: 'find' | 'part' | 'swap'; /** They have a vehicle, so it says whether to ask if it fits. */ asks?: boolean }) {
  useRoad(); const navigate = useNavigate(); const call = telLink(row.shop.phone); const far = whereLabel(row.shop, pin); const fresh = changedLabel(row.shop.days); const title = from === 'part' ? row.shop.name : row.name;
  const price = <span className={`price ${row.price == null ? 'ask' : ''}`}>{money(row.price)}</span>;
  const kinds = <><span className="rp-chip">{conditionLabel(row)}</span>{typeLabel(row) ? <span className="rp-chip">{typeLabel(row)}</span> : null}</>;
  return (
    <article data-live-row="stock" data-live-name={title} className={`rp-card rp-part ${from === 'find' ? 'find' : 'mid-call'}`}>
      <button type="button" className="mid whole" onClick={() => navigate(`/places/${encodeURIComponent(row.shop.place)}?item=${row.id}&q=${encodeURIComponent(row.name.slice(0, 80))}`)}>
        <span className={`rp-pic ${from === 'find' ? '' : 's56'}`} aria-hidden="true"><PartPic photo={row.photo} name={row.name} /></span>
        <span className="words">
          <span className="rp-name">{title}</span>
          {from === 'part' ? <span className="rp-sub">{[far, fresh].filter(Boolean).join(' · ')}</span> : (
            <>
              <span className="rp-sub">{makerLine(row)}</span>
              <span className="rp-sub shop"><Icon name="storefront" /><span>{row.shop.name}</span></span>
              <span className="rp-sub far">{[far, fresh === 'Call first' ? fresh : ''].filter(Boolean).join(' · ')}</span>
            </>
          )}
          <span className="rp-sub">{from === 'find' ? null : price}{kinds}{from === 'find' && row.fits ? <span className="rp-chip good">Fits your car</span> : from === 'find' && asks ? <span className="rp-chip">Ask the shop if it fits</span> : null}</span>
        </span>
      </button>
      <div className="side">{from === 'find' ? price : null}{call ? <a href={call} aria-label={`Call ${row.shop.name}`} onClick={() => countShop(row.shop.place, 'call')} className="rp-round main"><Icon name="call" fill /></a> : null}</div>
    </article>
  );
}

/** Ten at a time: a common part can be in 200 shops. */
export function PartRows({ rows, pin, from }: { rows: StockRow[]; pin: Pin | null; from: 'part' | 'swap' }) {
  const [shown, setShown] = useState(10);
  return <div className="rp-stack">{rows.slice(0, shown).map((row) => <PartRow key={row.id} row={row} pin={pin} from={from} />)}{rows.length > shown ? <Btn kind="second wide" onClick={() => setShown((n) => n + 20)}>Show more</Btn> : null}</div>;
}
export const CallFirst = () => <p className="rp-line rp-callfirst"><Icon name="call" /><span>Call before you drive</span></p>;
