import { useState } from 'react';
import { useActions } from '../lib/actions';
import { api } from '../lib/api';
import { askForm, askProblems, askReason, type AskForm } from '../lib/asks';
import { date, isoDay } from '../lib/format';
import { useItem } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { Ask, Item } from '../lib/types';
import { Badge, Button, Icon, Notice, TextField } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading } from '../ui/states';

type P = { onClose: () => void };
const TITLE = { title: 'Ask Roam to add it', icon: 'playlist_add' };

/** The part's number and maker go to Roam's parts list. Nothing about the shop does (plan §16.18, K1). */
export function AskSheet({ item, onClose }: P & { item: string }) {
  const q = useItem(item);
  if (!q.data) return <Sheet {...TITLE} onClose={onClose}>{q.isError ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}</Sheet>;
  if (q.data.linked || q.data.archived) return <Sheet {...TITLE} onClose={onClose} footer={<Button look="primary" onClick={onClose}>OK</Button>}><p>{q.data.linked ? 'This part is already linked.' : 'This part is archived. Restore it first.'}</p></Sheet>;
  return <AskFields i={q.data} onClose={onClose} />;
}
function AskFields({ i, onClose }: P & { i: Item }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const [f, set] = useState(() => askForm(i)); const [tried, setTried] = useState(false); const [refused] = useState(i.ask?.state === 'no' ? i.ask.reason : null);
  const save = useSave<void, { ask: Ask | null }>((_a, key) => api(path(`/stock/${i.id}/ask`), { method: 'POST', key, body: { name: f.name.trim(), maker: f.maker.trim(), partNumber: f.partNumber.trim(), car: f.car.trim() || null } }),
    (r) => { onClose(); toast(r.ask?.state === 'added' ? 'Roam already has it. Link it now.' : r.ask?.state === 'no' ? `Can't be added: ${askReason[r.ask.reason!]}` : 'Asked Roam', r.ask?.state === 'no'); });
  const mine = askProblems(f); const theirs = { ...save.error?.fieldErrors, ...(save.error && save.error.code in f ? { [save.error.code]: save.error.message } : {}) } as Partial<AskForm>;
  const bad = (k: keyof AskForm) => theirs[k] ?? (tried ? mine[k] : null);
  const box = (k: keyof AskForm, label: string, max: number, rest = {}) => <TextField label={label} autoComplete="off" maxLength={max} value={f[k]} onChange={(e) => { set({ ...f, [k]: e.target.value }); save.setError(null); }} error={bad(k)} {...rest} />;
  return (
    <Sheet {...TITLE} onClose={onClose} onSubmit={() => { setTried(true); if (canSave && !Object.keys(mine).length) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" icon="send" busy={save.busy} disabled={!canSave}>Ask Roam</Button></>}>
      {refused ? <Notice look="low">{askReason[refused]}. Check it and ask again.</Notice> : null}
      {box('name', 'Part', 160)}
      <div className="grid gap-4 md:grid-cols-2 md:gap-3">{box('maker', 'Maker', 80)}{box('partNumber', 'Part number', 80, { className: 'num' })}</div>
      {box('car', 'Car', 80, { placeholder: 'Optional, like Toyota Axio 2015' })}
      <p className="flex items-center gap-2 text-[14px] text-muted"><Icon name="lock" size={18} />Roam doesn't see your shop's name.</p>
      {save.error && !Object.keys(theirs).length ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}

/** One tap: links this part to the one Roam added. */
export function LinkAdded({ a, onError }: { a: Ask; onError: (text: string | null) => void }) {
  const { canSave, path } = useBusiness(); const toast = useToast();
  const save = useSave<void>(async (_a, key) => { onError(null); try { return await api(path(`/stock/${a.itemId}`), { method: 'PATCH', key, body: { partMasterId: a.part!.id } }); } catch (e) { onError((e as Error).message); throw e; } }, () => toast('Linked'));
  return <Button look="primary" icon="link" className="shrink-0" busy={save.busy} disabled={!canSave} aria-label={`Link ${a.name}`} onClick={() => void save.run()}>Link</Button>;
}
export function AskMenu({ a, onError }: { a: Ask; onError: (text: string | null) => void }) {
  const { canSave, path } = useBusiness(); const { open } = useActions(); const toast = useToast();
  const stop = useSave<void>(async (_a, key) => { onError(null); try { return await api(path(`/stock/${a.itemId}/ask`), { method: 'DELETE', key }); } catch (e) { onError((e as Error).message); throw e; } }, () => toast(a.state === 'no' ? 'Removed' : 'Taken back'));
  return <Menu label={`More for ${a.name}`} items={[
    { label: a.state === 'no' ? 'Ask again' : 'Change', icon: a.state === 'no' ? 'refresh' : 'edit', disabled: !canSave, onPick: () => open({ do: 'ask', item: a.itemId }) },
    { label: a.state === 'no' ? 'Remove from this list' : 'Take it back', icon: a.state === 'no' ? 'close' : 'undo', danger: true, disabled: !canSave || stop.busy, onPick: () => void stop.run() },
  ]} />;
}
export const AskAnswer = ({ a }: { a: Ask }) => (a.state === 'added' ? <Badge look="ok">Roam added it</Badge> : a.state === 'no' ? <Badge look="low">{askReason[a.reason!]}</Badge> : <Badge>Waiting</Badge>);

/** On the part's own page, in the cars card, while it isn't linked. */
export function PartAsk({ i }: { i: Item }) {
  const { canSave } = useBusiness(); const { open } = useActions(); const [error, setError] = useState<string | null>(null); const a = i.ask;
  if (!a) return <Button icon="playlist_add" disabled={!canSave} onClick={() => open({ do: 'ask', item: i.id })}>Ask Roam to add it</Button>;
  return (
    <div className="flex w-full flex-col gap-3 border-t border-line pt-3">
      <div className="flex items-center gap-3"><span className="min-w-0 flex-1 text-[14px]"><span className="block font-medium">Asked Roam {date(isoDay(a.at))}</span><span className="num block break-words text-[13px] text-muted">{a.maker} · {a.partNumber}</span><span className="mt-1.5 block"><AskAnswer a={a} /></span></span>{a.state === 'added' ? <LinkAdded a={a} onError={setError} /> : <AskMenu a={a} onError={setError} />}</div>
      {error ? <Notice look="out">{error}</Notice> : null}
    </div>
  );
}
