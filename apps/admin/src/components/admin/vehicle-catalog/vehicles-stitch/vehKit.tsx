/**
 * Vehicles showroom pieces on top of the Parts database kit (theme dominion-aurora).
 * Stitch: docs/stitch/vehicles-dominion-web-prompt.txt / -phone-prompt.txt.
 * Every Vehicles screen builds from these + parts-database/kit/pdbKit.tsx only.
 */
import type { ReactNode } from "react";
import { Crumbs, IconBtn, InfoTip, PIcon, makerColours, makerGradient } from "../../parts-database/kit/pdbKit";
import { makerLogoPublicUrl } from "../MakerLogo";
import "../../parts-database/kit/pdb.css";

/** Page frame: canvas + glows, crumbs, title (+ (i)), buttons on the right (desktop) / ⋯ (phone). */
export function VehiclesFrame({
  crumbs,
  title,
  titleOnPhoneOnly,
  info,
  actions,
  phoneMenu,
  glowMake,
  children,
  testId = "vehicles-frame",
}: {
  crumbs?: Array<{ label: string; onClick?: () => void }>;
  title?: ReactNode;
  /** Show the title only in the phone header (desktop shows it in the page hero instead). */
  titleOnPhoneOnly?: boolean;
  info?: ReactNode;
  /** Desktop header buttons (hidden on phone). */
  actions?: ReactNode;
  /** Phone ⋯ button handler (shown on phone only when set). */
  phoneMenu?: () => void;
  glowMake?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className="pdb relative w-full overflow-clip" style={{ background: "var(--pdb-hero)" }} data-testid={testId}>
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-b)" }} />
      <div className="pointer-events-none absolute bottom-0 left-1/3 h-[360px] w-[360px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-c)" }} />
      {glowMake ? (
        <div className="pointer-events-none absolute right-0 top-0 h-[320px] w-[520px] rounded-full opacity-25 blur-3xl" style={{ background: makerGradient(glowMake) }} />
      ) : null}
      <div className="relative mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 pb-28 pt-6 md:px-8 md:pb-12 md:pt-8">
        {crumbs || title ? (
          <header className="flex flex-col gap-4">
            {crumbs && crumbs.length > 1 ? (
              <div className="hidden md:block">
                <Crumbs parts={crumbs} />
              </div>
            ) : null}
            {title ? (
              <div className={`flex flex-wrap items-center justify-between gap-3 ${titleOnPhoneOnly ? "md:hidden" : ""}`}>
                <div className="flex min-w-0 items-center gap-2">
                  {crumbs && crumbs.length > 1 ? (
                    <span className="md:hidden">
                      <IconBtn icon="arrow_back" label={`Back to ${crumbs[crumbs.length - 2].label}`} onClick={() => crumbs[crumbs.length - 2].onClick?.()} />
                    </span>
                  ) : null}
                  <h1 className="pdb-head truncate text-[28px] font-extrabold leading-tight tracking-tight md:text-[40px]">{title}</h1>
                  {info ? (
                    <span className="hidden md:inline-flex">
                      <InfoTip text={info} />
                    </span>
                  ) : null}
                </div>
                {actions ? <div className="hidden flex-wrap items-center gap-3 md:flex">{actions}</div> : null}
                {phoneMenu ? (
                  <span className="md:hidden" data-testid="vehicles-more">
                    <IconBtn icon="more_horiz" label="More" onClick={phoneMenu} />
                  </span>
                ) : null}
              </div>
            ) : null}
          </header>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/** Maker tile: the real logo on a white tile when one is on file, else the maker's gradient with its first letter. */
export function MakerTile({ make, logoPath, size = 56 }: { make: string; logoPath?: string | null; size?: number }) {
  const url = makerLogoPublicUrl(logoPath);
  const radius = Math.round(size * 0.3);
  if (url) {
    return (
      <span
        className="flex shrink-0 items-center justify-center overflow-hidden border border-[var(--pdb-border)] bg-[#ffffff]"
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <img src={url} alt="" className="h-[78%] w-[78%] object-contain" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className="pdb-head flex shrink-0 items-center justify-center font-extrabold text-[#ffffff] shadow-[0_10px_20px_-8px_rgba(225,29,72,0.35)]"
      style={{ width: size, height: size, borderRadius: radius, background: makerGradient(make), fontSize: Math.round(size * 0.42) }}
    >
      {(make.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** Small round maker colour dot before a car name. */
export function MakerDot({ make, size = 10 }: { make: string; size?: number }) {
  const [a] = makerColours(make);
  return <span aria-hidden className="shrink-0 rounded-full" style={{ width: size, height: size, background: a }} />;
}

/** Key-parts readiness colour: 8–10 mint, 4–7 amber, 1–3 coral, none lilac. */
export function readyColour(ready: number, total: number): string {
  if (!total || ready <= 0) return "#c4b5fd";
  const r = (ready / total) * 10;
  if (r >= 8) return "#10b981";
  if (r >= 4) return "#f59e0b";
  return "#f43f5e";
}

/** Readiness ring "7 of 10". Unknown (null) shows a dash, never a made-up number. */
export function ReadyRing({ ready, total, size = 56, label, testId }: { ready: number | null; total: number | null; size?: number; label?: string; testId?: string }) {
  const known = ready != null && total != null && total > 0;
  const stroke = Math.max(4, Math.round(size / 9));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = known ? Math.min(1, Math.max(0, ready! / total!)) : 0;
  const col = known ? readyColour(ready!, total!) : "var(--pdb-border)";
  const big = size >= 120;
  return (
    <span data-testid={testId} className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-label={known ? `${ready} of ${total} key parts ready` : "Key parts not known yet"}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--pdb-raised)" strokeWidth={stroke} />
        {known ? (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} />
        ) : null}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
        <span className={`pdb-num ${big ? "text-[28px]" : size >= 64 ? "text-[14px]" : "text-[11px]"} text-[var(--pdb-text)]`}>{known ? `${ready} of ${total}` : "—"}</span>
        {big && label ? <span className="text-[13px] text-[var(--pdb-muted)]">{label}</span> : null}
      </span>
    </span>
  );
}

/** Thin progress bar. */
export function Bar({ value, total, colour, testId }: { value: number; total: number; colour?: string; testId?: string }) {
  const pct = total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
  return (
    <span data-testid={testId} className="block h-2 w-full overflow-hidden rounded-full bg-[var(--pdb-raised)]">
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: colour ?? readyColour(value, total) }} />
    </span>
  );
}

/** Code pill (frame code, engine code, part number). */
export function Code({ children }: { children: ReactNode }) {
  return <span className="pdb-num inline-flex min-h-[28px] items-center rounded-full bg-[var(--pdb-raised)] px-3 text-[13px] text-[var(--pdb-text)]">{children}</span>;
}

/** Glass pill tab bar with count bubbles (car tabs, sheet tabs). Scrolls sideways on phone. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
  testIdPrefix = "veh-tab",
  sticky,
}: {
  tabs: Array<{ id: T; label: string; count?: number | null }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  testIdPrefix?: string;
  sticky?: boolean;
}) {
  return (
    <nav aria-label={label} className={`-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0 ${sticky ? "sticky top-0 z-20 py-1 md:static" : ""}`}>
      <div className="pdb-glass inline-flex items-center gap-1.5 rounded-full p-1.5" role="tablist">
        {tabs.map((t) => {
          const on = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-testid={`${testIdPrefix}-${t.id}`}
              onClick={() => onChange(t.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full px-5 text-[13px] font-semibold transition ${
                on
                  ? "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
                  : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-text)]"
              }`}
            >
              {t.label}
              {t.count != null ? (
                <span className={`pdb-num rounded-full px-2 py-0.5 text-[12px] ${on ? "bg-[#ffffff]/25 text-[#ffffff]" : "bg-[var(--pdb-raised)] text-[var(--pdb-muted)]"}`}>
                  {t.count.toLocaleString("en-GB")}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Menu row for ⋯ sheets. */
export function MenuRow({ icon, title, line, onClick, disabled, danger, testId }: { icon: string; title: string; line?: string; onClick: () => void; disabled?: boolean; danger?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
      className="flex min-h-[56px] w-full items-center gap-3 rounded-[16px] bg-[var(--pdb-solid)] px-4 py-2 text-left transition hover:bg-[var(--pdb-raised)] disabled:text-[var(--pdb-disabled)]"
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${danger ? "bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"}`}>
        <PIcon name={icon} className="text-[20px]" />
      </span>
      <span className="flex flex-col">
        <span className={`text-[15px] font-semibold ${danger ? "text-[var(--pdb-danger)]" : "text-[var(--pdb-text)]"}`}>{title}</span>
        {line ? <span className="text-[13px] text-[var(--pdb-muted)]">{line}</span> : null}
      </span>
    </button>
  );
}

/** Phone sticky bottom bar for the one main button (hidden on desktop). */
export function PhoneBottom({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)]/95 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 backdrop-blur md:hidden">
      {children}
    </div>
  );
}

/** Raised fact tile (label small, value bold). */
export function FactTile({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex min-h-[88px] flex-col gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-4">
      <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <div className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">{children}</div>
    </div>
  );
}

/** Small coral line for a save / load failure inside a card. */
export function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-center gap-2 rounded-[12px] bg-[var(--pdb-danger-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--pdb-danger)]">
      <PIcon name="error" className="text-[18px]" />
      {children}
    </p>
  );
}
