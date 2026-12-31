/** Taking money, giving it back, charges and undoing (S7, S8, S14). Money shows as saved only after the server says so. */
import React, { useState } from 'react';
import { ArrowLeftRight, Banknote, Brush, Camera, CheckCircle2, Clock, Coins, CreditCard, Fuel, Gauge, Landmark, MoreHorizontal, Percent, Plus, Receipt, Scale, Share2, ShieldCheck, Ticket, Trash2, Undo2, Wallet, CarFront } from 'lucide-react';
import { toast } from 'sonner';
import type { Charge, Payment, PayMethod, Photo, Rental } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../ui/utils';
import { FileButton } from './FileButton';
import { sharePaper } from './sharePaper';
import { SavedPhoto, btn, Busy, Choices, dangerBtn, Field, headingFont, inputCls, MoneyField, Note, Problem, ReasonField, Row, RSheet, smallBtn, Tag, TextField, WhenField } from './rentalLook';
import { atTime, dateText, METHOD_NAME, minorOf, minutesOf, money, rNumber, today, typedOf } from './rentalTime';
import { useSave } from './rentalUse';

type P = { rental: Rental; onClose: () => void };
const who = (r: Rental) => `${rNumber(r.number)} · ${r.renter.name}`;

export type Paid = { method: PayMethod; reference: string; cardLast4: string; approvalCode: string };
export const noPaid: Paid = { method: 'cash', reference: '', cardLast4: '', approvalCode: '' };
export const paidData = (p: Paid) => ({ method: p.method, ...(p.method === 'cash' ? {} : { reference: p.reference.trim() || undefined }), ...(p.method === 'card' ? { cardLast4: p.cardLast4, approvalCode: p.approvalCode.trim() } : {}) });
export const paidReady = (p: Paid) => p.method !== 'card' || /^\d{4}$/.test(p.cardLast4);
export function HowPaid({ value: p, onChange, label = 'How', give }: { value: Paid; onChange: (p: Paid) => void; label?: string; give?: boolean }) {
  const set = (c: Partial<Paid>) => onChange({ ...p, ...c });
  return (
    <div className="space-y-4">
      <Choices<PayMethod> columns={3} label={label} value={p.method} onChange={(method) => set({ method })} items={[{ id: 'cash', name: 'Cash', icon: Banknote }, { id: 'card', name: 'Card machine', icon: CreditCard }, { id: 'transfer', name: 'Bank transfer', icon: Landmark }]} />
      {p.method === 'card' ? <div className="grid grid-cols-2 gap-3"><TextField label="Last 4 digits" inputMode="numeric" maxLength={4} value={p.cardLast4} onChange={(v) => set({ cardLast4: v.replace(/\D/g, '').slice(0, 4) })} /><TextField label="Approval code" value={p.approvalCode} onChange={(v) => set({ approvalCode: v })} maxLength={20} /></div> : null}
      {p.method === 'transfer' ? <TextField label={give ? 'Reference (optional)' : 'Reference'} value={p.reference} onChange={(v) => set({ reference: v })} maxLength={80} /> : null}
    </div>
  );
}

export function TakePayment({ rental: r, purpose: start = 'rental', onClose, onSaved }: P & { purpose?: 'rental' | 'deposit'; onSaved: (paymentId: string) => void }) {
  const owes = Math.max(0, r.money.owedMinor), need = Math.max(0, r.depositDueMinor - r.money.depositHeldMinor), canDeposit = r.status === 'booked' || r.status === 'out';
  const first = start === 'deposit' && canDeposit ? 'deposit' : 'rental';
  const [purpose, setPurpose] = useState<'rental' | 'deposit'>(first), [amount, setAmount] = useState(() => { const m = first === 'deposit' ? need : owes; return m ? typedOf(m) : ''; });
  const [paid, setPaid] = useState(noPaid), [on, setOn] = useState(today()), [file, setFile] = useState<string | null>(null), [keep, setKeep] = useState(false);
  const { save, busy, error } = useSave('pay');
  const minor = minorOf(amount) ?? 0;
  const over = purpose === 'rental' && minor > owes;
  const go = async () => {
    const out = await save({ id: r.id, version: r.version, amountMinor: minor, purpose, ...paidData(paid), paidOn: on, ...(file ? { file } : {}), ...(over ? { keepExtra: true } : {}) });
    if (!out) return;
    onSaved(String(out.paymentId));
  };
  return (
    <RSheet title="Take payment" about={who(r)} icon={Wallet} tone="emerald" busy={busy} onClose={onClose} testId="take-payment"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || minor <= 0 || !paidReady(paid) || (over && !keep)} onClick={() => void go()}><Busy on={busy}>Save payment</Busy></button></>}>
      {canDeposit ? <Choices label="What for" value={purpose} onChange={(p) => { setPurpose(p); const m = p === 'deposit' ? need : owes; setAmount(m ? typedOf(m) : ''); }} items={[{ id: 'rental', name: 'Rental', help: owes ? `Owes ${money(owes)}` : 'Paid up' }, { id: 'deposit', name: 'Deposit', help: need ? `${money(need)} to take` : 'All taken' }]} /> : <Row label="Owes" big>{money(owes)}</Row>}
      <MoneyField label="Amount" value={amount} onChange={setAmount} error={error?.field === 'amountMinor' ? error.message : null} />
      {over && minor ? <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-[#fef3c7] p-4 text-[14px] text-[#92400e]"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#92400e]" /><span><strong className="block">{money(minor - owes)} more than is owed</strong>Keep the extra for later days</span></label> : null}
      <HowPaid value={paid} onChange={setPaid} />
      <Field label="Date">{(a) => <input {...a} type="date" max={today()} value={on} onChange={(e) => e.target.value && setOn(e.target.value)} className={cn(inputCls, '!text-[16px]')} />}</Field>
      <FileButton onFile={(f) => setFile(f)} className={cn(smallBtn, 'w-full border-dashed')}>{file ? <CheckCircle2 className="h-5 w-5 text-[#047857]" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}{file ? 'Photo added' : 'Add receipt photo'}</FileButton>
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}

const IS_IN = (p: Payment) => p.kind === 'payment' || p.kind === 'deposit_in';
export const payName = (p: Pick<Payment, 'kind' | 'undoes'>) => `${p.undoes ? 'Undone: ' : ''}${{ payment: 'Payment', refund: 'Money given back', deposit_in: 'Deposit taken', deposit_out: 'Deposit given back', deposit_used: 'Paid from deposit', write_off: 'Written off' }[p.kind]}`;
export function ReceiptSheet({ rental: r, paymentId, fresh, onClose, onUndo }: P & { paymentId: string; fresh?: boolean; onUndo: () => void }) {
  const p = r.payments.find((x) => x.id === paymentId);
  const { can } = usePermissions();
  const [busy, setBusy] = useState(false);
  if (!p) return null;
  const share = async () => { setBusy(true); await sharePaper(`/${r.id}/receipts/${p.id}.pdf`, `Receipt ${p.receipt}`); setBusy(false); };
  return (
    <RSheet title={fresh ? 'Payment saved' : `Receipt ${p.receipt ?? ''}`} icon={fresh ? CheckCircle2 : Receipt} tone="emerald" onClose={onClose} testId="receipt"
      footer={<>{can('rentals.money') && !p.undone && !p.undoes ? <button type="button" className={cn(btn.secondary, '!border-[#fda4af] !text-[#be123c] md:mr-auto')} onClick={onUndo}>Undo</button> : null}{p.receipt ? <button type="button" className={btn.primary} disabled={busy} onClick={() => void share()}><Share2 className="h-5 w-5" aria-hidden />{busy ? 'Getting it…' : 'Share receipt'}</button> : <button type="button" className={btn.secondary} onClick={onClose}>Close</button>}</>}>
      <div className="space-y-2.5 rounded-2xl border border-[#e6e9f5] bg-[#f7f8fd] p-4">
        <div className="flex items-center justify-between gap-3"><strong className="text-[17px]">{p.receipt ? `Receipt ${p.receipt}` : payName(p)}</strong>{p.undone ? <Tag tone="slate">Undone</Tag> : <Tag tone="emerald" icon={CheckCircle2}>{IS_IN(p) ? 'Paid' : 'Saved'}</Tag>}</div>
        <Row label="Date">{dateText(p.paidOn)}</Row><Row label="From">{r.renter.name}</Row><Row label="For">{p.kind === 'deposit_in' ? 'Deposit' : 'Rental'} {rNumber(r.number)}</Row>
        {p.method ? <Row label="How">{METHOD_NAME[p.method]}{p.cardLast4 ? ` ····${p.cardLast4}` : ''}{p.reference ? `, ${p.reference}` : ''}</Row> : null}
        {p.reason ? <Row label="Why"><span className="whitespace-normal">{p.reason}</span></Row> : null}
        <div className="border-t-2 border-dashed border-[#d9deef] pt-3 text-[30px] font-extrabold leading-9 tabular-nums" style={headingFont}>{money(p.amountMinor)}</div>
      </div>
      <Row label={r.money.owedMinor < 0 ? 'Paid ahead' : 'Now owes'} big>{money(Math.abs(r.money.owedMinor))}</Row>
      {p.fileUrl ? <a href={p.fileUrl} target="_blank" rel="noopener noreferrer" className={cn(smallBtn, 'w-full')}>Open receipt photo</a> : null}
    </RSheet>
  );
}

export function UndoSheet({ rental: r, payment, charge, onClose }: P & { payment?: Payment; charge?: Charge }) {
  const [reason, setReason] = useState('');
  const { save, busy, error } = useSave(payment ? 'undo_payment' : 'undo_charge');
  const go = async () => { if (!(await save({ id: r.id, version: r.version, reason, ...(payment ? { paymentId: payment.id } : { chargeId: charge!.id }) }))) return; toast.success(payment ? 'Payment undone.' : 'Charge taken off.'); onClose(); };
  return (
    <RSheet title={payment ? 'Undo payment' : 'Take charge off'} about={who(r)} icon={Undo2} tone="rose" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Keep it</button><button type="button" className={dangerBtn} disabled={busy || !reason.trim()} onClick={() => void go()}><Busy on={busy}>{payment ? 'Undo' : 'Take off'}</Busy></button></>}>
      <div className="rounded-2xl bg-[#f5f6fb] p-4"><Row label={payment ? payName(payment) : chargeName(charge!)} big>{money((payment ?? charge!).amountMinor)}</Row></div>
      <p className="text-[14px] text-[#475569]">Both the first entry and the undo stay in the history.</p>
      <ReasonField value={reason} onChange={setReason} picks={payment ? ['Wrong amount', 'Wrong rental', 'Payment failed'] : ['Charged by mistake', 'Agreed with the renter']} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function GiveBack({ rental: r, purpose = 'rental', onClose }: P & { purpose?: 'rental' | 'deposit' }) {
  const deposit = purpose === 'deposit', most = deposit ? r.money.depositHeldMinor : Math.max(0, -r.money.owedMinor);
  const [amount, setAmount] = useState(typedOf(most)), [paid, setPaid] = useState(noPaid), [reason, setReason] = useState('');
  const { save, busy, error } = useSave('refund');
  const minor = minorOf(amount) ?? 0;
  const go = async () => { if (!(await save({ id: r.id, version: r.version, purpose, amountMinor: minor, reason: reason || (deposit ? 'Deposit returned' : ''), ...paidData(paid) }))) return; toast.success(`${money(minor)} given back.`); onClose(); };
  return (
    <RSheet title={deposit ? 'Return deposit' : 'Give money back'} about={who(r)} icon={Undo2} tone="sky" busy={busy} onClose={onClose} testId="give-back"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || minor <= 0 || minor > most || !paidReady(paid) || (!deposit && !reason.trim())} onClick={() => void go()}><Busy on={busy}>Give back {money(minor)}</Busy></button></>}>
      <div className="rounded-2xl bg-[#f5f6fb] p-4"><Row label={deposit ? 'Deposit held' : 'Paid ahead'} big>{money(most)}</Row></div>
      {most <= 0 ? <Note tone="amber">There is nothing to give back.</Note> : <>
        <MoneyField label="Giving back" value={amount} onChange={setAmount} error={minor > most ? `The most is ${money(most)}.` : null} />
        {minor !== most ? <button type="button" className={smallBtn} onClick={() => setAmount(typedOf(most))}>All of it</button> : null}
        <HowPaid give value={paid} onChange={setPaid} />
        <ReasonField needed={!deposit} value={reason} onChange={setReason} picks={deposit ? [] : ['Paid twice', 'Shorter rental', 'Price agreed lower']} />
      </>}
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

const CHARGE_NAMES: Record<string, string> = { late: 'Late return', km: 'Extra km', fuel: 'Fuel', damage: 'Damage', toll: 'Toll', ticket: 'Ticket', cancel_fee: 'Cancelling fee', no_show_fee: 'Not picked up fee', other: 'Other charge', discount: 'Discount' };
export const chargeName = (c: Pick<Charge, 'kind' | 'place' | 'note' | 'ticketNumber' | 'toll' | 'reason'>) =>
  [c.kind === 'other' && c.reason === 'Cleaning' ? 'Cleaning' : CHARGE_NAMES[c.kind] ?? 'Charge', c.toll?.place ?? c.ticketNumber ?? c.place].filter(Boolean).join(', ');

export function MorePhotos({ files, onChange, label = 'Add photo' }: { files: Array<{ file: string; url?: string }>; onChange: (f: Array<{ file: string; url?: string }>) => void; label?: string }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {files.map((f, i) => <span key={f.file} className="relative h-20 w-20 overflow-hidden rounded-2xl border border-[#e2e6f0] bg-[#f5f6fb]">{f.url ? <img src={f.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" /> : null}<button type="button" aria-label={`Take photo ${i + 1} off`} onClick={() => onChange(files.filter((x) => x !== f))} className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-white shadow"><Trash2 className="h-3.5 w-3.5" aria-hidden /></span></button></span>)}
      {files.length < 6 ? <FileButton onFile={(file, url) => onChange([...files, { file, url }])} className="flex h-20 min-w-[128px] flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#a5b4fc] bg-[#f7f8ff] px-3 text-[14px] font-semibold text-[#3730a3]"><Camera className="h-5 w-5" aria-hidden />{label}</FileButton> : null}
    </div>
  );
}

type Kind = 'late' | 'km' | 'fuel' | 'damage' | 'cleaning' | 'other' | 'discount';
export function AddCharge({ rental: r, start, onClose }: P & { start?: Kind }) {
  const [kind, setKind] = useState<Kind | null>(start ?? null), [amount, setAmount] = useState(''), [come, setCome] = useState(false), [why, setWhy] = useState(''), [files, setFiles] = useState<Array<{ file: string; url?: string }>>([]);
  const { save, busy, error } = useSave('charge');
  const less = start === 'discount', minor = minorOf(amount) ?? 0, later = kind === 'damage' && come;
  const go = async () => {
    const clean = kind === 'cleaning';
    if (!(await save({ id: r.id, version: r.version, kind: clean ? 'other' : kind, ...(later ? { costToCome: true, amountMinor: 0 } : { amountMinor: minor }), reason: clean ? 'Cleaning' : why, ...(clean || kind === 'damage' ? { note: why } : {}), files: files.map((f) => f.file) }))) return;
    toast.success(less ? 'Discount added.' : 'Charge added.');
    onClose();
  };
  return (
    <RSheet title={less ? 'Add discount' : 'Add charge'} about={who(r)} icon={less ? Percent : Plus} busy={busy} onClose={onClose} testId="add-charge"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !kind || (!later && minor <= 0) || !why.trim() || (kind === 'damage' && !files.length)} onClick={() => void go()}><Busy on={busy}>{less ? 'Add discount' : 'Add charge'}</Busy></button></>}>
      {less ? null : <Choices<Kind> label="What for" value={kind} onChange={setKind} items={[{ id: 'late', name: 'Late', icon: Clock }, { id: 'km', name: 'Extra km', icon: Gauge }, { id: 'fuel', name: 'Fuel', icon: Fuel }, { id: 'damage', name: 'Damage', icon: CarFront }, { id: 'cleaning', name: 'Cleaning', icon: Brush }, { id: 'other', name: 'Other', icon: MoreHorizontal }]} />}
      {kind === 'damage' ? <Choices label="Cost" value={come ? 'come' : 'now'} onChange={(v) => setCome(v === 'come')} items={[{ id: 'now', name: 'Cost now' }, { id: 'come', name: 'Cost to come' }]} /> : null}
      {later ? null : <MoneyField label="Amount" value={amount} onChange={setAmount} error={error?.field === 'amountMinor' ? error.message : null} />}
      <ReasonField value={why} onChange={setWhy} picks={less ? ['Returning customer', 'Car had a problem'] : []} />
      {less ? null : <MorePhotos files={files} onChange={setFiles} label={kind === 'damage' ? 'Add photo' : 'Add photo (optional)'} />}
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}

export function AddTicket({ rental: r, onClose }: P) {
  const [number, setNumber] = useState(''), [at, setAt] = useState(() => atTime(today(), minutesOf(Date.now()))), [amount, setAmount] = useState(''), [files, setFiles] = useState<Array<{ file: string; url?: string }>>([]);
  const { save, busy, error } = useSave('charge');
  const minor = minorOf(amount) ?? 0, t = Date.parse(at);
  const outs = r.handovers.filter((h) => h.kind === 'out' && h.doneAt && !h.undoneAt && h.at);
  const had = outs.length > 0 && t >= Math.min(...outs.map((h) => Date.parse(h.at!))) && t <= (r.backAt ? Date.parse(r.backAt) : Date.now());
  const go = async () => { if (!(await save({ id: r.id, version: r.version, kind: 'ticket', ticketNumber: number, happenedAt: at, amountMinor: minor, files: files.map((f) => f.file) }))) return; toast.success('Ticket added.'); onClose(); };
  return (
    <RSheet title="Add ticket" about={who(r)} icon={Ticket} tone="amber" busy={busy} onClose={onClose} testId="add-ticket"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !number.trim() || minor <= 0 || !had} onClick={() => void go()}><Busy on={busy}>Add ticket</Busy></button></>}>
      <MorePhotos files={files} onChange={setFiles} label="Photo of the ticket" />
      <TextField label="Ticket number" value={number} onChange={setNumber} maxLength={60} error={error?.field === 'ticketNumber' ? error.message : null} />
      <WhenField label="Date of the offence" value={at} onChange={setAt} error={error?.field === 'happenedAt' ? error.message : null} />
      <MoneyField label="Amount" value={amount} onChange={setAmount} error={error?.field === 'amountMinor' ? error.message : null} />
      <Note role="status" tone={had ? 'emerald' : 'rose'}>{had ? `${r.renter.name} had the car then` : `${r.renter.name} didn't have the car then`}</Note>
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}

export function EnterCost({ chargeId, about, photos, onClose }: { chargeId: string; about: string; photos: Photo[]; onClose: () => void }) {
  const [amount, setAmount] = useState(''), [none, setNone] = useState(false), [reason, setReason] = useState('');
  const { save, busy, error } = useSave('enter_cost');
  const minor = none ? 0 : minorOf(amount) ?? 0;
  const go = async () => { if (!(await save({ chargeId, amountMinor: minor, reason: reason || (none ? 'No cost' : '') }))) return; toast.success(none ? 'Taken off the list.' : 'Cost added to the rental.'); onClose(); };
  return (
    <RSheet title="Enter cost" about={about} icon={Coins} tone="amber" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || (!none && minor <= 0)} onClick={() => void go()}><Busy on={busy}>Save</Busy></button></>}>
      <PhotoRow photos={photos} />
      {none ? null : <MoneyField label="Damage cost" value={amount} onChange={setAmount} error={error?.field === 'amountMinor' ? error.message : null} />}
      <label className="flex min-h-12 cursor-pointer items-center gap-3 text-[15px] font-semibold"><input type="checkbox" checked={none} onChange={(e) => setNone(e.target.checked)} className="h-5 w-5 accent-[#4f46e5]" />Nothing to charge</label>
      <ReasonField label="Note" needed={false} value={reason} onChange={setReason} picks={[]} />
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}
export const PhotoRow = ({ photos }: { photos: Photo[] }) => (photos.length ? <div className="flex flex-wrap gap-2.5">{photos.map((p, i) => <a key={p.id} href={p.fileUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open photo ${i + 1}`} className="block h-20 w-20 overflow-hidden rounded-2xl border border-[#e2e6f0] bg-[#f5f6fb]"><SavedPhoto src={p.fileUrl} alt="" className="h-full w-full object-cover" /></a>)}</div> : null);

export function UseDeposit({ rental: r, onClose }: P) {
  const most = Math.max(0, Math.min(r.money.depositHeldMinor, r.money.owedMinor)), [amount, setAmount] = useState(typedOf(most));
  const { save, busy, error } = useSave('deposit_use');
  const minor = minorOf(amount) ?? 0;
  const go = async () => { if (!(await save({ id: r.id, version: r.version, amountMinor: minor }))) return; toast.success(`${money(minor)} paid from the deposit.`); onClose(); };
  return (
    <RSheet title="Use deposit" about={who(r)} icon={ShieldCheck} tone="violet" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || minor <= 0 || minor > most} onClick={() => void go()}><Busy on={busy}>Use {money(minor)}</Busy></button></>}>
      <div className="space-y-2 rounded-2xl bg-[#f5f6fb] p-4"><Row label="Owes">{money(r.money.owedMinor)}</Row><Row label="Deposit held">{money(r.money.depositHeldMinor)}</Row></div>
      <MoneyField label="Use" value={amount} onChange={setAmount} error={minor > most ? `The most is ${money(most)}.` : null} />
      <Row label="Deposit left">{money(r.money.depositHeldMinor - minor)}</Row>
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function WriteOff({ rental: r, onClose }: P) {
  const [reason, setReason] = useState('');
  const { save, busy, error } = useSave('write_off');
  const go = async () => { if (!(await save({ id: r.id, version: r.version, reason }))) return; toast.success('Written off.'); onClose(); };
  return (
    <RSheet title="Write off" about={who(r)} icon={ArrowLeftRight} tone="rose" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Keep it owed</button><button type="button" className={dangerBtn} disabled={busy || !reason.trim()} onClick={() => void go()}><Busy on={busy}>Write off {money(r.money.owedMinor)}</Busy></button></>}>
      <p className="text-[15px] leading-6 text-[#334155]">The renter no longer owes this. It shows as a loss in your statements.</p>
      <ReasonField value={reason} onChange={setReason} picks={["Can't reach them", 'Agreed with the renter', 'Too small to chase']} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}

export function SettleSheet({ rental: r, onClose }: P) {
  // What is still owed comes off the deposit first, as the server does it.
  const paid = Math.max(0, -r.money.owedMinor), owes = Math.max(0, r.money.owedMinor), held = r.money.depositHeldMinor, short = Math.max(0, owes - held), all = Math.max(0, paid + held - owes), agreed = r.status === 'cancelled' ? r.cancelFeeMinor : r.noShowFeeMinor, most = Math.min(all, agreed);
  const [fee, setFee] = useState(typedOf(most)), [how, setHow] = useState(noPaid), [reason, setReason] = useState('');
  const { save, busy, error } = useSave('settle');
  const keep = minorOf(fee || '0') ?? 0, back = all - keep;
  const go = async () => { if (!(await save({ id: r.id, version: r.version, keepMinor: keep, reason: reason || (keep < most ? '' : 'Agreed fee'), ...paidData(how) }))) return; toast.success('Settled and closed.'); onClose(); };
  return (
    <RSheet title={`Settle ${rNumber(r.number)}`} about={`${r.renter.name} · ${r.status === 'cancelled' ? 'Cancelled' : 'Not picked up'}`} icon={Scale} busy={busy} onClose={onClose} testId="settle"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || short > 0 || keep > most || (back > 0 && !paidReady(how))} onClick={() => void go()}><Busy on={busy}>{back > 0 ? `Give back ${money(back)}` : 'Settle'}</Busy></button></>}>
      <div className="space-y-2.5 rounded-2xl bg-[#f5f6fb] p-4"><Row label="Paid">{money(paid)}</Row>{held ? <Row label="Deposit held">{money(held)}</Row> : null}{owes ? <Row label="Still owes">{money(-owes)}</Row> : null}<Row label="Agreed fee">{money(agreed)}</Row><Row label="Fee kept">{money(-keep)}</Row><div className="border-t border-[#dfe3f0] pt-2"><Row label="Give back" big>{money(back)}</Row></div></div>
      {short ? <Note tone="rose">{money(short)} is more than the deposit. Take payment first.</Note> : null}
      {agreed ? <MoneyField label="Fee to keep" value={fee} onChange={setFee} error={keep > most ? `The most is ${money(most)}.` : null} /> : null}
      {back > 0 ? <HowPaid give label="How it goes back" value={how} onChange={setHow} /> : null}
      <ReasonField needed={false} label="Note" value={reason} onChange={setReason} picks={[]} />
      <Problem fail={error} onRetry={() => void go()} />
    </RSheet>
  );
}
