export type KeyPartJob = {
  opCode?: string;
  label?: string;
  status?: string;
  position?: string | null;
  parts?: Array<{ partNumber?: string; oem_part_number?: string; tier?: number | null }>;
};

export type KeyPartRowStatus = "verified" | "unverified" | "missing" | "not_applicable";

export type KeyPartRow = {
  label: string;
  opCode: string;
  status: KeyPartRowStatus;
  partNumber: string | null;
};

type Kind = "petrol" | "hybrid" | "diesel" | "diesel_hybrid" | "electric" | "motorbike";
type KeyPart = { opCode: string; label: string; rollup?: boolean; not?: Kind[]; only?: Kind[] };
/** The database's own list (public.key_part), in its order. Its names and kinds are checked against it by keyPartsRows.test.ts. */
const KEY_PARTS: KeyPart[] = [
  { opCode: "ENG-OIL", label: "Engine oil", not: ["electric"] },
  { opCode: "FILT-OF", label: "Oil filter", not: ["electric"] },
  { opCode: "FILT-AIR", label: "Air filter", not: ["electric"] },
  { opCode: "HVAC-CABIN", label: "Cabin filter", not: ["motorbike"] },
  { opCode: "ENG-SPARK", label: "Spark plugs", only: ["petrol", "hybrid", "motorbike"] },
  { opCode: "FILT-FUELFILT", label: "Fuel filter", only: ["diesel", "diesel_hybrid"] },
  { opCode: "EXH-GLOW", label: "Glow plugs", only: ["diesel", "diesel_hybrid"] },
  { opCode: "BELT-SERP", label: "Drive belt", only: ["petrol", "diesel"] },
  { opCode: "ENG-THERM", label: "Thermostat", not: ["electric", "motorbike"] },
  { opCode: "BRK-PADS", label: "Brake pads" },
  { opCode: "BRK-ROTOR", label: "Brake rotors", not: ["motorbike"] },
  { opCode: "SUS-SHOCK", label: "Shock absorbers", rollup: true, not: ["motorbike"] },
  { opCode: "LGT-WIPER", label: "Wiper blades", rollup: true, not: ["motorbike"] },
];
export type KeyPartCar = { vehicle_class?: string | null; powertrain?: string | null; fuel?: string | null };
/** The same rule as the database's key_part_kind. A car whose fuel isn't known counts as a petrol one until somebody says. */
export function keyPartKind(car: KeyPartCar | null | undefined): Kind {
  const { vehicle_class, powertrain, fuel } = car ?? {};
  if (vehicle_class === "motorcycle") return "motorbike";
  if (powertrain === "bev" || powertrain === "fcev") return "electric";
  if (powertrain === "hev" || powertrain === "phev" || powertrain === "erev") return fuel === "diesel" ? "diesel_hybrid" : "hybrid";
  return (powertrain === "ice" || powertrain === "mhev") && fuel === "diesel" ? "diesel" : "petrol";
}
export function keyPartsFor(car: KeyPartCar | null | undefined): KeyPart[] {
  const kind = keyPartKind(car);
  return KEY_PARTS.filter((p) => (p.only ? p.only.includes(kind) : !p.not?.includes(kind)));
}

const STATUS_RANK: Record<KeyPartRowStatus, number> = {
  verified: 3,
  unverified: 2,
  missing: 1,
  not_applicable: 0,
};

function jobOpCode(job: KeyPartJob): string {
  const raw = job.opCode ?? "";
  return raw.toUpperCase();
}

function normalizeStatus(s?: string): KeyPartRowStatus {
  if (s === "verified") return "verified";
  if (s === "unverified") return "unverified";
  if (s === "not_applicable") return "not_applicable";
  return "missing";
}

function pickPartNumber(job: KeyPartJob): string | null {
  const parts = job.parts ?? [];
  if (!parts.length) return null;
  const tiered = parts
    .filter((p) => {
      const t = p.tier;
      return t == null || (t >= 1 && t <= 3);
    })
    .sort((a, b) => (a.tier ?? 99) - (b.tier ?? 99));
  const pick = tiered[0] ?? parts[0];
  const num = pick.partNumber ?? pick.oem_part_number;
  return num?.trim() ? num.trim() : null;
}

function pickJob(jobs: KeyPartJob[], opCode: string, preferPosition?: string): KeyPartJob | undefined {
  const matches = jobs.filter((j) => jobOpCode(j) === opCode);
  if (!matches.length) return undefined;
  if (preferPosition) {
    const pos = preferPosition.toLowerCase();
    const exact = matches.find((m) => (m.position ?? "").toLowerCase() === pos);
    if (exact) return exact;
  }
  return matches[0];
}

function rollupJobs(jobs: KeyPartJob[], opCode: string): KeyPartRowStatus {
  const matches = jobs.filter((j) => jobOpCode(j) === opCode);
  if (!matches.length) return "missing";
  let best: KeyPartRowStatus = "missing";
  for (const m of matches) {
    const st = normalizeStatus(m.status);
    if (STATUS_RANK[st] > STATUS_RANK[best]) best = st;
  }
  return best;
}

function rollupPartNumber(jobs: KeyPartJob[], opCode: string): string | null {
  const matches = jobs.filter((j) => jobOpCode(j) === opCode);
  const ranked = [...matches].sort(
    (a, b) => STATUS_RANK[normalizeStatus(b.status)] - STATUS_RANK[normalizeStatus(a.status)],
  );
  for (const m of ranked) {
    const n = pickPartNumber(m);
    if (n) return n;
  }
  return null;
}

export function buildKeyPartRows(jobs: KeyPartJob[], car: KeyPartCar | null | undefined): KeyPartRow[] {
  return keyPartsFor(car).map(({ opCode, label, rollup }) => {
    if (rollup) {
      const status = rollupJobs(jobs, opCode);
      return {
        label,
        opCode,
        status,
        partNumber: status === "missing" ? null : rollupPartNumber(jobs, opCode),
      };
    }
    const job =
      opCode === "BRK-PADS"
        ? pickJob(jobs, opCode, "front") ?? pickJob(jobs, opCode)
        : pickJob(jobs, opCode);
    const status = job ? normalizeStatus(job.status) : "missing";
    return {
      label,
      opCode,
      status,
      partNumber: job ? pickPartNumber(job) : null,
    };
  });
}

/** Settled = a confirmed number, or not on this car. The same count as the database's. */
export function keyPartsVerifiedCount(rows: KeyPartRow[]): number {
  return rows.filter((r) => r.status === "verified" || r.status === "not_applicable").length;
}
