import { useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Flag, House, Inbox, Layers, Map, MapPin, Package, type LucideIcon } from "lucide-react";
import { fetchPlacesOverview } from "./placesHomeApi";
import "./placesHome.css";

type Tab = { id: string; label: string; icon: LucideIcon };

/** The section's seven tabs, the same row on every Places and Maps page (scrolls sideways on a phone). */
const TABS: Tab[] = [
  { id: "places-home", label: "Home", icon: House },
  { id: "places-register", label: "Places", icon: MapPin },
  { id: "places-review", label: "Review", icon: Inbox },
  { id: "places-categories", label: "Categories", icon: Layers },
  { id: "world-jamaica", label: "Map", icon: Map },
  { id: "world-places", label: "Pins", icon: Flag },
  { id: "world-imports", label: "Map files", icon: Package },
];

export const isPlacesPage = (page: string) => TABS.some((tab) => tab.id === page);

export function usePlacesOverview() {
  return useQuery({ queryKey: ["places-overview"], queryFn: fetchPlacesOverview, staleTime: 60_000, networkMode: "always", retry: 1 });
}

export function PlacesFrame({ page, onNavigate, children }: { page: string; onNavigate: (page: string) => void; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);
  const waiting = usePlacesOverview().data?.review?.to_review ?? 0;
  // On a phone the row scrolls: bring the open tab into view, without moving the page.
  useEffect(() => {
    const nav = row.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [page, waiting]);
  return (
    <div className="pm">
      <nav ref={row} className="pm-nav" aria-label="Places and Maps">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const here = tab.id === page;
          return (
            <button key={tab.id} type="button" className="pm-navtab" aria-current={here ? "page" : undefined} onClick={() => { if (!here) onNavigate(tab.id); }}>
              <Icon size={18} aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.id === "places-review" && waiting > 0 ? <span className="pm-navcount">{waiting}<span className="sr-only"> waiting</span></span> : null}
            </button>
          );
        })}
      </nav>
      <div className="pm-page" key={page}>{children}</div>
    </div>
  );
}
