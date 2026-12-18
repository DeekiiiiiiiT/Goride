/**
 * Driver offline P1.6: the shared "Needs signal" pieces for online-only (Group 3) controls.
 * With no signal the control is greyed and says "Needs signal" — it never spins and nothing is
 * kept to send later. With weak signal the app's network watcher gives the action 8 s, then the
 * error below is shown.
 */
import { useSignalStatus } from '../../services/offline/signal';
import { NEEDS_SIGNAL_MESSAGE } from '../../services/offline/signalState';

/** True when online-only actions can't run (the app is Offline). */
export function useNeedsSignal(): boolean {
  return useSignalStatus() === 'offline';
}

/** The words to show for a failed online-only action. */
export function actionErrorText(e: unknown, fallback: string): string {
  if (e && typeof e === 'object' && (e as { code?: string }).code === 'NEEDS_SIGNAL') return NEEDS_SIGNAL_MESSAGE;
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (msg.includes(NEEDS_SIGNAL_MESSAGE)) return NEEDS_SIGNAL_MESSAGE;
  return msg || fallback;
}

/** Small calm line under (or inside) a greyed control. */
export function NeedsSignalNote({ className = '', text = 'Needs signal' }: { className?: string; text?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[13px] font-normal text-slate-600 dark:text-slate-300 ${className}`} data-testid="needs-signal">
      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
        cloud_off
      </span>
      {text}
    </span>
  );
}
