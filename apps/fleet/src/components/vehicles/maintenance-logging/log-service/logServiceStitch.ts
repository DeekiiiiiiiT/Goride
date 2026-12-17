/**
 * Log service look, taken from the Stitch exports in docs/stitch/powertrain-job-fit-fleet/html/ (01–10).
 * The app theme uses the same token names with different values (grey surfaces), so Stitch's own colours
 * are written here as hex, each with a dark-mode pair. Only the look lives here.
 */
export const LS = {
  /* Surfaces (Stitch: lavender, not the app's grey). */
  lowest: "bg-white dark:bg-[#15161d]",
  low: "bg-[#f5f6fe] dark:bg-[#1c1d26]",
  mid: "bg-[#eef2ff] dark:bg-[#23242e]",
  high: "bg-[#eef0f6] dark:bg-[#2a2b36]",
  highest: "bg-[#e2e8f0] dark:bg-[#32333e]",
  hoverLow: "hover:bg-[#f5f6fe] dark:hover:bg-[#1c1d26]",
  hoverMid: "hover:bg-[#eef2ff] dark:hover:bg-[#23242e]",
  hoverHigh: "hover:bg-[#eef0f6] dark:hover:bg-[#2a2b36]",
  /* Text. */
  text: "text-[#0b1026] dark:text-[#e4e1ec]",
  muted: "text-[#475569] dark:text-[#c9c5cd]",
  outline: "text-[#64748b] dark:text-[#938f99]",
  /* Car card (primary-container) and the mint pill (secondary). */
  navy: "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]",
  navyTile: "bg-white/15",
  onNavySoft: "text-white/85",
  mintPill: "bg-[#d1fae5] text-[#047857]",
  mintDone: "bg-[#d1fae5] text-[#047857]",
  mintLine: "bg-[#10b981]",
  /* Header tile (tertiary-fixed). */
  peachTile: "bg-[#e0e7ff] text-[#4f46e5]",
  /* Buttons. */
  btnCancel: "border-[1.5px] border-[#fda4af] bg-white text-[#be123c] hover:bg-[#fff1f2] dark:bg-transparent dark:border-rose-900 dark:text-[#ffb4ab]",
  btnBack: "border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:bg-[#15161d] dark:border-[#32333e] dark:text-[#e4e1ec]",
  btnPrimary: "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] hover:brightness-105",
  green: "text-[#047857] dark:text-[#68dba9]",
} as const;

/** Stitch type scale. */
export const LT = {
  headlineMd: "text-[22px] leading-7 tracking-[-0.01em] font-bold",
  titleMd: "text-[16px] leading-6 tracking-[-0.015em] font-semibold",
  titleSm: "text-[14px] leading-5 tracking-[-0.01em] font-semibold",
  bodyMd: "text-[14px] leading-5 tracking-[-0.005em]",
  bodySm: "text-[13px] leading-[18px]",
  labelMd: "text-[13px] leading-[18px] font-semibold",
  labelSm: "text-[12px] leading-4 font-semibold",
} as const;

/** "Toyota Roomy (2019) 5179KZ" → name + plate, so the plate gets its own chip as in Stitch. */
export function splitPlate(label: string): { name: string; plate: string | null } {
  const m = /^(.*?)[\s·]+([A-Z0-9-]{4,9})$/.exec(label.trim());
  return m && /\d/.test(m[2]) ? { name: m[1].trim(), plate: m[2] } : { name: label, plate: null };
}
