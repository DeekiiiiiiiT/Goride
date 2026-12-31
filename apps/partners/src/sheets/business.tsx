import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { date, isoDay, roleName, statusName, yearFrom } from '../lib/format';
import { useHome } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import { SECTIONS, type SectionKey } from '../lib/sections';
import type { Member, Role } from '../lib/types';
import { Button, cx, Field, Icon, IconTile, Notice, OptionCard, TextField } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';

type P = { onClose: () => void };
const useRoleFacts = (): Record<Role, string> => {
  const { sells } = useBusiness();
  return { owner: 'Everything, including shops, staff and business details', manager: sells ? 'Stock, prices, costs, counts, undo and stock lists' : 'Services, prices and how Roam Plug is going', staff: sells ? 'Sell, receive stock and take returns' : 'The work in the shop' };
};
export function BusinessesSheet({ onClose }: P) {
  const { me, business, pickBusiness } = useBusiness(); const nav = useNavigate(); const toast = useToast();
  return (
    <Sheet title="Your businesses" icon="storefront" onClose={onClose}>
      <ul className="flex flex-col gap-2.5">{me.businesses.map((b) => { const on = b.id === business.id; return (
        <li key={b.id}><button type="button" aria-current={on || undefined} onClick={() => { if (on) { onClose(); return; } pickBusiness(b.id); nav('/', { replace: true }); toast(b.name); }} className={cx('card flex min-h-16 w-full items-center gap-3 p-3 text-left', on ? 'card-hero' : 'hover:border-control')}>
          <IconTile name="storefront" /><span className="min-w-0 flex-1"><span className="block font-semibold">{b.name}</span><span className={`flex items-center gap-1.5 text-[13px] ${b.status === 'approved' ? 'text-success' : b.status === 'waiting' ? 'text-warning' : b.status === 'suspended' ? 'text-danger' : 'text-muted'}`}><Icon name="circle" fill size={8} />{roleName[b.role]} · {statusName[b.status]}</span></span>{on ? <Icon name="check_circle" fill size={24} className="text-primary" /> : null}</button></li>); })}</ul>
      <Button icon="add" onClick={() => nav('/join', { replace: true })}>Add a business</Button>
    </Sheet>
  );
}
export function InviteSheet({ onClose }: P) {
  const roleFacts = useRoleFacts(); const { path } = useBusiness(); const toast = useToast(); const [email, setEmail] = useState(''); const [role, setRole] = useState<'manager' | 'staff'>('staff'); const [tried, setTried] = useState(false);
  const save = useSave<void, { emailSent: boolean }>((_a, key) => api(path('/invites'), { method: 'POST', key, body: { email: email.trim(), role } }), (r) => { onClose(); toast(r.emailSent ? `Invite sent to ${email.trim()}` : "The invite is saved, but the email didn't send. Try Resend.", !r.emailSent); });
  const ok = /^\S+@\S+\.\S+$/.test(email.trim());
  return (
    <Sheet title="Invite someone" icon="person_add" onClose={onClose} onSubmit={() => { setTried(true); if (ok) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" icon="send" busy={save.busy}>Send invite</Button></>}>
      <TextField data-autofocus label="Email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} error={tried && !ok ? 'Enter their email.' : save.error?.fieldErrors.email} />
      <Field label="Role">{() => <div className="flex flex-col gap-2">{(['manager', 'staff'] as const).map((r) => <OptionCard key={r} group="role" on={role === r} onPick={() => setRole(r)} title={roleName[r]} detail={roleFacts[r]} />)}</div>}</Field>
      <p className="text-[13px] text-muted">The link works for 7 days.</p>
      {save.error && !save.error.fieldErrors.email ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
export function RoleSheet({ member, onClose }: P & { member: Member }) {
  const roleFacts = useRoleFacts(); const { path } = useBusiness(); const toast = useToast(); const [role, setRole] = useState(member.role);
  const save = useSave<void>((_a, key) => api(path(`/people/${member.id}`), { method: 'PATCH', key, body: { role } }), () => { onClose(); toast(`${member.name} is now ${role === 'owner' ? 'an owner' : role === 'manager' ? 'a manager' : 'staff'}`); }, { me: true });
  return (
    <Sheet title="Change role" icon="badge" onClose={onClose} onSubmit={() => role !== member.role && void save.run()} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={role === member.role}>Save role</Button></>}>
      <p className="font-semibold">{member.name}</p>
      <div className="flex flex-col gap-2">{(['owner', 'manager', 'staff'] as Role[]).map((r) => <OptionCard key={r} group="role" on={role === r} onPick={() => setRole(r)} title={roleName[r]} detail={roleFacts[r]} />)}</div>
      {role === 'owner' && member.role !== 'owner' ? <Notice>Make {member.name} an owner? They can do everything you can.</Notice> : null}
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
function Confirm({ title, icon, text, action, busy, error, disabled, onClose, run }: P & { title: string; icon: string; text: string; action: string; busy: boolean; error: { message: string } | null; disabled?: boolean; run: () => void }) {
  return <Sheet title={title} icon={icon} danger onClose={onClose} onSubmit={run} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={busy} disabled={disabled}>{action}</Button></>}><p>{text}</p>{error ? <Notice look="out">{error.message}</Notice> : null}</Sheet>;
}
export function RemoveSheet({ member, onClose }: P & { member: Member }) {
  const { path, business } = useBusiness(); const toast = useToast();
  const save = useSave<void>((_a, key) => api(path(`/people/${member.id}`), { method: 'DELETE', key }), () => { onClose(); if (!member.isMe) toast(`${member.name} was removed`); }, { me: member.isMe });
  return <Confirm onClose={onClose} title={member.isMe ? 'Leave this business?' : `Remove ${member.name}?`} icon="person_remove" text={member.isMe ? `You lose access to ${business.name} straight away.` : 'They lose access straight away. The moves they made are kept.'} action={member.isMe ? 'Leave' : 'Remove'} busy={save.busy} error={save.error} run={() => void save.run()} />;
}
export function RevokeSheet({ id, email, onClose }: P & { id: string; email: string }) {
  const { path } = useBusiness(); const toast = useToast(); const save = useSave<void>((_a, key) => api(path(`/invites/${id}`), { method: 'DELETE', key }), () => { onClose(); toast('Invite cancelled'); });
  return <Confirm onClose={onClose} title="Cancel this invite?" icon="mail" text={`The link sent to ${email} stops working.`} action="Cancel invite" busy={save.busy} error={save.error} run={() => void save.run()} />;
}
/** Off hides it from customers. Everything set up is kept. */
export function SectionOffSheet({ section, onClose }: P & { section: SectionKey }) {
  const { path, canSave } = useBusiness(); const toast = useToast(); const name = SECTIONS.find((s) => s.key === section)!.name;
  const save = useSave<void>((_a, key) => api(path(`/sections/${section}`), { method: 'PUT', key, body: { on: false } }), () => { onClose(); toast(`${name} is off`); }, { me: true });
  return <Confirm onClose={onClose} title={`Turn off ${name}?`} icon="visibility_off" text={section === 'auto_parts' ? 'Customers stop seeing your stock. It is all kept, and you can turn this on again.' : "Customers can't find you as a mechanic. Everything is kept, and you can turn this on again."} action="Turn off" busy={save.busy} disabled={!canSave} error={save.error} run={() => void save.run()} />;
}
export function CloseShopSheet({ id, name, onClose }: P & { id: string; name: string }) {
  const { path, canSave } = useBusiness(); const toast = useToast(); const nav = useNavigate(); const counting = !!useHome(id).data?.count;
  const save = useSave<void>((_a, key) => api(path(`/shops/${id}/close`), { method: 'POST', key, body: {} }), () => { nav('/shops', { replace: true }); toast(`${name} is closed`); }, { me: true });
  return <Confirm onClose={onClose} title={`Close ${name}?`} icon="storefront" text={`Its history is kept. You can't close a shop that still has stock.${counting ? " The count that's running will be thrown away." : ''}`} action="Close shop" busy={save.busy} disabled={!canSave} error={save.error} run={() => void save.run()} />;
}
export function CloseBusinessSheet({ onClose }: P) {
  const { business, canSave } = useBusiness(); const { open } = useActions(); const nav = useNavigate(); const [name, setName] = useState('');
  const save = useSave<void>((_a, key) => api(`/b/${business.id}/close`, { method: 'POST', key, body: { name } }), () => nav('/', { replace: true }), { me: true });
  const ok = name.trim() === business.name;
  return (
    <Sheet title="Close this business?" icon="lock" danger onClose={onClose} onSubmit={() => ok && canSave && void save.run()} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={save.busy} disabled={!ok || !canSave}>Close business</Button></>}>
      <p>Nobody in {business.name} can open it after this. Only Roam can open it again.</p>
      <p className="font-medium">Everything is deleted on {date(yearFrom(isoDay()), true)}. Download what you need first.</p>
      <div className="grid gap-3 md:grid-cols-2"><Button icon="download" onClick={() => open({ do: 'download', what: 'stock', closing: true })}>Download stock</Button><Button icon="download" onClick={() => open({ do: 'download', what: 'moves', closing: true })}>Download moves</Button></div>
      <TextField data-autofocus label={`Type ${business.name}`} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />{save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
