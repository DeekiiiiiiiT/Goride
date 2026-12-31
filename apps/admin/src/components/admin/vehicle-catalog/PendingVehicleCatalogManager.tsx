// Dominion → Vehicles → Pending catalog: one job per car, only what people's cars need. Plan: docs/plans/dominion-pending-catalog.md
// Never shows who asked, which company, a plate or a chassis number (RE-23).
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { useAuth } from "../../auth/AuthContext";
import { researchApi } from "../../../services/researchEngineService";
import { CarJobPage } from "../car-jobs/CarJobPage";
import { JobsHome } from "../car-jobs/JobsHome";
import { JobsView } from "../car-jobs/JobsViews";
import { StartCar } from "../car-jobs/StartCar";
import { JOBS_KEY, carJobsApi } from "../car-jobs/carJobsApi";
import { movedTo, useJobsPlace } from "../car-jobs/carJobsUrl";
import { FleetCarPage } from "../research-engine/fleet-car/FleetCarPage";
import { PlugCarPage, type Note } from "../research-engine/plug-car/PlugCarPage";
import { waitingApi } from "../research-engine/plug-car/plugWaitingApi";
import { ReToast } from "../research-engine/ReKit";
import { announcePendingCatalogCount } from "./pendingCatalogCounts";
import "../parts-database/kit/pdb.css";

export function PendingVehicleCatalogManager() {
  const { session, role } = useAuth();
  const token = session?.access_token ?? "";
  const canWrite = dominionCan(role, "catalog.write");
  const owner = dominionCan(role, "catalog.govern");
  const client = useQueryClient();
  const { place, go, up } = useJobsPlace();
  const [note, setNote] = useState<Note | null>(null);
  const [starting, setStarting] = useState(false);

  // "Matches to check" lives in Data quality now; its old address goes there.
  const moved = movedTo();
  useEffect(() => {
    if (!moved) return;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${moved}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [moved]);

  const home = !place.job && !place.waiting && !place.view;
  const jobs = useQuery({ queryKey: [...JOBS_KEY, place.list], queryFn: () => carJobsApi.list(place.list), enabled: home && !moved, staleTime: 0, refetchInterval: home ? 60_000 : false });
  const engine = useQuery({ queryKey: ["research-summary"], queryFn: () => researchApi.summary(token), enabled: Boolean(token) && home && !moved, staleTime: 0, retry: false });
  const waiting = jobs.data ? jobs.data.needs + jobs.data.other : null;
  useEffect(() => { if (waiting !== null) announcePendingCatalogCount(waiting); }, [waiting]);
  if (moved) return null;

  const fresh = () => void client.invalidateQueries({ queryKey: JOBS_KEY });
  const closeWaiting = () => { up({ waiting: "", view: "" }); fresh(); };
  /** A code saved by mistake is hidden, and every car it settled is checked again. */
  const undo = async (code: string) => {
    try {
      const { checked } = await waitingApi.turnDown(token, code);
      setNote({ text: `Taken back. ${checked} ${checked === 1 ? "car was" : "cars were"} checked again` });
      fresh();
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "That didn't work. Try again.", undo: code });
    }
  };
  if (place.waiting) {
    const Page = place.app === "fleet" ? FleetCarPage : PlugCarPage;
    return <Page key={place.waiting} job={place.waiting} onBack={closeWaiting} onDone={(said) => { setNote(said); closeWaiting(); }} />;
  }
  const foot = (home && canWrite) || (place.job && !place.view);
  return (
    <div className="pdb relative w-full overflow-clip max-md:-mx-4 max-md:-my-4 max-md:w-auto max-md:![background:var(--pdb-canvas)]" style={{ background: "var(--pdb-hero)" }} data-testid="pending-catalog">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-3xl max-md:hidden" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 top-40 h-[380px] w-[380px] rounded-full blur-3xl max-md:hidden" style={{ background: "var(--pdb-glow-b)" }} />
      <div className={`relative flex min-h-[70vh] flex-col gap-4 px-4 pt-7 max-md:min-h-[calc(100dvh-4rem)] md:gap-6 md:px-8 md:pb-12 md:pt-8 ${foot ? "pb-28" : "pb-10"}`}>
        {note ? <ReToast onUndo={note.undo ? () => void undo(note.undo!) : undefined} onClose={() => setNote(null)}>{note.text}</ReToast> : null}
        {place.view ? <JobsView key={`${place.view}|${place.job}`} place={place} token={token} canWrite={canWrite} go={go} up={up} />
          : place.job ? <CarJobPage key={place.job} place={place} token={token} canWrite={canWrite} owner={owner} go={go} up={up} />
          : <JobsHome query={jobs} place={place} token={token} canWrite={canWrite} engineOff={engine.data?.enabled === false} go={(patch, mode) => { if (mode !== "replace") setNote(null); go(patch, mode); }} onStart={() => setStarting(true)} />}
      </div>
      {starting ? <StartCar token={token} onClose={() => setStarting(false)} onStarted={(id) => { setStarting(false); setNote(null); go({ job: id, stop: "", view: "" }); }} /> : null}
    </div>
  );
}
