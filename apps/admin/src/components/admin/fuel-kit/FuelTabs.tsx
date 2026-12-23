import { useEffect, useRef } from "react";

/** The Fuel section's tab row (Stitch "Fuel control room"). One Fuel menu: the same row on desktop and phone (scrolls on phone). */
const TABS: { id: string; label: string }[] = [
  { id: "fuel-home", label: "Home" },
  { id: "fuel-stations", label: "Stations" },
  { id: "fuel-station-checks", label: "Station checks" },
  { id: "fuel-jaa", label: "JAA list" },
  { id: "fuel-price-engine", label: "Prices" },
  { id: "fuel-prices", label: "Refineries" },
  { id: "fuel-analytics", label: "Analytics" },
  { id: "fuel-jaa-cards", label: "Gas-card programs" },
];

export function FuelTabs({ current, counts, onNavigate }: { current: string; counts?: Partial<Record<string, number>>; onNavigate?: (page: string) => void }) {
  const row = useRef<HTMLElement>(null);
  // On phone the row scrolls: bring the open tab into view, without moving the page.
  useEffect(() => {
    const nav = row.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [current, counts?.[current]]);
  return (
    <nav ref={row} className="fd-tabs" aria-label="Fuel">
      {TABS.map((t) => {
        const on = t.id === current;
        const n = counts?.[t.id];
        return (
          <button
            key={t.id}
            type="button"
            className="fd-tab"
            aria-current={on ? "page" : undefined}
            onClick={() => (on ? undefined : onNavigate?.(t.id))}
          >
            <span>{t.label}</span>
            {n ? <span className="fd-tab-count fd-num">{n}</span> : null}
          </button>
        );
      })}
    </nav>
  );
}
