// "Part matches that disagree": the whole Matches to check list, moved here from Pending catalog (31 Dec 2026).
import { useState, type ReactNode } from "react";
import { Btn, IconBtn, InfoTip } from "../parts-database/kit/pdbKit";
import { PhoneBar } from "../parts-database/find/sectionShared";
import { AutoMatchConflictsTab } from "../vehicle-catalog/pending-parts/AutoMatchConflictsTab";
import type { Go, QualityPlace } from "./qualityUrl";

export function MatchesPage({ place, go, up }: { place: QualityPlace; go: Go; up: (patch: Partial<QualityPlace>) => void }) {
  const [actions, setActions] = useState<ReactNode>(null);
  const back = () => up({ view: "", vehicle: "" });
  return (
    <>
      <PhoneBar title="Matches to check" onBack={back} />
      <header className="hidden items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back to Data quality" onClick={back} />
        <h1 className="pdb-head text-[32px] font-extrabold leading-tight tracking-tight">Matches to check</h1>
        <InfoTip label="About matches to check" text="Two pages say different things about a part. Keep the match or remove it." />
        <span className="flex-1" />
      </header>
      {actions || place.vehicle ? <div className="flex flex-wrap items-center gap-3 md:justify-end">{place.vehicle ? <Btn icon="close" onClick={() => go({ vehicle: "" }, "replace")} data-testid="matches-every-car">Show every car</Btn> : null}{actions}</div> : null}
      <AutoMatchConflictsTab onHeaderActions={setActions} />
    </>
  );
}
