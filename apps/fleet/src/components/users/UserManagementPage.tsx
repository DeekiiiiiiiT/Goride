import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Badge } from '../ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Loader2, Mail, MoreHorizontal, PauseCircle, PlayCircle, Shield, Smartphone, Trash2, UserPlus } from 'lucide-react';
import { Skeleton } from '../ui/skeleton';
import { ListSkeleton, TableSkeletonRows } from '../ui/LoadingSkeletons';
import { toast } from 'sonner';
import { api } from '../../services/api';
import { usePermissions } from '../../hooks/usePermissions';
import { ENTERPRISE_INVITABLE_ROLES, enterpriseSeatHasPermission, resolveEnterpriseSeatRole } from '@roam/auth-client';
import { FleetTagSection } from './FleetTagSection';
import { StaffInviteBanner } from './StaffInviteBanner';
import { formatJMD } from '../../utils/formatJMD';
import { PhoneAlert, PhoneFooter, PhoneHelp, PhoneSearch, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneMore } from '../phone/PhoneMore';
import { usePhoneSections } from '../phone/PhoneSections';
import { Chip, DriverAvatar, MoneyDialog, MoneyPopup, btn, helpCls, inputCls, labelCls } from '../money/moneyLook';
import { PhoneActionSheet, type PhoneSheetAction } from '../drivers/look/PhoneActionSheet';
import { PhoneFacts, PhoneRow, PhoneRowList } from '../drivers/look/PhoneRows';
import { cn } from '../ui/utils';
import { format } from 'date-fns';

const FLEET_INVITABLE = [
  { value: 'fleet_manager', label: 'Manager', description: 'Runs day-to-day work. Cannot invite staff, change the Fleet Tag, or remove drivers.' },
  { value: 'fleet_accountant', label: 'Accountant', description: 'Sees money, reports, and exports.' },
  { value: 'fleet_viewer', label: 'Viewer', description: 'Can look at the dashboard only.' },
];

type Seat = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'suspended' | 'invited';
  lastActive: string | null;
  isOwner: boolean;
  inviteId: string | null;
  /** Mobile number for Week Reconciliation SMS alerts (WRA-31). */
  alertPhone?: string | null;
};

type Worker = {
  userId: string;
  name: string;
  email: string;
  serviceLine: 'rideshare' | 'rush_delivery';
  status: string;
  joinedAt: string;
};

const ROLE_LABEL: Record<string, string> = {
  fleet_owner: 'Owner',
  fleet_manager: 'Manager',
  fleet_accountant: 'Accountant',
  fleet_viewer: 'Viewer',
  enterprise_owner: 'Owner',
  enterprise_dispatcher: 'Dispatcher',
  enterprise_customs: 'Customs',
  enterprise_warehouse: 'Warehouse',
  enterprise_finance: 'Finance',
  enterprise_viewer: 'Viewer',
  driver: 'Driver',
  courier: 'Courier',
};

function roleLabel(role: string) {
  return ROLE_LABEL[role] || 'No dashboard access';
}

function namedPerson(id: unknown, seats: Seat[]) {
  const seat = seats.find((s) => s.id === String(id || ''));
  return seat?.name || 'Someone';
}

function activitySentence(event: Record<string, unknown>, seats: Seat[]) {
  const who = namedPerson(event.actor_user_id, seats);
  const whom = namedPerson(event.target_user_id, seats);
  const lines: Record<string, string> = {
    'team.staff.invited': `${who} invited ${whom}`,
    'team.staff.accepted': `${whom} accepted their invite`,
    'team.staff.role_changed': `${who} changed ${whom}'s role`,
    'team.staff.suspended': `${who} suspended ${whom}`,
    'team.staff.reactivated': `${who} turned ${whom}'s access back on`,
    'team.staff.removed': `${who} removed ${whom}`,
    'team.staff.reset_email': `${who} sent ${whom} a password reset`,
    'team.staff.invite_revoked': `${who} cancelled an invite`,
    'team.staff.invite_resent': `${who} sent the invite again`,
    'team.staff.alert_phone_set': `${who} set ${whom}'s mobile number for alerts`,
    'team.staff.alert_phone_cleared': `${who} removed ${whom}'s mobile number for alerts`,
  };
  return lines[String(event.action || '')] || 'Team update';
}

export function UserManagementPage({ productLine = 'fleet' }: { productLine?: 'fleet' | 'enterprise' }) {
  const { can, jwtRole } = usePermissions();
  const invitable = productLine === 'enterprise' ? [...ENTERPRISE_INVITABLE_ROLES] : FLEET_INVITABLE;
  const canInvite = productLine === 'enterprise'
    ? enterpriseSeatHasPermission(resolveEnterpriseSeatRole(jwtRole), 'ops.team.manage')
    : can('users.invite');
  const canEditRole = productLine === 'enterprise'
    ? enterpriseSeatHasPermission(resolveEnterpriseSeatRole(jwtRole), 'ops.team.manage')
    : can('users.edit_role');
  const canRemove = can('users.remove');
  const canReset = can('users.send_reset_email');
  const canSuspend = can('users.suspend');
  const canWorkforceRemove = can('workforce.remove');
  const canPause = can('workforce.pause');

  const onPhone = usePhoneFrame() !== null;
  const [seats, setSeats] = useState<Seat[]>([]);
  const [invites, setInvites] = useState<Seat[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const [pendingJoins, setPendingJoins] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fetchLoading, setFetchLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ name: '', email: '', role: invitable[0]?.value || 'fleet_viewer' });
  const [roleTarget, setRoleTarget] = useState<Seat | null>(null);
  const [newRole, setNewRole] = useState('');
  const [removeTarget, setRemoveTarget] = useState<Seat | null>(null);
  const [phoneTarget, setPhoneTarget] = useState<Seat | null>(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [endTarget, setEndTarget] = useState<Worker | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [blockers, setBlockers] = useState<Array<{ label: string; amount?: number }>>([]);
  const [checkFailed, setCheckFailed] = useState(false);

  const load = async () => {
    setFetchLoading(true);
    setLoadError(null);
    try {
      const directory = await api.getTeamDirectory();
      setSeats((directory.seats || []) as Seat[]);
      setInvites((directory.invites || []) as Seat[]);
      if (productLine === 'fleet') {
        const [workforce, audit, joins] = await Promise.all([
          api.getWorkforceMembers().catch((err) => {
            setLoadError(err instanceof Error ? err.message : 'Could not load drivers and couriers');
            return { members: [] };
          }),
          api.getTeamAudit().catch(() => ({ events: [] })),
          api.getJoinRequests('pending').catch(() => ({ requests: [] })),
        ]);
        setWorkers((workforce.members || []) as Worker[]);
        setEvents(audit.events || []);
        setPendingJoins((joins.requests || []).length);
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the team');
      setSeats([]);
      setInvites([]);
    } finally {
      setFetchLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  const staffRows = useMemo(() => {
    const rows = [...seats, ...invites];
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.name} ${r.email} ${r.role}`.toLowerCase().includes(q));
  }, [seats, invites, query]);

  const parts = usePhoneSections('Team', [
    { id: 'staff', label: fetchLoading ? 'Staff' : `Staff (${seats.length + invites.length})` },
    ...(productLine === 'fleet'
      ? [
          { id: 'workforce', label: fetchLoading ? 'Drivers' : `Drivers (${workers.length})` },
          { id: 'requests', label: pendingJoins > 0 ? `Join Requests (${pendingJoins})` : 'Join Requests' },
          { id: 'activity', label: 'Activity' },
        ]
      : []),
  ]);
  const [menu, setMenuState] = useState<{ title: string; actions: PhoneSheetAction[] } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const setMenu = (next: { title: string; actions: PhoneSheetAction[] }) => { setMenuState(next); setMenuOpen(true); };

  const sendInvite = (e: React.FormEvent) => {
    e.preventDefault();
    void run('invite', async () => {
      const result = await api.teamInvite(inviteForm);
      toast.success(result.message || `Invite emailed to ${inviteForm.email}`);
      setInviteOpen(false);
    });
  };
  const saveRole = () => roleTarget && void run('role', async () => { await api.updateTeamMemberRole(roleTarget.id, newRole); setRoleTarget(null); toast.success('Role updated'); });
  const savePhone = () => phoneTarget && void run('phone', async () => {
    const res = await api.setStaffAlertPhone(phoneTarget.id, phoneDraft);
    setPhoneTarget(null);
    toast.success(res.alertPhone ? `Saved ${res.alertPhone}` : 'Mobile number removed');
  });
  const removeSeat = () => removeTarget && void run('remove', async () => { await api.removeTeamMember(removeTarget.id); setRemoveTarget(null); toast.success('Removed from team'); });
  const endOff = busy === 'end' || checkFailed || (blockers.length > 0 && confirmName.trim().toLowerCase() !== (endTarget?.name || '').trim().toLowerCase());
  const endWorker = () => endTarget && void run('end', async () => {
    await api.endWorkforceMember(endTarget.userId, { confirmName, serviceLine: endTarget.serviceLine });
    setEndTarget(null);
    toast.success('Removed from fleet');
  });

  const pendingJoinsLabel = pendingJoins > 0 ? `Join Requests (${pendingJoins})` : 'Join Requests';

  if (onPhone) {
    const day = (iso: string | null) => (iso ? format(new Date(iso), 'd MMM yyyy') : '—');
    const emptyCard = (title: string, body: string) => (
      <div className="rounded-[20px] border border-[#eef0f6] bg-white px-5 py-8 text-center shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]">
        <p className="text-[16px] font-semibold text-[#0b1026]">{title}</p>
        <p className="mt-1 text-[14px] text-[#64748b]">{body}</p>
      </div>
    );
    const skeleton = <ListSkeleton rows={5} itemClassName="h-[72px] rounded-[20px]" className="space-y-2.5" />;
    const statusChip = (status: string) => (
      <Chip tone={status === 'active' ? 'emerald' : status === 'invited' ? 'indigo' : 'amber'}>{status.charAt(0).toUpperCase() + status.slice(1)}</Chip>
    );
    const openPhone = (m: Seat) => { setPhoneTarget(m); setPhoneDraft(m.alertPhone || ''); };
    const act = (m: Seat, work: () => Promise<unknown>, done: string) => () => void run(m.id, async () => { await work(); toast.success(done); });
    const staffActions = (m: Seat): PhoneSheetAction[] => {
      const list: PhoneSheetAction[] = [];
      if (m.isOwner) {
        if (canEditRole) list.push({ key: 'phone', label: 'Mobile number for alerts', icon: <Smartphone className="h-5 w-5" />, onSelect: () => openPhone(m) });
        return list;
      }
      if (m.status === 'invited' && canInvite) {
        list.push(
          { key: 'resend', label: 'Resend invite', icon: <Mail className="h-5 w-5" />, disabled: busy === m.id, onSelect: act(m, () => api.resendStaffInvite(m.inviteId || ''), 'Invite resent') },
          { key: 'revoke', label: 'Revoke invite', icon: <Trash2 className="h-5 w-5" />, danger: true, onSelect: act(m, () => api.revokeStaffInvite(m.inviteId || ''), 'Invite revoked') },
        );
      }
      if (m.status === 'active' && canEditRole) {
        list.push(
          { key: 'role', label: 'Change role', icon: <Shield className="h-5 w-5" />, onSelect: () => { setRoleTarget(m); setNewRole(m.role); } },
          { key: 'phone', label: 'Mobile number for alerts', icon: <Smartphone className="h-5 w-5" />, onSelect: () => openPhone(m) },
        );
      }
      if (m.status === 'active' && canReset) list.push({ key: 'reset', label: 'Send password reset email', icon: <Mail className="h-5 w-5" />, onSelect: act(m, () => api.sendStaffResetEmail(m.id), 'Reset email sent') });
      if (m.status === 'active' && canSuspend) list.push({ key: 'suspend', label: 'Suspend', icon: <PauseCircle className="h-5 w-5" />, onSelect: act(m, () => api.setStaffStatus(m.id, 'suspended'), 'Seat suspended') });
      if (m.status === 'suspended' && canSuspend) list.push({ key: 'reactivate', label: 'Reactivate', icon: <PlayCircle className="h-5 w-5" />, onSelect: act(m, () => api.setStaffStatus(m.id, 'active'), 'Seat active again') });
      if (m.status !== 'invited' && canRemove) list.push({ key: 'remove', label: 'Remove from team', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true, onSelect: () => setRemoveTarget(m) });
      return list;
    };
    const workerActions = (w: Worker): PhoneSheetAction[] => {
      const list: PhoneSheetAction[] = [];
      if (canPause && w.status === 'active') list.push({ key: 'pause', label: 'Pause in this fleet', icon: <PauseCircle className="h-5 w-5" />, disabled: busy === w.userId, onSelect: () => void run(w.userId, async () => { await api.pauseWorkforceMember(w.userId, w.serviceLine); toast.success('Paused in this fleet'); }) });
      if (canPause && w.status === 'paused') list.push({ key: 'resume', label: 'Resume', icon: <PlayCircle className="h-5 w-5" />, disabled: busy === w.userId, onSelect: () => void run(w.userId, async () => { await api.resumeWorkforceMember(w.userId, w.serviceLine); toast.success('Resumed'); }) });
      if (canWorkforceRemove) list.push({ key: 'end', label: 'Remove from fleet', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: list.length ? true : undefined, onSelect: () => { setEndTarget(w); setConfirmName(''); setBlockers([]); setCheckFailed(false); void api.offboardingCheck(w.userId).then((r) => setBlockers(r.blockers || [])).catch(() => setCheckFailed(true)); } });
      return list;
    };
    const roleChoice = (value: string, onPick: (role: string) => void) => (
      <div role="radiogroup" aria-label="Role" className="space-y-2">
        {invitable.map((r) => {
          const on = r.value === value;
          return (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(r.value)}
              className={cn('flex min-h-[56px] w-full items-center gap-3 rounded-[16px] border-[1.5px] px-4 py-2.5 text-left', on ? 'border-[#4f46e5] bg-[#eef2ff]' : 'border-[#d7dbe8] bg-white')}
            >
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2', on ? 'border-[#4f46e5]' : 'border-[#94a3b8]')} aria-hidden>
                {on ? <span className="h-2.5 w-2.5 rounded-full bg-[#4f46e5]" /> : null}
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-[#0b1026]">{r.label}</span>
                <span className="block text-[13px] leading-[18px] text-[#64748b]">{r.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    );
    const wait = (key: string) => (busy === key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null);

    return (
      <div className="space-y-2.5">
        <StaffInviteBanner />
        {loadError ? <PhoneAlert id="team-load" tone="danger" title={loadError} actionLabel="Try again" onAction={() => void load()} /> : null}
        {parts.strip}

        {parts.show('staff') ? (
          <>
            <PhoneSearch value={query} onChange={setQuery} label="Search staff">{null}</PhoneSearch>
            <PhoneHelp>
              {invitable.map((r) => <p key={r.value}><strong>{r.label}.</strong> {r.description}</p>)}
            </PhoneHelp>
            {canInvite ? (
              <PhoneFooter>
                <button type="button" className={`${btn.primary} w-full`} onClick={() => setInviteOpen(true)}>
                  <UserPlus className="h-4 w-4" aria-hidden />
                  Invite staff
                </button>
              </PhoneFooter>
            ) : null}
            {fetchLoading ? skeleton : staffRows.length === 0 ? (
              query.trim() ? emptyCard('No one found', 'Try another name or email.') : emptyCard('No staff yet', 'Invite someone who works for your company.')
            ) : (
              <PhoneMore rows={staffRows} step={10}>{(rows) => (
                <PhoneRowList label="Staff">
                  {rows.map((m) => {
                    const actions = staffActions(m);
                    return (
                      <PhoneRow
                        key={m.id}
                        lead={<DriverAvatar id={m.id} name={m.name} size={40} />}
                        title={m.name}
                        sub={<><span className="block">{roleLabel(m.role)}{m.lastActive ? ` · active ${day(m.lastActive)}` : ''}</span>{m.email && m.email !== m.name ? <span className="block break-all">{m.email}</span> : null}{m.alertPhone ? <span className="block">Alerts by text: {m.alertPhone}</span> : null}</>}
                        chip={m.status === 'active' ? undefined : statusChip(m.status)}
                        onMore={actions.length ? () => setMenu({ title: m.name, actions }) : undefined}
                        moreLabel="Staff actions"
                      />
                    );
                  })}
                </PhoneRowList>
              )}</PhoneMore>
            )}
          </>
        ) : null}

        {parts.show('workforce') ? (
          <>
            <PhoneHelp>Actions here end or pause a driver&apos;s work with your fleet. They do not change their login.</PhoneHelp>
            <FleetTagSection mode="tag" />
            {fetchLoading ? skeleton : workers.length === 0 ? emptyCard('No drivers yet', 'Share your Fleet Tag so they can ask to join.') : (
              <PhoneMore rows={workers} step={10}>{(rows) => (
                <PhoneRowList label="Drivers and couriers">
                  {rows.map((w) => {
                    const actions = workerActions(w);
                    return (
                      <PhoneRow
                        key={`${w.userId}-${w.serviceLine}`}
                        lead={<DriverAvatar id={w.userId} name={w.name} size={40} />}
                        title={w.name}
                        sub={<><span className="block">{w.serviceLine === 'rush_delivery' ? 'Courier' : 'Driver'} · joined {day(w.joinedAt)}</span>{w.email && w.email !== w.name ? <span className="block break-all">{w.email}</span> : null}</>}
                        chip={w.status === 'active' ? undefined : statusChip(w.status)}
                        onMore={actions.length ? () => setMenu({ title: w.name, actions }) : undefined}
                        moreLabel={`Actions for ${w.name}`}
                      />
                    );
                  })}
                </PhoneRowList>
              )}</PhoneMore>
            )}
          </>
        ) : null}

        {parts.show('requests') ? <FleetTagSection mode="requests" /> : null}

        {parts.show('activity') ? (
          fetchLoading ? skeleton : events.length === 0 ? emptyCard('No team activity yet', 'Invites and role changes show here.') : (
            <PhoneMore rows={events} step={10}>{(rows) => (
              <PhoneRowList label="Team activity">
                {rows.map((event) => (
                  <PhoneRow key={String(event.id)} title={activitySentence(event, seats)} sub={event.created_at ? format(new Date(String(event.created_at)), 'd MMM yyyy, h:mm a') : undefined} />
                ))}
              </PhoneRowList>
            )}</PhoneMore>
          )
        ) : null}

        <PhoneActionSheet open={menuOpen} onOpenChange={setMenuOpen} title={menu?.title || 'Actions'} actions={menu?.actions || []} />

        <MoneyDialog
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          title="Invite staff"
          description="We email them. They set their own password."
          footer={
            <button type="submit" form="team-invite" className={`${btn.primary} w-full`} disabled={busy === 'invite'}>
              {wait('invite')}
              Send invite
            </button>
          }
        >
          <form id="team-invite" className="space-y-4" onSubmit={sendInvite}>
            <div>
              <label htmlFor="invite-staff-name" className={labelCls}>Name</label>
              <input id="invite-staff-name" required className={inputCls} value={inviteForm.name} onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })} />
            </div>
            <div>
              <label htmlFor="invite-staff-email" className={labelCls}>Email</label>
              <input id="invite-staff-email" required type="email" className={inputCls} value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} />
            </div>
            <div>
              <p className={labelCls}>Role</p>
              {roleChoice(inviteForm.role, (role) => setInviteForm({ ...inviteForm, role }))}
            </div>
          </form>
        </MoneyDialog>

        <MoneyPopup
          open={!!roleTarget}
          onOpenChange={(open) => !open && setRoleTarget(null)}
          title="Change role"
          description={roleTarget?.name}
          footer={<button type="button" className={btn.primary} disabled={!roleTarget || busy === 'role'} onClick={saveRole}>{wait('role')}Update role</button>}
        >
          {roleChoice(newRole, setNewRole)}
        </MoneyPopup>

        <MoneyPopup
          open={!!phoneTarget}
          onOpenChange={(open) => !open && setPhoneTarget(null)}
          title="Mobile number for alerts"
          description={phoneTarget?.name}
          footer={<button type="button" className={btn.primary} disabled={!phoneTarget || busy === 'phone'} onClick={savePhone}>{wait('phone')}Save number</button>}
        >
          <label htmlFor="alert-phone" className={labelCls}>Mobile number</label>
          <input id="alert-phone" inputMode="tel" className={inputCls} placeholder="876 555 1234" value={phoneDraft} onChange={(e) => setPhoneDraft(e.target.value)} />
          <p className={helpCls}>They get a text when a week needs attention for too long. Leave it empty to stop the texts.</p>
        </MoneyPopup>

        <MoneyPopup
          open={!!removeTarget}
          onOpenChange={(open) => !open && setRemoveTarget(null)}
          title="Remove from team"
          footer={
            <>
              <button type="button" className={btn.danger} disabled={busy === 'remove'} onClick={removeSeat}>{wait('remove')}Remove from team</button>
              <button type="button" className={btn.secondary} onClick={() => setRemoveTarget(null)}>Cancel</button>
            </>
          }
        >
          <p className="text-[15px] leading-6 text-[#334155]">{removeTarget?.name} loses access to this dashboard. Their Roam account stays.</p>
        </MoneyPopup>

        <MoneyPopup
          open={!!endTarget}
          onOpenChange={(open) => !open && setEndTarget(null)}
          title="Remove from fleet"
          description={endTarget?.name}
          footer={
            <>
              <button type="button" className={btn.danger} disabled={endOff} onClick={endWorker}>{wait('end')}{blockers.length ? 'Remove anyway' : 'Remove now'}</button>
              <button type="button" className={btn.secondary} onClick={() => setEndTarget(null)}>Cancel</button>
            </>
          }
        >
          <p className="text-[15px] leading-6 text-[#334155]">
            {checkFailed ? "We couldn't confirm what's still open. Try again." : `${blockers.length ? 'Something is still open.' : 'Nothing is still open.'} Their Roam login stays. Past weeks stay in your history.`}
          </p>
          {!checkFailed && blockers.length > 0 ? (
            <>
              <PhoneFacts items={blockers.map((b) => ({ label: b.label, value: typeof b.amount === 'number' ? formatJMD(b.amount, 2) : '' }))} />
              <label htmlFor="end-name" className={cn(labelCls, 'mt-4')}>Type {endTarget?.name} to continue</label>
              <input id="end-name" className={inputCls} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
            </>
          ) : null}
        </MoneyPopup>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <StaffInviteBanner />
      <div className="hidden md:block">
        <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Team Management</h2>
        <p className="max-w-2xl text-slate-500 dark:text-slate-400">
          {productLine === 'fleet'
            ? 'Staff use this dashboard. Drivers and couriers are Roam accounts working with your fleet. Roam manages their login and verification.'
            : 'Invite people who work for your company. They set their own password.'}
        </p>
      </div>

      {productLine === 'fleet' && <FleetTagSection mode="tag" />}

      {loadError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{loadError}</div>
      )}

      <Tabs defaultValue="staff">
          <TabsList>
            <TabsTrigger value="staff">{fetchLoading ? 'Staff' : `Staff (${seats.length + invites.length})`}</TabsTrigger>
            {productLine === 'fleet' && <TabsTrigger value="workforce">{fetchLoading ? 'Drivers & Couriers' : `Drivers & Couriers (${workers.length})`}</TabsTrigger>}
            {productLine === 'fleet' && <TabsTrigger value="requests">{pendingJoinsLabel}</TabsTrigger>}
            {productLine === 'fleet' && <TabsTrigger value="activity">Activity</TabsTrigger>}
          </TabsList>

        <TabsContent value="staff">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2"><Shield className="h-5 w-5" /> Staff</CardTitle>
                <CardDescription>
                  <details>
                    <summary className="cursor-pointer">What each role can do</summary>
                    <ul className="mt-2 space-y-1">
                      {invitable.map((r) => <li key={r.value}><strong>{r.label}.</strong> {r.description}</li>)}
                    </ul>
                  </details>
                </CardDescription>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input placeholder="Search staff" value={query} onChange={(e) => setQuery(e.target.value)} />
                {canInvite && (
                  <Button onClick={() => setInviteOpen(true)}><UserPlus className="mr-2 h-4 w-4" /> Invite staff</Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {fetchLoading ? (
                <Table aria-busy="true">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Person</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Last active</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableSkeletonRows rows={4} colSpan={5} rowClassName="h-12" />
                  </TableBody>
                </Table>
              ) : staffRows.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No staff yet. Invite someone who works for your company. Drivers join with your Fleet Tag.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Person</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Last active</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {staffRows.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell>
                          <div className="font-medium">{member.name}</div>
                          <div className="text-xs text-slate-500">{member.email}</div>
                          {member.alertPhone ? (
                            <div className="text-xs text-slate-500">Alerts by text: {member.alertPhone}</div>
                          ) : null}
                        </TableCell>
                        <TableCell><Badge variant="outline">{roleLabel(member.role)}</Badge></TableCell>
                        <TableCell data-label="Status" className="capitalize">{member.status}</TableCell>
                        <TableCell data-label="Last active">{member.lastActive ? new Date(member.lastActive).toLocaleDateString() : '—'}</TableCell>
                        <TableCell className="text-right">
                          {member.isOwner ? (
                            canEditRole ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                               
                                onClick={() => { setPhoneTarget(member); setPhoneDraft(member.alertPhone || ''); }}
                              >
                                Mobile number for alerts
                              </Button>
                            ) : <span className="text-xs text-slate-400">Owner</span>
                          ) : (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" aria-label="Staff actions"><MoreHorizontal className="h-4 w-4" /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {member.status === 'invited' && canInvite && (
                                  <>
                                    <DropdownMenuItem disabled={busy === member.id} onClick={() => void run(member.id, async () => { await api.resendStaffInvite(member.inviteId || ''); toast.success('Invite resent'); })}>Resend invite</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => void run(member.id, async () => { await api.revokeStaffInvite(member.inviteId || ''); toast.success('Invite revoked'); })}>Revoke invite</DropdownMenuItem>
                                  </>
                                )}
                                {member.status === 'active' && canEditRole && (
                                  <DropdownMenuItem onClick={() => { setRoleTarget(member); setNewRole(member.role); }}>Change role</DropdownMenuItem>
                                )}
                                {member.status === 'active' && canEditRole && (
                                  <DropdownMenuItem onClick={() => { setPhoneTarget(member); setPhoneDraft(member.alertPhone || ''); }}>Mobile number for alerts</DropdownMenuItem>
                                )}
                                {member.status === 'active' && canSuspend && (
                                  <DropdownMenuItem onClick={() => void run(member.id, async () => { await api.setStaffStatus(member.id, 'suspended'); toast.success('Seat suspended'); })}>Suspend</DropdownMenuItem>
                                )}
                                {member.status === 'suspended' && canSuspend && (
                                  <DropdownMenuItem onClick={() => void run(member.id, async () => { await api.setStaffStatus(member.id, 'active'); toast.success('Seat active again'); })}>Reactivate</DropdownMenuItem>
                                )}
                                {member.status === 'active' && canReset && (
                                  <DropdownMenuItem onClick={() => void run(member.id, async () => { await api.sendStaffResetEmail(member.id); toast.success('Reset email sent'); })}>Send password reset email</DropdownMenuItem>
                                )}
                                {member.status !== 'invited' && canRemove && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-rose-600" onClick={() => setRemoveTarget(member)}>Remove from team</DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {productLine === 'fleet' && (
          <TabsContent value="workforce">
            <Card>
              <CardHeader>
                <CardTitle>Drivers & Couriers</CardTitle>
                <CardDescription>Roam accounts working with your fleet. Actions here end or pause the relationship. They do not change the login.</CardDescription>
              </CardHeader>
              <CardContent>
                {fetchLoading ? (
                  <div className="grid gap-3 md:grid-cols-2" aria-busy="true" aria-live="polite">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Skeleton key={i} className="h-36 w-full rounded-lg" />
                    ))}
                  </div>
                ) : workers.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No drivers or couriers yet. Share your Fleet Tag.</p> : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {workers.map((worker) => (
                      <div key={`${worker.userId}-${worker.serviceLine}`} className="rounded-lg border p-4">
                        <div className="font-medium">{worker.name}</div>
                        <div className="text-xs text-slate-500">{worker.email}</div>
                        <div className="mt-2 flex gap-2">
                          <Badge variant="outline">{worker.serviceLine === 'rush_delivery' ? 'Courier' : 'Driver'}</Badge>
                          <Badge variant="outline" className="capitalize">{worker.status}</Badge>
                        </div>
                        <p className="mt-2 text-xs text-slate-500">Joined {worker.joinedAt ? new Date(worker.joinedAt).toLocaleDateString() : '—'}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {canPause && worker.status === 'active' && (
                            <Button size="sm" variant="outline" disabled={busy === worker.userId} onClick={() => void run(worker.userId, async () => { await api.pauseWorkforceMember(worker.userId, worker.serviceLine); toast.success('Paused in this fleet'); })}>Pause in this fleet</Button>
                          )}
                          {canPause && worker.status === 'paused' && (
                            <Button size="sm" variant="outline" disabled={busy === worker.userId} onClick={() => void run(worker.userId, async () => { await api.resumeWorkforceMember(worker.userId, worker.serviceLine); toast.success('Resumed'); })}>Resume</Button>
                          )}
                          {canWorkforceRemove && (
                            <Button size="sm" variant="outline" className="text-rose-700" onClick={() => { setEndTarget(worker); setConfirmName(''); setBlockers([]); setCheckFailed(false); void api.offboardingCheck(worker.userId).then((r) => setBlockers(r.blockers || [])).catch(() => setCheckFailed(true)); }}>Remove from fleet</Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {productLine === 'fleet' && (
          <TabsContent value="requests">
            <FleetTagSection mode="requests" />
          </TabsContent>
        )}

        {productLine === 'fleet' && (
          <TabsContent value="activity">
            <Card>
              <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {fetchLoading ? (
                  <ListSkeleton rows={5} itemClassName="h-9 rounded" className="space-y-2" />
                ) : events.length === 0 ? <p className="text-sm text-slate-500">No team activity yet.</p> : events.map((event) => (
                  <div key={String(event.id)} className="rounded border px-3 py-2 text-sm">
                    <span className="font-medium">{activitySentence(event, seats)}</span>
                    <span className="ml-2 text-slate-500">{event.created_at ? new Date(String(event.created_at)).toLocaleString() : ''}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite staff</DialogTitle>
            <DialogDescription>We email them. They set their own password. You never see it.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={sendInvite}>
            <div><Label>Name</Label><Input required value={inviteForm.name} onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })} /></div>
            <div><Label>Email</Label><Input required type="email" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} /></div>
            <div>
              <Label>Role</Label>
              <Select value={inviteForm.role} onValueChange={(role) => setInviteForm({ ...inviteForm, role })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {invitable.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-slate-500">{invitable.find((r) => r.value === inviteForm.role)?.description}</p>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy === 'invite'}>{busy === 'invite' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send invite</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!roleTarget} onOpenChange={(open) => !open && setRoleTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Change role</DialogTitle></DialogHeader>
          <Select value={newRole} onValueChange={setNewRole}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{invitable.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
          </Select>
          <DialogFooter>
            <Button disabled={!roleTarget || busy === 'role'} onClick={saveRole}>Update role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!phoneTarget} onOpenChange={(open) => !open && setPhoneTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mobile number for alerts</DialogTitle>
            <DialogDescription>
              {phoneTarget?.name} gets a text when a week needs attention for too long (Week Reconciliation).
              Leave it empty to stop the texts.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="alert-phone">Mobile number</Label>
            <Input
              id="alert-phone"
              inputMode="tel"
              placeholder="876 555 1234"
              value={phoneDraft}
              onChange={(e) => setPhoneDraft(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPhoneTarget(null)}>Cancel</Button>
            <Button
              disabled={!phoneTarget || busy === 'phone'}
              onClick={savePhone}
            >
              Save number
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removeTarget} onOpenChange={(open) => !open && setRemoveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove from team</DialogTitle>
            <DialogDescription>{removeTarget?.name} loses access to this dashboard. Their Roam account stays.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy === 'remove'} onClick={removeSeat}>Remove from team</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!endTarget} onOpenChange={(open) => !open && setEndTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove from fleet</DialogTitle>
            <DialogDescription>
              {checkFailed
                ? "We couldn't confirm what's still open. Try again."
                : blockers.length
                  ? 'Something is still open. Type their name to remove them. Their Roam login stays. Past weeks stay in your history.'
                  : 'Remove them from this fleet? Their Roam login stays. Past weeks stay in your history.'}
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1 text-sm">
            {checkFailed ? null : blockers.length === 0 ? <li>Nothing is still open.</li> : blockers.map((b) => (
              <li key={b.label}>{b.label}{typeof b.amount === 'number' ? ` — ${formatJMD(b.amount, 2)}` : ''}</li>
            ))}
          </ul>
          {blockers.length > 0 && (
            <div>
              <Label>Type {endTarget?.name} to continue</Label>
              <Input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEndTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={endOff}
              onClick={endWorker}
            >{blockers.length ? 'Remove anyway' : 'Remove now'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
