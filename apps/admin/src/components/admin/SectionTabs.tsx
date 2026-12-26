import { useEffect, useRef } from "react";
import type { LucideIcon } from "lucide-react";
import "@roam/platform-ops-ui/places/look/placesLook.css";
import "./places-home/placesHome.css";

export type SectionTab = { id: string; label: string; icon: LucideIcon; waiting?: number };

/** One section's tab row, the same on every page of it. On a phone it scrolls sideways and brings the open tab into view. */
export function SectionTabs({ label, tabs, open, onOpen }: { label: string; tabs: SectionTab[]; open: string; onOpen: (id: string) => void }) {
  const row = useRef<HTMLElement>(null);
  const counts = tabs.map((tab) => tab.waiting ?? 0).join();
  useEffect(() => {
    const show = () => {
      const nav = row.current;
      const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
      if (nav && on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    };
    show();
    // The tabs grow when the font arrives, which would leave the last one cut off.
    if (!row.current || typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(show);
    for (const tab of row.current.children) sizes.observe(tab);
    return () => sizes.disconnect();
  }, [open, counts]);
  return (
    <nav ref={row} className="pm-nav" aria-label={label}>
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const here = tab.id === open;
        return (
          <button key={tab.id} type="button" className="pm-navtab" aria-current={here ? "page" : undefined} onClick={() => { if (!here) onOpen(tab.id); }}>
            <Icon size={18} aria-hidden="true" />
            <span>{tab.label}</span>
            {tab.waiting ? <span className="pm-navcount">{tab.waiting}<span className="sr-only"> waiting</span></span> : null}
          </button>
        );
      })}
    </nav>
  );
}
