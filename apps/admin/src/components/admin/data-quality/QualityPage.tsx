// Dominion → Vehicles → Data quality: what is wrong with the car data, and what is missing. Plan: docs/plans/data-quality-redesign.md
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../auth/AuthContext";
import "../parts-database/kit/pdb.css";
import { GapPage } from "./GapPage";
import { GoneParts } from "./GoneParts";
import { MatchesPage } from "./MatchesPage";
import { PartsToCheck } from "./PartsToCheck";
import { QualityHome } from "./QualityHome";
import { SameCarTwice } from "./SameCarTwice";
import { CarsInUse, LateMakers } from "./SmallLists";
import { QUALITY_KEY, fetchOverview } from "./qualityApi";
import { useQualityPlace } from "./qualityUrl";

export function QualityPage() {
  const { session, role } = useAuth();
  const owner = role === "platform_owner" || String(session?.user?.app_metadata?.role ?? "") === "platform_owner";
  const { place, go, up } = useQualityPlace();
  const overview = useQuery({ queryKey: [...QUALITY_KEY, "overview"], queryFn: fetchOverview, staleTime: 0, enabled: !place.view || place.view === "gap" });
  return (
    <div className="pdb relative w-full overflow-clip max-md:-mx-4 max-md:-mb-4 max-md:w-auto max-md:![background:var(--pdb-canvas)]" style={{ background: "var(--pdb-hero)" }} data-testid="quality-page">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-3xl max-md:hidden" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full blur-3xl max-md:hidden" style={{ background: "var(--pdb-glow-b)" }} />
      <div className={`relative flex min-h-[70vh] flex-col gap-4 px-4 pt-3 md:gap-6 md:px-8 md:pb-12 md:pt-8 ${place.view === "gap" ? "pb-28" : "pb-10"}`}>
        {place.view === "" ? <QualityHome query={overview} place={place} owner={owner} go={go} />
          : place.view === "parts" ? <PartsToCheck place={place} owner={owner} go={go} up={up} />
          : place.view === "gone" ? <GoneParts owner={owner} up={up} />
          : place.view === "twice" ? <SameCarTwice place={place} owner={owner} go={go} up={up} />
          : place.view === "in-use" ? <CarsInUse owner={owner} up={up} />
          : place.view === "makers" ? <LateMakers owner={owner} up={up} />
          : place.view === "matches" ? <MatchesPage key={place.vehicle} place={place} go={go} up={up} />
          : <GapPage key={`${place.gap}|${place.make}`} place={place} overview={overview.data} go={go} up={up} />}
      </div>
    </div>
  );
}
