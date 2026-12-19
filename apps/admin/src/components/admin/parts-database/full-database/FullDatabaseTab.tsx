// Stitch: desktop screen 13 (All parts); phone screen 13. Plan P1.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../../../../utils/supabase/client";
import { useAuth } from "../../../auth/AuthContext";
import { partsEnterpriseApi } from "../../../../services/partSourcingService";
import {
  deleteUniversalPart,
  fetchMasterSearch,
  fetchPartsOverview,
  fetchSameModel,
  fetchVehicleOptions,
  type MasterPartRow,
  type SisterFamilyRow,
  type UniversalCatalogRow,
} from "../partsDatabaseApi";
import { Btn, Chip, ConfirmDanger, CouldNotLoad, Dialog, Empty, LoadingTiles, NoMatch, PIcon, SearchBox, Sheet } from "../kit/pdbKit";
import { readCatalogFilters, writeCatalogSearch, type CatalogMatch } from "../partsCatalogUrl";
import { PartSheet } from "../part-sheet/PartSheet";
import { FullDatabaseFilterPanel } from "./FullDatabaseFilterPanel";
import { FullDatabaseGroupedTable, MATCH_GROUPS } from "./FullDatabaseGroupedTable";
import { SisterFamiliesSection } from "./SisterFamiliesSection";
import { UniversalPartsSection } from "./UniversalPartsSection";

const PAGE_SIZE = 25;
const EMPTY_COUNTS = { all: 0, oem: 0, sister: 0, engine: 0, aftermarket: 0, universal: 0 };

export function FullDatabaseTab({
  onAddPart,
  onEditPart,
}: {
  onAddPart: () => void;
  onEditPart: (groupId: string | null) => void;
}) {
  const { role } = useAuth();
  const owner = role === "platform_owner";
  const client = useQueryClient();
  const initial = readCatalogFilters();
  const [draft, setDraft] = useState(initial.q);
  const [q, setQ] = useState(initial.q);
  const [match, setMatch] = useState<CatalogMatch>(initial.match);
  const [brands, setBrands] = useState(initial.brand ? initial.brand.split(",").filter(Boolean) : []);
  const [assembly, setAssembly] = useState(initial.assembly);
  const [variant, setVariant] = useState(initial.variant);
  const [status, setStatus] = useState(initial.status);
  const [make, setMake] = useState(initial.make);
  const [model, setModel] = useState(initial.model);
  const [year, setYear] = useState(initial.year);
  const [page, setPage] = useState(initial.p);
  const [openId, setOpenId] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [familyEditor, setFamilyEditor] = useState<"new" | "add" | "remove" | "">("");
  const [familyPick, setFamilyPick] = useState("");
  const [universalEditor, setUniversalEditor] = useState<"add" | "edit" | "">("");
  const [universalEditId, setUniversalEditId] = useState("");
  const [viewUniversal, setViewUniversal] = useState<UniversalCatalogRow | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "part"; row: MasterPartRow } | { kind: "size"; row: UniversalCatalogRow } | null>(null);
  const [removing, setRemoving] = useState(false);
  const overview = useQuery({ queryKey: ["parts-overview"], queryFn: fetchPartsOverview, retry: false });
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(draft.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    if (!variant || make) return;
    let cancelled = false;
    void fetchSameModel(variant).then((data) => {
      if (cancelled) return;
      const row = data.items.find((item) => item.id === variant) ?? data.items[0];
      if (!row) return;
      setMake(row.make);
      setModel(row.model);
      setYear(row.production_start_year ? String(row.production_start_year) : "");
      setVariant("");
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [variant, make]);

  useEffect(() => {
    writeCatalogSearch({
      tab: "All parts",
      q: q || null,
      match: match === "all" ? null : match,
      brand: brands.join(",") || null,
      assembly: assembly || null,
      variant: variant || null,
      status: status || null,
      make: make || null,
      model: model || null,
      year: year || null,
      p: page > 1 ? String(page) : null,
    }, "replace");
  }, [q, match, brands, assembly, variant, status, make, model, year, page]);

  const makesQuery = useQuery({ queryKey: ["vehicle-options", ""], queryFn: () => fetchVehicleOptions({}) });
  const modelsQuery = useQuery({
    queryKey: ["vehicle-options", make],
    queryFn: () => fetchVehicleOptions({ make }),
    enabled: Boolean(make),
  });
  const yearsQuery = useQuery({
    queryKey: ["vehicle-options", make, model],
    queryFn: () => fetchVehicleOptions({ make, model }),
    enabled: Boolean(make && model),
  });

  const search = useQuery({
    queryKey: ["catalog-master", q, match, brands.join(","), assembly, variant, status, make, model, year, page],
    queryFn: () => fetchMasterSearch({
        q,
        match,
        brand: brands.join(","),
        assembly,
        variantId: variant,
        status,
        make,
        model,
        year,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
  });

  const counts = search.data?.chips ?? EMPTY_COUNTS;
  const groups = search.data?.groups;
  const parts = useMemo(() => ({
    oem: (groups?.oem ?? search.data?.rows?.filter((row) => row.tier === 1) ?? []) as MasterPartRow[],
    engine: (groups?.engine ?? search.data?.rows?.filter((row) => row.tier === 3) ?? []) as MasterPartRow[],
    aftermarket: (groups?.aftermarket ?? search.data?.rows?.filter((row) => row.tier === 4) ?? []) as MasterPartRow[],
  }), [groups, search.data?.rows]);
  const sisters = (groups?.sister ?? []) as SisterFamilyRow[];
  const universals = (groups?.universal ?? []) as UniversalCatalogRow[];
  const emptyTiers = search.data?.emptyTiers ?? [];
  const activeFilterCount = [q, make, model, year, assembly, status, match !== "all" ? match : "", brands.length ? "brand" : ""].filter(Boolean).length;

  const chips = [
    make ? { id: "make", label: make } : null,
    model ? { id: "model", label: model } : null,
    year ? { id: "year", label: year } : null,
    assembly ? { id: "assembly", label: assembly } : null,
    ...brands.map((name) => ({ id: `brand:${name}`, label: name })),
    status === "verified" ? { id: "status", label: "Verified" } : null,
    status === "needs_checking" ? { id: "status", label: "Needs checking" } : null,
  ].filter((chip): chip is { id: string; label: string } => Boolean(chip));

  function reset() {
    setDraft("");
    setQ("");
    setMatch("all");
    setBrands([]);
    setAssembly("");
    setVariant("");
    setStatus("");
    setMake("");
    setModel("");
    setYear("");
    setPage(1);
  }

  function removeChip(id: string) {
    setPage(1);
    if (id === "make") { setMake(""); setModel(""); setYear(""); setVariant(""); return; }
    if (id === "model") { setModel(""); setYear(""); return; }
    if (id === "year") { setYear(""); return; }
    if (id === "assembly") { setAssembly(""); return; }
    if (id === "status") { setStatus(""); return; }
    if (id.startsWith("brand:")) setBrands((current) => current.filter((name) => name !== id.slice(6)));
  }

  async function doRemove() {
    if (!owner || !confirm) return;
    setRemoving(true);
    try {
      if (confirm.kind === "part") {
        const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
        await partsEnterpriseApi.decidePart(token, confirm.row.partId, "rejected");
        toast.success("Removed from the catalogue");
      } else {
        await deleteUniversalPart(confirm.row.id);
        toast.success("Size-based part deleted");
      }
      setConfirm(null);
      await client.invalidateQueries({ queryKey: ["catalog-master"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove it. Nothing was changed.");
    } finally {
      setRemoving(false);
    }
  }

  const brandCounts = search.data?.facets?.brandCounts;
  const brandChoices = brandCounts?.length
    ? brandCounts
    : (search.data?.facets?.brands ?? []).map((name) => ({ name, count: 0 }));
  const areas = (search.data?.facets?.areaCounts ?? []).map((row) => ({
    name: row.name,
    count: row.count,
    icon: (row as { icon?: string }).icon,
  }));
  const reportedStatus = search.data?.facets?.statusCounts;
  const statusCounts = reportedStatus
    ? {
        all: reportedStatus.verified + reportedStatus.needs_checking,
        verified: reportedStatus.verified,
        needs_checking: reportedStatus.needs_checking,
      }
    : {
        all: counts.oem + counts.engine + counts.aftermarket,
        verified: 0,
        needs_checking: 0,
      };
  const indexRows = useMemo(
    () => [...parts.oem, ...parts.engine, ...parts.aftermarket],
    [parts],
  );
  const needCount = statusCounts.needs_checking;
  const filterPanel = (
    <FullDatabaseFilterPanel
      make={make}
      model={model}
      year={year}
      makes={makesQuery.data?.makes ?? []}
      models={make ? (modelsQuery.data?.models ?? []) : []}
      years={model ? (yearsQuery.data?.years ?? []) : []}
      onMake={(value) => { setMake(value); setModel(""); setYear(""); setVariant(""); setPage(1); }}
      onModel={(value) => { setModel(value); setYear(""); setPage(1); }}
      onYear={(value) => { setYear(value); setPage(1); }}
      assembly={assembly}
      areas={areas}
      onAssembly={(value) => { setAssembly(value); setPage(1); }}
      brands={brands}
      brandChoices={brandChoices}
      onToggleBrand={(name) => { setBrands((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]); setPage(1); }}
      status={status}
      statusCounts={statusCounts}
      onStatus={(value) => { setStatus(value); setPage(1); }}
      onReset={reset}
    />
  );

  return (
    <div className="flex flex-col gap-5" data-testid="all-parts">
      {overview.data?.matchTypesOff ? (
        <div role="status" className="flex items-start gap-3 rounded-[16px] border border-[#fcd34d] bg-[var(--pdb-warn-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--pdb-warn)]">
          <PIcon name="warning" fill className="text-[20px]" />
          Only parts made for the car are showing. Other match types are switched off.
        </div>
      ) : null}
      <SearchBox value={draft} onChange={(value) => { setDraft(value); setPage(1); }} label="Search parts" placeholder="Search a part name, number or brand" testId="all-parts-search" />
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" data-testid="all-parts-quick">
        <QuickChip on={match === "all" && status !== "needs_checking"} onClick={() => { setMatch("all"); setStatus(""); setPage(1); }}>All</QuickChip>
        <QuickChip on={status === "needs_checking"} tone="warn" onClick={() => { setStatus(status === "needs_checking" ? "" : "needs_checking"); setPage(1); }}>Need checking · {needCount}</QuickChip>
        {MATCH_GROUPS.map((g) => (
          <QuickChip key={g.id} on={match === g.id} dot={g.dot} onClick={() => { setMatch(match === g.id ? "all" : g.id); setPage(1); }}>
            {g.title} · {counts[g.id] ?? 0}
          </QuickChip>
        ))}
      </div>
      <div className="flex items-center gap-2 lg:hidden">
        <Btn icon="tune" onClick={() => setFiltersOpen(true)}>Filter{activeFilterCount ? ` · ${activeFilterCount}` : ""}</Btn>
      </div>
      {chips.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <button key={chip.id} type="button" onClick={() => removeChip(chip.id)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--pdb-tint)] px-4 text-[13px] font-semibold text-[var(--pdb-accent)]" aria-label={`Remove filter ${chip.label}`}>
              {chip.label}<PIcon name="close" className="text-[16px]" />
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex items-start gap-6">
        <aside className="pdb-glass sticky top-24 hidden max-h-[calc(100vh-7rem)] w-[280px] shrink-0 overflow-y-auto rounded-[24px] p-5 lg:block">{filterPanel}</aside>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {search.isLoading ? <LoadingTiles count={4} /> : null}
          {search.isError ? <CouldNotLoad onRetry={() => { void search.refetch(); }} /> : null}
          {search.data && !search.isLoading && (search.data.total ?? 0) === 0 ? (
            q || activeFilterCount ? (
              <NoMatch text={q ? `Nothing matches '${q}'.` : "Nothing matches these filters."} onClear={reset}
                clearLabel={q && activeFilterCount ? "Clear search and filters" : q ? "Clear search" : "Clear filters"}
                extra={owner ? <Btn kind="primary" icon="add" onClick={onAddPart}>Add a part</Btn> : null} />
            ) : (
              <Empty title="No parts on file yet." action={owner ? <Btn kind="primary" icon="add" onClick={onAddPart}>Add a part</Btn> : null} />
            )
          ) : null}
          {search.data && !search.isLoading && (search.data.total ?? 0) > 0 ? (
            <FullDatabaseGroupedTable
              match={match}
              parts={parts}
              sisters={sisters}
              universals={universals}
              counts={counts}
              emptyTiers={emptyTiers}
              total={search.data.total ?? 0}
              page={page}
              pageSize={PAGE_SIZE}
              owner={owner}
              onPage={setPage}
              onView={setOpenId}
              onEdit={(row) => onEditPart(row.groupId)}
              onDelete={(row) => setConfirm({ kind: "part", row })}
              onNewFamily={() => { setFamilyPick(""); setFamilyEditor("new"); }}
              onAddCar={(family) => { setFamilyPick(String(family.id)); setFamilyEditor("add"); }}
              onAddUniversal={() => { setUniversalEditId(""); setUniversalEditor("add"); }}
              onEditUniversal={(row) => { setUniversalEditId(row.id); setUniversalEditor("edit"); }}
              onDeleteUniversal={(row) => setConfirm({ kind: "size", row })}
              onViewUniversal={setViewUniversal}
              onAddEngine={onAddPart}
            />
          ) : null}
        </div>
      </div>

      {filtersOpen ? (
        <Sheet label="Filter" onClose={() => setFiltersOpen(false)} width={420} footer={<Btn kind="primary" className="w-full" onClick={() => setFiltersOpen(false)}>Show results</Btn>}>
          <div className="flex flex-col gap-4">
            <h2 className="pdb-head text-[22px] font-bold">Filter</h2>
            {filterPanel}
          </div>
        </Sheet>
      ) : null}
      {familyEditor ? (
        <Dialog title="Car family" onClose={() => setFamilyEditor("")} width={640}>
          <SisterFamiliesSection owner={owner} familyId={familyPick} onDismiss={() => { setFamilyEditor(""); void client.invalidateQueries({ queryKey: ["catalog-master"] }); }} />
        </Dialog>
      ) : null}
      {universalEditor ? (
        <Dialog title={universalEditor === "edit" ? "Edit a size-based part" : "Add a size-based part"} onClose={() => setUniversalEditor("")} width={600}>
          <UniversalPartsSection owner={owner} editorOnly startId={universalEditId} onDismiss={() => { setUniversalEditor(""); setUniversalEditId(""); void client.invalidateQueries({ queryKey: ["catalog-master"] }); }} />
        </Dialog>
      ) : null}
      {openId ? (
        <PartSheet
          partId={openId}
          owner={owner}
          onClose={() => setOpenId("")}
          onAddCar={() => onEditPart(indexRows.find((item) => item.partId === openId)?.groupId ?? null)}
          onEdit={(detail) => onEditPart(detail.groupId ?? indexRows.find((item) => item.partId === openId)?.groupId ?? null)}
          onSeeGroup={(detail) => {
            setOpenId("");
            const code = detail.groupCode || detail.indexGroupCode || detail.number || "";
            setDraft(code);
            setQ(code);
            setPage(1);
          }}
        />
      ) : null}
      {viewUniversal ? (
        <Dialog title={viewUniversal.name || "Size-based part"} onClose={() => setViewUniversal(null)} width={480} footer={<Btn onClick={() => setViewUniversal(null)}>Close</Btn>}>
          <div className="flex flex-col gap-3">
            <p className="pdb-num text-[17px] font-semibold">{viewUniversal.number || "No number"}</p>
            <p className="text-[14px] text-[var(--pdb-muted)]">{viewUniversal.brand || "No brand"}</p>
            <div><Chip tone="violet">Fits cars with {viewUniversal.fits || "—"}</Chip></div>
            {viewUniversal.source ? (
              <a className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-semibold text-[var(--pdb-accent)]" href={viewUniversal.source} target="_blank" rel="noreferrer">Open the source<PIcon name="open_in_new" className="text-[16px]" /></a>
            ) : <p className="text-[14px] text-[var(--pdb-muted)]">No source link yet.</p>}
          </div>
        </Dialog>
      ) : null}
      {confirm ? (
        <ConfirmDanger
          title={confirm.kind === "part" ? `Remove ${confirm.row.name || "this part"} from the catalogue?` : `Delete ${confirm.row.name || "this size-based part"}?`}
          body={confirm.kind === "part" ? "It stops showing in Find parts. Its history is kept." : "It stops matching cars by size."}
          confirmLabel={confirm.kind === "part" ? "Remove" : "Delete"}
          busy={removing}
          onConfirm={() => { void doRemove(); }}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </div>
  );
}

function QuickChip({ on, tone, dot, onClick, children }: { on: boolean; tone?: "warn"; dot?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[13px] font-semibold transition ${
        on
          ? tone === "warn" ? "border-[#fcd34d] bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]" : "border-transparent bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff]"
          : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-muted)] hover:text-[var(--pdb-text)]"
      }`}
    >
      {dot ? <span className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} /> : null}
      {children}
    </button>
  );
}
