import type { MaintenanceRule, ReviewList } from "../maintenanceMasterApi";
import { every, ruleText } from "./scheduleWords";

export type Waiting = { id: string; kind: "pair" | "request" | "check"; name: string; component: string; at: string; a?: MaintenanceRule; b?: MaintenanceRule; rule?: MaintenanceRule; payload?: Record<string, unknown>; action?: string; by?: string };
const str = (v: unknown) => (v == null ? "" : String(v));

/** Everything waiting, oldest first, in one list. */
export function waitingItems(list: ReviewList, rules: MaintenanceRule[]): Waiting[] {
  const by = new Map(rules.map((r) => [r.id, r]));
  const out: Waiting[] = [
    ...list.conflicts.map((c) => { const a = by.get(str(c.rule_id_a)), b = by.get(str(c.rule_id_b)); const r = a ?? b; return { id: str(c.id), kind: "pair" as const, name: str(r?.task_name) || "Schedule", component: str(r?.component_id), at: str(c.created_at ?? c.detected_at), a, b }; }),
    ...list.proposals.map((p) => { const payload = (p.payload ?? {}) as Record<string, unknown>; const rule = by.get(str(p.entity_id)); return { id: str(p.id), kind: "request" as const, name: str(payload.task_name || rule?.task_name) || "Schedule", component: str(payload.component_id || rule?.component_id), at: str(p.created_at), rule, payload, action: str(p.action), by: str(p.proposed_by_label ?? p.actor_label) }; }),
    ...list.checking.map((r) => ({ id: r.id, kind: "check" as const, name: str(r.task_name) || "Schedule", component: str(r.component_id), at: str(r.updated_at ?? r.created_at), rule: r })),
  ];
  return out.sort((x, y) => x.at.localeCompare(y.at));
}

export const KIND_WORD = { pair: "Same cars twice", request: "Waiting for approval", check: "Needs checking" } as const;

/** What a request changes: the number now, and the number asked for. */
export function requestChange(item: Waiting): { now: string; next: string; title: string } {
  const p = item.payload ?? {};
  const now = item.rule ? ruleText(item.rule) : "";
  if (item.action === "retire_rule") return { now, next: "Retired", title: "Retire this schedule" };
  const pick = (key: "interval_km" | "interval_months") => (key in p ? p[key] : item.rule?.[key]) as number | null | undefined;
  const hard = (key: "severe_interval_km" | "severe_interval_months") => (key in p ? p[key] : item.rule?.[key]) as number | null | undefined;
  const n = (v: number | null | undefined) => (v == null || String(v) === "" ? null : Number(v));
  const next = every(n(pick("interval_km")), n(pick("interval_months"))) || every(n(hard("severe_interval_km")), n(hard("severe_interval_months")));
  return { now: now || "No schedule", next: next || "No number", title: item.action === "create_active_rule" ? "New schedule" : "Change a schedule" };
}
