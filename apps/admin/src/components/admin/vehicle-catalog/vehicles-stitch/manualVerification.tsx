/**
 * Verified vs unverified catalogue (owner, 28 Nov 2026): the catalogue is AI placeholder data until a maker's manual
 * stands behind it. Dominion only: the apps keep using the catalogue as before.
 */
import { useEffect, useState } from "react";
import { getVerification, type CarVerification } from "../../maintenance-master/manuals/manualsApi";

/** The verification of these cars, by id (loads once per set of ids). */
export function useManualVerification(token: string, ids: string[]): Map<string, CarVerification> {
  const [map, setMap] = useState<Map<string, CarVerification>>(new Map());
  const key = [...ids].sort().join(",");
  useEffect(() => {
    if (!token || !key) return;
    let alive = true;
    void getVerification(token, key.split(","))
      .then((res) => {
        if (alive) setMap(new Map(Object.entries(res.items ?? {})));
      })
      .catch(() => {
        if (alive) setMap(new Map());
      });
    return () => {
      alive = false;
    };
  }, [token, key]);
  return map;
}

/** The detail behind the badge (ManualBadge.tsx). One line under a car's facts: which manual stands behind it, or that it is still placeholder data. */
export function verificationLine(v: CarVerification | undefined): string {
  if (!v) return "";
  const titles = [...new Set(v.manuals.map((m) => m.title))];
  const figures = new Set(v.fields.map((f) => `${f.kind}|${f.key}`)).size;
  if (v.status === "unverified") {
    return "Placeholder data: no maker's manual covers this version yet. Add one in Manuals to verify it.";
  }
  const from = titles.length ? titles.join(", ") : "a maker's manual";
  // Step B (W-02): a car built from a book says which page the build was printed on.
  const added = v.manuals.find((m) => m.page != null);
  const addedFrom = added ? `${added.title} (PDF p. ${added.page})` : from;
  // Verified means a covering book gives every figure the catalogue needs (review 9.2), never just one.
  if (v.status === "verified") return `Verified by ${from}: every key figure comes from the book.`;
  const cov = v.coverage ? ` ${v.coverage.have} of the ${v.coverage.need} key figures come from the book; the rest is still placeholder data.` : ` ${figures} figure${figures === 1 ? "" : "s"} come from the book; the rest is still placeholder data.`;
  const lead = v.status === "added_from_manual" ? `Added to the catalogue from ${addedFrom}.` : `Partly from ${from}.`;
  return `${lead}${cov}`;
}

/** The manual a spec-table row's value came from, if any (the table's keys and the manual's keys differ for tyres and bulbs). */
export function manualFigure(v: CarVerification | undefined, tableKey: string): { title: string; printed_page: number | null } | null {
  if (!v) return null;
  const hit = v.fields.find((f) => {
    if (f.key === tableKey) return true;
    if (tableKey === "tire_size") return f.kind === "tyre";
    if (f.kind !== "bulb") return false;
    if (tableKey.startsWith("headlight_")) return /headlamp|headlight/i.test(f.key);
    if (tableKey === "indicator_bulb") return /turn signal|indicator/i.test(f.key);
    if (tableKey === "tail_bulb") return /tail|stop/i.test(f.key);
    if (tableKey === "fog_bulb") return /fog/i.test(f.key);
    return false;
  });
  return hit ? { title: hit.title, printed_page: hit.printed_page } : null;
}

/** The car form's fields the manual gives, each with its printed page. */
export function manualFields(v: CarVerification | undefined, car: object | null): Partial<Record<string, { kind: "book"; page: number | null }>> {
  const out: Partial<Record<string, { kind: "book"; page: number | null }>> = {};
  for (const key of ["fuel_grade", "tire_size", "front_brake_type", "rear_brake_type", "bolt_pattern", "engine_oil_capacity_l", "coolant_capacity_l", "fuel_tank_capacity"]) {
    const hit = manualFigure(v, key);
    // A figure the manual has but nobody filled in yet stays open to type.
    if (hit && (car as Record<string, unknown> | null)?.[key]) out[key] = { kind: "book", page: hit.printed_page };
  }
  return out;
}
