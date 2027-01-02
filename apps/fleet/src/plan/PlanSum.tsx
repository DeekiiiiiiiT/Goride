/** What a plan comes to, line by line. Without a price there is no sum, never J$0. */
import React from 'react';
import { useIsMobile } from '../components/ui/use-mobile';
import { jmd, many, NO_PRICE, SERVICE_NAME, shortName } from './planLook';
import type { MineTotal } from './planClient';

const COUNT: Record<string, (n: number) => string> = { company: () => '', car: (n) => many(n, 'car'), tracked_car: (n) => many(n, 'car'), card: (n) => many(n, 'card') };

export function sumLines(t: MineTotal | null | undefined): [string, number | null][] {
  if (!t || t.packageMinor == null) return [];
  const least = t.vehiclesMinor != null && t.minMinor > t.vehiclesMinor, both = new Set([...(t.lines ?? []), ...t.steps].map((s) => s.serviceLine)).size > 1;
  // A service with no cars yet still says what each will cost.
  const none = (t.lines ?? []).filter((l) => both && l.charged === 'vehicle' && l.vehicles === 0 && l.priceMinor != null);
  return [
    ...(least || !t.steps.length ? [[least ? 'Smallest monthly charge' : many(t.cars, 'car'), t.packageMinor] as [string, number]]
      : t.steps.map((s): [string, number] => [`${both && s.serviceLine ? `${SERVICE_NAME[s.serviceLine]}, ` : ''}${many(s.vehicles, 'car')} × ${jmd(s.eachMinor)}`, s.minor])),
    ...none.map((l): [string, number] => [`${l.serviceLine ? `${SERVICE_NAME[l.serviceLine]}, ` : ''}0 cars × ${jmd(l.priceMinor!)}`, 0]),
    ...t.extras.map((e): [string, number | null] => [e.chargedBy === 'company' || e.priceMinor == null ? shortName(e.key, e.name) : `${shortName(e.key, e.name)}, ${COUNT[e.chargedBy](e.count)} × ${jmd(e.priceMinor)}`, e.totalMinor]),
    ...(t.readsMinor ? [['More photo reading', t.readsMinor] as [string, number]] : []),
  ];
}
export function SumLines({ lines }: { lines: [string, number | null][] }) {
  return (
    <dl className="space-y-3 text-[15px] tabular-nums text-[#0b1026] dark:text-slate-100">
      {lines.map(([label, minor]) => <div key={label} className="flex justify-between gap-3"><dt className="min-w-0 text-[#475569] dark:text-slate-300">{label}</dt><dd className="shrink-0 font-semibold">{minor == null ? NO_PRICE : jmd(minor)}</dd></div>)}
    </dl>
  );
}

/** The torn bottom of a bill, under a white card with no bottom corners. */
export function TornEdge() {
  const torn = useIsMobile() ? 'conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 0 / 16px 100%' : 'radial-gradient(circle at 50% 100%, #0000 6px, #000 6.5px) 50% 0 / 18px 100%';
  return <div aria-hidden className="h-2 bg-white md:h-2.5 dark:bg-slate-900" style={{ WebkitMask: torn, mask: torn }} />;
}
