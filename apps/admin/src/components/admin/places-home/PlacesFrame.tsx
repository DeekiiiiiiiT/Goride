import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Flag, Globe, House, Inbox, Layers, Map, MapPin, Package, Route } from "lucide-react";
import { SectionTabs, type SectionTab } from "../SectionTabs";
import { leave } from "../routes/leave";
import { LeaveAsk } from "../routes/LeaveAsk";
import { fetchPlacesOverview } from "./placesHomeApi";

/** The section's nine tabs, the same row on every Places and Maps page. */
const TABS: SectionTab[] = [
  { id: "places-home", label: "Home", icon: House },
  { id: "places-register", label: "Places", icon: MapPin },
  { id: "places-routes", label: "Routes", icon: Route },
  { id: "places-review", label: "Review", icon: Inbox },
  { id: "places-categories", label: "Categories", icon: Layers },
  { id: "world-jamaica", label: "Map", icon: Map },
  { id: "world-places", label: "Pins", icon: Flag },
  { id: "world-imports", label: "Map files", icon: Package },
  { id: "places-countries", label: "Countries", icon: Globe },
];

export const isPlacesPage = (page: string) => TABS.some((tab) => tab.id === page);

export function usePlacesOverview() {
  return useQuery({ queryKey: ["places-overview"], queryFn: fetchPlacesOverview, staleTime: 60_000, networkMode: "always", retry: 1 });
}

export function PlacesFrame({ page, onNavigate, children }: { page: string; onNavigate: (page: string) => void; children: ReactNode }) {
  const waiting = usePlacesOverview().data?.review?.to_review ?? 0;
  return (
    <div className="pm">
      <SectionTabs label="Places and Maps" open={page} onOpen={(next) => leave(() => onNavigate(next))} tabs={TABS.map((tab) => (tab.id === "places-review" ? { ...tab, waiting } : tab))} />
      <div className="pm-page" key={page}>{children}</div>
      <LeaveAsk />
    </div>
  );
}
