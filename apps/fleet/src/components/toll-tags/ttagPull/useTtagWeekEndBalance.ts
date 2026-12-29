import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../utils/supabase/client';
import { addDays, dayLabel, jmd, whenLabel } from './ttagPullFormat';

/** T-Tag's balance worked back to the end of the week's Sunday. */
export type TtagWeekEndBalance = {
  /** What T-Tag showed, and when it was read (always after the week ended). */
  balanceMinor: number;
  readAt: string;
  /** Every day from Monday to the reading is pulled, so `weekEndMinor` is T-Tag's own Sunday-night balance. */
  complete: boolean;
  /** First day between Sunday and the reading that is not pulled yet. */
  missingFrom: string | null;
  weekEndMinor: number;
};

export function useTtagWeekEndBalance(weekKey: string, enabled: boolean) {
  return useQuery({
    queryKey: ['ttag-week-end-balance', weekKey],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('toll_v2_ttag_balance_at_week_end', { p_week: weekKey });
      if (error) throw error;
      return (data ?? null) as TtagWeekEndBalance | null;
    },
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export type WeekEndNote = { tone: 'match' | 'differ' | 'info'; text: string; pullHelps: boolean };

/** `expectedMinor` is null when Roam has no worked-out balance to compare with (first week). `today` is Jamaica's date. */
export function weekEndNote(
  b: TtagWeekEndBalance | null | undefined,
  weekKey: string,
  expectedMinor: number | null,
  today: string,
): WeekEndNote | null {
  if (!b) return null;
  const sunday = dayLabel(addDays(weekKey, 6));
  if (b.complete && expectedMinor != null && b.weekEndMinor === expectedMinor) {
    return { tone: 'match', text: `T-Tag matches: ${jmd(expectedMinor / 100)} at the end of ${sunday}`, pullHelps: false };
  }
  if (!b.complete) {
    const pullHelps = Boolean(b.missingFrom && b.missingFrom < today);
    return {
      tone: 'info',
      text: `T-Tag showed ${jmd(b.balanceMinor / 100)} (${whenLabel(b.readAt)}). Tolls after ${sunday} are already taken off that. ${
        pullHelps ? 'Pull again' : 'Pull again tomorrow'
      } to compare the two.`,
      pullHelps,
    };
  }
  const had = `T-Tag had ${jmd(b.weekEndMinor / 100)} at the end of ${sunday}`;
  if (expectedMinor == null) return { tone: 'info', text: had, pullHelps: false };
  const gap = b.weekEndMinor - expectedMinor;
  return {
    tone: 'differ',
    text: `${had}. That's ${jmd(Math.abs(gap) / 100)} ${gap < 0 ? 'less' : 'more'} than Roam worked out.`,
    pullHelps: false,
  };
}
