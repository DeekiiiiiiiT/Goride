import type { MaintenanceRule, ScheduleOverview } from "../maintenanceMasterApi";
import type { BlockerInput } from "../scheduleDrawerModel";
import type { FormPreset } from "./desk";
import { rung, type CatalogCar } from "./scheduleWords";

export type Who = BlockerInput["scope"];
export type Draft = {
  rule: MaintenanceRule | null;
  part: string;
  who: Who;
  car: CatalogCar | null;
  /** A saved model or engine, until another car is picked. */
  savedModel: string;
  savedEngine: string;
  km: string; months: string; hardKm: string; hardMonths: string; oneNumber: boolean;
  source: BlockerInput["sourceType"];
  manual: string;
  /** The page as printed in the book. */
  page: string;
  link: string;
  sure: string;
  from: string; to: string;
};

const text = (v: unknown) => (v == null ? "" : String(v));

export function startDraft(preset: FormPreset, cars: CatalogCar[]): Draft {
  const r = preset.rule ?? null;
  const car = preset.car ?? cars.find((c) => c.id === r?.vehicle_catalog_id) ?? null;
  return {
    rule: r,
    part: text(r?.component_id ?? preset.componentId),
    who: r ? (rung(r) as Who) : car ? "platform" : "global",
    car,
    savedModel: text(r?.platform_id), savedEngine: text(r?.engine_family_id),
    km: text(r?.interval_km), months: text(r?.interval_months),
    hardKm: text(r?.severe_interval_km), hardMonths: text(r?.severe_interval_months), oneNumber: Boolean(r?.severe_same_as_normal),
    source: (r?.source_type as Draft["source"]) ?? "roam_policy",
    manual: text(r?.manual_id), page: text(r?.printed_page ?? r?.evidence_page), link: r?.manual_id ? "" : text(r?.evidence_url),
    sure: text(r?.confidence) || "uncertain",
    from: text(r?.year_from), to: text(r?.year_to),
  };
}

const num = (v: string) => (v === "" ? null : Number(v));

/** The same fields the server has always taken. What a schedule is "only for" isn't sent, so an edit keeps it. */
export function draftBody(d: Draft, status: "draft" | "active", data: ScheduleOverview, ids: { model: string; engine: string }, pageOffset: number): Record<string, unknown> {
  const maker = d.source === "maker_manual";
  const samePart = d.rule && String(d.rule.component_id) === d.part;
  return {
    task_name: (samePart && d.rule?.task_name) || data.parts.find((p) => p.id === d.part)?.name || "Schedule",
    component_id: d.part,
    template_scope: d.who,
    vehicle_catalog_id: d.who === "variant" ? d.car?.id ?? d.rule?.vehicle_catalog_id ?? null : null,
    platform_id: d.who === "platform" ? ids.model || null : null,
    engine_family_id: d.who === "engine_family" ? ids.engine || null : null,
    interval_km: num(d.km), interval_months: num(d.months),
    severe_same_as_normal: d.oneNumber,
    severe_interval_km: d.oneNumber ? null : num(d.hardKm), severe_interval_months: d.oneNumber ? null : num(d.hardMonths),
    source_type: d.source, status, confidence: d.sure,
    // Every catalogue car is filed as "car", vans and trucks too, so this is never asked: another answer would reach no car.
    applicable_vehicle_classes: Array.isArray(d.rule?.applicable_vehicle_classes) ? d.rule?.applicable_vehicle_classes : ["car"],
    year_from: d.who === "variant" ? null : num(d.from), year_to: d.who === "variant" ? null : num(d.to),
    evidence_url: maker ? null : d.link.trim() || null,
    manual_id: maker ? d.manual || null : null,
    evidence_page: maker && d.page !== "" ? Number(d.page) + pageOffset : null,
  };
}
