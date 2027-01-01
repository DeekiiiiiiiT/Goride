/** Everyone who has rented (S10a). */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, ChevronRight, Plus, Search } from 'lucide-react';
import type { RenterRow } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { PhoneFixed, PhoneFooter, PhoneSearch } from '../phone/PhoneFrame';
import { StateEmpty, StateError, StateLoading, StateNoMatch } from '../vehicles/maintenance-logging/maintLook';
import type { TabProps } from './RentalCalendar';
import { RenterForm } from './RenterForm';
import { btn, Card, cardCls, Initials, smallBtn, Tag } from './rentalLook';
import { dayOf, dayText, initials, money, today } from './rentalTime';
import { useLater, useRental, useRentalRoute } from './rentalUse';

export const Owes = ({ minor }: { minor: number }) => (minor > 0 ? <Tag tone="rose">Owes {money(minor)}</Tag> : <span className="text-[14px] font-semibold text-[#047857]">Paid up</span>);
const lastSay = (r: RenterRow) => (!r.lastAt ? 'No rentals yet' : dayOf(r.lastAt) === today() ? 'Rental today' : dayOf(r.lastAt) > today() ? `Booked ${dayText(r.lastAt)}` : `Last rental ${dayText(r.lastAt)}`);

export function Renters({ actions }: TabProps) {
  const { at, go } = useRentalRoute();
  const { can } = usePermissions();
  const phone = useIsMobile();
  const q = at.get('q') ?? '', filter = at.get('only');
  const words = useLater(q);
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [words, filter]);
  const read = useRental('renters', { ...(words.trim() ? { q: words.trim() } : {}), ...(filter ? { filter } : {}), ...(page ? { skip: page * 25 } : {}) }, { keep: true });
  const adding = at.get('add') === '1';
  const manage = can('rentals.manage');
  const add = manage ? <button type="button" className={cn(btn.primary, phone && 'w-full')} onClick={() => go({ add: '1' }, { keep: true })}><Plus className="h-5 w-5" aria-hidden />New renter</button> : null;
  const chips = (
    <div role="group" aria-label="Which renters" className="flex flex-wrap gap-2">
      {([[null, 'All'], ['owes', 'Owes money'], ['blocked', 'Do not rent']] as const).map(([id, name]) => <button key={name} type="button" aria-pressed={filter === id} onClick={() => go({ only: id }, { keep: true, replace: true })} className={cn('min-h-12 rounded-full border px-4 text-[14px] font-semibold md:min-h-11', filter === id ? 'border-[#0b1026] bg-[#0b1026] text-white' : 'border-[#e2e6f0] bg-white text-[#0b1026] hover:bg-[#f5f6fe]')}>{name}</button>)}
    </div>
  );
  const rows = read.data?.rows ?? [];
  const clear = () => go({ tab: 'renters' }, { replace: true });
  const paging = page || read.data?.more ? <div className="mt-4 flex justify-end gap-2 max-md:[&>button]:flex-1"><button type="button" className={smallBtn} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><button type="button" className={smallBtn} disabled={!read.data?.more || read.isPlaceholderData} onClick={() => setPage(page + 1)}>Next</button></div> : null;
  const body = read.isPending ? <StateLoading label="Loading renters" />
    : read.isError && !read.data ? <StateError title="The renters didn't load" message={read.error.message} onRetry={() => void read.refetch()} />
      : !rows.length ? (words.trim() || filter ? <StateNoMatch onClear={clear} /> : <StateEmpty icon="badge" title="No renters yet" action={phone ? undefined : add} />)
        : phone ? (
          <><ul className="space-y-2.5">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => go({ renter: r.id })} className={cn(cardCls, 'flex w-full items-start gap-3 !rounded-[20px] !p-3.5 text-left active:bg-[#f8f9fe]')}>
                  <Initials>{initials(r.name)}</Initials>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-bold leading-6 text-[#0b1026]">{r.name}</span>
                    <span className="block text-[14px] text-[#475569]">{r.phone}{r.licenceLast3 ? ` · Licence ends in ${r.licenceLast3}` : ''}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-[#475569]">{lastSay(r)}<Owes minor={r.owedMinor} />{r.blocked ? <Tag tone="rose" icon={Ban}>Do not rent</Tag> : null}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>{paging}</>
        ) : (
          <><div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-[14px]">
            <thead><tr className="border-b border-[#e6e9f3] text-[13px] text-[#475569]">{['Renter', 'Phone', 'Licence', 'Last rental'].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}<th scope="col" className="px-3 py-2.5 text-right font-semibold">Money</th><th className="w-10"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} onClick={() => go({ renter: r.id })} className="cursor-pointer border-b border-[#eef0f6] last:border-b-0 hover:bg-[#f8f9fe]">
                <td className="px-3 py-2.5"><span className="flex items-center gap-3"><Initials className="h-9 w-9 text-[13px]">{initials(r.name)}</Initials><button type="button" onClick={(e) => { e.stopPropagation(); go({ renter: r.id }); }} className="min-h-11 text-left text-[15px] font-bold text-[#0b1026]">{r.name}</button></span></td>
                <td className="whitespace-nowrap px-3 py-2.5">{r.phone}</td>
                <td className="whitespace-nowrap px-3 py-2.5">{r.licenceLast3 ? `Ends in ${r.licenceLast3}` : 'Not added'}</td>
                <td className="px-3 py-2.5"><span className="flex flex-wrap items-center gap-2">{lastSay(r)}{r.blocked ? <Tag tone="rose" icon={Ban}>Do not rent</Tag> : null}</span></td>
                <td className="px-3 py-2.5 text-right"><Owes minor={r.owedMinor} /></td>
                <td className="pr-2"><ChevronRight className="h-5 w-5 text-[#64748b]" aria-hidden /></td>
              </tr>
            ))}</tbody>
          </table></div>{paging}</>
        );
  return (
    <>
      {actions && add ? createPortal(add, actions) : null}
      <PhoneSearch value={q} onChange={(v) => go({ q: v }, { keep: true, replace: true })} label="Search name, phone or last 3 of licence" />
      {phone ? <><PhoneFixed>{chips}</PhoneFixed>{body}</> : (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">{chips}
            <label className="relative block w-full max-w-[340px]"><span className="sr-only">Search name, phone or last 3 of licence</span><Search aria-hidden className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" /><input type="search" value={q} onChange={(e) => go({ q: e.target.value }, { keep: true, replace: true })} placeholder="Name, phone or last 3 of licence" className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-12 pr-3 text-[15px] outline-none focus:border-[#4f46e5]" /></label>
          </div>{body}
        </Card>
      )}
      {phone && add && !adding ? <PhoneFooter>{add}</PhoneFooter> : null}
      {adding && manage ? <RenterForm onClose={() => go({ add: null }, { keep: true, replace: true })} onSaved={(r) => go({ renter: r.id }, { replace: true })} /> : null}
    </>
  );
}
