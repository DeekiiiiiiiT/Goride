/**
 * Save states for a service log — Stitch service-items-fleet screens 6 (Finish saving), 7 (This service
 * was changed) and 8 (save failed). Used by the Log service wizard and Service history.
 */
import React from "react";
import { Loader2 } from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "../../ui/responsive-dialog";

/** Stitch amber / orange accents (service-items-fleet config); Fleet's own "secondary" is lavender. */
// Stitch amber: soft #fffbeb panel, #fef3c7 chip, #b45309 words.
const AMBER = { bg: "#fffbeb", border: "#f59e0b", text: "#b45309", pill: "#fef3c7", ink: "#78350f" } as const;

export const SAVE_COPY = {
  notFinishedPill: "Not finished saving",
  notFinishedTitle: "This service saved but didn't finish. Nothing is lost.",
  finishSaving: "Finish saving",
  finishing: "Finishing…",
  stillFinishing: "Still finishing, try again in a moment.",
  couldntFinish: (why: string) => `Couldn't finish: ${why}`,
  completed: "Completed",
  viewDetails: "View details",
  saveFailedTitle: "Couldn't log this service.",
  saveFailedBody: "Nothing was saved. Your entries are kept intact so you won't lose work. Try again.",
  tryAgain: "Try again",
  changedTitle: "This service was changed",
  changedBody: "Someone saved a change to this service since you opened it. Reload to see the latest, then make your change again.",
  cancel: "Cancel",
  reload: "Reload",
} as const;

export type FinishState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "still" }
  | { kind: "failed"; why: string }
  | { kind: "done" };

export function NotFinishedPill() {
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold"
      style={{ backgroundColor: AMBER.pill, color: AMBER.text }}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {SAVE_COPY.notFinishedPill}
    </span>
  );
}

export function CompletedPill() {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#d1fae5] px-2.5 py-0.5 text-[13px] font-semibold text-[#047857]">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {SAVE_COPY.completed}
    </span>
  );
}

/** The amber "saved but didn't finish" note. */
export function NotFinishedNote() {
  return (
    <div className="flex items-start gap-2 rounded-2xl px-3 py-2.5" style={{ backgroundColor: AMBER.pill }}>
      <span className="material-symbols-outlined text-[18px]" style={{ color: AMBER.text }}>
        schedule
      </span>
      <span className="text-sm font-medium text-on-surface">{SAVE_COPY.notFinishedTitle}</span>
    </div>
  );
}

/** Finish saving button with its four states (screen 6). */
export function FinishSavingButton({
  state,
  onFinish,
  onView,
}: {
  state: FinishState;
  onFinish: () => void;
  onView?: () => void;
}) {
  if (state.kind === "done") {
    return onView ? (
      <button
        type="button"
        onClick={onView}
        className="inline-flex min-h-[48px] items-center gap-1 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-5 text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        {SAVE_COPY.viewDetails}
        <span className="material-symbols-outlined text-[18px]">chevron_right</span>
      </button>
    ) : (
      <CompletedPill />
    );
  }
  const busy = state.kind === "busy";
  return (
    <div className="flex flex-col items-stretch gap-1.5 md:items-end">
      <button
        type="button"
        data-testid="finish-saving"
        disabled={busy}
        onClick={onFinish}
        className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] px-5 text-[15px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)] max-md:min-h-[52px] ${
          busy ? "bg-[#64748b]" : "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] hover:brightness-105"
        }`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
        {busy ? SAVE_COPY.finishing : SAVE_COPY.finishSaving}
      </button>
      {state.kind === "still" ? (
        <span className="text-xs flex items-center gap-1" style={{ color: AMBER.text }} role="status">
          <span className="material-symbols-outlined text-[14px]">warning</span>
          {SAVE_COPY.stillFinishing}
        </span>
      ) : null}
      {state.kind === "failed" ? (
        <span className="text-xs text-error flex items-start gap-1 text-right max-w-xs" role="alert">
          <span className="material-symbols-outlined text-[14px]">error</span>
          {SAVE_COPY.couldntFinish(state.why)}
        </span>
      ) : null}
    </div>
  );
}

/** Red save-failed banner (screen 8, state 4). */
export function SaveFailedBanner({ reason, onRetry, busy }: { reason?: string | null; onRetry: () => void; busy?: boolean }) {
  return (
    <div className="rounded-xl bg-error-container/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert" data-testid="save-failed-banner">
      <div className="flex items-start gap-2">
        <span className="material-symbols-outlined text-[22px] text-error">error</span>
        <div className="flex flex-col">
          <span className="text-base font-semibold text-error">{SAVE_COPY.saveFailedTitle}</span>
          {reason ? <span className="text-sm text-on-surface">{reason}</span> : null}
          <span className="text-sm text-on-surface-variant">{SAVE_COPY.saveFailedBody}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="self-start sm:self-auto shrink-0 whitespace-nowrap bg-black text-white px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50"
      >
        <span className="material-symbols-outlined text-[18px]">sync</span>
        {SAVE_COPY.tryAgain}
      </button>
    </div>
  );
}

/** Amber banner in the wizard when the save went in but a finishing step failed. */
export function NotFinishedBanner({ state, onFinish }: { state: FinishState; onFinish: () => void }) {
  return (
    <div
      className="rounded-xl border-l-4 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      style={{ borderColor: AMBER.border, backgroundColor: AMBER.bg }}
      data-testid="not-finished-banner"
    >
      <div className="flex flex-col items-start gap-1">
        <NotFinishedPill />
        <span className="text-sm font-medium text-on-surface">{SAVE_COPY.notFinishedTitle}</span>
      </div>
      <FinishSavingButton state={state} onFinish={onFinish} />
    </div>
  );
}

/** "This service was changed" (screen 7). */
export function ServiceChangedDialog({
  open,
  onCancel,
  onReload,
  reloading,
}: {
  open: boolean;
  onCancel: () => void;
  onReload: () => void;
  reloading?: boolean;
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <ResponsiveDialogContent className="sm:max-w-[460px] rounded-2xl rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="service-changed-dialog">
        <div aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: AMBER.pill, color: AMBER.text }}>
          <span className="material-symbols-outlined text-[26px]">sync_problem</span>
        </div>
        <ResponsiveDialogHeader className="text-left">
          <ResponsiveDialogTitle>{SAVE_COPY.changedTitle}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-[15px] leading-6">{SAVE_COPY.changedBody}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[48px] items-center justify-center rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[15px] font-semibold text-[#0b1026] hover:bg-[#f5f6fe] max-md:min-h-[52px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {SAVE_COPY.cancel}
          </button>
          <button
            type="button"
            onClick={onReload}
            disabled={reloading}
            className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-[15px] font-semibold text-white disabled:opacity-50 max-md:min-h-[52px]"
          >
            {reloading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {SAVE_COPY.reload}
          </button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
