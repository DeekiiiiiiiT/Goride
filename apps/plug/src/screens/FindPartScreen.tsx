import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { publicGet } from '../api';
import { wantedWords } from '../live/count';
import { Failed, go, Icon, Row, Say, SearchBox, Second, StockPage, useStockPages, Waiting } from '../live/stockParts';
import { carQuery, enough, useAsk, useCar, usePin, type StockRow } from '../live/stock';

type Page = { rows: StockRow[]; next: number | null };
const KEY = 'plug-find';

/** Every shop's stock by name or part number. Works without a car, and signed out. */
export function FindPartScreen() {
  const asked = useSearchParams()[0].get('q') || '';
  const [text, setText] = useState(asked || sessionStorage.getItem(KEY) || '');
  const [q, setQ] = useState(text.trim());
  const car = useCar();
  const pin = usePin();
  useEffect(() => {
    sessionStorage.setItem(KEY, text);
    const timer = window.setTimeout(() => setQ(text.trim()), 500);
    return () => window.clearTimeout(timer);
  }, [text]);
  const ready = enough(q);
  const query = carQuery(car);
  const path = ready && car !== undefined ? `/find-parts?q=${encodeURIComponent(q)}${query ? `&${query}` : ''}` : null;
  const found = useAsk<Page>(path);
  const { rows, next, more, busy } = useStockPages(path, found.data, publicGet<Page>);
  const none = Boolean(found.data) && !rows.length;
  const variant = car?.variant || null;
  // Told to Roam once the person has stopped typing: what to stock is the most useful thing a store can learn.
  useEffect(() => {
    if (!none) return;
    const timer = window.setTimeout(() => wantedWords(q, variant), 2500);
    return () => window.clearTimeout(timer);
  }, [none, q, variant]);
  return (
    <StockPage screen="62-find-a-part.html" ready={(car !== undefined && !path) || Boolean(found.data || found.error)} bar={<SearchBox label="Part name or number" value={text} onChange={setText} focus={!text} />}>
      <h1 className="sr-only">Find a part</h1>
      <div className="space-y-3">
        {rows.length ? <p className="flex items-center gap-1.5 px-1 font-body-sm text-body-sm text-on-surface-variant"><Icon name="call" className="text-[16px]" />Call before you drive</p> : null}
        {rows.map((row) => <Row key={row.id} row={row} pin={pin} from="find" />)}
        {next != null ? <Second onClick={() => void more()}>{busy ? 'Loading…' : 'Show more'}</Second> : null}
        {found.error ? <Failed ask={found} /> : null}
        {none ? <div role="status"><Say icon="search_off" title="No shop has this right now"><p className="font-body-sm text-body-sm text-on-surface-variant">Try fewer words, or the part number</p></Say></div> : null}
        {path && !found.data && !found.error ? <Waiting label="Searching" /> : null}
        {!ready && !rows.length ? <Say icon="search" title={text.trim() ? 'Type 3 letters or more' : 'Search every shop on Roam Plug'} /> : null}
        {car === null ? <Second icon="directions_car" onClick={() => go('/garage/add')}>Add your car</Second> : null}
      </div>
    </StockPage>
  );
}
