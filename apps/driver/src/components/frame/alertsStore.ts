/**
 * Everything the bell shows. Screens and the shell register an alert while it is true; nothing is
 * ever drawn on the page, so an alert can never push the page down.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface AppAlert {
  icon: LucideIcon;
  title: string;
  body?: string;
  tone?: 'info' | 'gold' | 'danger';
  /** Small word on the right, e.g. "2 days left". */
  chip?: string;
  /** False = shown in the list but not in the bell's number (standing notes). */
  count?: boolean;
  /** Lower comes first. */
  order: number;
  action?: { label: string; onClick: () => void; testId?: string };
  /** Its button opens another page: left out of the bell on a full-screen page (ride, hand-over). */
  opensPage?: boolean;
  onDismiss?: () => void;
  testId?: string;
}
export type AlertRow = AppAlert & { id: string };

/** Every registration, oldest first. Two screens may share an id: the newest one shows. */
const alerts = new Map<symbol, AlertRow>();
const listeners = new Set<() => void>();
let snapshot: AlertRow[] = [];

function emit() {
  const newest = new Map([...alerts.values()].map((a) => [a.id, a]));
  snapshot = [...newest.values()].sort((a, b) => a.order - b.order);
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useAlerts(): AlertRow[] {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/** Shows `alert` in the bell while this component is mounted; null = nothing to show. */
export function useAlert(id: string, alert: AppAlert | null) {
  const latest = useRef(alert);
  latest.current = alert;
  const key = alert
    ? JSON.stringify([alert.title, alert.body, alert.tone, alert.chip, alert.count, alert.order, alert.action?.label, Boolean(alert.onDismiss), alert.testId])
    : '';
  useEffect(() => {
    const a = latest.current;
    if (!a) return;
    const mine = Symbol(id);
    alerts.set(mine, {
      ...a,
      id,
      // Always the newest handlers, without registering again on every render.
      action: a.action ? { ...a.action, onClick: () => latest.current?.action?.onClick() } : undefined,
      onDismiss: a.onDismiss ? () => latest.current?.onDismiss?.() : undefined,
    });
    emit();
    return () => {
      alerts.delete(mine);
      emit();
    };
  }, [id, key]);
}
