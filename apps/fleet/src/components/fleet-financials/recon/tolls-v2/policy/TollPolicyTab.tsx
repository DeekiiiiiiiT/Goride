import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Info } from 'lucide-react';
import { supabase } from '../../../../../utils/supabase/client';
import { useTollV2Commands } from '../useTollV2Commands';
import { Skeleton } from '../../../../ui/skeleton';
import { TollV2ApprovalReasonDialog } from '../dialogs/TollV2DisputeDialogs';
import { TollV2PrimaryButton, TollV2SecondaryButton } from '../TollV2Buttons';
import {
  diffPolicy,
  draftFrom,
  type TollBearer,
  type TollPolicyDraft,
  type TollSettingsRead,
} from './tollPolicyLogic';
import { PhoneFooter } from '../../../../phone/PhoneFrame';

export const TOLL_SETTINGS_KEY = ['toll-v2-settings'] as const;

export async function fetchTollSettings(): Promise<TollSettingsRead> {
  const { data, error } = await supabase.rpc('toll_v2_toll_settings');
  if (error) throw error;
  const d = (data ?? {}) as Partial<TollSettingsRead>;
  return {
    switches: d.switches ?? null,
    disputePolicy: d.disputePolicy ?? null,
    platforms: d.platforms ?? [],
    plazas: d.plazas ?? [],
    missing: d.missing ?? [],
    seeded: d.seeded === true,
    approvals: d.approvals ?? { soleManager: false, thresholdMinor: 500000 },
  };
}

/**
 * Fleet Policy Configuration → Tolls: only "When a dispute doesn't work out" (owner, 21 Nov).
 * Platform rules live in Roam Fleet Admin → Toll platforms; toll prices live in Dominion.
 */
export function TollPolicyTab() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: TOLL_SETTINGS_KEY, queryFn: fetchTollSettings, staleTime: 30_000 });
  const { runCommand, busy, approvalAsk } = useTollV2Commands('');
  const s = query.data;
  const saved = useMemo(() => (s ? draftFrom(s) : null), [s]);
  const [draft, setDraft] = useState<TollPolicyDraft | null>(null);

  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved]);

  const diff = useMemo(() => (saved && draft ? diffPolicy(saved, draft) : null), [saved, draft]);
  const nChanges = diff?.changes.length ?? 0;
  const refresh = () => queryClient.invalidateQueries({ queryKey: TOLL_SETTINGS_KEY });

  if (query.isLoading || !s || !draft) {
    if (query.isError) {
      return <p className="py-10 text-center text-[15px] text-[#475569]">Toll settings could not be loaded.</p>;
    }
    // First load: placeholders shaped like the settings sections.
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <section className="rounded-2xl bg-white p-4 sm:p-6">
          <h3 className="text-[20px] font-bold text-[#0b1026]">When a dispute doesn&apos;t work out</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
        </section>
        <Skeleton className="h-32 w-full rounded-2xl" />
      </div>
    );
  }

  // Owner 21 Nov: toll settings save straight away; no reason, no second manager.
  const save = async () => {
    if (!diff || nChanges === 0) return;
    const body: Record<string, unknown> = { dispute_policy: diff.body.dispute_policy, note: 'Toll settings changed' };
    try {
      const res = await runCommand('change_toll_settings', body);
      if (res === null) return;
      await refresh();
      toast.success('Toll settings saved');
    } catch {
      /* error toast shown by runCommand */
    }
  };

  return (
    <div className="flex flex-col gap-6" data-testid="toll-policy-tab">
      <section className="rounded-2xl bg-white p-4 sm:p-6">
        <h3 className="text-[20px] font-bold text-[#0b1026]">When a dispute doesn&apos;t work out</h3>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <BearerQuestion
            q="When a dispute is lost, who pays?"
            value={draft.lostBearer}
            onChange={(v) => setDraft({ ...draft, lostBearer: v })}
            testId="toll-policy-lost"
          />
          <BearerQuestion
            q="When the driver doesn't send it in time, who pays?"
            value={draft.expiredBearer}
            onChange={(v) => setDraft({ ...draft, expiredBearer: v })}
            testId="toll-policy-expired"
          />
        </div>
        <p className="mt-4 flex items-center gap-2 text-[15px] text-[#475569]">
          <Info className="h-4 w-4 shrink-0" aria-hidden />
          This also applies when Roam only finds the short payment after Uber's 9 days.
        </p>
      </section>

      <PhoneFooter>
      <div className="md:sticky md:bottom-4 md:z-20 md:rounded-2xl md:border md:border-[#eef0f6] md:bg-white/95 md:px-6 md:py-3 md:shadow-[0_8px_24px_rgba(15,23,42,0.08)] md:backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] text-[#475569]" data-testid="toll-policy-change-count">
            {nChanges === 0 ? 'No changes' : `${nChanges} change${nChanges === 1 ? '' : 's'}`}
          </span>
          <div className="flex gap-2">
            <TollV2SecondaryButton type="button" className="w-auto" disabled={nChanges === 0} onClick={() => saved && setDraft(saved)}>
              Discard
            </TollV2SecondaryButton>
            <TollV2PrimaryButton type="button" className="w-auto" disabled={nChanges === 0 || busy} onClick={() => void save()} data-testid="toll-policy-save">
              Save
            </TollV2PrimaryButton>
          </div>
        </div>
      </div>
      </PhoneFooter>

      <TollV2ApprovalReasonDialog
        intent={approvalAsk?.intent ?? null}
        amountMinor={approvalAsk?.amountMinor ?? null}
        onDone={(reason) => approvalAsk?.resolve(reason)}
      />
    </div>
  );
}

function BearerQuestion({
  q,
  value,
  onChange,
  testId,
}: {
  q: string;
  value: TollBearer;
  onChange: (v: TollBearer) => void;
  testId: string;
}) {
  return (
    <div className="rounded-2xl bg-[#f5f6fe] p-4" data-testid={testId}>
      <p className="text-[15px] font-medium text-[#0b1026]">{q}</p>
      <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-[#f5f6fe] p-1" role="radiogroup" aria-label={q}>
        {(['fleet', 'driver'] as const).map((b) => (
          <button
            key={b}
            type="button"
            role="radio"
            aria-checked={value === b}
            onClick={() => onChange(b)}
            className={`min-h-[44px] max-md:!min-h-[48px] rounded-xl text-[15px] font-semibold transition ${value === b ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_8px_20px_-10px_rgba(79,70,229,0.6)]' : 'text-[#475569] hover:bg-white dark:text-slate-300'}`}
          >
            {b === 'fleet' ? 'The fleet' : 'The driver'}
          </button>
        ))}
      </div>
    </div>
  );
}

