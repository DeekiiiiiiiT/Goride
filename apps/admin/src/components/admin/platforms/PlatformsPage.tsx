// Dominion → Vehicles → Platforms: which cars are the same car underneath. Plan: docs/plans/platforms-redesign.md
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../auth/AuthContext";
import { Btn, CouldNotLoad, LoadingTiles } from "../parts-database/kit/pdbKit";
import { PhoneBar } from "../parts-database/find/sectionShared";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { FamilyForm } from "./FamilyForm";
import { GroupPage, useGroup } from "./GroupPage";
import { PlatformsHome } from "./PlatformsHome";
import { SharedPartForm } from "./SharedPartForm";
import { fetchGroups } from "./platformsApi";
import { LeaveQuestion, StepFrame } from "./platformsKit";
import { usePlatformsPlace } from "./platformsUrl";

export function PlatformsPage() {
  const { session, role } = useAuth();
  const owner = role === "platform_owner" || String(session?.user?.app_metadata?.role ?? "") === "platform_owner";
  const { place, go, up } = usePlatformsPlace();
  const list = useQuery({ queryKey: ["platforms", "groups"], queryFn: fetchGroups, staleTime: 5 * 60_000 });
  const detail = useGroup(place.platform);
  const ticked = useRef<string[]>([]);

  const form = owner ? place.form : "";
  const closeForm = () => { ticked.current = []; up({ form: "", link: "" }); };
  const d = detail.data;
  const base = d && list.data?.find((g) => g.id === d.id);
  // The forms on a group's page also need the whole list. It may still be loading, have failed, or be older than this group.
  const wanting = Boolean(form && form !== "family" && d && (!list.data || (form === "add" && !base)));
  const askedFor = useRef("");
  useEffect(() => {
    if (!wanting || !list.data || list.isFetching || askedFor.current === place.platform) return;
    askedFor.current = place.platform;
    void list.refetch();
  }, [wanting, list.data, list.isFetching, place.platform]);
  const change = form === "change" ? d?.shared.find((p) => p.id === place.link) : undefined;

  return (
    <div className="pdb relative w-full overflow-clip max-md:-mx-4 max-md:-mb-4 max-md:w-auto max-md:![background:var(--pdb-canvas)]" style={{ background: "var(--pdb-hero)" }} data-testid="platforms-page">
      <div className="pointer-events-none absolute -left-24 max-md:hidden -top-24 h-[420px] w-[420px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-a)" }} />
      <div className="pointer-events-none absolute -right-24 max-md:hidden top-40 h-[380px] w-[380px] rounded-full blur-3xl" style={{ background: "var(--pdb-glow-b)" }} />
      <div className={`relative flex min-h-[70vh] flex-col gap-4 px-4 pt-3 md:gap-6 md:px-8 md:pb-12 md:pt-8 ${owner ? "pb-28" : "pb-10"}`}>
        {place.platform ? <GroupPage place={place} owner={owner} go={go} up={up} /> : list.data ? (
          <PlatformsHome groups={list.data} place={place} owner={owner} go={go} onMake={(ids) => { ticked.current = ids; go({ form: "family" }); }} />
        ) : (
          <>
            <PhoneBar title="Platforms" onBack={() => goDominionPage("vehicles-home")}>{null}</PhoneBar>
            <h1 className="pdb-head hidden text-[32px] font-extrabold tracking-tight md:block">Platforms</h1>
            {list.isError ? <CouldNotLoad onRetry={() => void list.refetch()} /> : <LoadingTiles count={6} testId="platforms-loading" />}
          </>
        )}
      </div>
      {form === "family" && !place.platform && list.data ? (
        <FamilyForm groups={list.data} start={ticked.current} onClose={closeForm} onSaved={(id) => { ticked.current = []; go({ form: "", platform: id, tab: "cars", q: "", makers: [], list: "sisters" }, "replace"); }} />
      ) : null}
      {form === "add" && d && base && list.data ? (
        <FamilyForm key={place.platform} groups={list.data} base={{ ...base, source: d.source }} start={[]} onClose={closeForm} onSaved={closeForm} />
      ) : null}
      {(form === "share" || change) && d && list.data ? (
        <SharedPartForm key={change?.id ?? "new"} d={d} groups={list.data} change={change} onClose={closeForm} onSaved={closeForm} />
      ) : null}
      {wanting ? (
        <StepFrame testId="platforms-form-waiting" title={form === "add" ? "Add cars" : "Shared part"} onClose={closeForm} footer={<Btn onClick={closeForm}>Close</Btn>}>
          {list.isFetching ? <LoadingTiles count={3} /> : <CouldNotLoad onRetry={() => void list.refetch()} />}
        </StepFrame>
      ) : null}
      <LeaveQuestion />
    </div>
  );
}
