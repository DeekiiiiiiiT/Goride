// Find parts (plan §5.1): home → maker → model → car → part. Every pick is in the address, so Back and reload keep your place.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchFindParts, fetchPartsBrowse, type FoundPartRow } from "../partsDatabaseApi";
import { goDominionPage, writeAddPartsForCar, writeCatalogSearch } from "../partsCatalogUrl";
import { PartSheet } from "../part-sheet/PartSheet";
import { WhyItFitsSheet } from "../part-sheet/WhyItFitsSheet";
import { Crumbs } from "../kit/pdbKit";
import { FindPartsHome } from "./FindPartsHome";
import { MakerPage, ModelPage, type Version } from "./MakerAndModel";
import { useAuth } from "../../../auth/AuthContext";
import { ResearchJobDrawer } from "../../research-engine/ResearchJobDrawer";
import { CarPage } from "./CarPage";
import { asFoundRow, catalogueKey, placeParts, useCarCatalogue, type PlacePart, type UnplacedPart } from "./catalogueApi";
import { SectionPicker } from "./SectionPicker";
import { countWord, placeWords, sectionFromArea } from "./sectionShared";
import { PartPage } from "./PartPage";
import { driveName, engineText, readFp, rememberCar, writeFp, yearsText, type FpAddress } from "./findShared";

export function FindParts({ owner, onEditPart }: { owner: boolean; onEditPart: (groupId: string | null, variantId: string) => void }) {
  const client = useQueryClient();
  const [at, setAt] = useState<FpAddress>(readFp);
  const [detail, setDetail] = useState<{ row: FoundPartRow; all: FoundPartRow[] } | null>(null);
  const { session } = useAuth();
  const [check, setCheck] = useState<{ jobId: string; title: string } | null>(null);
  const [placing, setPlacing] = useState<{ parts: PlacePart[]; about: string; words: string; suggest: string[]; current?: string } | null>(null);
  const [why, setWhy] = useState<FoundPartRow | null>(null);
  useEffect(() => {
    const sync = () => setAt(readFp());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const any = at.car === "any";
  const carQuery = useQuery({
    queryKey: ["fp-car", at.car, at.make, at.model],
    queryFn: () => fetchFindParts(any ? { make: at.make, model: at.model } : { variantId: at.car }),
    enabled: Boolean(at.car) && (at.fp === "car" || at.fp === "part"),
    staleTime: 60_000,
  });
  const browse = useQuery({ queryKey: ["parts-browse"], queryFn: fetchPartsBrowse, enabled: Boolean(at.part || at.area), staleTime: 10 * 60_000 });
  const catalogue = useCarCatalogue(at.car, !any && (at.fp === "car" || at.fp === "part"));
  const sections = catalogue.data?.ready ? catalogue.data.sections : [];
  const section = sections.find((s) => s.id === sectionFromArea(at.area)) ?? null;
  const v = (any ? null : carQuery.data?.picked ?? null) as Version | null;
  const make = at.make || v?.make || "";
  const model = at.model || v?.model || "";
  const versionLabel = any ? "Every version" : v ? [driveName(v.drivetrain), engineText(v), yearsText(v.production_start_year, v.production_end_year)].filter(Boolean).join(" · ") : "";
  const carLabel = any ? `${make} ${model} · every version` : v ? [`${v.make} ${v.model}`, driveName(v.drivetrain), engineText(v), yearsText(v.production_start_year, v.production_end_year) ? `built ${yearsText(v.production_start_year, v.production_end_year)}` : ""].filter(Boolean).join(" · ") : "";

  // Fill make/model for old links that only carry the version id; remember the car.
  useEffect(() => {
    if (!v || any) return;
    if (!at.make || !at.model) writeFp({ make: v.make, model: v.model }, "replace");
    rememberCar({ id: v.id, make: v.make, model: v.model, label: `${v.make} ${v.model} ${[driveName(v.drivetrain), engineText(v)].filter(Boolean).join(" ")}`.trim() });
  }, [v, any, at.make, at.model]);

  const areaName = (() => {
    if (section) return section.name;
    for (const sys of browse.data?.systems ?? []) {
      if (sys.id === at.area) return sys.plainName;
      if (at.part && sys.components.some((c) => c.id === at.part)) return sys.plainName;
    }
    return at.area === "problems" ? "By problem" : "";
  })();
  const partName = (() => {
    for (const sys of browse.data?.systems ?? []) {
      const c = sys.components.find((x) => x.id === at.part);
      if (c) return c.plainName;
    }
    return "";
  })();

  const crumbs: Array<{ label: string; onClick?: () => void }> = [];
  if (at.fp !== "home") {
    crumbs.push({ label: "Find parts", onClick: () => writeFp({ fp: "home", make: "", model: "", car: "", part: "", area: "", pos: "", side: "", year: "" }) });
    if (make) crumbs.push({ label: make, onClick: at.fp === "make" ? undefined : () => writeFp({ fp: "make", make, model: "", car: "", part: "", area: "", pos: "", side: "" }) });
    if (model && at.fp !== "make") crumbs.push({ label: model, onClick: at.fp === "model" ? undefined : () => writeFp({ fp: "model", car: "", part: "", area: "", pos: "", side: "" }) });
    if ((at.fp === "car" || at.fp === "part") && versionLabel) crumbs.push({ label: versionLabel, onClick: at.fp === "car" && !at.area ? undefined : () => writeFp({ fp: "car", part: "", area: "", pos: "", side: "" }) });
    if (at.fp === "part" && areaName) crumbs.push({ label: areaName, onClick: () => writeFp({ fp: "car", part: "", pos: "", side: "", area: section ? at.area : browse.data?.systems.find((s) => s.components.some((c) => c.id === at.part))?.id ?? "" }) });
    if (at.fp === "part" && partName) crumbs.push({ label: partName });
    if (crumbs.length) delete crumbs[crumbs.length - 1].onClick;
  }

  const placeAbout = (name: string, position: string | null | undefined, side: string | null | undefined, number: string) =>
    [name, placeWords(position, side).toLowerCase(), number].filter(Boolean).join(" · ");
  function placeUnplaced(parts: UnplacedPart[]) {
    const one = parts[0];
    const same = parts.every((p) => p.name === one.name && p.position === one.position);
    setPlacing({
      parts: parts.map(({ number, brand, position, side }) => ({ number, brand, position, side })),
      about: parts.length === 1 ? placeAbout(one.name, one.position, one.side, one.number) : same ? placeAbout(one.name, one.position, null, countWord(parts.length, "part")) : countWord(parts.length, "part"),
      words: same ? `${one.name} ${one.position ?? ""}` : "",
      suggest: same ? one.suggest : [],
    });
  }
  /** "Change section" on the part sheet: every place this number is listed for on this car moves together. */
  function placeFromSheet(row: FoundPartRow, all: FoundPartRow[]) {
    const listed = all.filter((r) => r.number === row.number && r.brand === row.brand);
    setPlacing({
      parts: (listed.length ? listed : [row]).map((r) => ({ number: r.number, brand: r.brand || null, position: r.position ?? null, side: r.side ?? null })),
      about: placeAbout(row.name, row.position, row.side, row.number),
      words: `${row.name} ${row.position ?? ""}`,
      suggest: [],
      current: section?.id,
    });
  }

  function addPart() {
    if (!at.car || any) {
      writeFp({ fp: "model", car: "", part: "" });
      return;
    }
    writeAddPartsForCar(at.car);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }

  return (
    <div className="flex flex-col gap-6" data-testid="find-parts">
      {/* The car page has its own bar on a phone, and an open section its own path. */}
      {crumbs.length ? <div className={section && at.fp === "car" ? "hidden" : at.fp === "car" ? "hidden md:block" : ""}><Crumbs parts={crumbs} /></div> : null}
      {at.fp === "home" ? (
        <FindPartsHome
          owner={owner}
          onMake={(m) => writeFp({ fp: "make", make: m })}
          onModel={(m, md) => writeFp({ fp: "model", make: m, model: md, car: "", year: "" })}
          onCar={(id, m, md) => writeFp({ fp: "car", make: m, model: md, car: id, part: "", area: "" })}
          onPartNumber={(n) => { writeCatalogSearch({ tab: "All parts", fp: null, q: n, make: null, model: null, car: null, part: null }, "push"); window.dispatchEvent(new PopStateEvent("popstate")); }}
          onAddCar={() => goDominionPage("motor-vehicles")}
        />
      ) : null}
      {at.fp === "make" ? <MakerPage make={make} onBack={() => writeFp({ fp: "home", make: "" })} onModel={(md) => writeFp({ fp: "model", model: md })} /> : null}
      {at.fp === "model" ? (
        <ModelPage
          make={make}
          model={model}
          year={at.year}
          onBack={() => writeFp({ fp: "make", model: "", year: "" })}
          onAny={() => writeFp({ fp: "car", car: "any", year: "" })}
          onVersion={(ver, _label, onlyOne) => {
            client.setQueryData(["fp-car", ver.id, make, model], undefined);
            writeFp({ fp: "car", car: ver.id, year: "" }, onlyOne ? "replace" : "push");
          }}
        />
      ) : null}
      {at.fp === "car" && at.car ? (
        <CarPage
          carId={at.car}
          make={make}
          model={model}
          owner={owner}
          area={at.area}
          onArea={(a, mode = "replace") => writeFp({ area: a }, mode)}
          onNumber={(n, s) => setDetail({
            row: asFoundRow(n),
            all: n.places.map((p) => ({ ...asFoundRow(n), ...p })),
          })}
          onUnplaced={(p) => setDetail({ row: { ...asFoundRow({ ...p, kind: null, tier: 0, places: [], dates: null, grade: null, others: [], groupId: null, evidenceUrl: null, fitSource: null, via: null }) }, all: [] })}
          onPlace={placeUnplaced}
          onCheckPart={(jobId, title) => setCheck({ jobId, title })}
          onPart={(id) => writeFp({ fp: "part", part: id, pos: "", side: "" })}
          onChangeVersion={() => writeFp({ fp: "model", car: "", area: "" })}
          onAddPart={addPart}
          onOpenAllParts={() => {
            writeCatalogSearch({ tab: "All parts", fp: null, car: null, part: null, area: null, variant: any ? null : at.car, make: any ? make : null, model: any ? model : null }, "push");
            window.dispatchEvent(new PopStateEvent("popstate"));
          }}
        />
      ) : null}
      {at.fp === "part" && at.car && at.part ? (
        <PartPage
          carId={at.car}
          make={make}
          model={model}
          componentId={at.part}
          pos={at.pos}
          side={at.side}
          owner={owner}
          carLabel={carLabel}
          onPlace={(p, s) => writeFp({ pos: p, side: s }, "replace")}
          onOpen={(row, all) => setDetail({ row, all })}
          onWhy={setWhy}
          onAddPart={addPart}
          onSearchAnother={() => writeFp({ fp: "car", part: "", pos: "", side: "" })}
        />
      ) : null}
      {detail ? (
        <PartSheet
          partId={detail.row.partId}
          owner={owner}
          why={detail.row.reason}
          aliases={(detail.row.alsoKnownAs ?? []).filter(Boolean)}
          componentId={at.part || detail.row.componentId}
          carLabel={carLabel}
          onChangeSection={owner && sections.length ? () => placeFromSheet(detail.row, detail.all) : undefined}
          onClose={() => setDetail(null)}
          onEdit={(p) => onEditPart(p.groupId ?? detail.row.groupId ?? null, any ? "" : at.car)}
          onAddCar={() => onEditPart(detail.row.groupId ?? null, any ? "" : at.car)}
          onSeeGroup={(p) => {
            setDetail(null);
            writeCatalogSearch({ tab: "All parts", fp: null, car: null, part: null, area: null, q: p.groupCode || p.indexGroupCode || p.number || "" }, "push");
            window.dispatchEvent(new PopStateEvent("popstate"));
          }}
          onChanged={() => { void client.invalidateQueries({ queryKey: ["fp-part"] }); void client.invalidateQueries({ queryKey: catalogueKey(at.car) }); }}
        />
      ) : null}
      {check ? (
        <ResearchJobDrawer
          token={session?.access_token ?? ""}
          jobId={check.jobId}
          fallbackTitle={check.title}
          onClose={() => setCheck(null)}
          onChanged={() => { void client.invalidateQueries({ queryKey: catalogueKey(at.car) }); void client.invalidateQueries({ queryKey: ["fp-car", at.car] }); }}
        />
      ) : null}
      {placing ? (
        <SectionPicker
          about={placing.about}
          words={placing.words}
          suggest={placing.suggest}
          current={placing.current}
          sections={sections}
          onPick={async (s) => {
            await placeParts(at.car, s.id, placing.parts);
            await client.invalidateQueries({ queryKey: catalogueKey(at.car) });
            setPlacing(null);
            setDetail(null);
            toast.success(`Put in ${s.name}`);
          }}
          onClose={() => setPlacing(null)}
        />
      ) : null}
      {why ? <WhyItFitsSheet part={why} owner={owner} onClose={() => setWhy(null)} onDone={() => { void client.invalidateQueries({ queryKey: ["fp-part"] }); }} /> : null}
    </div>
  );
}
