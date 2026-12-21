/**
 * T-Tag pull handlers. Thin orchestration around validation, the shared key
 * builders and the database RPCs; all limits and access decisions also live in SQL.
 */
import { hasPermission } from "../../../packages/auth-client/src/permissions.ts";
import { normalizeTagForLookup } from "../../../packages/toll-core/src/v2/adapters/common.ts";
import { ttagPortalRebates, ttagPortalTolls, ttagPortalTopups } from "../../../packages/toll-core/src/v2/adapters/index.ts";
import type { TagStatementCtx } from "../../../packages/toll-core/src/v2/adapters/types.ts";
import {
  isUuid,
  parseFinishInput,
  parseNotePageInput,
  parsePullLogQuery,
  parsePullSettingsInput,
  parseSaveRowsInput,
  parseStartInput,
  validTicketHeader,
  type FieldErrors,
} from "./ttag_pull_validation.ts";

export type RpcError = { message?: string; details?: string } | null;
export type PullRpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: RpcError }>;

export type PullDeps = {
  rpc: PullRpc;
  buildLookups: (orgId: string) => Promise<TagStatementCtx>;
};

export type PullActor = {
  userId: string;
  organizationId: string | null;
  resolvedRole: string;
};

export type HandlerResult = { status: number; body: Record<string, unknown> };

/** Same permissions as the rest of the toll screens: read = toll.view, pull/stop = toll.manage. */
const READ_PERMISSION = "toll.view";
const WRITE_PERMISSION = "toll.manage";

function failure(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): HandlerResult {
  return { status, body: { code, message, ...extra } };
}

function validationFailure(errors: FieldErrors): HandlerResult {
  return failure(422, "VALIDATION_FAILED", "Check the highlighted fields.", { fieldErrors: errors });
}

function rpcFailure(fn: string, error: RpcError): HandlerResult {
  const message = error?.message ?? "unknown error";
  if (message.startsWith("BAD_REQUEST")) return failure(400, "BAD_REQUEST", "That request could not be saved.");
  console.error("[ttag-pull] rpc failed", { fn, message });
  return failure(500, "INTERNAL_ERROR", "Could not complete the T-Tag pull request.");
}

function asObject(data: unknown): Record<string, unknown> | null {
  return data && typeof data === "object" && !Array.isArray(data)
    ? data as Record<string, unknown>
    : null;
}

function dbCodeFailure(data: Record<string, unknown>): HandlerResult | null {
  if (data.ok !== false) return null;
  const code = String(data.code ?? "BAD_REQUEST");
  if (code === "LIMIT") {
    return failure(429, "TTAG_PULL_LIMIT", "You've reached a T-Tag pull limit. Try again at the time shown.", {
      reason: data.reason,
      nextAllowedAt: data.nextAllowedAt ?? null,
    });
  }
  if (code === "PULL_RUNNING") {
    return failure(409, "TTAG_PULL_RUNNING", "A T-Tag pull is already running for this fleet.", {
      running: data.running ?? null,
    });
  }
  if (code === "PAUSED") {
    return failure(409, "TTAG_PULL_PAUSED", "T-Tag pulls are paused right now.");
  }
  if (code === "NO_TAGS") {
    return failure(409, "TTAG_NO_TAGS", "Add a T-Tag tag first.");
  }
  if (code === "EXTENSION_TOO_OLD") {
    return failure(426, "TTAG_EXTENSION_TOO_OLD", "Update the Roam extension to keep pulling.", {
      minExtensionVersion: data.minExtensionVersion ?? null,
    });
  }
  if (code === "FORBIDDEN") {
    return failure(403, "FORBIDDEN", "Only a fleet owner or manager can do that.");
  }
  if (code === "NOT_FOUND") {
    return failure(404, "NOT_FOUND", "That T-Tag pull was not found.");
  }
  if (code === "TICKET_INVALID" || code === "TICKET_EXPIRED") {
    return failure(403, code, "That pull ticket is no longer valid.");
  }
  if (code === "TAG_NOT_IN_TICKET" || code === "TAG_OR_DAY_NOT_IN_TICKET" || code === "TAG_NOT_IN_FLEET") {
    return failure(403, code, "That tag or day is not part of this pull.");
  }
  if (code === "PAGE_CAP") {
    return failure(409, "TTAG_PAGE_CAP", "This pull reached its page limit. Pull again to finish.", {
      summary: data.summary ?? null,
    });
  }
  if (code === "NOT_FINISHED") {
    return failure(409, "TTAG_NOT_FINISHED", "Some days or tag blocks are not finished yet.");
  }
  if (code === "AMOUNT_OUT_OF_RANGE") {
    return failure(400, code, "Amounts must be between J$1 and J$10,000.");
  }
  if (code === "TIME_OUTSIDE_DAY" || code === "TIME_IN_FUTURE") {
    return failure(400, code, "A row's time is outside the period it belongs to.");
  }
  if (code === "BAD_REQUEST") {
    return failure(400, "BAD_REQUEST", "That request could not be saved.");
  }
  return failure(400, code, "That request could not be saved.");
}

function customerActor(
  actor: PullActor,
  permission: typeof READ_PERMISSION | typeof WRITE_PERMISSION,
): PullActor | HandlerResult {
  const permitted = hasPermission(actor.resolvedRole as Parameters<typeof hasPermission>[0], permission);
  if (!actor.organizationId || !permitted || !isUuid(actor.userId)) {
    return failure(403, "FORBIDDEN", "You do not have access to T-Tag pulls for this fleet.");
  }
  return actor;
}

export async function handleStartPull(
  deps: PullDeps,
  actor: PullActor,
  rawInput: unknown,
): Promise<HandlerResult> {
  const allowed = customerActor(actor, WRITE_PERMISSION);
  if ("status" in allowed) return allowed;
  const parsed = parseStartInput(rawInput);
  if (!parsed.ok) return validationFailure(parsed.fieldErrors);
  const { data, error } = await deps.rpc("ttag_pull_start", {
    p_company: allowed.organizationId,
    p_user: allowed.userId,
    p_extension_version: parsed.value.extensionVersion,
  });
  if (error) return rpcFailure("ttag_pull_start", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not start the T-Tag pull.");
  return dbCodeFailure(obj) ?? { status: 200, body: obj };
}

export async function handlePullStatus(deps: PullDeps, actor: PullActor): Promise<HandlerResult> {
  const allowed = customerActor(actor, READ_PERMISSION);
  if ("status" in allowed) return allowed;
  const { data, error } = await deps.rpc("ttag_pull_status", {
    p_company: allowed.organizationId,
    p_user: allowed.userId,
  });
  if (error) return rpcFailure("ttag_pull_status", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not load T-Tag status.");
  const dbFailure = dbCodeFailure(obj);
  if (dbFailure) return dbFailure;
  const lastRun = asObject(obj.lastRun);
  return {
    status: 200,
    body: {
      ...obj,
      rebatesNew: lastRun?.rebatesNew ?? 0,
      rebatesDuplicate: lastRun?.rebatesDuplicate ?? 0,
      rebatesMinor: lastRun?.rebatesMinor ?? 0,
    },
  };
}

export async function handleStopPull(
  deps: PullDeps,
  actor: PullActor,
  runId: unknown,
): Promise<HandlerResult> {
  const allowed = customerActor(actor, WRITE_PERMISSION);
  if ("status" in allowed) return allowed;
  if (!isUuid(runId)) return validationFailure({ runId: "Must be a UUID" });
  const { data, error } = await deps.rpc("ttag_pull_stop", {
    p_run_id: runId,
    p_user: allowed.userId,
  });
  if (error) return rpcFailure("ttag_pull_stop", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not stop the T-Tag pull.");
  return dbCodeFailure(obj) ?? { status: 200, body: obj };
}

export async function handleTicketState(
  deps: PullDeps,
  rawTicket: string | undefined | null,
): Promise<HandlerResult> {
  const ticket = validTicketHeader(rawTicket);
  if (!ticket) return failure(403, "TICKET_INVALID", "That pull ticket is not valid.");
  const { data, error } = await deps.rpc("ttag_pull_ticket_state", { p_ticket: ticket });
  if (error) return rpcFailure("ttag_pull_ticket_state", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not check this pull.");
  return dbCodeFailure(obj) ?? { status: 200, body: obj };
}

export async function handleNotePage(
  deps: PullDeps,
  rawTicket: string | undefined | null,
  rawInput: unknown,
): Promise<HandlerResult> {
  const ticket = validTicketHeader(rawTicket);
  if (!ticket) return failure(403, "TICKET_INVALID", "That pull ticket is not valid.");
  const parsed = parseNotePageInput(rawInput);
  if (!parsed.ok) return validationFailure(parsed.fieldErrors);
  const { data, error } = await deps.rpc("ttag_pull_note_page", {
    p_ticket: ticket,
    p_page_key: parsed.value.pageKey,
  });
  if (error) return rpcFailure("ttag_pull_note_page", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not record that T-Tag page.");
  return dbCodeFailure(obj) ?? { status: 200, body: obj };
}

function targetCtx(
  lookups: TagStatementCtx,
  tagNumber: string,
  vehicleId: string,
): TagStatementCtx {
  const tagKey = normalizeTagForLookup(tagNumber);
  return {
    ...lookups,
    tagToVehicle: {
      ...lookups.tagToVehicle,
      [tagKey]: vehicleId,
      [tagNumber]: vehicleId,
    },
  };
}

export async function handleSaveRows(
  deps: PullDeps,
  rawTicket: string | undefined | null,
  rawInput: unknown,
): Promise<HandlerResult> {
  const ticket = validTicketHeader(rawTicket);
  if (!ticket) return failure(403, "TICKET_INVALID", "That pull ticket is not valid.");
  const parsed = parseSaveRowsInput(rawInput);
  if (!parsed.ok) return validationFailure(parsed.fieldErrors);
  const input = parsed.value;

  const ctxRes = await deps.rpc("ttag_pull_ticket_context", {
    p_ticket: ticket,
    p_tag_number: input.tagNumber,
  });
  if (ctxRes.error) return rpcFailure("ttag_pull_ticket_context", ctxRes.error);
  const ctxData = asObject(ctxRes.data);
  if (!ctxData) return failure(500, "INTERNAL_ERROR", "Could not read this pull ticket.");
  const ctxFailure = dbCodeFailure(ctxData);
  if (ctxFailure) return ctxFailure;

  const orgId = String(ctxData.organizationId ?? "");
  const tagNumber = String(ctxData.tagNumber ?? input.tagNumber);
  const vehicleId = String(ctxData.vehicleId ?? "");
  if (!isUuid(orgId) || !vehicleId) {
    return failure(409, "TAG_NOT_READY", "That tag is no longer ready to pull.");
  }

  let lookups: TagStatementCtx;
  try {
    lookups = await deps.buildLookups(orgId);
  } catch {
    console.error("[ttag-pull] lookup failed", { organizationId: orgId });
    return failure(500, "INTERNAL_ERROR", "Could not read this fleet's tag lookup.");
  }
  const ctx = targetCtx(lookups, tagNumber, vehicleId);

  if (input.kind === "day") {
    const result = ttagPortalTolls(
      input.rows.map((r) => ({
        tagNumber,
        plazaName: r.plazaName,
        laneId: r.laneId,
        occurredAt: r.occurredAt,
        amountMinor: r.amountMinor,
      })),
      ctx,
    );
    const problems = result.problems.map((p) => ({
      tagNumber,
      day: input.day,
      row: p.row,
      reason: p.reason,
    }));
    const { data, error } = await deps.rpc("ttag_pull_save_day", {
      p_ticket: ticket,
      p_tag_number: tagNumber,
      p_day: input.day,
      p_rows: result.rows,
      p_rows_seen: input.rows.length,
      p_problems: problems,
    });
    if (error) return rpcFailure("ttag_pull_save_day", error);
    const obj = asObject(data);
    if (!obj) return failure(500, "INTERNAL_ERROR", "Could not save that day.");
    return dbCodeFailure(obj) ?? { status: 200, body: { ...obj, tagNumber: input.tagNumber, day: input.day } };
  }

  const successfulTopups = input.topups.filter((t) => t.status === "Success");
  const result = ttagPortalTopups(
    successfulTopups.map((t) => ({
      tagNumber,
      occurredAt: t.occurredAt,
      amountMinor: t.amountMinor,
      transactionId: t.transactionId,
    })),
    ctx,
  );
  const problems = result.problems.map((p) => ({
    tagNumber,
    row: p.row,
    reason: p.reason,
  }));
  const rebateResult = ttagPortalRebates(
    input.rebates.map((r) => ({
      tagNumber,
      plazaName: r.plazaName,
      occurredAt: r.occurredAt,
      amountMinor: r.amountMinor,
    })),
    ctx,
  );
  const rebateProblems = rebateResult.problems.map((p) => ({
    tagNumber,
    row: p.row,
    reason: p.reason,
  }));
  const { data, error } = await deps.rpc("ttag_pull_save_block", {
    p_ticket: ticket,
    p_tag_number: tagNumber,
    p_balance_minor: input.balanceMinor,
    p_balance_at: input.balanceAt,
    p_topups: result.topups,
    p_rebates: rebateResult.rebates,
    p_problems: [...problems, ...rebateProblems],
  });
  if (error) return rpcFailure("ttag_pull_save_block", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not save that tag block.");
  return dbCodeFailure(obj) ?? { status: 200, body: { ...obj, tagNumber: input.tagNumber } };
}

export async function handleFinishPull(
  deps: PullDeps,
  rawTicket: string | undefined | null,
  rawInput: unknown,
): Promise<HandlerResult> {
  const ticket = validTicketHeader(rawTicket);
  if (!ticket) return failure(403, "TICKET_INVALID", "That pull ticket is not valid.");
  const parsed = parseFinishInput(rawInput);
  if (!parsed.ok) return validationFailure(parsed.fieldErrors);
  const { data, error } = await deps.rpc("ttag_pull_finish", {
    p_ticket: ticket,
    p_status: parsed.value.status,
    p_reason: parsed.value.reason,
    p_account_tags: parsed.value.accountTags,
  });
  if (error) return rpcFailure("ttag_pull_finish", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not finish the T-Tag pull.");
  return dbCodeFailure(obj) ?? { status: 200, body: obj };
}

export async function handleAdminPullSettingsRead(deps: PullDeps): Promise<HandlerResult> {
  const { data, error } = await deps.rpc("ttag_sys_pull_settings", {});
  if (error) return rpcFailure("ttag_sys_pull_settings", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not load T-Tag settings.");
  return { status: 200, body: obj };
}

export async function handleAdminPullSettingsSave(
  deps: PullDeps,
  rawInput: unknown,
  actorId: string,
): Promise<HandlerResult> {
  const parsed = parsePullSettingsInput(rawInput);
  if (!parsed.ok) return validationFailure(parsed.fieldErrors);
  if (!isUuid(actorId)) return failure(403, "FORBIDDEN", "Staff sign-in required.");
  const { data, error } = await deps.rpc("ttag_sys_pull_settings_save", {
    p_settings: parsed.value,
    p_by: actorId,
  });
  if (error) {
    if (error.message === "BAD_REQUEST" || error.message?.startsWith("BAD_REQUEST")) {
      return failure(400, "BAD_REQUEST", error.details || "Check the T-Tag settings.");
    }
    return rpcFailure("ttag_sys_pull_settings_save", error);
  }
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not save T-Tag settings.");
  return { status: 200, body: obj };
}

export async function handleAdminPullLog(
  deps: PullDeps,
  params: URLSearchParams,
): Promise<HandlerResult> {
  const parsed = parsePullLogQuery(params);
  if (!parsed.ok) return validationFailure(parsed.fieldErrors);
  const { data, error } = await deps.rpc("ttag_sys_pull_log", {
    p_before_at: parsed.value.beforeAt,
    p_before_id: parsed.value.beforeId,
    p_limit: parsed.value.limit,
  });
  if (error) return rpcFailure("ttag_sys_pull_log", error);
  const obj = asObject(data);
  if (!obj) return failure(500, "INTERNAL_ERROR", "Could not load the T-Tag pull log.");
  return { status: 200, body: obj };
}
