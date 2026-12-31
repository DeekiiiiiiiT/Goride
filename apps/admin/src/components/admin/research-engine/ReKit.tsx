/**
 * Research engine screens — shared look, Dominion Aurora (the Parts database kit, parts-database/kit/pdb.css).
 * Stitch: docs/stitch/pending-catalog-dominion-web-prompt.txt / -phone-prompt.txt. Colours are .pdb variables only, so
 * light and dark both work; overlays carry their own "pdb" scope. In-app overlays only, never browser pop-ups.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { D_CARD, D_MONO, D_MUTED, D_TXT, DIcon } from "../parts-database/add-parts/catalog/dominionKit";
import { PartsButton } from "../parts-database/PartsButton";
import { Btn, Dialog, FIELD, IconBtn } from "../parts-database/kit/pdbKit";
import type { PillTone, StatePill } from "./researchModel";
import "../parts-database/partsDatabase.css";
import "../parts-database/kit/pdb.css";

export { D_CARD, D_MONO, D_MUTED, D_TXT, DIcon, PartsButton };

/** Page text colour; the Pending catalog frame paints the glow background. */
export const RE_PAGE = "min-h-full text-[var(--pdb-text)]";
export const RE_SOFT = "bg-[var(--pdb-raised)]";
export const RE_LABEL = "pdb-head text-[13px] font-bold text-[var(--pdb-text)]";

const PILL_TONES: Record<PillTone | "violet", string> = {
  green: "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]",
  "green-outline": "border-[1.5px] border-[var(--pdb-ok)] bg-[var(--pdb-solid)] text-[var(--pdb-ok)]",
  amber: "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]",
  blue: "bg-[var(--pdb-info-bg)] text-[var(--pdb-info)]",
  violet: "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]",
  grey: "bg-[var(--pdb-slate-bg)] text-[var(--pdb-slate)]",
  "grey-outline": "border-[1.5px] border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-muted)]",
  red: "bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]",
};

export function RePill({ tone, icon, pulse, children, testId }: { tone: PillTone; icon?: string; pulse?: boolean; children: ReactNode; testId?: string }) {
  // "Researching" (blue + pulse) is violet in the new look; browser checks stay blue.
  const look = pulse && tone === "blue" ? "violet" : tone;
  return (
    <span
      data-testid={testId}
      className={`inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-0.5 text-[12px] font-semibold ${PILL_TONES[look]}`}
    >
      {pulse ? <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--pdb-accent)]" /> : null}
      {icon ? <DIcon name={icon} filled className="text-[14px]" /> : null}
      {children}
    </span>
  );
}

export function ReStatePill({ pill, testId }: { pill: StatePill; testId?: string }) {
  return (
    <RePill tone={pill.tone} icon={pill.icon} pulse={pill.pulse} testId={testId}>
      {pill.label}
    </RePill>
  );
}

/** Part numbers and codes: Plus Jakarta Sans, tabular figures (no monospace). */
export function ReCode({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return <span className={`pdb-num text-[15px] ${strong ? "font-semibold" : "font-medium"} text-[var(--pdb-text)]`}>{children}</span>;
}

/** 560px right side sheet on desktop; full-height bottom sheet on a phone. Sticky footer. */
export function ReDrawer({
  open,
  onClose,
  header,
  footer,
  children,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  header: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="pdb fixed inset-0 z-50 flex items-end justify-end md:items-stretch" data-testid={testId}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[var(--pdb-overlay)] backdrop-blur-sm" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal
        className="relative flex h-[94vh] w-full flex-col overflow-hidden rounded-t-[32px] bg-[var(--pdb-canvas)] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] md:h-full md:w-[560px] md:rounded-l-[32px] md:rounded-tr-none"
      >
        <div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-[var(--pdb-border)] md:hidden" />
        <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4 md:px-8 md:pt-8">
          <div className="min-w-0 flex-1">{header}</div>
          <IconBtn icon="close" label="Close" onClick={onClose} />
        </div>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-4 md:px-8">{children}</div>
        {footer ? (
          <div className="flex flex-col gap-3 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-5 py-4 md:px-8 md:py-5" data-testid="drawer-footer">
            {footer}
          </div>
        ) : null}
      </aside>
    </div>
  );
}

export function ReSection({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className={RE_LABEL}>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Inline "Saved page text · Hide" box. The text is the block the engine kept, verbatim. */
export function ReSavedText({ title, text, onHide }: { title: string; text: string; onHide: () => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-4" data-testid="saved-page-text">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-[var(--pdb-text)]">{title}</span>
        <PartsButton variant="secondary" onClick={onHide}>
          Hide
        </PartsButton>
      </div>
      <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--pdb-muted)]">{text}</p>
    </div>
  );
}

/** Glass toast pill, bottom centre, with an optional Undo (Screen 3). */
export function ReToast({ children, onUndo, onClose }: { children: ReactNode; onUndo?: () => void; onClose: () => void }) {
  return (
    <div
      role="status"
      className="pdb-glass fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-[720px] -translate-x-1/2 items-center justify-between gap-3 rounded-[24px] px-4 py-3 md:bottom-8 md:rounded-full"
      data-testid="research-toast"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-ok)] text-[#ffffff]">
          <DIcon name="check" className="text-[18px]" />
        </span>
        <span className="min-w-0 text-[14px] text-[var(--pdb-text)]">{children}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onUndo ? (
          <Btn kind="secondary" onClick={onUndo}>
            Undo
          </Btn>
        ) : null}
        <IconBtn icon="close" label="Dismiss" onClick={onClose} />
      </div>
    </div>
  );
}

/** In-app reason dialog (bottom sheet on a phone): "Why (needed)" + "Keep it" / solid red "Reject". */
export function ReReasonDialog({
  open,
  title = "Why isn't this right?",
  busy,
  onCancel,
  onReject,
}: {
  open: boolean;
  title?: string;
  busy?: boolean;
  onCancel: () => void;
  onReject: (reason: string) => void;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (open) {
      setText("");
      window.setTimeout(() => ref.current?.focus(), 0);
    }
  }, [open]);
  if (!open) return null;
  return (
    <Dialog
      title={
        <span className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]">
            <DIcon name="block" className="text-[24px]" />
          </span>
          {title}
        </span>
      }
      onClose={onCancel}
      busy={busy}
      width={520}
      testId="reject-dialog"
      footer={
        <>
          <Btn onClick={onCancel} disabled={busy}>
            Keep it
          </Btn>
          <Btn kind="dangerSolid" busy={busy} disabled={!text.trim()} onClick={() => onReject(text.trim())}>
            Reject
          </Btn>
        </>
      }
    >
      <label className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold text-[var(--pdb-text)]">Why (needed)</span>
        <textarea
          ref={ref}
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Say what is wrong"
          className={`${FIELD} resize-none py-3`}
        />
      </label>
    </Dialog>
  );
}

/** Skeleton rows: glass blocks with a soft shimmer, no words. */
export function ReSkeleton({ rows = 3, testId = "research-loading" }: { rows?: number; testId?: string }) {
  return (
    <div className="flex flex-col gap-3" data-testid={testId} aria-busy aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="pdb-skel h-[72px] rounded-[16px]" />
      ))}
    </div>
  );
}

/** "Couldn't load …" + "Nothing was changed." + Try again. */
export function ReError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <div className="pdb-glass flex flex-col items-center gap-3 rounded-[24px] px-6 py-12 text-center" data-testid="research-error">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]">
        <DIcon name="cloud_off" className="text-[30px]" />
      </span>
      <h2 className="pdb-head text-[20px] font-bold text-[var(--pdb-text)]">{title}</h2>
      <p className="text-[14px] text-[var(--pdb-muted)]">Nothing was changed.</p>
      {message ? <p className="max-w-md text-[12px] text-[var(--pdb-faint)]">{message}</p> : null}
      <Btn kind="primary" icon="refresh" className="mt-2" onClick={onRetry}>
        Try again
      </Btn>
    </div>
  );
}

/** "Research is paused" + the notice's reason + Resume. */
export function RePaused({ reason, busy, onResume }: { reason: string | null; busy?: boolean; onResume?: () => void }) {
  return (
    <div className="pdb-glass flex flex-col gap-4 rounded-[24px] p-5 md:flex-row md:items-center md:p-6" data-testid="research-paused">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]">
        <DIcon name="pause" className="text-[24px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">Research is paused</h2>
        {reason ? <p className="mt-0.5 text-[14px] text-[var(--pdb-muted)]">{reason}</p> : null}
      </div>
      {onResume ? <Btn kind="primary" icon="play_arrow" busy={busy} onClick={onResume} className="w-full md:w-auto">
        Resume
      </Btn> : null}
    </div>
  );
}

/** "Google's daily search limit reached — paused until 00:05 UTC". The reason is the engine's own plain sentence. */
export function pauseReasonText(reason: string | null | undefined, resumeAt?: string | null): string | null {
  const until = resumeAt
    ? `paused until ${new Date(resumeAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`
    : "";
  const r = (reason ?? "").trim();
  if (!r) return until ? until.charAt(0).toUpperCase() + until.slice(1) : null;
  return until ? `${r} — ${until}` : r;
}
