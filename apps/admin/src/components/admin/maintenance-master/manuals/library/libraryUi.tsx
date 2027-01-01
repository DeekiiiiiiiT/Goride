/**
 * The Manuals library's look (docs/stitch/manuals-library-dominion, "Atmospheric Glass Library"): gradient canvas,
 * glass panels, a colour world per car maker, glowing status colours, Plus Jakarta Sans headings. Scoped to the
 * Manuals section only — the rest of Dominion keeps its look until the owner redesigns it.
 */
import type { ReactNode } from "react";
import { marketLabel } from "../manualsApi";
import type { LibStatus } from "./libraryModel";
import { makerColours } from "./libraryModel";

export const INK = "text-[#1a1837]";
export const SOFT = "text-[#484556]";
export const HEAD = "font-['Plus_Jakarta_Sans',Inter,sans-serif]";

export const GLASS =
  "rounded-3xl border border-[#ffffff]/60 bg-[#ffffff]/80 backdrop-blur-xl shadow-[0_20px_40px_-12px_rgba(109,74,255,0.18)]";
export const GLASS_SOFT = "rounded-3xl bg-[#ffffff]/80 backdrop-blur-md shadow-[0_16px_32px_-8px_rgba(109,74,255,0.10)]";

export const BTN_MAIN =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] px-5 py-2.5 text-[14px] font-semibold text-[#ffffff] shadow-[0_12px_28px_-6px_rgba(109,74,255,0.45)] transition hover:shadow-[0_16px_32px_-4px_rgba(109,74,255,0.55)] disabled:cursor-not-allowed disabled:opacity-50";
export const BTN_GLASS =
  "inline-flex min-h-[48px] md:min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#c9bfff] bg-[#ffffff]/90 px-4 py-2.5 text-[14px] font-semibold text-[#5427e6] shadow-sm transition hover:bg-[#f6f2ff] disabled:cursor-not-allowed disabled:opacity-50";
export const BTN_STOP =
  "inline-flex min-h-[48px] md:min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#fecdd3] bg-[#fff1f2] px-4 py-2.5 text-[14px] font-semibold text-[#e11d48] transition hover:bg-[#ffe4e6] disabled:cursor-not-allowed disabled:opacity-50";

export function LIcon({ name, className = "", fill = false }: { name: string; className?: string; fill?: boolean }) {
  return (
    <span className={`material-symbols-outlined ${className}`} style={fill ? { fontVariationSettings: "'FILL' 1" } : undefined}>
      {name}
    </span>
  );
}

/** The section's canvas: lavender-to-peach gradient with soft colour glows behind the content. */
export function LibraryCanvas({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className={`relative mt-4 overflow-clip rounded-[32px] [color-scheme:light] bg-gradient-to-br from-[#f4f1ff] via-[#fcf8ff] to-[#fff4ec] p-6 lg:p-8 ${INK}`}
      data-testid={testId}
    >
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full bg-[#7c5cff]/[0.14] blur-3xl" />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full bg-[#ff7a59]/[0.10] blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 left-1/3 h-[360px] w-[360px] rounded-full bg-[#22d3ee]/[0.10] blur-3xl" />
      <div className="relative space-y-8">{children}</div>
    </div>
  );
}

type ChipTone = "violet" | "aqua" | "blue" | "amber" | "mint" | "slate" | "rose" | "lilac" | "white";
const CHIP: Record<ChipTone, string> = {
  violet: "bg-[#ede9fe] text-[#5427e6]",
  aqua: "bg-[#cffafe] text-[#0e7490]",
  blue: "bg-[#dbeafe] text-[#1d4ed8]",
  amber: "bg-[#fff3d6] text-[#b45309]",
  mint: "bg-[#dcfce7] text-[#047857]",
  slate: "bg-[#f1f5f9] text-[#475569]",
  rose: "bg-[#ffe4e6] text-[#e11d48]",
  lilac: "bg-[#f3e8ff] text-[#7e22ce]",
  white: "bg-[#ffffff]/90 text-[#484556] shadow-sm",
};

/**
 * A pill. Its height is a minimum, so a chip that has to say more (a book for two engines, BU-ENG-08) wraps onto a
 * second line instead of running past the row's buttons; a one-line chip is 28px as before.
 */
export function Chip({ tone, icon, children, pulse, className = "" }: { tone: ChipTone; icon?: string; children: ReactNode; pulse?: boolean; className?: string }) {
  return (
    <span className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold ${CHIP[tone]} ${className}`}>
      {pulse ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" /> : null}
      {icon ? <LIcon name={icon} className="text-[15px]" /> : null}
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: LibStatus | string }) {
  switch (status) {
    case "reading":
      return <Chip tone="blue" icon="sync">Reading</Chip>;
    case "waiting_check":
      return <Chip tone="amber" pulse>Waiting for you</Chip>;
    case "checked":
      return <Chip tone="mint" icon="check">Checked</Chip>;
    case "rejected":
      return <Chip tone="rose" icon="block">Rejected</Chip>;
    default:
      return <Chip tone="slate" icon="pause">Stopped</Chip>;
  }
}

export function KindChip({ docType }: { docType: string | null | undefined }) {
  if (docType === "navigation") return <Chip tone="slate" icon="explore">Navigation manual</Chip>;
  // A file that is not a car manual at all (owner, 4 Dec): its own kind, never drawn as a maintenance note.
  if (docType === "not_a_manual") return <Chip tone="slate" icon="block">Not a car manual</Chip>;
  return docType === "owners_manual" ? (
    <Chip tone="violet" icon="menu_book">Owner&apos;s manual</Chip>
  ) : (
    <Chip tone="aqua" icon="event_repeat">Maintenance note</Chip>
  );
}

export function CountryChip({ market }: { market: string }) {
  const m = marketLabel(market);
  return (
    <Chip tone="white">
      <span>{m.flag}</span>
      {m.label}
    </Chip>
  );
}

/**
 * A book cover drawn from the document itself: the maker's colour world, the maker and model, what kind of book it
 * is and its year. Spine strip on the left, a glossy diagonal film, a shadow tinted by the maker's colour.
 */
export function BookCover({
  make,
  model,
  kind,
  year,
  width = 144,
  className = "",
}: {
  make: string;
  model: string;
  kind: string;
  year?: string | number | null;
  width?: number;
  className?: string;
}) {
  const [a, b] = makerColours(make);
  // Every size of cover keeps its words inside: lettering and padding scale with the width, the model name is
  // sized to fit its letters, and the smallest covers keep only the maker and the model.
  const pad = Math.max(6, Math.round(width * 0.09));
  const spine = Math.max(4, Math.round(width * 0.06));
  const inner = width - pad - (pad + spine);
  const letters = Math.max(3, model.length);
  const modelSize = Math.max(9, Math.min(Math.round(width * 0.17), Math.floor(inner / (letters * 0.72))));
  const smallSize = Math.max(7, Math.round(width * 0.07));
  const tiny = width < 96;
  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-2xl text-[#ffffff] ${className}`}
      style={{
        width,
        height: Math.round((width * 4) / 3),
        backgroundImage: `linear-gradient(135deg, ${a}, ${b})`,
        boxShadow: `0 18px 32px -10px ${a}88`,
        borderRadius: Math.max(8, Math.round(width * 0.1)),
      }}
      aria-hidden="true"
    >
      <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-black/25 via-[#ffffff]/30 to-transparent" style={{ width: spine }} />
      <div className="relative flex h-full min-w-0 flex-col justify-between" style={{ padding: pad, paddingLeft: pad + spine }}>
        <div className="min-w-0">
          <span className="block truncate font-bold uppercase opacity-90" style={{ fontSize: smallSize, letterSpacing: "0.14em", lineHeight: 1.2 }}>
            {make}
          </span>
          <span className={`${HEAD} mt-1 block truncate font-extrabold uppercase`} style={{ fontSize: modelSize, lineHeight: 1.05 }}>
            {model}
          </span>
        </div>
        {tiny ? null : (
          <div className="flex min-w-0 items-end justify-between gap-1" style={{ fontSize: smallSize, lineHeight: 1.2 }}>
            <span className="min-w-0 font-semibold opacity-90">{kind}</span>
            {year ? <span className="shrink-0 font-bold opacity-90">{year}</span> : null}
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-[#ffffff]/25 to-[#ffffff]/10" />
    </div>
  );
}

/** A model with no document: a dashed lilac cover with a car outline. */
export function EmptyCover({ label, width = 144 }: { label: string; width?: number }) {
  return (
    <div
      className="flex shrink-0 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[#c4b5fd] bg-gradient-to-b from-[#faf5ff] to-[#f3e8ff]"
      style={{ width, height: Math.round((width * 4) / 3) }}
      aria-hidden="true"
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#ffffff] shadow-sm">
        <LIcon name="directions_car" className="text-[24px] text-[#6d4aff]" />
      </span>
      <span className="px-2 text-center text-[13px] font-semibold text-[#484556]">{label}</span>
    </div>
  );
}

/** Up to three covers fanned like a pile of books; the newest in front. */
export function FannedStack({ covers, width = 144 }: { covers: Array<{ make: string; model: string; kind: string; year?: string | number | null }>; width?: number }) {
  const shown = covers.slice(0, 3);
  const tilt = [-4, 4, 10];
  const shift = [0, 14, 26];
  return (
    <div className="relative shrink-0" style={{ width: width + 30, height: Math.round((width * 4) / 3) + 12 }}>
      {shown
        .map((c, i) => ({ c, i }))
        .reverse()
        .map(({ c, i }) => (
          <div key={i} className="absolute left-0 top-1 transition-transform" style={{ transform: `translateX(${shift[i]}px) rotate(${tilt[i]}deg)` }}>
            <BookCover {...c} width={width} />
          </div>
        ))}
      {covers.length > 1 ? (
        <span className="absolute -right-1 -top-1 z-10 flex h-7 min-w-[28px] items-center justify-center rounded-full bg-[#ffffff] px-2 text-[12px] font-bold text-[#5427e6] shadow-md">
          {covers.length}
        </span>
      ) : null}
    </div>
  );
}

/** The shelf ribbon on the left end of a maker's shelf: the maker's gradient with its initial in a white circle. */
export function MakerRibbon({ make, line }: { make: string; line: string }) {
  const [a, b] = makerColours(make);
  return (
    <div
      className="inline-flex items-center gap-3 rounded-2xl py-2 pl-2 pr-5 text-[#ffffff] shadow-[0_10px_24px_-8px_rgba(29,27,58,0.35)]"
      style={{ backgroundImage: `linear-gradient(90deg, ${a}, ${b})` }}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#ffffff] text-[15px] font-bold" style={{ color: a }}>
        {make.charAt(0).toUpperCase()}
      </span>
      <span>
        <span className={`${HEAD} block text-[17px] font-bold leading-tight`}>{make}</span>
        <span className="block text-[11px] font-semibold uppercase tracking-wider opacity-90">{line}</span>
      </span>
    </div>
  );
}

/** The frosted board the books stand on. */
export function ShelfBoard({ make }: { make: string }) {
  const [a, b] = makerColours(make);
  return (
    <div className="mt-1 h-3 rounded-full bg-[#ffffff]/70 shadow-[0_10px_18px_-8px_rgba(29,27,58,0.25)] backdrop-blur" style={{ borderBottom: `2px solid ${a}55`, backgroundImage: `linear-gradient(90deg, ${a}22, ${b}22)` }} />
  );
}

export const STATE_COLOUR: Record<string, string> = {
  checked: "#10b981",
  waiting: "#ffb020",
  reading: "#3b82f6",
  none: "#c4b5fd",
};

/** Big gradient icon circle used on stat tiles and fact rows. */
export function IconBlob({ icon, from, to, spin }: { icon: string; from: string; to: string; spin?: boolean }) {
  return (
    <span
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#ffffff]"
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})`, boxShadow: `0 6px 16px ${from}55` }}
    >
      <LIcon name={icon} className={`text-[22px] ${spin ? "animate-spin [animation-duration:6s]" : ""}`} fill />
    </span>
  );
}

/** A small ring: how much of something is filled (models with a document out of all models). */
export function FillRing({ done, total, size = 44, colour = "#10b981" }: { done: number; total: number; size?: number; colour?: string }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const part = total ? Math.min(1, done / total) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ede9fe" strokeWidth="5" />
      {part ? <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colour} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${Math.max(0.04, part) * c} ${c}`} /> : null}
    </svg>
  );
}

/** "Library › Toyota › Corolla": each part a small glass pill that goes back up. */
export function Breadcrumb({ parts }: { parts: Array<{ label: string; onClick?: () => void }> }) {
  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label="Where you are">
      {parts.map((p, i) => (
        <span key={p.label + i} className="flex items-center gap-2">
          {i ? <LIcon name="chevron_right" className="text-[16px] text-[#797588]" /> : null}
          {p.onClick ? (
            <button type="button" className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#ffffff]/85 px-3 text-[13px] font-semibold text-[#484556] shadow-sm hover:bg-[#ffffff]" onClick={p.onClick}>
              {i === 0 ? <LIcon name="local_library" className="text-[16px] text-[#6d4aff]" /> : null}
              {p.label}
            </button>
          ) : (
            <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#ede9fe] px-3 text-[13px] font-bold text-[#5427e6]">
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {p.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

/** A–Z: round letter buttons; a letter with nothing behind it is faded and can't be pressed. */
export function AlphabetBar({ letters, active, onPick }: { letters: Set<string>; active: string; onPick: (l: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jump to a letter">
      {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => {
        const has = letters.has(l);
        const on = active === l;
        return (
          <button
            key={l}
            type="button"
            disabled={!has}
            aria-pressed={on}
            className={`flex h-9 w-9 items-center justify-center rounded-full text-[12px] font-bold transition ${
              on
                ? "bg-gradient-to-br from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[0_6px_14px_-4px_rgba(109,74,255,0.6)]"
                : has
                  ? "bg-[#ffffff]/85 text-[#484556] shadow-sm hover:bg-[#ffffff]"
                  : "text-[#c9c4d9]"
            }`}
            onClick={() => onPick(on ? "" : l)}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

/** One maker on the library's main page: a mini shelf of spines (real covers when it has documents), name, fill. */
export function MakerTile({
  make,
  models,
  withDoc,
  covers,
  onOpen,
}: {
  make: string;
  models: number;
  withDoc: number;
  covers: Array<{ model: string; doc_type: string | null; year: number | null }>;
  onOpen: () => void;
}) {
  const [a, b] = makerColours(make);
  const filled = withDoc > 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group flex flex-col rounded-3xl p-4 text-left transition hover:-translate-y-0.5 ${GLASS_SOFT}`}
      style={filled ? { boxShadow: `0 18px 36px -14px ${a}99`, backgroundImage: `linear-gradient(160deg, ${a}14, #ffffffcc 45%)` } : undefined}
      data-testid="mlib-maker"
    >
      <div className="flex h-[112px] items-end justify-center gap-1.5 rounded-2xl bg-gradient-to-b from-[#f6f2ff] to-[#ffffff]/40 px-3 pb-0">
        {filled
          ? covers.slice(0, 3).map((c, i) => (
              <div key={i} style={{ transform: `rotate(${[-4, 3, 8][i]}deg)` }}>
                <BookCover make={make} model={c.model} kind={c.doc_type === "owners_manual" ? "Owner's manual" : "Maintenance note"} year={c.year} width={58} />
              </div>
            ))
          : [44, 60, 50, 66, 40].map((h, i) => (
              <span key={i} className="w-4 rounded-t-md border border-dashed border-[#c4b5fd] bg-[#faf5ff]" style={{ height: h }} />
            ))}
      </div>
      <div className="h-1 rounded-full" style={{ backgroundImage: `linear-gradient(90deg, ${a}, ${b})` }} />
      <div className="mt-4 flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 bg-[#ffffff] text-[14px] font-bold" style={{ borderColor: a, color: a }}>
          {make.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`${HEAD} block truncate text-[16px] font-bold`}>{make}</span>
          <span className={`block text-[12px] ${SOFT}`}>
            {models} model{models === 1 ? "" : "s"} · {filled ? `${withDoc} with a document` : "none yet"}
          </span>
        </span>
        <FillRing done={withDoc} total={models} size={32} colour={a} />
      </div>
    </button>
  );
}
