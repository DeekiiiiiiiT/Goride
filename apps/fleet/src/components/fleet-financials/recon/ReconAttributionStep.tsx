import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ReconRunPayload } from '../../../services/reconApi';
import { postReconAttribution } from '../../../services/reconApi';
import { useBusinessConfig } from '../../auth/BusinessConfigContext';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { btn, headingFont, jd, StatusBox } from './reconLook';

export function ReconAttributionStep({
  run,
  onRefresh,
}: {
  run: ReconRunPayload;
  onRefresh: () => void;
}) {
  const unattributed = run.attribution?.rowCount ?? 0;
  const amount = run.attribution?.amountMajor ?? 0;
  const sampleRows = run.attribution?.rows ?? [];
  const { serviceLines } = useBusinessConfig();
  const showDelivery = serviceLines.includes('rush_delivery');
  const onPhone = usePhoneFrame() !== null;
  const [busy, setBusy] = useState<'rideshare' | 'rush_delivery' | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const assignAll = async (serviceLine: 'rideshare' | 'rush_delivery') => {
    if (!sampleRows.length) {
      setError('No row ids loaded — refresh the run or assign from toll/fuel screens.');
      return;
    }
    setBusy(serviceLine);
    setError(null);
    try {
      await postReconAttribution(
        run.run.serviceLine as 'rideshare' | 'rush_delivery',
        run.run.weekKey,
        {
          rows: sampleRows.map((r) => ({
            id: r.id,
            entity: r.entity,
            serviceLine,
          })),
          expectedVersion: run.run.version,
        },
      );
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save attribution');
    } finally {
      setBusy(null);
    }
  };

  const assignOne = async (row: { id: string; entity: 'toll' | 'fuel' }, serviceLine: 'rideshare' | 'rush_delivery') => {
    setRowBusy(`${row.id}:${serviceLine}`);
    setError(null);
    try {
      await postReconAttribution(
        run.run.serviceLine as 'rideshare' | 'rush_delivery',
        run.run.weekKey,
        { rows: [{ id: row.id, entity: row.entity, serviceLine }], expectedVersion: run.run.version },
      );
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save attribution');
    } finally {
      setRowBusy(null);
    }
  };
  const anyBusy = busy !== null || rowBusy !== null;

  return (
    <div className="space-y-5">
      <PhoneHelp text="We couldn't tell if these shared toll and fuel rows were for Rideshare or Delivery. Pick one: it doesn't change what the driver owes. You can change these later until the week is closed." />
      <p className="text-[15px] leading-6 text-[#475569] max-md:hidden dark:text-slate-400">
        We couldn&apos;t tell if these shared toll and fuel rows were for Rideshare or Delivery. Pick one — it
        doesn&apos;t change what the driver owes.
      </p>
      <div className="flex items-baseline gap-3 rounded-2xl border border-[#e0e7ff] bg-[#f5f6fe] px-5 py-4 tabular-nums max-md:items-center max-md:bg-white max-md:px-4 max-md:py-2 dark:border-indigo-900 dark:bg-indigo-950/30">
        <p className="text-[32px] max-md:text-[22px] font-extrabold text-[#0b1026] dark:text-slate-50" style={headingFont}>{unattributed}</p>
        <p className="text-[15px] font-semibold text-[#475569] dark:text-slate-300">
          unattributed row{unattributed === 1 ? '' : 's'}
          {amount > 0 ? ` · ${jd(amount)} total` : ''}
        </p>
      </div>
      {unattributed === 0 ? (
        <StatusBox tone="good" title="Nothing left to assign for this week." />
      ) : (
        <>
          {sampleRows.length > 0 ? (
            <ul className="divide-y divide-[#e9ecf5] overflow-hidden rounded-2xl border border-[#e9ecf5] bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {sampleRows.map((r) => (
                <li key={r.id} className="flex flex-col gap-3 px-4 py-3 max-md:flex-row max-md:items-center max-md:justify-between max-md:py-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center justify-between gap-4 max-md:flex-col max-md:items-start max-md:gap-0 sm:justify-start">
                    <span className="text-[15px] text-[#0b1026] dark:text-slate-100">{r.entity === 'fuel' ? 'Fuel' : 'Toll'}</span>
                    <span className="text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{jd(r.amountMajor)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 max-md:flex sm:flex">
                    <button type="button" className={btn.secondary} disabled={anyBusy} onClick={() => void assignOne(r, 'rideshare')}>
                      {rowBusy === `${r.id}:rideshare` ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Rideshare
                    </button>
                    {showDelivery ? (
                      <button type="button" className={btn.secondary} disabled={anyBusy} onClick={() => void assignOne(r, 'rush_delivery')}>
                        {rowBusy === `${r.id}:rush_delivery` ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        Delivery
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <button type="button" className={btn.secondary} disabled={anyBusy} onClick={() => void assignAll('rideshare')}>
              {busy === 'rideshare' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {showDelivery || onPhone ? 'Assign all to Rideshare' : 'Rideshare'}
            </button>
            {showDelivery ? (
              <button type="button" className={btn.secondary} disabled={anyBusy} onClick={() => void assignAll('rush_delivery')}>
                {busy === 'rush_delivery' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Assign all to Delivery
              </button>
            ) : null}
          </div>
          <p className="text-[13px] text-[#64748b] max-md:hidden dark:text-slate-400">You can change these later until the week is closed.</p>
        </>
      )}
      {sampleRows.length > 0 && sampleRows.length < unattributed ? (
        <p className="text-[13px] font-semibold text-[#b45309]">
          Showing {sampleRows.length} of {unattributed} rows — assign these first, then refresh.
        </p>
      ) : null}
      {error ? <p className="text-[14px] font-semibold text-[#be123c]">{error}</p> : null}
    </div>
  );
}
