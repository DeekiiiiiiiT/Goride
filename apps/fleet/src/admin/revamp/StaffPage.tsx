/**
 * Roam Fleet Admin → Staff & access (Stitch `staff_access` + `invite_staff_overlay`).
 * Roam people who sign in to this admin. Owners invite, change roles and remove access;
 * Support and Viewer see the list only (the server refuses their changes too).
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  cancelStaffInvite,
  changeStaffRole,
  fetchStaff,
  inviteStaff,
  isPlatformStaffRole,
  removeStaff,
  resendStaffInvite,
  STAFF_ROLE_LABEL,
  staffRoleKind,
  type StaffMember,
  type StaffRoleKind,
} from './adminApi';
import { Button, Chip, cx, EDGE, EmptyState, ErrorState, Field, Icon, IconCircle, inputCls, LoadingRows, Overlay, PageHeader, PersonAvatar, whenLabel, type Tone } from './ui';

const ROLES: Array<{ kind: StaffRoleKind; icon: string; tone: Tone; tag: string; can: string[] }> = [
  { kind: 'owner', icon: 'shield_person', tone: 'teal', tag: 'Everything', can: ['Everything', 'Change toll platforms and settings', 'Stop or resume the week calculator', 'Invite and remove staff'] },
  { kind: 'support', icon: 'support_agent', tone: 'sky', tag: 'Day-to-day help', can: ['Approve sign-ups', 'Help companies and their people', 'Manage trackers'] },
  { kind: 'viewer', icon: 'visibility', tone: 'indigo', tag: 'Look only', can: ['See every page', 'Cannot change anything', 'Good for new staff'] },
];

function RolePicker({ value, onChange }: { value: StaffRoleKind; onChange: (k: StaffRoleKind) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Role">
      {ROLES.map((r) => {
        const on = value === r.kind;
        return (
          <button
            key={r.kind}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(r.kind)}
            className={cx(
              'flex min-h-[44px] flex-col items-start gap-1 rounded-[16px] border-2 p-4 text-left transition-colors',
              on ? 'border-[#0d9488] bg-[#f0fdfa]' : 'border-[#e2e8f0] bg-white hover:border-[#cbd5e1]',
            )}
          >
            <div className="flex w-full items-center justify-between">
              <Icon name={r.icon} className={on ? 'text-[#0d9488]' : 'text-[#64748b]'} />
              {on ? <Icon name="check_circle" fill className="text-[#0d9488]" /> : null}
            </div>
            <span className="font-semibold text-[#0f172a]">{STAFF_ROLE_LABEL[r.kind]}</span>
            <span className="text-[13px] text-[#64748b]">{r.tag}</span>
          </button>
        );
      })}
    </div>
  );
}

type Pop =
  | { kind: 'invite' }
  | { kind: 'role'; who: StaffMember }
  | { kind: 'remove'; who: StaffMember }
  | { kind: 'cancel'; who: StaffMember }
  | null;

export function StaffPage({ token }: { token: string }) {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [you, setYou] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pop, setPop] = useState<Pop>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await fetchStaff(token);
      setStaff(r.staff);
      setYou(r.you);
      setCanEdit(r.canEdit);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load staff.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = (text: string) => {
    setPop(null);
    setNotice({ ok: true, text });
    void load();
  };

  const resend = async (m: StaffMember) => {
    setBusyId(m.id);
    try {
      await resendStaffInvite(token, m.id);
      setNotice({ ok: true, text: `Invite email sent to ${m.email} again.` });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Could not resend the invite.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Staff & access"
        subtitle="Roam people who can sign in to this admin."
        actions={
          canEdit ? (
            <Button kind="primary" icon="person_add" onClick={() => setPop({ kind: 'invite' })}>
              Invite staff
            </Button>
          ) : null
        }
      />

      {notice ? (
        <div
          role={notice.ok ? 'status' : 'alert'}
          className={cx('mb-6 flex items-center justify-between gap-3 rounded-[14px] px-4 py-3 text-[14px] font-medium', notice.ok ? 'bg-[#ecfdf5] text-[#047857]' : 'bg-[#fff1f2] text-[#be123c]')}
        >
          <span>{notice.text}</span>
          <Button size="sm" icon="close" onClick={() => setNotice(null)}>
            Close
          </Button>
        </div>
      ) : null}

      <section className="mb-6 grid gap-6 md:grid-cols-3">
        {ROLES.map((r) => (
          <div key={r.kind} className="fa-card relative overflow-hidden p-6">
            <div className={cx('absolute inset-x-0 top-0 h-1', EDGE[r.tone])} />
            <div className="mb-3 flex items-center gap-3">
              <IconCircle tone={r.tone} icon={r.icon} />
              <h2 className="fa-head text-[18px] font-bold text-[#0f172a]">{STAFF_ROLE_LABEL[r.kind]}</h2>
            </div>
            <ul className="space-y-2">
              {r.can.map((line) => (
                <li key={line} className="flex items-center gap-2 text-[14px] text-[#475569]">
                  <Icon name="check" className="text-[18px] text-[#0d9488]" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {loading ? (
        <LoadingRows rows={4} />
      ) : error ? (
        <ErrorState title={error} onRetry={() => void load()} />
      ) : staff.length === 0 ? (
        <EmptyState icon="group_off" title="No staff yet" />
      ) : (
        <div className="fa-card overflow-x-auto">
          <table className="w-full min-w-[860px] text-left">
            <thead>
              <tr className="border-b border-[#e2e8f0] text-[13px] font-bold uppercase tracking-[0.06em] text-[#64748b]">
                <th className="px-6 py-4">Person</th>
                <th className="px-4 py-4">Role</th>
                <th className="px-4 py-4">Two-step sign-in</th>
                <th className="px-4 py-4">Last signed in</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e8f0]">
              {staff.map((m) => {
                const kind = staffRoleKind(m.role);
                const platform = isPlatformStaffRole(m.role);
                const invited = !m.lastSignIn;
                const me = m.id === you;
                return (
                  <tr key={m.id}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <PersonAvatar name={m.name || m.email} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#0f172a]">{m.name || m.email}</p>
                          <p className="truncate text-[13px] text-[#64748b]">{m.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <Chip tone={kind === 'owner' ? 'teal' : kind === 'support' ? 'sky' : 'indigo'} dot={false}>
                        {STAFF_ROLE_LABEL[kind]}
                      </Chip>
                      {platform ? <p className="mt-1 text-[12px] text-[#64748b]">Roam platform</p> : null}
                    </td>
                    <td className="px-4 py-4">
                      <Chip tone={m.twoStep ? 'emerald' : 'amber'}>{m.twoStep ? 'On' : 'Not set up'}</Chip>
                    </td>
                    <td className="px-4 py-4 text-[14px] text-[#475569]">
                      {invited ? <Chip tone="sky">Invited</Chip> : whenLabel(m.lastSignIn)}
                      {m.banned ? <p className="mt-1 text-[12px] text-[#be123c]">Blocked from signing in</p> : null}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        {me ? (
                          <span className="text-[14px] font-semibold text-[#64748b]">This is you</span>
                        ) : platform ? (
                          <span className="text-[13px] text-[#64748b]">Changed in Dominion</span>
                        ) : !canEdit ? null : invited ? (
                          <>
                            <Button size="sm" className="whitespace-nowrap" disabled={busyId === m.id} onClick={() => void resend(m)}>
                              {busyId === m.id ? 'Sending…' : 'Resend invite'}
                            </Button>
                            <Button size="sm" kind="danger" className="whitespace-nowrap" onClick={() => setPop({ kind: 'cancel', who: m })}>
                              Cancel invite
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button size="sm" className="whitespace-nowrap" onClick={() => setPop({ kind: 'role', who: m })}>
                              Change role
                            </Button>
                            <Button size="sm" kind="danger" className="whitespace-nowrap" onClick={() => setPop({ kind: 'remove', who: m })}>
                              Remove access
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && !canEdit ? <p className="mt-4 text-[13px] text-[#64748b]">Only an owner can invite or change staff.</p> : null}

      {pop?.kind === 'invite' ? <InviteOverlay token={token} onClose={() => setPop(null)} onDone={(email) => done(`Invite sent to ${email}.`)} /> : null}
      {pop?.kind === 'role' ? <RoleOverlay token={token} who={pop.who} onClose={() => setPop(null)} onDone={(t) => done(t)} /> : null}
      {pop?.kind === 'remove' ? (
        <ConfirmStaff
          title="Remove access?"
          icon="person_remove"
          body={`${pop.who.name || pop.who.email} can't sign in to Fleet Admin any more and is signed out now. Their Roam login stays.`}
          confirmLabel="Remove access"
          run={() => removeStaff(token, pop.who.id)}
          onClose={() => setPop(null)}
          onDone={() => done(`${pop.who.name || pop.who.email} no longer has access.`)}
        />
      ) : null}
      {pop?.kind === 'cancel' ? (
        <ConfirmStaff
          title="Cancel this invite?"
          icon="cancel_schedule_send"
          body={`The invite link for ${pop.who.email} stops working and the unused login is deleted.`}
          confirmLabel="Cancel invite"
          cancelLabel="Keep the invite"
          run={() => cancelStaffInvite(token, pop.who.id)}
          onClose={() => setPop(null)}
          onDone={() => done(`Invite for ${pop.who.email} cancelled.`)}
        />
      ) : null}
    </div>
  );
}

function InviteOverlay({ token, onClose, onDone }: { token: string; onClose: () => void; onDone: (email: string) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRoleKind>('support');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = name.trim().length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await inviteStaff(token, { name: name.trim(), email: email.trim(), role });
      onDone(email.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the invite.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title="Invite staff"
      icon="person_add"
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" icon="send" disabled={!ok || busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send invite'}
          </Button>
        </>
      }
    >
      <Field label="Name">
        <input id="staff-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
      <Field label="Email">
        <input id="staff-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      </Field>
      <Field label="Role">
        <RolePicker value={role} onChange={setRole} />
      </Field>
      <p className="rounded-[12px] bg-[#f0f9ff] px-4 py-3 text-[14px] text-[#075985]">
        They get an email to set a password and turn on two-step sign-in before they can see anything.
      </p>
      {error ? (
        <p role="alert" className="text-[#be123c]">
          {error}
        </p>
      ) : null}
    </Overlay>
  );
}

function RoleOverlay({ token, who, onClose, onDone }: { token: string; who: StaffMember; onClose: () => void; onDone: (text: string) => void }) {
  const [role, setRole] = useState<StaffRoleKind>(staffRoleKind(who.role));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const same = role === staffRoleKind(who.role);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await changeStaffRole(token, who.id, role);
      onDone(`${who.name || who.email} is now ${STAFF_ROLE_LABEL[role]}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the role.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title={`Change role for ${who.name || who.email}`}
      icon="manage_accounts"
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={same || busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save role'}
          </Button>
        </>
      }
    >
      <RolePicker value={role} onChange={setRole} />
      <p className="text-[14px]">They are signed out so the new role applies the next time they sign in.</p>
      {error ? (
        <p role="alert" className="text-[#be123c]">
          {error}
        </p>
      ) : null}
    </Overlay>
  );
}

function ConfirmStaff({
  title,
  icon,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  run,
  onClose,
  onDone,
}: {
  title: string;
  icon: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  run: () => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await run();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title={title}
      icon={icon}
      tone="rose"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{cancelLabel}</Button>
          <Button kind="dangerSolid" disabled={busy} onClick={() => void go()}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      <p>{body}</p>
      {error ? (
        <p role="alert" className="text-[#be123c]">
          {error}
        </p>
      ) : null}
    </Overlay>
  );
}
