import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../../utils/supabase/client';
import type { TagActivity } from './tagActivityModel';

/** One tag's tolls, top-ups and rebates for the dates; the database adds up the totals. */
export async function fetchTagActivity(tagNumber: string, from: string, to: string): Promise<TagActivity> {
  const { data, error } = await supabase.rpc('toll_v2_tag_activity', { p_tag: tagNumber, p_from: from, p_to: to });
  if (error) throw error;
  return data as TagActivity;
}

export function useTagActivity(tagNumber: string, from: string, to: string) {
  return useQuery({
    queryKey: ['toll-tag-activity', tagNumber, from, to],
    queryFn: () => fetchTagActivity(tagNumber, from, to),
    enabled: Boolean(tagNumber && from && to),
    staleTime: 30_000,
  });
}
