/**
 * Roam Fleet Admin revamp — pop-ups for a company (Stitch: change_service_lines, suspend_company,
 * remove_company, reject_sign_up) plus one plain "are you sure" for small actions.
 * Suspend, Remove and Reject act on the owner's login, so the words say that.
 */
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  approveFleetCustomer,
  deleteFleetCustomer,
  patchFleetOrgServiceLines,
  reactivateFleetCustomer,
  suspendFleetCustomer,
  type FleetAdminCustomer,
} from '../fleetAdminService';
import { companyId, companyName, rejectFleetCustomer } from './adminApi';
import { isLineLevel, readPlans, type CompanyPlan } from '../packages/packagesApi';
import { Button, cx, Field, Icon, inputCls, Overlay } from './ui';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Line = 'rideshare' | 'rush_delivery' | 'rental';

export function ServiceLinesOverlay({
  token,
  company,
  onClose,
  onDone,
  onPlan,
}: {
  token: string;
  company: FleetAdminCustomer;
  onClose: () => void;
  onDone: () => void;
  onPlan: () => void;
}) {
  // A company that pays for each service changes them on its Plan tab, where the price shows.
  const [checking, setChecking] = useState(true);
  const plan = useRef(onPlan);
  plan.current = onPlan;
  const org = companyId(company);
  useEffect(() => {
    let here = true;
    readPlans<CompanyPlan>(token, 'company', { organizationId: org }).then((p) => { if (here) (isLineLevel(p.level) ? plan.current() : setChecking(false)); }, () => here && setChecking(false)); // no plan to read: the server still refuses what it must
    return () => { here = false; };
  }, [token, org]);
  const start = company.serviceLines?.length ? company.serviceLines : (['rideshare'] as Line[]);
  const [lines, setLines] = useState<Line[]>(start);
  const [busy, setBusy] = useState(false);
  const toggle = (l: Line) => setLines((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  const changed = lines.length !== start.length || lines.some((l) => !start.includes(l));

  const save = async () => {
    setBusy(true);
    try {
      await patchFleetOrgServiceLines(token, companyId(company), lines);
      toast.success(`Service lines saved for ${companyName(company)}`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const rows: Array<{ id: Line; label: string; icon: string; body: string }> = [
    { id: 'rideshare', label: 'Rideshare', icon: 'directions_car', body: 'Drivers, trips, earnings and settlements' },
    { id: 'rush_delivery', label: 'Delivery', icon: 'inventory_2', body: 'Couriers, deliveries and cash handed in' },
    { id: 'rental', label: 'Rental', icon: 'car_rental', body: 'Bookings, hand over, deposits and rental income' },
  ];

  return (
    <Overlay
      title={`Service lines for ${companyName(company)}`}
      icon="layers"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={busy || checking || !changed || lines.length === 0} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <p>Choose what this company runs. They see the matching menus in Roam Fleet.</p>
      <div className="space-y-3">
        {rows.map((r) => {
          const on = lines.includes(r.id);
          return (
            <button
              key={r.id}
              type="button"
              role="switch"
              aria-checked={on}
              disabled={checking}
              onClick={() => toggle(r.id)}
              className="flex w-full items-center justify-between gap-4 rounded-[16px] border border-[#e2e8f0] bg-white p-4 text-left hover:bg-[#f8fafc]"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ccfbf1] text-[#0f766e]">
                  <Icon name={r.icon} />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold text-[#0f172a]">{r.label}</span>
                  <span className="block text-[13px] text-[#64748b]">{r.body}</span>
                </span>
              </span>
              <span className={cx('flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors', on ? 'fa-harbour justify-end' : 'justify-start bg-[#cbd5e1]')}>
                <span className="h-5 w-5 rounded-full bg-white shadow" />
              </span>
            </button>
          );
        })}
      </div>
      {lines.length === 0 ? <p className="text-[13px] font-semibold text-[#be123c]">Keep at least one service line on.</p> : null}
    </Overlay>
  );
}

export function SuspendOverlay({ token, company, onClose, onDone }: { token: string; company: FleetAdminCustomer; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await suspendFleetCustomer(token, company.id, reason.trim());
      toast.success(`${companyName(company)} is suspended`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title={`Suspend ${companyName(company)}?`}
      icon="pause"
      tone="rose"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="dangerSolid" disabled={busy || !reason.trim()} onClick={() => void go()}>
            {busy ? 'Suspending…' : 'Suspend company'}
          </Button>
        </>
      }
    >
      <p>
        The owner, <strong className="text-[#0f172a]">{company.email}</strong>, is signed out and cannot sign in to Roam Fleet until you
        reactivate it. Nothing is deleted.
      </p>
      <Field label="Reason (required)">
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputCls, 'resize-none')} placeholder="Why is this company being suspended?" />
      </Field>
    </Overlay>
  );
}

export function RemoveOverlay({ token, company, onClose, onDone }: { token: string; company: FleetAdminCustomer; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const matches = typed.trim().toLowerCase() === company.email.toLowerCase();
  const go = async () => {
    setBusy(true);
    try {
      await deleteFleetCustomer(token, company.id, reason.trim());
      toast.success(`${companyName(company)} was removed from Roam Fleet`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title={`Remove ${companyName(company)} from Roam Fleet?`}
      icon="warning"
      tone="rose"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="dangerSolid" disabled={busy || !reason.trim() || !matches} onClick={() => void go()}>
            {busy ? 'Removing…' : 'Remove company'}
          </Button>
        </>
      }
    >
      <p>
        Removes Roam Fleet access for the owner, <strong className="text-[#0f172a]">{company.email}</strong>, and signs them out everywhere. Their
        Roam login, other Roam apps and past records are kept.
      </p>
      <Field label="Reason (required)">
        <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputCls, 'resize-none')} placeholder="Company closed its fleet." />
      </Field>
      <Field
        label={`Type ${company.email} to confirm`}
        help={
          matches ? (
            <span className="inline-flex items-center gap-1 font-semibold text-[#047857]">
              <Icon name="check_circle" className="text-[16px]" /> Matches
            </span>
          ) : undefined
        }
      >
        <input value={typed} onChange={(e) => setTyped(e.target.value)} className={inputCls} autoComplete="off" spellCheck={false} />
      </Field>
    </Overlay>
  );
}

export function RejectOverlay({ token, company, onClose, onDone }: { token: string; company: FleetAdminCustomer; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await rejectFleetCustomer(token, company.id, reason.trim());
      toast.success(`${companyName(company)} was rejected`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title={`Reject ${companyName(company)}?`}
      icon="block"
      tone="rose"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="dangerSolid" disabled={busy || !reason.trim()} onClick={() => void go()}>
            {busy ? 'Rejecting…' : 'Reject sign-up'}
          </Button>
        </>
      }
    >
      <p>
        <strong className="text-[#0f172a]">{company.email}</strong> cannot sign in to Roam Fleet. You can still approve it later from Sign-up requests.
      </p>
      <Field label="Reason (required, only Roam staff see this)">
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputCls, 'resize-none')} placeholder="For example: duplicate sign-up" />
      </Field>
    </Overlay>
  );
}

/** Plain yes/no for small actions (approve, reactivate, reset password, sign out everywhere). */
export function ConfirmOverlay({
  title,
  body,
  icon,
  yes,
  danger,
  onYes,
  onClose,
}: {
  title: string;
  body: React.ReactNode;
  icon: string;
  yes: string;
  danger?: boolean;
  onYes: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await onYes();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Overlay
      title={title}
      icon={icon}
      tone={danger ? 'rose' : 'teal'}
      width={520}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind={danger ? 'dangerSolid' : 'primary'} disabled={busy} onClick={() => void go()}>
            {busy ? 'Working…' : yes}
          </Button>
        </>
      }
    >
      <div>{body}</div>
    </Overlay>
  );
}

/** The small company actions, as ready-made confirm pop-ups. */
export function approveConfirm(token: string, company: FleetAdminCustomer, onDone: () => void) {
  return {
    title: `Approve ${companyName(company)}?`,
    body: (
      <p>
        <strong className="text-[#0f172a]">{company.email}</strong> can sign in to Roam Fleet and start adding cars and drivers.
      </p>
    ),
    icon: 'check',
    yes: 'Approve',
    onYes: async () => {
      await approveFleetCustomer(token, company.id);
      toast.success(`${companyName(company)} is approved`);
      onDone();
    },
  };
}

export function reactivateConfirm(token: string, company: FleetAdminCustomer, onDone: () => void) {
  return {
    title: `Reactivate ${companyName(company)}?`,
    body: <p>The owner can sign in to Roam Fleet again.</p>,
    icon: 'play_arrow',
    yes: 'Reactivate',
    onYes: async () => {
      await reactivateFleetCustomer(token, company.id);
      toast.success(`${companyName(company)} is active again`);
      onDone();
    },
  };
}
