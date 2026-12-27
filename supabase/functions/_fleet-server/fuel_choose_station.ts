/**
 * Transaction Logs → "Choose station": staff say which Roam station a gas card fill was at, when JAA's own name for it
 * isn't one Roam knows. Only the station changes, never money, litres or odometer, so a closed week can be tidied too.
 */
import * as kv from "./kv_store.tsx";
import { recordBelongsToOrg } from "../_shared/orgRecordScope.ts";
import { resolveLinkedFuelEntryIds } from "./fuel_entry_pair.ts";
import { stampEntryToVerifiedStation, type VerifiedStation } from "./station_attach.ts";
import { isAttachProtected } from "./station_attach_meta.ts";
import { lookupStationMerchantAlias, upsertStationMerchantAlias } from "./station_merchant_aliases.ts";

type Rec = Record<string, unknown>;
type Answer = { ok: true; stationId: string; remembered: boolean } | { ok: false; status: 400 | 404 | 409; error: string };

const metaOf = (e: Rec) => (e.metadata && typeof e.metadata === "object" ? e.metadata : {}) as Rec;
const text = (v: unknown) => String(v ?? "").trim();

/** The station staff chose earlier for this fill; "" when none. */
export function chosenStation(entry: Rec): string {
  const m = metaOf(entry);
  return m.verificationMethod === "operator_confirm" ? text(entry.matchedStationId || m.matchedStationId) : "";
}

/** Why staff can't choose this fill's station; null when they can. */
export function chooseStationProblem(entry: Rec): string | null {
  const m = metaOf(entry);
  if (!text(m.jaaMatchedStatementId)) return "Only a gas card fill matched to its card charge can be given a station here.";
  // An expense waiting for its station is approved once it has one: that is Roam's check, not a label.
  if (text(entry.transactionId || m.originalTransactionId || m.transactionId)) return "This fill is part of an expense. Roam checks its station.";
  if (isAttachProtected(entry)) return "Roam checks this fill's station.";
  if ((m.locationStatus === "verified" || text(entry.matchedStationId || m.matchedStationId)) && !chosenStation(entry)) {
    return "This fill already has its station.";
  }
  return null;
}

export async function chooseFillStation(input: { entryId: string; stationId: string; organizationId: string; actorId: string }): Promise<Answer> {
  const entryId = text(input.entryId), stationId = text(input.stationId), org = text(input.organizationId);
  if (!entryId || !stationId || !org) return { ok: false, status: 400, error: "Pick a station." };
  const missing: Answer = { ok: false, status: 404, error: "This fill isn't there any more." };
  const entry = (await kv.get(`fuel_entry:${entryId}`)) as Rec | null;
  if (!entry || !recordBelongsToOrg(entry, org)) return missing;
  const problem = chooseStationProblem(entry);
  if (problem) return { ok: false, status: 409, error: problem };
  const station = (await kv.get(`station:${stationId}`)) as VerifiedStation | null;
  if (!station || (station.status && station.status !== "verified")) return { ok: false, status: 400, error: "That station isn't in Roam any more. Pick another." };

  // The card charge beside the fill gets the same station. The fill itself goes last: until then the row still asks.
  const before = chosenStation(entry);
  const { ids } = await resolveLinkedFuelEntryIds(entryId);
  const rows: Rec[] = [];
  for (const id of ids.filter((x) => x !== entryId)) {
    const row = (await kv.get(`fuel_entry:${id}`)) as Rec | null;
    if (!row || !recordBelongsToOrg(row, org)) continue;
    if (isAttachProtected(row)) return { ok: false, status: 409, error: "Roam checks this fill's station." };
    rows.push(row);
  }
  const at = new Date().toISOString();
  for (const row of [...rows, entry]) {
    const { stationConfirmedAsJaa: _asJaa, stationResolution: _open, ...meta } = metaOf(row);
    row.metadata = { ...meta, stationSource: "verified", stationAttestedAt: at, stationAttestedBy: input.actorId };
    const done = await stampEntryToVerifiedStation(row, `fuel_entry:${row.id}`, station, { method: "operator_confirm", actorId: input.actorId, attachedAt: at });
    if (!done.ok && done.skipped !== "already_assigned") return { ok: false, status: 409, error: "The station didn't save. Try again." };
  }

  // Next time this company's card shows that name, Roam knows the station. A name already tied to another one stays.
  const merchant = [entry, ...rows].map((r) => text(metaOf(r).jaaStation)).find(Boolean) || text(entry.location);
  let remembered = false;
  try {
    const known = merchant ? await lookupStationMerchantAlias({ organizationId: org, issuer: "jaa", rawName: merchant }) : null;
    if (known?.station_id === stationId) remembered = true;
    else if (merchant && (!known || (known.source === "heal_auto" && before && known.station_id === before))) {
      const saved = await upsertStationMerchantAlias({ organizationId: org, issuer: "jaa", rawName: merchant, stationId, source: "heal_auto", confirmedBy: input.actorId });
      remembered = saved?.station_id === stationId;
    }
  } catch (e) {
    console.warn("[choose-station] name not remembered:", (e as Error)?.message);
  }
  return { ok: true, stationId, remembered };
}
