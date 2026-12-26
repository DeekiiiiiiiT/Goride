import { useState } from 'react';
import { plugSend, plugSendForm } from '../api';
import { errText } from './account';
import { changed } from './mine';
import { Btn, Field, Icon, Pill, Sheet, Tile, toast, useSheet } from './parts';
import { paperFile, PickBtn } from './photo';
import { CarScreen } from './Vehicle';
import { carName, dayLabel, PAPER, paperChip, paperName, type Mine, type PaperKind, type PaperRow } from './carBook';

type Pick = { kind: PaperKind; row: PaperRow | null };
const ALWAYS: PaperKind[] = ['fitness', 'registration', 'insurance', 'licence'];
export function PapersScreen() {
  const sheet = useSheet<'paper'>(); const [pick, setPick] = useState<Pick | null>(null); const open = (p: Pick) => { setPick(p); sheet.show('paper'); };
  return (
    <CarScreen name="papers" title="Papers" at="/garage/papers" foot={() => <Btn kind="second" icon="add" onClick={() => open({ kind: 'other', row: null })}>Add another paper</Btn>}>{(mine) => {
      const all: Pick[] = [...ALWAYS.map((kind) => ({ kind, row: mine.papers.find((p) => p.kind === kind) || null })), ...mine.papers.filter((p) => p.kind === 'other').map((row) => ({ kind: 'other' as const, row }))];
      return <><p className="rp-sub" style={{ margin: '0 0 12px' }}>{carName(mine.vehicle)}</p><div className="rp-stack">{all.map((p) => { const chip = paperChip(p.row?.due_on || null), name = p.row ? paperName(p.row) : PAPER[p.kind].label; return <button key={p.row?.id || p.kind} type="button" className="rp-card rp-alert" data-live-row="" aria-label={`${name}, ${p.row?.due_on ? `ends ${dayLabel(p.row.due_on)}, ${chip!.text}` : 'no date yet'}`} onClick={() => open(p)}><Tile look={PAPER[p.kind].look} /><span className="mid"><span className="rp-name">{name}</span><span className="rp-sub">{p.row?.due_on ? dayLabel(p.row.due_on) : 'No date yet'}</span></span>{chip ? <span className={`rp-chip ${chip.kind}`}>{chip.text}</span> : <span className="rp-btn second small">Add date</span>}</button>; })}</div>
        {sheet.open && pick ? <PaperSheet pick={pick} mine={mine} onClose={sheet.close} /> : null}</>;
    }}</CarScreen>
  );
}
const DAYS: [number, string][] = [[30, '30 days before'], [14, '14 days'], [7, '7 days before'], [0, 'On the day']];
const plain = (v: string | null | undefined) => (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function PaperSheet({ pick: { kind, row }, mine, onClose }: { pick: Pick; mine: Mine; onClose: () => void }) {
  const [name, setName] = useState(row?.label || ''); const [due, setDue] = useState(row?.due_on || ''); const [days, setDays] = useState<number[]>(row?.remind_days || [30, 7, 0]); const [busy, setBusy] = useState<'' | 'save' | 'remove' | 'scan'>(''); const [error, setError] = useState(''); const [read, setRead] = useState(false);
  const run = async (what: 'save' | 'remove', send: () => Promise<unknown>, said: string) => { setBusy(what); setError(''); try { await send(); changed(); onClose(); toast(said); } catch (err) { setError(errText(err)); setBusy(''); } };
  const save = () => {
    if (kind === 'other' && !name.trim()) return setError("Say what it's called");
    if (!due) return setError('Say when it ends');
    return void run('save', () => plugSend('/papers', 'PUT', { id: row?.id, vehicleId: mine.vehicle.id, kind, label: name.trim() || null, dueOn: due, remindDays: days }), 'Saved');
  };
  const scan = async (file: File) => {
    setBusy('scan'); setError('');
    try {
      const form = new FormData(); form.append('paper', kind); form.append('file', await paperFile(file).catch(() => { throw new Error("We couldn't open that file. Take a photo instead"); }));
      const { fields } = await plugSendForm<{ fields: { plate: string; chassis: string; ends: string } }>('/vehicle-papers/read', form);
      const other = (a: string, b: string | null) => Boolean(plain(a) && plain(b) && plain(a) !== plain(b));
      if (other(fields.chassis, mine.vehicle.chassis) && other(fields.plate, mine.vehicle.plate)) throw new Error('This is for another car');
      if (!fields.ends) throw new Error("We couldn't read the date. Type it");
      setDue(fields.ends); setRead(true);
    } catch (err) { setError(errText(err)); } finally { setBusy(''); }
  };
  return (
    <Sheet title={row ? paperName(row) : kind === 'other' ? 'Add a paper' : PAPER[kind].label} onClose={onClose} foot={<Btn busy={busy === 'save'} onClick={save}>Save</Btn>}>
      {kind === 'other' ? <Field label="What is it?" value={name} onChange={(v) => { setName(v); setError(''); }} max={40} placeholder="Road licence" /> : null}
      <Field label="Ends on" type="date" value={due} onChange={(v) => { setDue(v); setRead(false); setError(''); }} />{read ? <p className="rp-chip good" role="status" style={{ marginBottom: 12 }}>Read. Save it if it's right</p> : null}
      {kind === 'fitness' || kind === 'registration' ? <PickBtn icon="photo_camera" kind="second wide" label="Scan the new one" pdf busy={busy === 'scan'} onFile={(file) => { void scan(file); }}>{busy === 'scan' ? 'Reading it…' : 'Scan the new one'}</PickBtn> : null}
      <h3>Remind me</h3><div className="rp-pills" role="group" aria-label="Remind me">{DAYS.map(([n, label]) => <Pill key={n} on={days.includes(n)} onClick={() => setDays(days.includes(n) ? days.filter((d) => d !== n) : [...days, n])}>{label}</Pill>)}</div>
      {error ? <p className="rp-error" role="alert" style={{ marginTop: 16 }}><Icon name="error" />{error}</p> : null}
      {row ? <div style={{ marginTop: 20 }}><Btn kind="danger wide" icon="delete" busy={busy === 'remove'} onClick={() => { void run('remove', () => plugSend(`/papers/${row.id}`, 'DELETE'), 'Removed'); }}>Remove</Btn></div> : null}
    </Sheet>
  );
}
