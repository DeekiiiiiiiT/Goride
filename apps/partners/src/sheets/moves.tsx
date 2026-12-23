import { useState } from 'react';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { count, dayTime, kindColour, kindIcon, money, moveTitle } from '../lib/format';
import { useSale } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { Move } from '../lib/types';
import { Badge, Button, Icon, Notice, PartTile, Row, TextField } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { moveMeta, moveState } from '../ui/moves';
import { LoadFailed, Loading } from '../ui/states';

type P = { onClose: () => void };
export function UndoSheet({ m, onClose }: P & { m: Move }) {
  const { canSave, path, shopName } = useBusiness(); const toast = useToast(); const [reason, setReason] = useState(''); const [tried, setTried] = useState(false);
  const save = useSave<void>((_a, key) => api(path(`/moves/${m.id}/undo`), { method: 'POST', key, body: { reason: reason.trim() } }), () => { onClose(); toast('Undone'); });
  const back = -m.qty; const sign = (n: number) => `${n > 0 ? '+' : '−'}${count(Math.abs(n))}`; const transfer = m.kind === 'transfer_out' || m.kind === 'transfer_in';
  return (
    <Sheet title="Undo this move?" icon="history" danger onClose={onClose} onSubmit={() => { setTried(true); if (canSave && reason.trim()) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={save.busy} disabled={!canSave}>Undo move</Button></>}>
      <div className="card flex items-start gap-3 p-3"><span className="tile grid h-11 w-11 shrink-0 place-items-center"><Icon name={kindIcon[m.kind]} size={22} className={kindColour[m.kind]} /></span><span><span className="block font-semibold">{moveTitle(m, shopName)}</span><span className="block text-[13px] text-muted">{moveMeta(m, shopName, { shop: !transfer })}</span></span></div>
      <dl className="card px-4 py-1"><Row label={shopName(m.shopId)}><span className="num">{m.kind === 'faulty_fixed' ? `${sign(back)} for sale, ${sign(m.qty)} faulty` : `${sign(back)}${m.bucket === 'faulty' ? ' faulty' : ''}`}</span></Row>{transfer ? <Row label={shopName(m.otherShopId)}><span className="num">{sign(m.qty)}</span></Row> : null}</dl>
      <TextField data-autofocus label="Why" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
export function SaleSheet({ id, undoing, onClose }: P & { id: string; undoing?: boolean }) {
  const q = useSale(id); const { open } = useActions(); const { isManager, canSave, shopName, path } = useBusiness(); const toast = useToast();
  const [reason, setReason] = useState(''); const [tried, setTried] = useState(false);
  const save = useSave<void>((_a, key) => api(path(`/sales/${id}/undo`), { method: 'POST', key, body: { reason: reason.trim() } }), () => { onClose(); toast('Sale undone'); });
  const s = q.data;
  if (!s) return <Sheet title="Sale" icon="receipt_long" onClose={onClose}>{q.isError ? <LoadFailed what="this sale" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}</Sheet>;
  const can = isManager && !s.undoBlocked;
  const left = s.lines.reduce((sum, m) => sum + (m.undoneAt ? 0 : -m.qty * (m.price ?? 0)), 0); // an undone part no longer counts
  return (
    <Sheet title={undoing ? 'Undo this sale?' : 'Sale'} icon={undoing ? 'history' : 'receipt_long'} danger={undoing} onClose={onClose} onSubmit={() => { if (!undoing) return; setTried(true); if (reason.trim() && canSave) void save.run(); }}
      menu={!undoing && can ? <Menu items={[{ label: 'Undo sale', icon: 'history', danger: true, disabled: !canSave, onPick: () => open({ do: 'undo-sale', sale: id }) }]} /> : null}
      footer={undoing ? <><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={save.busy} disabled={!canSave || !can}>Undo sale</Button></> : s.lines.some((m) => !m.undoneAt) ? <><Button onClick={onClose}>Close</Button><Button look="primary" icon="receipt_long" onClick={() => open({ do: 'receipt', sale: id })}>Receipt</Button></> : <Button onClick={onClose}>Close</Button>}>
      <p className="text-[14px] text-muted">{[dayTime(s.at), s.who, shopName(s.shopId)].join(' · ')}</p>
      {s.sentAt ? <p className="-mt-2 flex items-center gap-2 text-[13px] text-muted"><Icon name="cloud_done" size={18} />Made offline. Sent {dayTime(s.sentAt)}.</p> : null}
      <ul className="flex flex-col gap-2">{s.lines.map((m) => { const state = moveState(m); return <li key={m.id} className="card flex items-center gap-3 p-3"><PartTile name={m.item.name} /><span className="min-w-0 flex-1"><span className={`block font-semibold ${m.undoneAt ? 'line-through opacity-60' : ''}`}>{m.item.name}</span><span className="block text-[13px] text-muted">{count(-m.qty)} × {money(m.price)}</span>{state ? <span className="mt-1 block"><Badge look="low">{state}</Badge></span> : null}</span><span className={`num font-semibold ${m.undoneAt ? 'line-through opacity-60' : ''}`}>{money(-m.qty * (m.price ?? 0))}</span></li>; })}</ul>
      {s.note ? <p className="flex items-start gap-2 text-[14px] text-muted"><Icon name="description" />{s.note}</p> : null}
      <div className="flex items-center justify-between border-t border-line pt-3"><span className="text-muted">Total</span><span className="num text-[24px] font-bold">{money(left)}</span></div>
      {isManager && s.undoBlocked === 'has_return' ? <Notice>A part from this sale was returned. Undo the return first.</Notice> : s.undoBlocked === 'already_undone' ? <Notice look="cyan">This sale was undone.</Notice> : null}
      {undoing && can ? <TextField data-autofocus label="Why" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} /> : null}
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
