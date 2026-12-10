/**
 * Roam Fleet Admin revamp — Sign-up requests (Stitch: sign_up_requests, reject_sign_up_overlay).
 */
import React, { useMemo, useState } from 'react';
import type { FleetAdminCustomer } from '../fleetAdminService';
import type { AdminRoute } from './adminRoute';
import { useAdminData } from './adminData';
import { businessTypeLabel, companyId, companyName, companyStatus } from './adminApi';
import { approveConfirm, ConfirmOverlay, RejectOverlay } from './CompanyOverlays';
import { Button, Chip, CompanyAvatar, dateLabel, EmptyState, ErrorState, FilterPills, Icon, LoadingRows, PageHeader, whenLabel } from './ui';

type Filter = 'waiting' | 'approved' | 'rejected';

export function SignUpsPage({ filter, go }: { filter: Filter; go: (r: AdminRoute) => void }) {
  const { token, customers, reloadCustomers } = useAdminData();
  const [pop, setPop] = useState<null | { kind: 'reject'; c: FleetAdminCustomer } | { kind: 'approve'; c: FleetAdminCustomer }>(null);

  const waiting = useMemo(
    () => customers.data.filter((c) => companyStatus(c) === 'waiting').sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
    [customers.data],
  );
  // "Decided" = someone pressed Approve or Reject in this admin (the server stamps decidedAt).
  const decided = useMemo(
    () => customers.data.filter((c) => c.decidedAt).sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? '')),
    [customers.data],
  );
  const approved = decided.filter((c) => companyStatus(c) !== 'rejected');
  const rejected = decided.filter((c) => companyStatus(c) === 'rejected');
  const list = filter === 'waiting' ? waiting : filter === 'approved' ? approved : rejected;

  return (
    <div>
      <PageHeader title="Sign-up requests" subtitle="New companies waiting for a yes or no." />
      <div className="mb-6">
        <FilterPills<Filter>
          value={filter}
          onChange={(f) => go({ page: 'sign-ups', filter: f })}
          options={[
            { id: 'waiting', label: 'Waiting', count: waiting.length },
            { id: 'approved', label: 'Approved' },
            { id: 'rejected', label: 'Rejected' },
          ]}
        />
      </div>

      {customers.loading && customers.data.length === 0 ? (
        <LoadingRows rows={3} />
      ) : customers.error ? (
        <ErrorState title={customers.error} onRetry={() => void reloadCustomers()} />
      ) : filter === 'waiting' ? (
        <>
          {waiting.length === 0 ? (
            <EmptyState icon="task_alt" title="No sign-ups waiting" body="New companies show here as soon as they sign up." />
          ) : (
            <div className="space-y-5">
              {waiting.map((c) => (
                <WaitingCard key={c.id} c={c} onApprove={() => setPop({ kind: 'approve', c })} onReject={() => setPop({ kind: 'reject', c })} />
              ))}
            </div>
          )}
          {decided.length > 0 ? (
            <section className="mt-10">
              <h2 className="fa-head mb-4 text-[18px] font-bold text-[#0f172a]">Recently decided</h2>
              <DecidedList list={decided.slice(0, 5)} go={go} onApprove={(c) => setPop({ kind: 'approve', c })} />
            </section>
          ) : null}
        </>
      ) : list.length === 0 ? (
        <EmptyState icon="inbox" title={filter === 'approved' ? 'No approved sign-ups yet' : 'No rejected sign-ups'} body="Decisions made here are listed with who made them." />
      ) : (
        <DecidedList list={list} go={go} onApprove={(c) => setPop({ kind: 'approve', c })} />
      )}

      {pop?.kind === 'reject' ? <RejectOverlay token={token} company={pop.c} onClose={() => setPop(null)} onDone={() => void reloadCustomers()} /> : null}
      {pop?.kind === 'approve' ? (
        <ConfirmOverlay {...approveConfirm(token, pop.c, () => void reloadCustomers())} onClose={() => setPop(null)} />
      ) : null}
    </div>
  );
}

function WaitingCard({ c, onApprove, onReject }: { c: FleetAdminCustomer; onApprove: () => void; onReject: () => void }) {
  const id = companyId(c);
  const facts: Array<{ icon: string; text: string }> = [
    { icon: 'person', text: `Owner: ${c.name || '—'}` },
    { icon: 'mail', text: `Email: ${c.email}` },
    ...(c.phone ? [{ icon: 'call', text: `Phone: ${c.phone}` }] : []),
    { icon: 'local_taxi', text: `Business type: ${businessTypeLabel(c.businessType)}` },
  ];
  return (
    <article className="fa-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4">
          <CompanyAvatar id={id} name={companyName(c)} size={48} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">{companyName(c)}</h2>
              <Chip tone="amber">Waiting</Chip>
            </div>
            <p className="mt-1 text-[14px] text-[#64748b]">Signed up {whenLabel(c.createdAt)}</p>
          </div>
        </div>
        <div className="flex gap-3">
          <Button change kind="danger" icon="close" onClick={onReject}>
            Reject
          </Button>
          <Button change kind="primary" icon="check" onClick={onApprove}>
            Approve
          </Button>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#e2e8f0] pt-5">
        {facts.map((f) => (
          <div key={f.icon} className="flex items-center gap-3 text-[15px] text-[#0f172a]">
            <Icon name={f.icon} className="text-[20px] text-[#0f766e]" />
            <span className="truncate">{f.text}</span>
          </div>
        ))}
      </div>
    </article>
  );
}

function DecidedList({ list, go, onApprove }: { list: FleetAdminCustomer[]; go: (r: AdminRoute) => void; onApprove: (c: FleetAdminCustomer) => void }) {
  return (
    <div className="fa-card divide-y divide-[#f1f5f9]">
      {list.map((c) => {
        const rejected = companyStatus(c) === 'rejected';
        return (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <CompanyAvatar id={companyId(c)} name={companyName(c)} size={40} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-[#0f172a]">{companyName(c)}</span>
                  <Chip tone={rejected ? 'rose' : 'emerald'}>{rejected ? 'Rejected' : 'Approved'}</Chip>
                </div>
                <div className="text-[13px] text-[#64748b]">
                  by {c.decidedBy || 'Roam staff'} · {dateLabel(c.decidedAt)}
                  {rejected && c.rejectedReason ? ` · Reason: ${c.rejectedReason}` : ''}
                </div>
              </div>
            </div>
            {rejected ? (
              <Button change size="sm" icon="check" onClick={() => onApprove(c)}>
                Approve after all
              </Button>
            ) : (
              <Button size="sm" onClick={() => go({ page: 'company', orgId: companyId(c), tab: 'overview' })}>
                Open company
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
