import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Plus, UserPlus, X } from 'lucide-react';
import { api } from '../../services/api';
import { Button } from '../ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { cn } from '../ui/utils';
import { toast } from 'sonner';
import { formatCourierRoamTagDisplay, normalizeCourierRoamTagName } from '@roam/types';
import '../drivers/look/driversLook.css';
import '../drivers/look/B.css';

/*
 * Invite pop-ups (Stitch invite_driver_empty_bad_email_and_code_made, invite_driver_phone,
 * pending_invites_with_invites_and_empty, pending_invites_phone). The pop-ups carry the Roam look
 * themselves (`rfd rfdb`), so they look the same on the Drivers page, the Dashboard and Couriers.
 */

/** Loose email shape check for the optional invite email (B-16). */
export function isValidInviteEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export type WorkforceInviteServiceLine = 'rideshare' | 'rush_delivery';

type Props = {
  serviceLine: WorkforceInviteServiceLine;
  inviteButtonLabel: string;
  dialogTitle: string;
  dialogDescription: string;
  /** button: header action only; full: pending card + button */
  variant?: 'full' | 'button';
  buttonClassName?: string;
};

type InviteRow = {
  id: string;
  invite_code?: string;
  invite_kind?: string;
  invited_roam_tag?: string | null;
  status?: string;
  service_line?: string;
  created_at?: string | null;
};

function whoFor(serviceLine: WorkforceInviteServiceLine) {
  return serviceLine === 'rideshare' ? 'driver' : 'courier';
}

/** "8 Nov 2026" from an ISO time; empty when missing or bad. */
function shortDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function WorkforcePendingInvites({ serviceLine }: { serviceLine: WorkforceInviteServiceLine }) {
  const { pendingInvites, cancelInvite, copyCode, invitesError, invitesRetrying, retryInvites } =
    usePendingInvites(serviceLine);

  if (invitesError) {
    return (
      <Card>
        <CardContent className="py-4">
          <InvitesLoadError retrying={invitesRetrying} onRetry={retryInvites} />
        </CardContent>
      </Card>
    );
  }
  if (pendingInvites.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Pending invites</CardTitle>
      </CardHeader>
      <CardContent>
        <PendingInviteList
          serviceLine={serviceLine}
          pendingInvites={pendingInvites}
          cancelInvite={cancelInvite}
          copyCode={copyCode}
          limit={8}
        />
      </CardContent>
    </Card>
  );
}

/** Filter-bar control: opens a pop-up with pending workforce invites. */
export function WorkforcePendingInvitesButton({
  serviceLine,
  buttonClassName,
}: {
  serviceLine: WorkforceInviteServiceLine;
  /** Replaces the default small outline look of the trigger button. */
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const { pendingInvites, cancelInvite, copyCode, invitesError, invitesRetrying, retryInvites } =
    usePendingInvites(serviceLine);
  const count = pendingInvites.length;
  const who = whoFor(serviceLine);

  return (
    <>
      <Button
        variant={buttonClassName ? 'default' : 'outline'}
        size={buttonClassName ? undefined : 'sm'}
        className={buttonClassName || 'rounded-full'}
        onClick={() => setOpen(true)}
        aria-label={`Pending invites${count > 0 ? ` (${count})` : ''}`}
      >
        Pending invites{count > 0 ? ` (${count})` : ''}
      </Button>

      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogContent hideCloseButton className="rfd rfd-dialog rfdb sm:max-w-[520px]">
          <div className="px-6 pt-6 sm:px-7 sm:pt-7">
            <div className="flex items-start justify-between gap-4">
              <ResponsiveDialogTitle className="rfdb-title text-left">Pending invites</ResponsiveDialogTitle>
              <button type="button" className="rfdb-x" aria-label="Close" onClick={() => setOpen(false)}>
                <X className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
            <ResponsiveDialogDescription
              className={cn('text-left', !invitesError && count === 0 ? 'sr-only' : 'rfdb-sub mt-1')}
            >
              {invitesError
                ? `Could not load your ${who} invites.`
                : count === 0
                  ? `No pending ${who} invites right now.`
                  : `Waiting for the ${who} to accept.`}
            </ResponsiveDialogDescription>
          </div>

          {invitesError ? (
            <div className="px-6 py-8 sm:px-7">
              <InvitesLoadError retrying={invitesRetrying} onRetry={retryInvites} />
            </div>
          ) : count === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 pb-2 pt-6 text-center sm:px-7">
              <span className="rfdb-empty-icon">
                <UserPlus className="h-6 w-6" aria-hidden="true" />
              </span>
              <p className="rfdb-section mt-2">No pending invites</p>
              <p className="max-w-[380px] text-sm text-[var(--rfd-body)]">
                Codes you make appear here until a {who} accepts one.
              </p>
            </div>
          ) : (
            <div className="rfdb-body px-6 pt-5 sm:px-7">
              <PendingInviteList
                serviceLine={serviceLine}
                pendingInvites={pendingInvites}
                cancelInvite={cancelInvite}
                copyCode={copyCode}
              />
            </div>
          )}

          <div className="flex flex-col gap-3 px-6 pb-6 pt-6 sm:px-7 sm:pb-7">
            {!invitesError && count === 0 ? (
              <>
                <button
                  type="button"
                  className="rfd-btn rfd-btn-primary w-full"
                  onClick={() => {
                    setOpen(false);
                    setInviteOpen(true);
                  }}
                >
                  Invite {who}
                </button>
                <button type="button" className="rfd-btn rfd-btn-secondary w-full" onClick={() => setOpen(false)}>
                  Close
                </button>
              </>
            ) : (
              <button
                type="button"
                className="rfd-btn rfd-btn-secondary w-full sm:ml-auto sm:w-auto"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            )}
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <WorkforceInviteDialog
        serviceLine={serviceLine}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        dialogTitle={`Invite ${who}`}
        dialogDescription={
          serviceLine === 'rideshare'
            ? 'Create a code for your driver to enter in the Roam Driver app during onboarding.'
            : 'Invite by the courier’s Roam Tag, or create a code to share. Roam checks every courier before they can go online.'
        }
      />
    </>
  );
}

function usePendingInvites(serviceLine: WorkforceInviteServiceLine) {
  const queryClient = useQueryClient();
  const {
    data: invitesData,
    isError: invitesError,
    isFetching: invitesRetrying,
    refetch,
  } = useQuery({
    queryKey: ['workforce-invites'],
    queryFn: () => api.getWorkforceInvites(),
  });
  const retryInvites = () => {
    void refetch();
  };

  const cancelInvite = useMutation({
    mutationFn: (inviteId: string) => api.cancelWorkforceInvite(inviteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workforce-invites'] });
      toast.success('Invite cancelled');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not cancel invite'),
  });

  const pendingInvites = useMemo(() => {
    const invites = (invitesData?.invites ?? []) as InviteRow[];
    return invites.filter(
      (i) => i.status === 'pending' && i.service_line === serviceLine,
    );
  }, [invitesData, serviceLine]);

  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code);
    toast.success('Code copied');
  };

  // Only an error when there is nothing to show: a failed background refresh keeps the list.
  return {
    pendingInvites,
    cancelInvite,
    copyCode,
    invitesError: invitesError && invitesData === undefined,
    invitesRetrying,
    retryInvites,
  };
}

/** B-04: failed invites load is an error with Try again, never "no invites". */
function InvitesLoadError({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="rfd rfdb flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-[var(--rfd-body)]">
        We couldn't load pending invites. Check your connection and try again.
      </p>
      <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" disabled={retrying} onClick={onRetry}>
        {retrying ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}

function PendingInviteList({
  serviceLine,
  pendingInvites,
  cancelInvite,
  copyCode,
  limit,
}: {
  serviceLine: WorkforceInviteServiceLine;
  pendingInvites: InviteRow[];
  cancelInvite: ReturnType<typeof usePendingInvites>['cancelInvite'];
  copyCode: (code: string) => void;
  limit?: number;
}) {
  const rows = limit ? pendingInvites.slice(0, limit) : pendingInvites;
  return (
    <ul className="rfd rfdb border-t border-[var(--rfd-line)]">
      {rows.map((inv) => {
        const isTag = inv.invite_kind === 'roam_tag';
        const label = isTag
          ? formatCourierRoamTagDisplay(inv.invited_roam_tag) || 'Roam Tag invite'
          : String(inv.invite_code ?? '');
        const cancelling = cancelInvite.isPending && cancelInvite.variables === inv.id;
        const created = shortDate(inv.created_at);
        const sub = isTag
          ? `Waiting for the ${whoFor(serviceLine)} to accept${created ? ` · sent ${created}` : ''}`
          : created
            ? `Created ${created}`
            : '';
        return (
          <li
            key={inv.id}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--rfd-line)] py-3"
          >
            <div className="min-w-0">
              <p
                className={cn(
                  'truncate text-[15px] font-bold text-[var(--rfd-ink)]',
                  !isTag && 'font-mono tracking-[0.12em]',
                )}
              >
                {label}
              </p>
              {sub ? <p className="text-sm text-[var(--rfd-body)]">{sub}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {!isTag && inv.invite_code ? (
                <button
                  type="button"
                  className="rfd-btn rfd-btn-secondary rfd-btn-sm"
                  onClick={() => copyCode(String(inv.invite_code))}
                  aria-label={`Copy code ${label}`}
                >
                  Copy code
                </button>
              ) : null}
              <button
                type="button"
                className="rfdb-btn-quiet-bad"
                disabled={cancelInvite.isPending}
                onClick={() => cancelInvite.mutate(inv.id)}
                aria-label={`Cancel invite ${label}`}
              >
                {cancelling ? 'Cancelling…' : 'Cancel invite'}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The invite pop-up: code for drivers; Roam Tag or code for couriers. */
function WorkforceInviteDialog({
  serviceLine,
  open,
  onOpenChange,
  dialogTitle,
  dialogDescription,
}: {
  serviceLine: WorkforceInviteServiceLine;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dialogTitle: string;
  dialogDescription: string;
}) {
  const isCourier = serviceLine === 'rush_delivery';
  const [inviteMode, setInviteMode] = useState<'code' | 'roam_tag'>(isCourier ? 'roam_tag' : 'code');
  const [invitedEmail, setInvitedEmail] = useState('');
  const [invitedPhone, setInvitedPhone] = useState('');
  const [roamTag, setRoamTag] = useState('');
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [lastExpiry, setLastExpiry] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [tagInviteSent, setTagInviteSent] = useState<{ tag: string; name?: string | null } | null>(null);
  const queryClient = useQueryClient();
  const emailTrimmed = invitedEmail.trim();
  const emailInvalid = emailTrimmed.length > 0 && !isValidInviteEmail(emailTrimmed);
  const [emailTouched, setEmailTouched] = useState(false);
  const showEmailError = emailInvalid && emailTouched;
  const who = whoFor(serviceLine);

  // Fresh form every time the pop-up opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setLastCode(null);
      setLastExpiry('');
      setCopied(false);
      setTagInviteSent(null);
      setInvitedEmail('');
      setEmailTouched(false);
      setInvitedPhone('');
      setRoamTag('');
      setInviteMode(isCourier ? 'roam_tag' : 'code');
    }
  }

  const createInvite = useMutation({
    mutationFn: () =>
      api.createWorkforceInvite({
        serviceLine,
        invitedEmail: invitedEmail.trim() || undefined,
        invitedPhone: invitedPhone.trim() || undefined,
      }),
    onSuccess: (data) => {
      const code = data?.invite?.invite_code ?? data?.invite?.inviteCode;
      if (code) setLastCode(String(code));
      setLastExpiry(shortDate(data?.invite?.expires_at ?? data?.invite?.expiresAt));
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: ['workforce-invites'] });
      toast.success(`Invite code made. Share it with your ${who}.`);
    },
    onError: (e: Error) => toast.error(e.message || 'Could not create invite'),
  });

  const createByTag = useMutation({
    mutationFn: () =>
      api.createWorkforceInviteByRoamTag({
        roamTag: normalizeCourierRoamTagName(roamTag),
        serviceLine: 'rush_delivery',
      }),
    onSuccess: (data) => {
      const tag = data?.courier?.custom_tag_name || normalizeCourierRoamTagName(roamTag);
      setTagInviteSent({
        tag,
        name: data?.courier?.display_name ?? null,
      });
      void queryClient.invalidateQueries({ queryKey: ['workforce-invites'] });
      toast.success('Invite sent');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not send invite'),
  });

  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    toast.success('Code copied');
  };

  const close = () => onOpenChange(false);
  const pad = 'px-6 sm:px-7';
  const title = lastCode ? 'Share this code' : tagInviteSent ? 'Invite sent' : dialogTitle;

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent hideCloseButton className="rfd rfd-dialog rfdb sm:max-w-[480px]">
        <div className={cn(pad, 'pt-6 sm:pt-7')}>
          <div className="flex items-start justify-between gap-4">
            <ResponsiveDialogTitle className="rfdb-title text-left">{title}</ResponsiveDialogTitle>
            <button type="button" className="rfdb-x" aria-label="Close" onClick={close}>
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          <ResponsiveDialogDescription className={cn('text-left', lastCode || tagInviteSent ? 'sr-only' : 'rfdb-sub mt-1')}>
            {lastCode
              ? `Give this code to your ${who}.`
              : tagInviteSent
                ? `The ${who} gets the invite in the app.`
                : dialogDescription}
          </ResponsiveDialogDescription>
        </div>

        {tagInviteSent ? (
          <div className={cn(pad, 'flex flex-col items-center gap-3 py-8 text-center')}>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15">
              <Check className="h-8 w-8 text-emerald-600 dark:text-emerald-400" strokeWidth={2.5} aria-hidden="true" />
            </span>
            <p className="text-[15px] text-[var(--rfd-body)]">
              {formatCourierRoamTagDisplay(tagInviteSent.tag)}
              {tagInviteSent.name ? ` · ${tagInviteSent.name}` : ''}
            </p>
          </div>
        ) : lastCode ? (
          <div className={cn(pad, 'space-y-4 pt-5')}>
            <div className="rfdb-code" aria-label={`Invite code ${lastCode}`}>
              {lastCode}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                className={cn('rfd-btn rfd-btn-secondary w-full sm:w-auto', copied && 'text-[var(--rfd-primary)]')}
                onClick={() => copyCode(lastCode)}
              >
                {copied ? <Check className="h-5 w-5" aria-hidden="true" /> : <Copy className="h-5 w-5" aria-hidden="true" />}
                {copied ? 'Code copied' : 'Copy code'}
              </button>
            </div>
            <p className="text-center text-sm text-[var(--rfd-body)] sm:text-left">
              The code works once.{lastExpiry ? ` It stops working on ${lastExpiry}.` : ''}
            </p>
          </div>
        ) : (
          <div className={cn(pad, 'space-y-4 pt-5')}>
            {isCourier ? (
              <div className="flex gap-2" role="group" aria-label="How to invite">
                <button
                  type="button"
                  className="rfd-pill flex-1 justify-center"
                  data-on={inviteMode === 'roam_tag' ? 'true' : undefined}
                  aria-pressed={inviteMode === 'roam_tag'}
                  onClick={() => setInviteMode('roam_tag')}
                >
                  By Roam Tag
                </button>
                <button
                  type="button"
                  className="rfd-pill flex-1 justify-center"
                  data-on={inviteMode === 'code' ? 'true' : undefined}
                  aria-pressed={inviteMode === 'code'}
                  onClick={() => setInviteMode('code')}
                >
                  Invite code
                </button>
              </div>
            ) : null}

            {isCourier && inviteMode === 'roam_tag' ? (
              <div>
                <label htmlFor="invite-roam-tag" className="rfdb-label">
                  Courier&apos;s Roam Tag
                </label>
                <div className="relative">
                  <span
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[var(--rfd-muted)]"
                    aria-hidden="true"
                  >
                    @
                  </span>
                  <input
                    id="invite-roam-tag"
                    className="rfdb-input"
                    style={{ paddingLeft: 32 }}
                    value={roamTag.replace(/^@+/, '')}
                    onChange={(e) => setRoamTag(e.target.value.replace(/^@+/, '').toLowerCase())}
                    placeholder="courier_handle"
                    autoCapitalize="none"
                    autoComplete="off"
                  />
                </div>
                <p className="rfdb-hint">They’ll get an invite in the app to accept or decline.</p>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="invite-email" className="rfdb-label">
                    Email (optional)
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    className="rfdb-input"
                    value={invitedEmail}
                    onChange={(e) => setInvitedEmail(e.target.value)}
                    onBlur={() => setEmailTouched(true)}
                    placeholder={`${who}@example.com`}
                    aria-invalid={showEmailError || undefined}
                    aria-describedby={showEmailError ? 'invite-email-error' : undefined}
                  />
                  {showEmailError ? (
                    <p id="invite-email-error" className="rfdb-error">
                      Enter a valid email address, or leave it blank.
                    </p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="invite-phone" className="rfdb-label">
                    Phone (optional)
                  </label>
                  <input
                    id="invite-phone"
                    type="tel"
                    className="rfdb-input"
                    value={invitedPhone}
                    onChange={(e) => setInvitedPhone(e.target.value)}
                    placeholder="876 555 0123"
                  />
                </div>
              </>
            )}
          </div>
        )}

        <div className={cn(pad, 'flex flex-col-reverse gap-3 pb-6 pt-8 sm:flex-row sm:items-center sm:justify-between sm:pb-7')}>
          {lastCode || tagInviteSent ? (
            <button type="button" className="rfd-btn rfd-btn-primary w-full sm:ml-auto sm:w-auto" onClick={close}>
              Done
            </button>
          ) : (
            <>
              <button type="button" className="rfd-btn rfd-btn-secondary w-full sm:w-auto" onClick={close}>
                Cancel
              </button>
              {isCourier && inviteMode === 'roam_tag' ? (
                <button
                  type="button"
                  className="rfd-btn rfd-btn-primary w-full sm:w-auto"
                  disabled={createByTag.isPending || !normalizeCourierRoamTagName(roamTag)}
                  onClick={() => createByTag.mutate()}
                >
                  {createByTag.isPending ? 'Sending…' : 'Send invite'}
                </button>
              ) : (
                <button
                  type="button"
                  className="rfd-btn rfd-btn-primary w-full sm:w-auto"
                  disabled={createInvite.isPending}
                  onClick={() => {
                    if (emailInvalid) {
                      setEmailTouched(true);
                      return;
                    }
                    createInvite.mutate();
                  }}
                >
                  {createInvite.isPending ? 'Creating…' : 'Create invite code'}
                </button>
              )}
            </>
          )}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

export function WorkforceInvitePanel({
  serviceLine,
  inviteButtonLabel,
  dialogTitle,
  dialogDescription,
  variant = 'full',
  buttonClassName,
}: Props) {
  const [inviteOpen, setInviteOpen] = useState(false);

  return (
    <>
      {variant === 'full' && <WorkforcePendingInvites serviceLine={serviceLine} />}

      <Button
        variant={variant === 'button' && !buttonClassName ? 'outline' : 'default'}
        className={
          buttonClassName ||
          (variant === 'button' ? '' : 'bg-indigo-600 hover:bg-indigo-700')
        }
        onClick={() => setInviteOpen(true)}
      >
        <Plus className="mr-2 h-4 w-4" />
        {inviteButtonLabel}
      </Button>

      <WorkforceInviteDialog
        serviceLine={serviceLine}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        dialogTitle={dialogTitle}
        dialogDescription={dialogDescription}
      />
    </>
  );
}
