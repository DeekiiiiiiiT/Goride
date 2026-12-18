/** JMD display helpers for inventory screens. */
export function formatJmd(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  // Always "J$1,234.50" (the browser's en-JM currency style prints a bare "$").
  const n = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(amount));
  return `${amount < 0 ? "-" : ""}J$${n}`;
}

export function formatRefNo(ref: string | null | undefined): string {
  const v = String(ref || "").trim();
  return v || "—";
}

/**
 * Item code made from the name when the owner leaves it blank:
 * "Warning triangle" -> "WARNING-TRIANGLE"; "-2", "-3"… if that code is taken.
 */
export function suggestSku(name: string, existing: Iterable<string>): string {
  const base =
    name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24)
      .replace(/-+$/g, "") || "ITEM";
  const taken = new Set([...existing].map((s) => s.trim().toUpperCase()));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const code = `${base}-${n}`;
    if (!taken.has(code)) return code;
  }
}

/** "3 Dec, 2:30 PM" for a stored date; "—" when missing or unreadable. */
export function formatShortWhen(raw: string | null | undefined, timeZone?: string): string {
  const v = String(raw ?? "").trim();
  if (!v || v === "—") return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return new Intl.DateTimeFormat("en-JM", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    ...(timeZone ? { timeZone } : {}),
  }).format(d);
}
