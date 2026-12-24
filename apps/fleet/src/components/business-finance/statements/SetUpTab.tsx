/** Statements → Set up (Stitch Screens 11 and 12): four things only the owner knows. */
import { useState } from 'react';
import { Check, Landmark, Plus, Scale, ShieldCheck, Trash2 } from 'lucide-react';
import { carName, dayLabel, lifeWords, type InsuranceShareRow, type OwnerMoneyRow, type SetupAssetRow, type SetupLoanRow, type SetupVehicle } from '@roam/finance-core';
import { usePermissions } from '../../../hooks/usePermissions';
import { CardError, CardSkeleton, Chip, cx, jmd, r } from './stLook';
import { ConfirmPopup, failReason, PlateBox } from '../bfLook';
import { useIsCompact } from '../../ui/use-mobile';
import { useDeleteSetup, useOwnerElsewhere, useSetup, type SetupData } from './statementsApi';
import { NotOnPhone, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { usePhoneSections } from '../../phone/PhoneSections';
import { PhoneRow, PhoneRowCard } from '../PhoneRow';
import { CarPriceDialog, InsuranceShareDialog, LoanDialog, OpeningBalancesDialog, OwnerMoneyDialog } from './SetupDialogs';

type Open =
  | { kind: 'books' }
  | { kind: 'car'; vehicle: SetupVehicle | null; asset: SetupAssetRow | null }
  | { kind: 'loan'; loan: SetupLoanRow | null }
  | { kind: 'owner'; entry: OwnerMoneyRow | null; direction: 'in' | 'out' }
  | { kind: 'share'; entry: InsuranceShareRow | null }
  | { kind: 'remove'; what: 'car' | 'loan' | 'owner-money' | 'insurance-share'; id: string; text: string };

function day(ymd: string): string {
  return `${dayLabel(ymd)} ${ymd.slice(0, 4)}`;
}

function CheckRow({ done, title, sub, children }: { done: boolean; title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center max-md:flex-row max-md:items-center max-md:py-3 gap-3 py-4 border-t border-[#f0f2f8] first:border-t-0 dark:border-slate-800">
      <span
        className={cx(
          'w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0',
          done ? r.tone.green : 'border-2 border-dashed border-[#e2e8f0] dark:border-slate-800',
        )}
      >
        {done ? <Check className="w-4 h-4" /> : null}
      </span>
      <div className="flex-1 min-w-0">
        <p className={r.label}>{title}</p>
        <p className={cx(r.small, r.muted)}>{sub}</p>
      </div>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

function RemoveDialog({ what, id, text, onClose }: { what: 'car' | 'loan' | 'owner-money' | 'insurance-share'; id: string; text: string; onClose: () => void }) {
  const del = useDeleteSetup(what);
  return (
    <ConfirmPopup
      open
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title="Remove this?"
      confirmLabel="Remove"
      cancelLabel="Keep it"
      danger
      busy={del.isPending}
      onConfirm={() => del.mutate(id, { onSuccess: onClose })}
      error={del.error ? failReason(del.error) ?? 'It was not removed. Check your connection and try again.' : null}
      testId="fs-remove-confirm"
    >
      <p className={cx(r.label, r.text)}>{text}</p>
      <p>Your statements will be worked out again without it.</p>
    </ConfirmPopup>
  );
}

function Dialogs({ open, setup, close }: { open: Open | null; setup: SetupData; close: () => void }) {
  if (!open) return null;
  if (open.kind === 'books') return <OpeningBalancesDialog setup={setup} onClose={close} />;
  if (open.kind === 'car') return <CarPriceDialog setup={setup} vehicle={open.vehicle} asset={open.asset} onClose={close} />;
  if (open.kind === 'loan') return <LoanDialog setup={setup} loan={open.loan} onClose={close} />;
  if (open.kind === 'owner') return <OwnerMoneyDialog setup={setup} entry={open.entry} direction={open.direction} onClose={close} />;
  if (open.kind === 'share') return <InsuranceShareDialog setup={setup} entry={open.entry} onClose={close} />;
  return <RemoveDialog what={open.what} id={open.id} text={open.text} onClose={close} />;
}

/** First visit (Screen 12): nothing entered yet. */
function FirstVisit({ setOpen, canEdit, firstCar }: { setOpen: (o: Open) => void; canEdit: boolean; firstCar: SetupVehicle | null }) {
  return (
    <section className={cx(r.card, 'p-6 sm:p-10 max-md:!px-4 max-md:!py-1')} data-testid="fs-setup-first-visit">
      <NotOnPhone><div className="flex flex-col items-center text-center max-w-xl mx-auto">
        <span className={cx('w-14 h-14 rounded-2xl inline-flex items-center justify-center', r.tone.indigo)}>
          <Scale className="w-7 h-7" />
        </span>
        <h2 className={cx(r.h2, 'mt-4')}>Add a few things to finish your statements</h2>
        <p className={cx(r.body, r.muted, 'mt-1')}>Roam already has your fares, costs and bank statements. It needs four things only you know.</p>
      </div></NotOnPhone>
      <div className="max-w-2xl mx-auto mt-6 max-md:mt-0">
        <CheckRow done={false} title="Start date and opening balances" sub="Your bank balance on the day you start">
          {canEdit ? <button type="button" className={r.btnPrimary} onClick={() => setOpen({ kind: 'books' })}>Add</button> : null}
        </CheckRow>
        <CheckRow done={false} title="Cars" sub="What you paid for each car and when">
          {canEdit ? <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'car', vehicle: firstCar, asset: null })}>Add</button> : null}
        </CheckRow>
        <CheckRow done={false} title="Loans" sub="Any car loan or hire purchase · skip if you have none">
          {canEdit ? <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'loan', loan: null })}>Add</button> : null}
        </CheckRow>
        <CheckRow done={false} title="Money between you and the business" sub="Money you put in or took out">
          {canEdit ? <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'owner', entry: null, direction: 'in' })}>Add</button> : null}
        </CheckRow>
      </div>
      <PhoneHelp><p className={cx(r.small, r.muted, 'text-center mt-6')}>Profit &amp; Loss already works. Depreciation shows once your cars have a price.</p></PhoneHelp>
    </section>
  );
}

function OwnerElsewhereList({ q }: { q: ReturnType<typeof useOwnerElsewhere> }) {
  if (q.isLoading) return <CardSkeleton lines={3} />;
  if (q.error || !q.data) {
    return (
      <p className={cx(r.small, r.muted)}>
        Could not load what Roam already counts.{' '}
        <button type="button" className={r.btn} onClick={() => void q.refetch()}>Try again</button>
      </p>
    );
  }
  const a = q.data;
  const rows: Array<{ key: string; title: string; sub: string; amount: number }> = [
    ...a.cars.map((c) => ({ key: `car-${c.id}`, title: `Car ${c.label}`, sub: `Bought ${day(c.boughtOn)} with your own money`, amount: c.amount })),
    ...(a.expenses.count
      ? [{ key: 'exp', title: 'Expenses you paid yourself', sub: `${a.expenses.count === 1 ? '1 expense' : `${a.expenses.count} expenses`} in Expense Hub paid with "My own money"`, amount: a.expenses.total }]
      : []),
  ];
  return (
    <div data-testid="fs-setup-owner-auto">
      <p className={r.label}>Counted for you since {day(a.from)}</p>
      {rows.length ? (
        <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
          {rows.map((x) => (
            <li key={x.key} className="flex items-center gap-3 py-3">
              <div className="flex-1 min-w-0">
                <p className={r.body}>{x.title}</p>
                <p className={cx(r.small, r.muted)}>{x.sub}</p>
              </div>
              <p className={cx(r.label, 'tabular-nums', x.amount < 0 && r.red)}>{x.amount < 0 ? `−${jmd(-x.amount)}` : jmd(x.amount)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cx(r.small, r.muted, 'py-2')}>
          Nothing yet. Pick "My own money" when you add a car price or an expense, and it shows up here by itself.
        </p>
      )}
      {a.carsBeforeStart.length ? (
        <p className={cx(r.small, r.muted, 'mt-2')}>
          {a.carsBeforeStart.map((c) => c.label).join(', ')}: bought before your books start, so already counted in what the business had on {day(a.from)}.
        </p>
      ) : null}
      {a.fuelOwedToYou > 0.005 ? (
        <p className={cx(r.small, r.muted, 'mt-2')}>
          Company fuel you paid yourself ({jmd(a.fuelOwedToYou)}) shows as Owed to you on the Balance Sheet, because the business pays it back.
        </p>
      ) : null}
    </div>
  );
}

const trash = (label: string, onClick: () => void) => (
  <button type="button" aria-label={label} onClick={onClick} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569] active:bg-[#f5f6fe]">
    <Trash2 className="h-[18px] w-[18px]" aria-hidden />
  </button>
);

export function SetUpTab() {
  const q = useSetup();
  const elsewhere = useOwnerElsewhere();
  const { can } = usePermissions();
  const canEdit = can('transactions.edit');
  const [open, setOpen] = useState<Open | null>(null);
  const phone = useIsCompact();
  const onPhone = usePhoneFrame() !== null;
  const parts = usePhoneSections('Set up parts', [
    { id: 'list', label: 'To do' },
    { id: 'cars', label: 'Cars' },
    { id: 'loans', label: 'Loans' },
    { id: 'owner', label: 'Your money' },
    { id: 'insurance', label: 'Insurance' },
  ]);

  if (q.isLoading) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardSkeleton lines={6} />
      </section>
    );
  }
  if (q.isError || !q.data) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardError title="Set up" error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }
  const s = q.data;
  const c = s.checklist;
  const auto = elsewhere.data;
  const autoCount = auto ? auto.cars.length + auto.expenses.count : 0;
  const nothing = !c.books && !s.assets.length && !s.loans.length && !s.ownerMoney.length && !s.insuranceShares.length;
  const assetByVehicle = new Map(s.assetRows.filter((a) => a.vehicleId).map((a) => [a.vehicleId as string, a]));
  const carRows: Array<{ vehicle: SetupVehicle | null; asset: (typeof s.assetRows)[number] | null }> = [
    ...s.vehicles
      .filter((v) => String(v.status || '').toLowerCase() !== 'inactive' || assetByVehicle.has(v.id))
      .map((v) => ({ vehicle: v, asset: assetByVehicle.get(v.id) ?? null })),
    ...s.assetRows.filter((a) => !a.vehicleId || !s.vehicles.some((v) => v.id === a.vehicleId)).map((a) => ({ vehicle: null, asset: a })),
  ];

  return (
    <section className="space-y-5" data-testid="statements-setup">
      <PhoneHelp text="Four things only you know. Roam works out everything else."><div>
        <h2 className={r.h2}>Set up your books</h2>
        <p className={cx(r.body, r.muted)}>Four things only you know. Roam works out everything else.</p>
      </div></PhoneHelp>
      {nothing ? null : parts.strip}

      {!canEdit ? <PhoneHelp><p className={cx(r.small, r.muted)}>Only people who can edit money records can change these.</p></PhoneHelp> : null}

      {nothing ? (
        <FirstVisit setOpen={setOpen} canEdit={canEdit} firstCar={s.vehicles.find((v) => String(v.status || '').toLowerCase() !== 'inactive') ?? s.vehicles[0] ?? null} />
      ) : (
        <>
          {parts.show('list') ? <section className={cx(r.card, 'px-5 sm:px-6 py-2')} data-testid="fs-setup-checklist">
            <CheckRow
              done={c.books}
              title="Start date and opening balances"
              sub={c.books && s.books ? `From ${day(s.books.booksStart)} · bank ${jmd(s.books.cashAtBank)}` : 'Your bank balance on the day you start'}
            >
              {canEdit ? <button type="button" className={c.books ? r.btn : r.btnPrimary} onClick={() => setOpen({ kind: 'books' })}>{c.books ? 'Edit' : 'Add'}</button> : null}
            </CheckRow>
            <CheckRow done={c.carsTotal > 0 && c.carsPriced >= c.carsTotal} title="Cars" sub={`${c.carsPriced} of ${c.carsTotal} cars have a price`}>
              {null}
            </CheckRow>
            <CheckRow done title="Loans" sub={c.loans ? `${c.loans === 1 ? '1 loan' : `${c.loans} loans`} · ${jmd(c.loansOwed)} owed` : 'No loans entered · add one if you have one'}>
              {canEdit ? <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'loan', loan: null })}>Add a loan</button> : null}
            </CheckRow>
            <CheckRow
              done={c.ownerEntries > 0 || autoCount > 0}
              title="Money between you and the business"
              sub={
                c.ownerEntries || autoCount
                  ? `Put in ${jmd(s.ownerTotals.putIn + (auto?.putIn ?? 0))}, took out ${jmd(s.ownerTotals.tookOut + (auto?.tookOut ?? 0))}${autoCount ? ' · most of it counted for you' : ''}`
                  : 'Counted for you from cars and expenses'
              }
            >
              {null}
            </CheckRow>
          </section> : null}

          {parts.show('cars') ? <section className={cx(!onPhone && cx(r.card, 'overflow-hidden'))} data-testid="fs-setup-cars">
            {onPhone ? (
              <div className="space-y-3">
                {carRows.length ? (
                  <PhoneRowCard data-testid="fs-setup-car-cards">
                    {carRows.map(({ vehicle, asset }) => (
                      <PhoneRow
                        key={asset?.id || vehicle?.id}
                        title={[vehicle?.plate || asset?.label, vehicle ? carName(vehicle) : 'Other asset'].filter(Boolean).join(' · ')}
                        sub={
                          asset ? (
                            <>
                              Paid {jmd(asset.price)} · {day(asset.boughtOn)}
                              <span className="block">{jmd(asset.monthly)} a month · {lifeWords(asset)} · sale value {asset.salvagePercent}%</span>
                            </>
                          ) : (
                            <span className={r.amber}>No price yet, so it is not counted</span>
                          )
                        }
                        value={asset && !asset.disposedOn ? jmd(asset.worthToday) : undefined}
                        under={asset?.disposedOn ? <Chip tone="grey">Sold {day(asset.disposedOn)}{asset.soldFor != null ? ` for ${jmd(asset.soldFor)}` : ''}</Chip> : asset ? <span className={cx(r.small, r.muted)}>worth today</span> : undefined}
                        openLabel={asset ? 'Edit' : 'Add price'}
                        onOpen={canEdit ? () => setOpen({ kind: 'car', vehicle, asset }) : undefined}
                        trail={canEdit && asset ? trash(`Remove the price for ${asset.label}`, () => setOpen({ kind: 'remove', what: 'car', id: asset.id, text: `The price for ${asset.label}` })) : undefined}
                      />
                    ))}
                  </PhoneRowCard>
                ) : <p className={cx(r.body, r.muted)}>No cars in your fleet yet.</p>}
                {canEdit ? (
                  <button type="button" className={cx(r.btn, 'w-full')} onClick={() => setOpen({ kind: 'car', vehicle: null, asset: null })}>
                    <Plus className="w-4 h-4" /> Other asset
                  </button>
                ) : null}
              </div>
            ) : <>
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 pt-5 pb-3">
              <h3 className={r.h3}>Cars</h3>
              {canEdit ? (
                <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'car', vehicle: null, asset: null })}>
                  <Plus className="w-4 h-4" /> Other asset
                </button>
              ) : null}
            </div>
            {phone ? (
              <ul className="space-y-3 px-5 pb-5" data-testid="fs-setup-car-cards">
                {carRows.map(({ vehicle, asset }) => {
                  const plate = vehicle?.plate || asset?.label || '';
                  const terms: Array<[string, React.ReactNode]> = asset
                    ? [
                        ['Price paid', jmd(asset.price)],
                        ['Bought', day(asset.boughtOn)],
                        ['Keep for', lifeWords(asset)],
                        ['Sale value', `${asset.salvagePercent}%`],
                        ['Worth today', asset.disposedOn ? <Chip tone="grey">Sold {day(asset.disposedOn)}{asset.soldFor != null ? ` for ${jmd(asset.soldFor)}` : ''}</Chip> : jmd(asset.worthToday)],
                        ['A month', jmd(asset.monthly)],
                      ]
                    : [];
                  return (
                    <li key={asset?.id || vehicle?.id} className="rounded-2xl border border-[#eef0f6] p-4 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        {plate ? <PlateBox plate={plate} /> : null}
                        <span className={cx(r.body, 'font-medium')}>{vehicle ? carName(vehicle) : 'Other asset'}</span>
                      </div>
                      {asset ? (
                        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                          {terms.map(([k, v]) => (
                            <div key={k} className="min-w-0">
                              <dt className={cx(r.small, r.muted)}>{k}</dt>
                              <dd className={cx(r.label, 'tabular-nums')}>{v}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className={cx(r.small, r.amber, 'mt-2')}>No price yet, so it is not counted as something you own.</p>
                      )}
                      {canEdit ? (
                        <div className="mt-3 flex gap-2">
                          <button type="button" className={cx(r.btn, 'flex-1')} onClick={() => setOpen({ kind: 'car', vehicle, asset })}>
                            {asset ? 'Edit' : 'Add price'}
                          </button>
                          {asset ? (
                            <button
                              type="button"
                              className={cx(r.btn, '!w-[52px] !px-0')}
                              aria-label={`Remove the price for ${asset.label}`}
                              onClick={() => setOpen({ kind: 'remove', what: 'car', id: asset.id, text: `The price for ${asset.label}` })}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
                {!carRows.length ? <li className={cx(r.body, r.muted)}>No cars in your fleet yet.</li> : null}
              </ul>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px]">
                <thead>
                  <tr className="border-y border-[#e2e8f0] dark:border-slate-800">
                    {['Plate', 'Car', 'Price paid', 'Bought', 'Keep for', 'Sale value', 'Worth today', 'A month', ''].map((h, i) => (
                      <th key={h || i} className={cx(r.th, i === 0 && 'first:pl-5 sm:first:pl-6', i >= 2 && i !== 3 && i !== 4 && 'text-right', i === 8 && 'last:pr-5')}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {carRows.map(({ vehicle, asset }) => (
                    <tr key={asset?.id || vehicle?.id} className={r.row}>
                      <td className={cx(r.td, 'first:pl-5 sm:first:pl-6 font-medium')}>{vehicle?.plate || asset?.label}</td>
                      <td className={r.td}>{vehicle ? carName(vehicle) : 'Other asset'}</td>
                      {asset ? (
                        <>
                          <td className={cx(r.td, 'text-right')}>{jmd(asset.price)}</td>
                          <td className={r.td}>{day(asset.boughtOn)}</td>
                          <td className={r.td}>{lifeWords(asset)}</td>
                          <td className={cx(r.td, 'text-right')}>{asset.salvagePercent}%</td>
                          <td className={cx(r.td, 'text-right')}>
                            {asset.disposedOn ? <Chip tone="grey">Sold {day(asset.disposedOn)}{asset.soldFor != null ? ` for ${jmd(asset.soldFor)}` : ''}</Chip> : jmd(asset.worthToday)}
                          </td>
                          <td className={cx(r.td, 'text-right')}>{jmd(asset.monthly)}</td>
                        </>
                      ) : (
                        <td colSpan={6} className={cx(r.td, r.amber)}>No price yet, so it is not counted as something you own.</td>
                      )}
                      <td className={cx(r.td, 'last:pr-5 text-right whitespace-nowrap')}>
                        {canEdit ? (
                          <span className="inline-flex gap-2">
                            <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'car', vehicle, asset })}>
                              {asset ? 'Edit' : 'Add price'}
                            </button>
                            {asset ? (
                              <button
                                type="button"
                                className={r.btn}
                                aria-label={`Remove the price for ${asset.label}`}
                                onClick={() => setOpen({ kind: 'remove', what: 'car', id: asset.id, text: `The price for ${asset.label}` })}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ) : null}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                  {!carRows.length ? (
                    <tr className={r.row}><td colSpan={9} className={cx(r.td, r.muted, 'first:pl-5')}>No cars in your fleet yet.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            )}
            </>}
          </section> : null}

          {parts.show('loans') ? <section className={cx(r.card, 'p-5 sm:p-6')} data-testid="fs-setup-loans">
            <div className="flex items-center justify-between gap-3 mb-3">
              <NotOnPhone><h3 className={r.h3}>Loans</h3></NotOnPhone>
              {canEdit ? (
                <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'loan', loan: null })}>
                  <Plus className="w-4 h-4" /> Add a loan
                </button>
              ) : null}
            </div>
            {s.loanRows.length ? (
              <ul className="space-y-3">
                {s.loanRows.map((l) => (
                  <li key={l.id} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-[#eef0f6] p-4 dark:border-slate-800">
                    <span className={cx('w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                      <Landmark className="w-5 h-5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className={r.label}>{l.lender}{l.car ? ` · ${l.car}` : ''}</p>
                      <p className={cx(r.small, r.muted)}>
                        Borrowed {jmd(l.amount)} on {day(l.startOn)} · {l.annualRate}% · {jmd(l.monthlyPayment)} a month
                      </p>
                    </div>
                    <p className={cx(r.label, 'tabular-nums')}>{jmd(l.owedToday)} owed</p>
                    {canEdit ? (
                      <span className="inline-flex gap-2">
                        <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'loan', loan: l })}>Edit</button>
                        <button
                          type="button"
                          className={r.btn}
                          aria-label={`Remove the loan from ${l.lender}`}
                          onClick={() => setOpen({ kind: 'remove', what: 'loan', id: l.id, text: `The loan from ${l.lender}` })}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={cx(r.body, r.muted)}>No loans entered. If a car is on a loan or hire purchase, add it so interest shows on the Profit &amp; Loss.</p>
            )}
          </section> : null}

          {parts.show('owner') ? <section className={cx(r.card, 'p-5 sm:p-6')} data-testid="fs-setup-owner">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <NotOnPhone><h3 className={r.h3}>Money between you and the business</h3></NotOnPhone>
              {canEdit ? (
                <span className="flex flex-col sm:flex-row gap-2">
                  <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'owner', entry: null, direction: 'in' })}>I put money in</button>
                  <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'owner', entry: null, direction: 'out' })}>I took money out</button>
                </span>
              ) : null}
            </div>
            <OwnerElsewhereList q={elsewhere} />
            {s.ownerMoney.length ? (
              <>
              <p className={cx(r.label, 'mt-4 mb-1')}>Added by you</p>
              <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {s.ownerMoney.map((o) => (
                  <li key={o.id} className="flex flex-col sm:flex-row sm:items-center gap-2 py-3">
                    <div className="flex-1 min-w-0">
                      <p className={r.label}>{day(o.onDate)} · {o.direction === 'in' ? 'You put in' : 'You took out'}</p>
                      {o.note ? <p className={cx(r.small, r.muted)}>{o.note}</p> : null}
                    </div>
                    <p className={cx(r.label, 'tabular-nums', o.direction === 'out' && r.red)}>
                      {o.direction === 'out' ? `−${jmd(o.amount)}` : jmd(o.amount)}
                    </p>
                    {canEdit ? (
                      <span className="inline-flex gap-2">
                        <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'owner', entry: o, direction: o.direction })}>Edit</button>
                        <button
                          type="button"
                          className={r.btn}
                          aria-label="Remove this entry"
                          onClick={() => setOpen({ kind: 'remove', what: 'owner-money', id: o.id, text: `${o.direction === 'in' ? 'Money in' : 'Money out'} of ${jmd(o.amount)} on ${day(o.onDate)}` })}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              </>
            ) : (
              <PhoneHelp><p className={cx(r.small, r.muted, 'mt-3')}>
                Only add money here that Roam cannot see. Bank lines marked Not business are not fleet money and are never used.
              </p></PhoneHelp>
            )}
          </section> : null}
          {parts.show('insurance') ? <section className={cx(r.card, 'p-5 sm:p-6')} data-testid="fs-setup-insurance-share">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <div>
                <h3 className={r.h3}>What drivers pay toward insurance</h3>
                <p className={cx(r.small, r.muted)}>Skip this if drivers pay nothing toward it.</p>
              </div>
              {canEdit ? (
                <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'share', entry: null })}>
                  <Plus className="w-4 h-4" /> Add
                </button>
              ) : null}
            </div>
            {s.insuranceShareRows.length ? (
              <ul className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                {s.insuranceShareRows.map((x) => (
                  <li key={x.id} className="flex flex-col sm:flex-row sm:items-center gap-3 py-3">
                    <span className={cx('w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0', r.tone.indigo)}>
                      <ShieldCheck className="w-5 h-5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className={r.label}>{x.car || 'All cars'} · {jmd(x.amount)} a {x.per}</p>
                      <p className={cx(r.small, r.muted)}>
                        From {day(x.fromOn)}{x.toOn ? ` until ${day(x.toOn)}` : ''}{x.note ? ` · ${x.note}` : ''}
                      </p>
                    </div>
                    <p className={cx(r.label, 'tabular-nums')}>{jmd(x.thisMonth)} this month</p>
                    {canEdit ? (
                      <span className="inline-flex gap-2">
                        <button type="button" className={r.btn} onClick={() => setOpen({ kind: 'share', entry: x })}>Edit</button>
                        <button
                          type="button"
                          className={r.btn}
                          aria-label="Remove this entry"
                          onClick={() => setOpen({ kind: 'remove', what: 'insurance-share', id: x.id, text: `${jmd(x.amount)} a ${x.per} toward insurance${x.car ? ` for ${x.car}` : ''}` })}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={cx(r.body, r.muted)}>Nothing entered. If drivers pay part of the insurance each week or month, add it so the Profit &amp; Loss shows both the full cost and their share.</p>
            )}
          </section> : null}
        </>
      )}

      <Dialogs open={open} setup={s} close={() => setOpen(null)} />
    </section>
  );
}
