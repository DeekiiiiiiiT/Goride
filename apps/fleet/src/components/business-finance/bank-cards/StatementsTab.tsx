/**
 * Bank & Cards → Statements (Stitch phone screens 16, 60, 61). The file itself is never kept:
 * a row says which dates are in, and what of them is kept for the fleet.
 */
import React from 'react';
import { FileText } from 'lucide-react';
import type { MoneyAccount, StatementUpload } from '../../../services/bankCardsService';
import { cn } from '../../ui/utils';
import { dayLabel, rangeLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { useStatements } from './bankCardsData';
import { accountLong, errText } from './bcParts';
import { jamaicaDay } from '../../toll-tags/tagDetail/tagActivityModel';
import { BcChip, LoadError, SelectBox, SkeletonRows, bc, headingFont, rowBtn } from './bcLook';
import { DriverResultsDialog, type DriverResultsNav } from './DriverResults';
import { NotOnPhone, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneFilters } from '../../phone/PhoneStats';
import { usePhoneSections } from '../../phone/PhoneSections';
import { PhoneRow, PhoneRowCard } from '../PhoneRow';

const kept = (u: StatementUpload) => (u.fleetIn == null ? '' : ` · ${u.lineCount} payment${u.lineCount === 1 ? '' : 's'} kept`);

export function StatementsTab({ accounts, canEdit, onUpload, nav }: { accounts: MoneyAccount[]; canEdit: boolean; onUpload: () => void; nav: DriverResultsNav }) {
  const q = useStatements();
  const [account, setAccount] = React.useState('');
  const [driversOf, setDriversOf] = React.useState<StatementUpload | null>(null);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const items = (q.data?.items || []).filter((u) => !account || u.accountId === account);
  const older = q.data?.older || [];
  const onPhone = usePhoneFrame() !== null;
  const parts = usePhoneSections('Statements shown', [
    { id: 'uploaded', label: 'Uploaded' },
    { id: 'older', label: 'Older uploads' },
  ]);

  const dates = (u: StatementUpload) => (u.periodFrom && u.periodTo ? rangeLabel(u.periodFrom, u.periodTo) : u.fileName);
  // Drivers pay into a bank account, never a card.
  const hasDrivers = (u: StatementUpload) => byId.get(u.accountId)?.kind === 'bank';

  return (
    <div className="space-y-6">
      {driversOf ? (
        <DriverResultsDialog
          uploadId={driversOf.id}
          title={`${accountLong(byId.get(driversOf.accountId))} · ${dates(driversOf)}`}
          nav={nav}
          onClose={() => setDriversOf(null)}
        />
      ) : null}
      {older.length ? parts.strip : null}
      <section hidden={older.length > 0 && !parts.show('uploaded')} className="space-y-3 lg:space-y-0 lg:overflow-hidden lg:rounded-[24px] lg:border lg:border-[#eef0f6] lg:bg-white lg:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:dark:border-slate-800 lg:dark:bg-slate-900">
        <div className={cn('flex flex-col justify-between gap-3 max-md:hidden sm:flex-row sm:items-center lg:border-b lg:px-6 lg:py-4', bc.line)}>
          <h2 className={bc.h2} style={headingFont}>
            Uploaded statements
          </h2>
          <PhoneFilters active={Boolean(account)} onClear={() => setAccount('')} doneLabel="Show statements">
          <div className="sm:w-[280px]">
            <label htmlFor="bc-st-account" className="sr-only">Account</label>
            <SelectBox id="bc-st-account" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{accountLong(a)}</option>
              ))}
            </SelectBox>
          </div>
          </PhoneFilters>
        </div>
        {q.isLoading ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <SkeletonRows rows={3} label="Loading statements…" />
          </div>
        ) : q.isError ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <LoadError message={errText(q.error, "Couldn't load statements.")} onRetry={() => void q.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div className={cn(bc.card, 'space-y-3 px-6 py-12 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
            <p className={cn(bc.text, bc.body)}>No statements uploaded yet.</p>
            {canEdit ? (
              <NotOnPhone>
                <button type="button" className={rowBtn.soft} onClick={onUpload}>
                  Upload statement
                </button>
              </NotOnPhone>
            ) : null}
          </div>
        ) : onPhone ? (
          <PhoneRowCard>
            {items.map((u) => (
              <PhoneRow
                key={u.id}
                onOpen={hasDrivers(u) ? () => setDriversOf(u) : undefined}
                openLabel="Open driver payments"
                title={accountLong(byId.get(u.accountId))}
                sub={
                  <>
                    {u.periodFrom && u.periodTo ? rangeLabel(u.periodFrom, u.periodTo) : u.fileName}{kept(u)}
                    {u.linesSkipped ? ` · ${u.linesSkipped} already saved` : ''}
                    {u.fleetIn != null ? (
                      <>
                        <br />
                        <span className="tabular-nums">In {jd(u.fleetIn)} · Out {jd(u.fleetOut ?? 0)}</span>
                      </>
                    ) : null}
                    <br />
                    Uploaded {dayLabel(jamaicaDay(u.uploadedAt))}
                  </>
                }
                under={
                  <BcChip tone={u.balanceCheck === 'ok' ? 'emerald' : u.balanceCheck === 'off_by' ? 'amber' : 'neutral'}>
                    {u.balanceCheck === 'ok' ? 'Adds up' : u.balanceCheck === 'off_by' ? `Off by ${jd(u.offBy)}` : 'No balance'}
                  </BcChip>
                }
              />
            ))}
          </PhoneRowCard>
        ) : (
          <ul className="space-y-3 lg:space-y-0 lg:divide-y lg:divide-[#f0f2f8] lg:dark:divide-slate-800">
            {items.map((u) => (
              <li
                key={u.id}
                className={cn(bc.card, 'flex flex-col gap-2 p-4 lg:flex-row lg:items-center lg:gap-3 lg:rounded-none lg:border-0 lg:px-6 lg:py-4 lg:shadow-none')}
              >
                <div className="min-w-0 flex-1">
                  <p className={cn('text-[16px] font-semibold lg:text-[15px]', bc.ink)}>{accountLong(byId.get(u.accountId))}</p>
                  <p className={cn(bc.small, bc.muted)}>
                    {u.periodFrom && u.periodTo ? rangeLabel(u.periodFrom, u.periodTo) : u.fileName}{kept(u)}
                    {u.linesSkipped ? ` · ${u.linesSkipped} already saved` : ''}
                  </p>
                </div>
                {u.fleetIn != null ? (
                  <div className={cn(bc.small, 'flex gap-4 tabular-nums')}>
                    <span className={bc.indigo}>in {jd(u.fleetIn)}</span>
                    <span className={bc.ink}>out {jd(u.fleetOut ?? 0)}</span>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 lg:contents">
                  <BcChip tone={u.balanceCheck === 'ok' ? 'emerald' : u.balanceCheck === 'off_by' ? 'amber' : 'neutral'}>
                    {u.balanceCheck === 'ok' ? 'Adds up' : u.balanceCheck === 'off_by' ? `Off by ${jd(u.offBy)}` : 'No balance printed'}
                  </BcChip>
                  <span className={cn(bc.small, bc.muted, 'whitespace-nowrap')}>Uploaded {dayLabel(jamaicaDay(u.uploadedAt))}</span>
                </div>
                {hasDrivers(u) ? (
                  <button type="button" className={cn(rowBtn.secondary, 'shrink-0')} aria-label={`Driver payments: ${accountLong(byId.get(u.accountId))} ${dates(u)}`} onClick={() => setDriversOf(u)}>
                    Driver payments
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {older.length ? (
        <section hidden={!parts.show('older')} className={cn(bc.card, 'overflow-hidden')}>
          {onPhone && parts.show('older') ? (
            <PhoneHelp text="Older uploads: only the Uber payouts were kept. Upload these months again to see every payment. Each one leaves the list once it's uploaded." />
          ) : null}
          <div className={cn('border-b px-4 py-4 max-md:hidden sm:px-6', bc.line)}>
            <h2 className={bc.section} style={headingFont}>
              Older uploads — deposits only
            </h2>
            <p className={cn(bc.small, bc.muted, 'mt-1')}>
              Uploaded before Bank &amp; Cards: only the Uber payouts were kept. Upload these months again to see every payment. Each
              one leaves this list once it's uploaded.
            </p>
          </div>
          <ul className={bc.rows}>
            {older.map((o) => (
              <li key={o.id} className={cn('flex flex-wrap items-center gap-2 px-4 py-3 sm:px-6', bc.text, bc.ink)}>
                <FileText className={cn('h-4 w-4', bc.muted)} aria-hidden />
                <span className="font-semibold">{o.firstDay ? monthName(o.firstDay) : o.fileName}</span>
                {o.firstDay ? (
                  <>
                    <span className={bc.muted}>·</span>
                    <span className={cn(bc.muted, 'break-all')}>{o.fileName}</span>
                  </>
                ) : null}
                <span className={bc.muted}>·</span>
                <span className={bc.muted}>{o.payouts} Uber payout{o.payouts === 1 ? '' : 's'}</span>
                <span className={bc.muted}>·</span>
                <span className={bc.muted}>{o.uploadedAt ? `Uploaded ${dayLabel(String(o.uploadedAt).slice(0, 10))}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** "December 2025" from a YYYY-MM-DD day. */
function monthName(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return names[m - 1] ? `${names[m - 1]} ${y}` : ymd;
}
