/** Paged reads for finance-recon. PostgREST hands back at most 1,000 rows, so every read asks for the next page. */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const PAGE = 1000;

export type ReconEvent = {
  id: string;
  driver_id: string;
  period_anchor: string;
  event_type: string;
  amount_minor: number;
  debit_account_key: string | null;
  credit_account_key: string | null;
};

/** Money events that still count, with the accounts of their linked ledger entry. */
export async function readActiveEvents(
  supabase: Pick<SupabaseClient, "rpc">,
  driverIds: string[],
  from: string,
  to: string,
): Promise<ReconEvent[]> {
  const out: ReconEvent[] = [];
  const drivers = [...new Set(driverIds.filter(Boolean))];
  for (let i = 0; i < drivers.length; i += 200) {
    let after: string | null = null;
    for (;;) {
      const { data, error } = await supabase.rpc("finance_recon_events", {
        p_driver_ids: drivers.slice(i, i + 200),
        p_from: from,
        p_to: to,
        p_after: after,
        p_limit: PAGE,
      });
      if (error) throw error;
      const page = (data ?? []) as ReconEvent[];
      out.push(...page);
      if (page.length < PAGE) break;
      after = page[page.length - 1].id;
    }
  }
  return out;
}

/** Every weekly period since `from`, oldest week first. */
export async function readPeriods<Row extends { id: string; period_anchor: string }>(
  supabase: Pick<SupabaseClient, "from">,
  columns: string,
  from: string,
): Promise<Row[]> {
  const out: Row[] = [];
  let after: string | null = null;
  for (;;) {
    let query = supabase
      .from("driver_financial_periods")
      .select(`id, ${columns}`)
      .gte("period_anchor", from)
      .order("id", { ascending: true })
      .limit(PAGE);
    if (after) query = query.gt("id", after);
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as unknown as Row[];
    out.push(...page);
    if (page.length < PAGE) break;
    after = page[page.length - 1].id;
  }
  return out.sort((a, b) => a.period_anchor.localeCompare(b.period_anchor));
}
