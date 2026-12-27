import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { accessIcon, accessName, accessWhat, date, lastHere } from '../lib/format';
import { useMe, useSave } from '../lib/session';
import type { Access } from '../lib/types';
import { useSheet } from '../lib/url';
import { Page } from '../frame';
import { AccessTag, Avatar, Button, Choice, Icon, Problem, Tag, TextField, Tip } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { ListState } from '../ui/states';

type Person = { id: string; name: string; email: string; access: Access; you: boolean; /** Given in Dominion: changed only there. */ fixed: boolean; secondStep: boolean; lastHere: string | null };
type Invited = { id: string; email: string; access: Access; endsAt: string; ended: boolean; sent: boolean };
const ALL: Access[] = ['owner', 'support', 'viewer'];
const AccessChoices = ({ value, onPick }: { value: Access | null; onPick: (a: Access) => void }) => <fieldset className="flex flex-col gap-3"><legend className="mb-2 text-[14px] font-semibold">What can they do?</legend>{ALL.map((a) => <Choice key={a} group="access" icon={accessIcon[a]} on={value === a} onPick={() => onPick(a)} title={accessName[a]} detail={accessWhat[a]} />)}</fieldset>;

export function Staff() {
  const { isOwner } = useMe(); const phone = usePhone(); const online = useOnline(); const toast = useToast(); const { sheet, open, close } = useSheet();
  const q = useQuery({ queryKey: ['admin', 'staff'], queryFn: ({ signal }) => api<{ people: Person[]; invites: Invited[] }>('/explorer/plug-admin/staff', { signal }) }); const people = q.data?.people ?? []; const invites = q.data?.invites ?? [];
  const again = useSave<Invited, { emailSent: boolean }>((i, key) => api(`/explorer/plug-admin/staff/invites/${i.id}/resend`, { method: 'POST', key }), (r, i) => toast(r.emailSent ? `Sent to ${i.email}` : "The email didn't go out. Try again.", !r.emailSent));
  const [kind, id] = (sheet ?? '').split(':'); const person = people.find((p) => p.id === id); const invite = invites.find((i) => i.id === id);
  const second = (p: Person) => (p.secondStep ? <Tag look="ok" icon="check_circle">{phone ? 'Second step on' : 'On'}</Tag> : <Tag look="low" icon="schedule">{phone ? 'No second step yet' : 'Not yet'}</Tag>);
  const last = (p: Person) => (p.you ? 'Now' : lastHere(p.lastHere));
  const dots = (p: Person) => (!isOwner || p.you ? null : p.fixed ? <Tip label={`About ${p.name}`}>{p.name}'s access is given in Dominion. Change it there.</Tip> : <Menu label={`More for ${p.name}`} items={[{ label: 'Change access', icon: 'key', onPick: () => open(`change:${p.id}`) }, { label: 'Remove', icon: 'person_remove', danger: true, onPick: () => open(`remove:${p.id}`) }]} />);
  const state = (i: Invited) => (i.ended ? <Tag look="out" icon="timer_off">Ended</Tag> : i.sent ? <Tag look="low" icon="mail">Invited</Tag> : <Tag look="out" icon="error">Not sent</Tag>);
  const inviteButtons = (i: Invited) => (isOwner ? <><Button disabled={!online || again.busy} onClick={() => void again.run(i)}>Send again</Button><Button disabled={!online} onClick={() => open(`cancel:${i.id}`)}>Cancel invite</Button></> : null);
  const ends = (i: Invited) => `${i.ended ? 'Ended' : 'Ends'} ${date(i.endsAt)}`; const letter = <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised text-primary"><Icon name="mail" size={22} /></span>;
  return (
    <Page title="Staff" back={phone ? '/more' : undefined} foot={isOwner ? <Button look="primary" icon="add" disabled={!online} onClick={() => open('invite')}>Invite</Button> : null}>
      <ListState q={q} what="staff" rows={people.length} empty={null}>
        {phone ? <ul className="flex flex-col gap-3">
          {people.map((p) => <li key={p.id} data-testid="person" className="card p-4"><div className="flex items-center gap-3"><Avatar name={p.name} /><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 font-semibold">{p.name}{p.you ? <Tag>You</Tag> : null}</span><span className="block truncate text-[14px] text-muted">{p.email}</span></span>{dots(p)}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3"><AccessTag access={p.access} />{second(p)}<span className="ml-auto text-[14px] text-muted">{last(p)}</span></div></li>)}
          {invites.map((i) => <li key={i.id} data-testid="invite" className="card flex flex-col gap-3 p-4"><div className="flex items-center gap-3">{letter}<span className="min-w-0 flex-1"><span className="block break-words font-semibold">{i.email}</span><span className="mt-1.5 flex flex-wrap items-center gap-2"><AccessTag access={i.access} />{state(i)}<span className="text-[14px] text-muted">{ends(i)}</span></span></span></div>{isOwner ? <div className="flex gap-3 *:flex-1">{inviteButtons(i)}</div> : null}</li>)}
        </ul> : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Name</th><th>Access</th><th>Second step</th><th>Last here</th><th><span className="sr-only">More</span></th></tr></thead><tbody>
          {people.map((p) => <tr key={p.id} data-testid="person"><td><span className="flex items-center gap-3"><Avatar name={p.name} /><span className="min-w-0"><span className="flex flex-wrap items-center gap-2 font-semibold">{p.name}{p.you ? <Tag>You</Tag> : null}</span><span className="block break-all text-[14px] text-muted">{p.email}</span></span></span></td><td><AccessTag access={p.access} /></td><td>{second(p)}</td><td className="whitespace-nowrap">{last(p)}</td><td className="text-right">{dots(p)}</td></tr>)}
          {invites.map((i) => <tr key={i.id} data-testid="invite"><td><span className="flex items-center gap-3">{letter}<span className="min-w-0 break-all font-semibold">{i.email}</span></span></td><td><AccessTag access={i.access} /></td><td>{state(i)}</td><td className="whitespace-nowrap">{ends(i)}</td><td><span className="flex justify-end gap-2 max-lg:flex-col">{inviteButtons(i)}</span></td></tr>)}
        </tbody></table></div>}
        {again.error ? <Problem>{again.error.message}</Problem> : null}
      </ListState>
      {kind === 'invite' && isOwner ? <InviteSheet onClose={close} /> : null}
      {kind === 'change' && person && isOwner ? <ChangeSheet p={person} onClose={close} /> : null}
      {kind === 'remove' && person && isOwner ? <RemoveSheet p={person} onClose={close} /> : null}
      {kind === 'cancel' && invite && isOwner ? <CancelSheet i={invite} onClose={close} /> : null}
    </Page>
  );
}
function InviteSheet({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState(''); const [access, setAccess] = useState<Access>('support'); const [tried, setTried] = useState(false); const toast = useToast(); const good = /^\S+@\S+\.\S+$/.test(email.trim());
  const save = useSave<void, { emailSent: boolean }>((_a, key) => api('/explorer/plug-admin/staff/invite', { method: 'POST', key, body: { email: email.trim(), access } }), (r) => { onClose(); toast(r.emailSent ? `Invite sent to ${email.trim()}` : "The invite is saved, but the email didn't go out. Tap Send again.", !r.emailSent); });
  return <Sheet title="Invite someone" thing="staff" onClose={onClose} onSubmit={() => { setTried(true); if (good) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy}>Send invite</Button></>}>
    <TextField data-autofocus label="Email" type="email" inputMode="email" autoComplete="off" maxLength={254} value={email} onChange={(e) => { setEmail(e.target.value); save.setError(null); }} error={tried && !good ? 'Check this email.' : null} /><AccessChoices value={access} onPick={setAccess} />{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
function ChangeSheet({ p, onClose }: { p: Person; onClose: () => void }) {
  const [access, setAccess] = useState(p.access); const toast = useToast(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/staff/${p.id}`, { method: 'PATCH', key, body: { access } }), () => { onClose(); toast(`${p.name} is ${accessName[access]} now`); });
  return <Sheet title={`Change ${p.name}`} thing="staff" onClose={onClose} onSubmit={() => (access === p.access ? onClose() : void save.run())} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy}>Save</Button></>}><AccessChoices value={access} onPick={setAccess} />{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
function RemoveSheet({ p, onClose }: { p: Person; onClose: () => void }) {
  const toast = useToast(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/staff/${p.id}`, { method: 'DELETE', key }), () => { onClose(); toast(`${p.name} is removed`); });
  return <Sheet title={`Remove ${p.name}?`} thing="stop" onClose={onClose} onSubmit={() => void save.run()} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={save.busy}>Remove</Button></>}><p>They can't open Roam Plug Admin any more. Their Roam Plug account stays.</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
function CancelSheet({ i, onClose }: { i: Invited; onClose: () => void }) {
  const toast = useToast(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/staff/invites/${i.id}`, { method: 'DELETE', key }), () => { onClose(); toast('Invite cancelled'); });
  return <Sheet title="Cancel this invite?" thing="stop" onClose={onClose} onSubmit={() => void save.run()} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={save.busy}>Cancel invite</Button></>}><p>The link sent to <span className="font-semibold">{i.email}</span> stops working.</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
