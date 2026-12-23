import { Link, useNavigate } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { count, kindColour, kindIcon, money, moveTitle, when, dayTime } from '../lib/format';
import { useBusiness } from '../lib/session';
import type { Move } from '../lib/types';
import { Icon } from './kit';
import { Menu } from './overlay';

/** What can be done with one move (plan §5 rules 1 and 14). */
export function MoveMenu({ m }: { m: Move }) {
  const { open } = useActions(); const { isManager, canSave } = useBusiness(); const nav = useNavigate();
  const back = Number(m.returned ?? 0); const live = canSave && !m.undoneAt;
  return <Menu label="Options for this move" items={[
    !!(m.saleId ?? m.lateSaleId) && { label: 'See sale', icon: 'receipt_long', onPick: () => open({ do: 'sale', sale: (m.saleId ?? m.lateSaleId)! }) },
    isManager && !!m.countId && { label: 'See the shelf count', icon: 'fact_check', onPick: () => nav(`/counts/${m.countId}/check`) },
    m.kind === 'sold' && live && back < -m.qty && { label: 'Customer return', icon: 'undo', onPick: () => open({ do: 'return', item: m.item.id, move: m }) },
    isManager && live && !m.lateSaleId && m.kind !== 'undo' && back === 0 && { label: 'Undo this move', icon: 'history', danger: true, onPick: () => open({ do: 'undo', move: m }) },
  ]} />;
}
export function moveMeta(m: Move, shopName: (id: string | null) => string, o: { shop?: boolean; time?: (v: string) => string } = {}): string {
  const total = m.price !== null && (m.kind === 'sold' || m.kind === 'returned') ? (Math.abs(m.qty) > 1 ? `${money(m.price)} each` : money(m.price)) : null;
  return [total, m.supplier ? `From ${m.supplier.name}` : null, m.who, (o.time ?? when)(m.at), o.shop ? shopName(m.shopId) : null, (m.saleParts ?? 0) > 1 ? `1 of ${count(m.saleParts!)} parts` : null].filter(Boolean).join(' · ');
}
export const moveState = (m: Move) => (m.undoneAt ? `Undone on ${dayTime(m.undoneAt)}` : Number(m.returned ?? 0) > 0 ? `${count(m.returned!)} returned` : null);

/** The thin-line feed on Home and on an item. */
export function Timeline({ moves, withItem, menu }: { moves: Move[]; withItem?: boolean; menu?: boolean }) {
  const { shopName } = useBusiness();
  return (
    <ol className="relative flex flex-col">
      <span aria-hidden="true" className="absolute bottom-6 left-[15px] top-4 w-px bg-primary/35" />
      {moves.map((m) => { const title = moveTitle(m, shopName, withItem); const state = moveState(m); return (
        <li key={m.id} className="relative flex items-start gap-3 py-2">
          <span className="tile z-10 mt-0.5 grid h-8 w-8 shrink-0 place-items-center !rounded-full"><Icon name={kindIcon[m.kind]} size={16} className={kindColour[m.kind]} /></span>
          <span className="min-w-0 flex-1">
            {withItem ? <Link to={`/stock/${m.item.id}`} className={`relative block py-0.5 text-[14px] font-medium after:absolute after:-inset-x-1 after:-top-3 after:h-[52px] after:content-[''] hover:text-primary ${m.undoneAt ? 'line-through opacity-60' : ''}`}>{title}</Link> : <span className={`block py-0.5 text-[14px] font-medium ${m.undoneAt ? 'line-through opacity-60' : ''}`}>{title}</span>}
            <span className="block text-[12px] text-muted">{moveMeta(m, shopName)}</span>
            {m.note ? <span className="block text-[12px] text-muted">“{m.note}”</span> : null}
            {state ? <span className="block text-[12px] text-warning">{state}</span> : null}
          </span>
          {menu ? <MoveMenu m={m} /> : null}
        </li>); })}
    </ol>
  );
}
