// Parts database (plan docs/plans/dominion-parts-revamp.md §5): one frame, five tabs.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../auth/AuthContext";
import { AddPartDialog } from "./AddPartDialog";
import { FullDatabaseTab } from "./full-database/FullDatabaseTab";
import { RawTables } from "./full-database/RawTables";
import { AddPartsTab } from "./add-parts/AddPartsTab";
import { ProblemsEditor } from "./find-parts/ProblemsEditor";
import { TrustedSitesScreen } from "../research-engine/TrustedSitesScreen";
import { exportMasterCsv, fetchMasterSearch } from "./partsDatabaseApi";
import { FindParts } from "./find/FindParts";
import { readFp } from "./find/findShared";
import { PartsFrame } from "./PartsFrame";
import { PIcon } from "./kit/pdbKit";
import {
  goDominionPage,
  readCatalogFilters,
  readCatalogTab,
  repairCatalogAddress,
  writeCatalogSearch,
  type CatalogTab,
} from "./partsCatalogUrl";
import "./partsDatabase.css";

export function PartsDatabasePage() {
  const { role } = useAuth();
  const owner = role === "platform_owner";
  const [tab, setTab] = useState<CatalogTab>(() => { repairCatalogAddress(); return readCatalogTab(); });
  const [onCar, setOnCar] = useState(() => readFp().fp === "car");
  const [edit, setEdit] = useState<{ groupId: string | null; variantId: string } | null>(null);
  const needChecking = useQuery({
    queryKey: ["parts-need-checking"],
    queryFn: () => fetchMasterSearch({ status: "needs_checking", limit: 1 }),
    staleTime: 60_000,
    retry: false,
  });
  const needCount = needChecking.data?.facets?.statusCounts?.needs_checking ?? needChecking.data?.total ?? null;

  useEffect(() => {
    function sync() {
      const raw = new URLSearchParams(window.location.search).get("tab");
      if (raw === "vehicle" || raw === "sisters" || raw === "universal") writeCatalogSearch({ tab: "All parts" }, "replace");
      if (raw === "advanced") writeCatalogSearch({ tab: "Problems" }, "replace");
      setTab(readCatalogTab());
      setOnCar(readFp().fp === "car");
    }
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  function selectTab(next: CatalogTab) {
    setTab(next);
    writeCatalogSearch({
      tab: next,
      fp: null, area: null, car: null, part: null, pos: null, side: null, variant: null,
      make: null, model: null, year: null, q: null, status: null, match: null, brand: null, assembly: null, p: null,
    }, "push");
  }

  async function exportCsv() {
    try {
      const { csv } = await exportMasterCsv(readCatalogFilters());
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "parts-database.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't download. Try again.");
    }
  }

  function openVehicleInAllParts(id: string) {
    setTab("All parts");
    writeCatalogSearch({ tab: "All parts", variant: id, make: null, model: null, year: null }, "push");
  }

  return (
    <div className="parts-database-stitch flex w-full flex-col">
      <PartsFrame
        activeTab={tab === "Raw tables" ? "All parts" : tab}
        needChecking={needCount}
        phoneBar={tab === "Find parts" && onCar}
        onTab={selectTab}
        onVehicles={() => goDominionPage("vehicles-home")}
        onNeedChecking={() => {
          setTab("All parts");
          writeCatalogSearch({ tab: "All parts", status: "needs_checking", fp: null, car: null, part: null, area: null, p: null }, "push");
        }}
      >
        {tab === "Find parts" ? <FindParts owner={owner} onEditPart={(groupId, variantId) => setEdit({ groupId, variantId })} /> : null}
        {tab === "All parts" ? (
          <div className="flex flex-col gap-4">
            <AllPartsMenu onExport={() => { void exportCsv(); }} onRaw={() => selectTab("Raw tables")} />
            <FullDatabaseTab
              onAddPart={() => selectTab("Add parts")}
              onEditPart={(groupId) => setEdit({ groupId, variantId: "" })}
            />
          </div>
        ) : null}
        {tab === "Raw tables" ? (
          <RawTables onBack={() => selectTab("All parts")} onOpenVehicle={openVehicleInAllParts} />
        ) : null}
        {tab === "Add parts" ? <AddPartsTab owner={owner} /> : null}
        {tab === "Problems" ? <ProblemsEditor owner={owner} /> : null}
        {tab === "Trusted sources" ? <TrustedSitesScreen owner={owner} /> : null}
      </PartsFrame>
      {edit ? (
        <AddPartDialog variantId={edit.variantId} categoryMode={!edit.variantId} groupId={edit.groupId} onClose={() => setEdit(null)} />
      ) : null}
    </div>
  );
}

/** All parts ⋯: Download CSV (staff and owner) and Raw tables. */
function AllPartsMenu({ onExport, onRaw }: { onExport: () => void; onRaw: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex justify-end">
      <button
        type="button"
        aria-label="More actions"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] md:h-11 md:w-11"
      >
        <PIcon name="more_horiz" className="text-[22px]" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-14 z-30 flex w-56 flex-col rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
          <button role="menuitem" type="button" className="min-h-[44px] rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)]" onClick={() => { setOpen(false); onExport(); }}>Download CSV</button>
          <button role="menuitem" type="button" className="min-h-[44px] rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)]" onClick={() => { setOpen(false); onRaw(); }}>Raw tables</button>
        </div>
      ) : null}
    </div>
  );
}
