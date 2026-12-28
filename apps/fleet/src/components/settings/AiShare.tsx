import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanLine } from 'lucide-react';
import { api } from '../../services/api';
import { usePermissions } from '../../hooks/usePermissions';
import { PhoneAlert } from '../phone/PhoneFrame';
import { cn } from '../ui/utils';
import { btn, IconCircle, SCard } from './settingsLook';

const KEY = ['ai-share'];
const useAiShare = (enabled: boolean) => useQuery({ queryKey: KEY, queryFn: () => api.getAiShare(), enabled, staleTime: 5 * 60_000 });
const say = (n: number) => n.toLocaleString('en-US');

/** "Photo reading this month: 212 of 1,000", with a bar. Never a price. */
export function AiShareCard({ phone }: { phone?: boolean }) {
  const { data, isError, isFetching, refetch } = useAiShare(true);
  const share = data ? Math.min(1, data.reads / Math.max(1, data.limit)) : 0;
  return (
    <SCard className={phone ? 'rounded-2xl p-4' : undefined}>
      <div className="flex items-center gap-3" data-testid="ai-share">
        <IconCircle tone="indigo"><ScanLine className="h-5 w-5" /></IconCircle>
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-bold leading-6 text-[#0b1026] dark:text-slate-50">Photo reading this month</h2>
          {data ? (
            <p className="text-[15px] tabular-nums text-[#475569] dark:text-slate-300">{say(data.reads)} of {say(data.limit)}</p>
          ) : isError && !isFetching ? (
            <p role="alert" className="text-[15px] text-[#475569] dark:text-slate-300">Couldn't load</p>
          ) : (
            <div role="status" aria-label="Loading" className="mt-1 h-4 w-24 animate-pulse rounded-full bg-[#eef0f6] dark:bg-slate-800" />
          )}
        </div>
        {isError && !data && !isFetching ? <button type="button" className={btn.secondary} onClick={() => refetch()}>Try again</button> : null}
      </div>
      {data ? (
        <div role="meter" aria-label="Photo reading used this month" aria-valuemin={0} aria-valuemax={data.limit} aria-valuenow={Math.min(data.reads, data.limit)} className="mt-3 h-2 overflow-hidden rounded-full bg-[#e5e7f2] dark:bg-slate-700">
          <div className={cn('h-full min-w-[3px] rounded-full', share >= 1 ? 'bg-[#e11d48]' : share >= 0.8 ? 'bg-[#d97706]' : 'bg-[#4f46e5]')} style={{ width: `${share * 100}%` }} />
        </div>
      ) : null}
    </SCard>
  );
}

/** The owner's notice behind the bell at 80% and at 100%: once a month each, until "Got it". */
export function AiShareNotice() {
  const { role } = usePermissions();
  const client = useQueryClient();
  const { data } = useAiShare(role === 'fleet_owner');
  const level = data?.notice;
  if (!level) return null;
  return (
    <PhoneAlert
      id="ai-share"
      wide="bell"
      tone="warning"
      title={level === 100 ? "This month's photo reading is used up" : "Most of this month's photo reading is used"}
      body={level === 100 ? 'Fills still save. Type their numbers in until next month.' : `${say(data.reads)} of ${say(data.limit)} photos read.`}
      actionLabel="Got it"
      onAction={() => {
        client.setQueryData(KEY, { ...data, notice: null });
        // Not saved: it comes back next time, which is better than losing it.
        void api.aiShareNoticeSeen(level).catch(() => undefined);
      }}
    />
  );
}
