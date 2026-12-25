import { useQuery } from "@tanstack/react-query";
import { PlacesDesk, type ParishMapSlot } from "@roam/platform-ops-ui";
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";
import { ParishMap } from "../places-home/ParishMap";
import { fetchShapes } from "../world-maps/jamaica-map/jamaicaMapApi";
import "./categories.css";

async function getToken() {
  return (await supabase.auth.getSession()).data.session?.access_token ?? null;
}

/** Jamaica on the Coverage page, from Dominion's own borders. The list beside it works without it. */
function CoverageMap({ shade, picked, onPick }: Parameters<ParishMapSlot>[0]) {
  const shapes = useQuery({ queryKey: ["parish-outline"], queryFn: async () => fetchShapes((await getToken()) || "", { levels: "1", tolerance: "0.0005" }), staleTime: Infinity, retry: 1 });
  if (shapes.isError) return <p className="pm-quiet">Couldn't load the map</p>;
  return shapes.data ? <ParishMap shapes={shapes.data} shade={shade} picked={picked} onPick={onPick} /> : <div className="pm-skel" style={{ height: 200 }} />;
}

export function PlacesPage({ mode, canWrite = false, onNavigate }: {
  mode: "register" | "categories" | "review";
  canWrite?: boolean;
  onNavigate?: (page: string, params?: Record<string, string>) => void;
}) {
  const desk = <PlacesDesk apiBase={API_ENDPOINTS.explorer} getToken={getToken} mode={mode} canWrite={canWrite} onNavigate={onNavigate} renderMap={(props) => <CoverageMap {...props} />} />;
  return mode === "categories" ? <div className="categories-stitch min-h-[600px] bg-surface text-on-surface">{desk}</div> : desk;
}
