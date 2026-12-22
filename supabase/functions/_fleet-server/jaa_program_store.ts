/**
 * Gas-card (JAA) programs live in places.gas_card_program (they were KV rows `jaa_program:<id>`).
 * Dominion edits them through its own database functions; Roam Fleet reads and saves them here.
 * Callers get the same camelCase shape the KV rows had.
 */
import { getServiceClient } from "./service_client.ts";

export type JaaProgram = {
  id: string;
  companyCode: string;
  displayName: string;
  mode: "roam_managed" | "self_serve";
  organizationId: string | null;
  cardFeeToFleet: number | null;
  status: "active" | "paused";
  createdAt: string;
  updatedAt: string;
};

type Row = {
  id: string;
  code: string;
  display_name: string;
  mode: string;
  organization_id: string | null;
  card_fee_to_fleet: number | string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

const COLUMNS = "id, code, display_name, mode, organization_id, card_fee_to_fleet, status, created_at, updated_at";

/** The list is read on every card save; programs change a few times a year. Same 60s as the old KV cache. */
const LIST_TTL_MS = 60_000;
let cached: { at: number; programs: JaaProgram[] } | null = null;

function table() {
  return getServiceClient().schema("places").from("gas_card_program");
}

export function rowToProgram(r: Row): JaaProgram {
  const fee = r.card_fee_to_fleet == null ? null : Number(r.card_fee_to_fleet);
  return {
    id: r.id,
    companyCode: r.code,
    displayName: r.display_name,
    mode: r.mode === "self_serve" ? "self_serve" : "roam_managed",
    organizationId: r.organization_id || null,
    cardFeeToFleet: fee != null && Number.isFinite(fee) ? fee : null,
    status: r.status === "paused" ? "paused" : "active",
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Every program (cached up to 60s). */
export async function listJaaPrograms(): Promise<JaaProgram[]> {
  if (cached && Date.now() - cached.at < LIST_TTL_MS) return cached.programs;
  const { data, error } = await table().select(COLUMNS).order("id").limit(1000);
  if (error) throw new Error(`gas-card programs read failed: ${error.message}`);
  const programs = ((data ?? []) as Row[]).map(rowToProgram);
  cached = { at: Date.now(), programs };
  return programs;
}

/** One program, read fresh (never cached). */
export async function getJaaProgram(id: string): Promise<JaaProgram | null> {
  const { data, error } = await table().select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`gas-card program read failed: ${error.message}`);
  return data ? rowToProgram(data as Row) : null;
}

export class JaaProgramCodeTaken extends Error {}

/** Add or replace a program. A code already used by another program throws JaaProgramCodeTaken. */
export async function saveJaaProgram(p: JaaProgram): Promise<JaaProgram> {
  const { data, error } = await table()
    .upsert({
      id: p.id,
      code: p.companyCode,
      display_name: p.displayName,
      mode: p.mode,
      organization_id: p.organizationId,
      card_fee_to_fleet: p.cardFeeToFleet,
      status: p.status,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
    }, { onConflict: "id" })
    .select(COLUMNS)
    .single();
  cached = null;
  if (error) {
    if (error.code === "23505") throw new JaaProgramCodeTaken(`Company code ${p.companyCode} is already registered.`);
    throw new Error(`gas-card program save failed: ${error.message}`);
  }
  return rowToProgram(data as Row);
}

export async function deleteJaaProgram(id: string): Promise<void> {
  const { error } = await table().delete().eq("id", id);
  cached = null;
  if (error) throw new Error(`gas-card program delete failed: ${error.message}`);
}

/** Tests only. */
export function _clearJaaProgramCache(): void {
  cached = null;
}
