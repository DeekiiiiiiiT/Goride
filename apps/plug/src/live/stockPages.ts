import { useState } from 'react';
import { toast } from '../app/parts';
import { TOO_FAST, type StockRow } from './stock';

type Page<R> = { rows: R[]; next: number | null };
export type StockPage = Page<StockRow>;
const own = (row: unknown) => (row as { id: string }).id;
/** A long list, one page at a time. */
export function useStockPages<R = StockRow>(path: string | null, first: { rows?: R[]; next?: number | null } | null, ask: (path: string) => Promise<Page<R>>, /** What makes one row the same as another. */ idOf: (row: R) => string = own) {
  const [extra, setExtra] = useState<{ of: unknown; rows: R[]; next: number | null; busy: boolean }>({ of: null, rows: [], next: null, busy: false });
  const mine = extra.of === first && first != null;
  const next = mine ? extra.next : first?.next ?? null;
  const more = async () => {
    if (next == null || !path || (mine && extra.busy)) return;
    const had = mine ? extra.rows : [];
    setExtra({ of: first, rows: had, next, busy: true });
    try {
      const page = await ask(`${path}${path.includes('?') ? '&' : '?'}after=${next}`);
      const seen = new Set([...(first?.rows || []), ...had].map(idOf));
      setExtra({ of: first, rows: [...had, ...page.rows.filter((row) => !seen.has(idOf(row)))], next: page.next, busy: false });
    } catch (err) {
      setExtra({ of: first, rows: had, next, busy: false });
      toast((err as Error & { status?: number }).status === 429 ? TOO_FAST : "Couldn't load more. Try again.");
    }
  };
  return { rows: [...(first?.rows || []), ...(mine ? extra.rows : [])], next, more, busy: mine && extra.busy };
}
