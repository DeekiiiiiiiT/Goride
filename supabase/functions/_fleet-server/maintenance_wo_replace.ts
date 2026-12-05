/**
 * Edit a finished service (Roam Fleet): the corrected copy is saved as a new service and the old one is voided.
 *
 * The old service must never be lost. So:
 * 1. The database voids the old service and saves the copy in ONE transaction (fleet_replace_work_order).
 *    If the save fails, nothing changed.
 * 2. The copy is then finished (the normal Finish). If that fails before anything was recorded for the copy,
 *    the database puts the old service back and removes the copy, again in one transaction
 *    (fleet_undo_replace_work_order).
 * 3. Only after the copy is finished are the old service's ledger, odometer and due-date changes posted.
 *
 * If the copy was part-finished, the old service stays voided (marked with the save key) and pressing Save changes
 * again with the same key finishes the copy, then posts the old service's changes. That retry never doubles.
 */

export type ReplaceHttpResult = { status: number; body: Record<string, unknown> };

export type ReplaceSaveResult =
  | { ok: true; newWorkOrderId: string; voidedAt: string }
  | { ok: false; status: number; code: string; error: string };

export type ReplaceUndoResult = { ok: true } | { ok: false; code: string; error: string };

export type ReplaceDeps = {
  /** fleet_replace_work_order: void the old service + save the copy (in progress), all or nothing. */
  saveAndVoid: () => Promise<ReplaceSaveResult>;
  /** The normal Finish of the copy. */
  completeNew: (newWorkOrderId: string) => Promise<ReplaceHttpResult>;
  /** The normal save with the same key (a retry after a part-finished edit replays or finishes the copy). */
  createOrReplay: () => Promise<ReplaceHttpResult>;
  /** fleet_undo_replace_work_order: put the old service back and remove the unfinished copy. */
  undoReplace: (voidedAt: string, newWorkOrderId: string) => Promise<ReplaceUndoResult>;
  /** Ledger, odometer and due dates follow the old service's void. Safe to run again. */
  postOldVoidEffects: () => Promise<void>;
};

export type ReplaceInput = {
  oldWorkOrderId: string;
  /** The old service was already voided by an earlier try of this same edit (its void reason has the save key). */
  oldAlreadyVoided: boolean;
};

export const REPLACE_UNFINISHED_MESSAGE =
  "The old service was set aside but the corrected one didn't save. Press Save changes again to finish.";
export const REPLACE_KEPT_MESSAGE = "The changes didn't save, so the service is unchanged.";

function unfinished(failed: Record<string, unknown>): ReplaceHttpResult {
  return {
    status: 409,
    body: {
      ...failed,
      code: "replace_unfinished",
      error: REPLACE_UNFINISHED_MESSAGE + (failed.error ? ` (${String(failed.error)})` : ""),
    },
  };
}

function isOk(status: number): boolean {
  return status >= 200 && status < 300;
}

async function finishOldVoid(
  deps: ReplaceDeps,
  created: ReplaceHttpResult,
  oldWorkOrderId: string,
): Promise<ReplaceHttpResult> {
  try {
    await deps.postOldVoidEffects();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[maintenance replace] old service void follow-up failed:", oldWorkOrderId, msg);
    return unfinished({ error: msg });
  }
  return { status: created.status, body: { ...created.body, replacedWorkOrderId: oldWorkOrderId } };
}

export async function runServiceReplace(deps: ReplaceDeps, input: ReplaceInput): Promise<ReplaceHttpResult> {
  const { oldWorkOrderId } = input;

  if (input.oldAlreadyVoided) {
    // An earlier try voided the old service and the copy didn't finish: finish it with the same key.
    const created = await deps.createOrReplay();
    if (!isOk(created.status)) return unfinished(created.body);
    return finishOldVoid(deps, created, oldWorkOrderId);
  }

  // 1. Void + save, one transaction. A failure here leaves the old service exactly as it was.
  const saved = await deps.saveAndVoid();
  if (!saved.ok) {
    return { status: saved.status, body: { code: saved.code, error: saved.error } };
  }

  // 2. Finish the copy.
  const completed = await deps.completeNew(saved.newWorkOrderId);
  if (isOk(completed.status)) {
    return finishOldVoid(deps, completed, oldWorkOrderId);
  }

  // 3. Finishing failed: put the old service back if the copy recorded nothing yet.
  let undo: ReplaceUndoResult;
  try {
    undo = await deps.undoReplace(saved.voidedAt, saved.newWorkOrderId);
  } catch (e: unknown) {
    undo = { ok: false, code: "undo_failed", error: e instanceof Error ? e.message : String(e) };
  }
  if (undo.ok) {
    const failedError = completed.body.error ? ` (${String(completed.body.error)})` : "";
    return {
      status: completed.status,
      body: {
        ...completed.body,
        code: String(completed.body.code ?? "replace_failed"),
        oldServiceKept: true,
        error: REPLACE_KEPT_MESSAGE + failedError,
      },
    };
  }
  console.error("[maintenance replace] undo refused, copy is part-saved:", oldWorkOrderId, undo.code, undo.error);
  return unfinished(completed.body);
}
