/**
 * RECON-02 / RECON-04: when the record a bank line points at is undone (a bill voided, a top-up
 * or driver payment reversed, a fuel fill deleted, a payout confirm undone), the bank line goes
 * back to To review with a note saying why, so the bank and the books never disagree.
 */
import { getServiceClient } from "./service_client.ts";
import { logAdminAction } from "./audit_log.ts";

export async function releaseBankLinks(opts: {
  orgId: string;
  linkType: string;
  linkIds: string[];
  note: string;
  actorId?: string;
  actorName?: string;
  /** The caller stops when the line can't be put back, so the bank and the books never disagree (F-08). */
  mustWork?: boolean;
}): Promise<number> {
  const ids = [...new Set(opts.linkIds.map((x) => String(x || "").trim()).filter(Boolean))];
  if (!opts.orgId || !opts.linkType || !ids.length) return 0;
  try {
    const { data, error } = await getServiceClient()
      .from("fleet_statement_lines")
      .update({
        status: "to_review",
        link_type: null,
        link_id: null,
        suggestion: null,
        difference_label: null,
        difference_amount: null,
        difference_note: null,
        review_note: opts.note.slice(0, 300),
        decided_by: null,
        decided_at: null,
      })
      .eq("organization_id", opts.orgId)
      .eq("link_type", opts.linkType)
      .in("link_id", ids)
      .select("id, posted_on, amount");
    if (error) throw new Error(error.message);
    const rows = (data || []) as Array<{ id: string; posted_on: string; amount: number }>;
    for (const r of rows) {
      await logAdminAction({
        actorId: String(opts.actorId || "roam"),
        actorName: String(opts.actorName || "Roam"),
        action: "bank_line_released",
        targetId: opts.orgId,
        targetEmail: "N/A",
        details: `Bank line ${r.id} (${String(r.posted_on).slice(0, 10)}, ${r.amount}) was linked to ${opts.linkType} ${ids.join(", ")}; back to To review. ${opts.note}`,
      }).catch(() => {});
    }
    return rows.length;
  } catch (e) {
    if (opts.mustWork) throw new Error("Couldn't put the bank payment back to To review, so nothing was reversed. Try again.");
    // Never block the undo itself; the line can still be put back by hand.
    console.warn("[bank-line-release] failed", opts.linkType, ids.join(","), e instanceof Error ? e.message : String(e));
    return 0;
  }
}
