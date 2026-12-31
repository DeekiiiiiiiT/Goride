// The pages behind ⋯: every row Roam ever looked up, questions on no job's car, settings, and one car's own questions, history and versions.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { researchApi } from "../../../services/researchEngineService";
import { ResearchPartsTab, type ResearchScope } from "../research-engine/ResearchPartsTab";
import { ModelReview, ResearchVehiclesTab } from "../research-engine/ResearchVehiclesTab";
import { ResearchSettingsHealth } from "../research-engine/ResearchSettingsHealth";
import { Btn, CouldNotLoad, IconBtn, PIcon } from "../parts-database/kit/pdbKit";
import { PhoneBar } from "../parts-database/find/sectionShared";
import { where } from "../data-quality/qualityKit";
import { useCarJob } from "./CarJobPage";
import { JOBS_KEY, carJobsApi, isWaiting } from "./carJobsApi";
import type { Go, JobsPlace } from "./carJobsUrl";

const TITLE: Record<string, string> = { research: "All research", other: "Other questions", settings: "Research settings", questions: "Questions", history: "History", versions: "Every version" };

export function JobsView({ place, token, canWrite, go, up }: { place: JobsPlace; token: string; canWrite: boolean; go: Go; up: (patch: Partial<JobsPlace>) => void }) {
  const client = useQueryClient();
  const car = useCarJob(place.job);
  const d = car.data && !("movedTo" in car.data) ? car.data : null;
  const name = d ? `${d.make} ${d.model}` : "";
  const back = () => up({ view: "", stop: "" });
  const title = TITLE[place.view] ?? "";
  // The same order as the list page, so "Other questions" leaves out exactly the cars that have a job.
  const needs = useQuery({ queryKey: [...JOBS_KEY, "needs"], queryFn: () => carJobsApi.list("needs"), enabled: place.view === "other", staleTime: 30_000 });
  const past = useQuery({ queryKey: [...JOBS_KEY, "history"], queryFn: () => carJobsApi.list("history"), enabled: place.view === "other", staleTime: 30_000 });
  const scope = useMemo<ResearchScope | undefined>(() => {
    if (place.view === "questions") return { carId: place.job, needsOnly: true };
    if (place.view === "history") return { carId: place.job };
    if (place.view === "other") return { needsOnly: true, notCars: new Set([...(needs.data?.items ?? []), ...(past.data?.items ?? [])].flatMap((i) => (isWaiting(i) ? [] : [i.id]))) };
    return undefined;
  }, [place.view, place.job, needs.data, past.data]);
  const changed = () => void client.invalidateQueries({ queryKey: JOBS_KEY });
  const lists = place.view !== "settings" && place.view !== "versions";
  const loading = place.view === "other" && (!needs.data || !past.data);

  return (
    <div className="flex flex-col gap-4 md:gap-6" data-testid={`jobs-view-${place.view}`}>
      <PhoneBar title={name ? `${title} · ${name}` : title} onBack={back} />
      <header className="hidden items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back" onClick={back} />
        <h1 className="pdb-head text-[32px] font-extrabold leading-tight tracking-tight">{title}</h1>
        {name ? <span className="text-[17px] text-[var(--pdb-muted)]">{name}</span> : null}
      </header>
      {lists ? (
        <div role="group" aria-label="What to show" className="pdb-glass flex w-full gap-1 rounded-[20px] p-1 md:w-[320px]">
          {(["parts", "cars"] as const).map((r) => (
            <button key={r} type="button" aria-pressed={place.rows === r} data-testid={`jobs-rows-${r}`} onClick={() => go({ rows: r }, "replace")} className={`min-h-[48px] flex-1 rounded-[16px] text-[14px] font-semibold md:min-h-[44px] ${place.rows === r ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)]"}`}>{r === "parts" ? "Parts" : place.job ? "The car" : "Cars"}</button>
          ))}
        </div>
      ) : null}
      {place.view === "settings" ? <ResearchSettingsHealth />
        : place.view === "versions" ? <Versions token={token} canWrite={canWrite} make={d?.make ?? ""} model={d?.model ?? ""} failed={car.isError} onRetry={() => void car.refetch()} />
        : loading ? needs.isError || past.isError ? <CouldNotLoad onRetry={() => { void needs.refetch(); void past.refetch(); }} /> : <div className="pdb-skel h-64 rounded-[24px]" aria-busy="true" aria-label="Loading" />
        : place.rows === "parts" ? <ResearchPartsTab scope={scope} onChanged={changed} />
        : <ResearchVehiclesTab scope={scope} onChanged={changed} onOpenWaitingCar={(waiting, app) => go({ waiting, app, view: "" })} />}
    </div>
  );
}

/** Looking never spends: the research starts on the button. */
function Versions({ token, canWrite, make, model, failed, onRetry }: { token: string; canWrite: boolean; make: string; model: string; failed: boolean; onRetry: () => void }) {
  const [busy, setBusy] = useState(false);
  const jobs = useQuery({ queryKey: [...JOBS_KEY, "models"], queryFn: () => researchApi.jobs(token, ["vehicle_model"]), enabled: Boolean(token), staleTime: 0 });
  const same = (a?: string | null, b?: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  const job = jobs.data?.find((j) => same(j.subject?.make, make) && same(j.subject?.model, model));
  if (failed || jobs.isError) return <CouldNotLoad onRetry={() => { onRetry(); void jobs.refetch(); }} />;
  if (!jobs.data || !make) return <div className="pdb-skel h-64 rounded-[24px]" aria-busy="true" aria-label="Loading" />;
  if (job) return <ModelReview key={job.jobId} token={token} job={job} canWrite={canWrite} />;
  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await researchApi.researchModel(token, make, model);
      toast.success(`Roam is researching every ${make} ${model}`, where());
      await jobs.refetch();
    } catch (e) { toast.error(e instanceof Error ? e.message : "That didn't work. Try again.", where()); } finally { setBusy(false); }
  };
  return (
    <div className="pdb-glass flex flex-col items-center gap-4 rounded-[24px] px-6 py-14 text-center" data-testid="versions-none">
      <PIcon name="account_tree" size={44} className="text-[var(--pdb-accent)]" />
      <p className="pdb-head text-[19px] font-bold">Not researched yet</p>
      {canWrite ? <Btn kind="primary" icon="travel_explore" busy={busy} onClick={() => void start()} data-testid="versions-start">Research every version</Btn> : null}
    </div>
  );
}
