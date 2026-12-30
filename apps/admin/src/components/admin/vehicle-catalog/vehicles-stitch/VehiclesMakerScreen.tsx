/**
 * Maker page (Stitch: maker_toyota desktop + phone). Desktop: pager of 12; phone: "Show more" (10 at a time),
 * Edit maker behind ⋯, sticky "Add a {make}".
 */
import { useMemo, useState } from "react";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { EditMakerDialog } from "../EditMakerDialog";
import type { CatalogMakerSummary } from "../vehiclesCatalogApi";
import type { ModelAgg } from "./vehiclesStitchShared";
import { Btn, Card, Empty, NoMatch, PIcon, Pill, SearchBox, Sheet, makerGradient } from "../../parts-database/kit/pdbKit";
import { ManualModelBadge } from "../ManualBadge";
import { MANUAL_WORDS, useManualIndex } from "../manualLedger";
import { MakerTile, MenuRow, PhoneBottom, VehiclesFrame } from "./vehKit";

const PAGE_SIZE = 12;
const PHONE_STEP = 10;

type Props = {
  make: string;
  summary: CatalogMakerSummary | undefined;
  models: ModelAgg[];
  items: VehicleCatalogRecord[];
  logoPath?: string | null;
  onBack: () => void;
  onOpenModel: (model: string) => void;
  onAddCar: () => void;
};

const nf = new Intl.NumberFormat("en-US");

export function VehiclesMakerScreen({ make, summary, models, logoPath, onBack, onOpenModel, onAddCar }: Props) {
  const [makerEditOpen, setMakerEditOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sort, setSort] = useState<"name" | "years">("name");
  const [modelQ, setModelQ] = useState("");
  const [page, setPage] = useState(0);
  const [phoneShown, setPhoneShown] = useState(PHONE_STEP);

  const manuals = useManualIndex();
  const [backedOnly, setBackedOnly] = useState(false);
  const backed = models.filter((m) => (manuals.model(make, m.name)?.[0] ?? 0) > 0);

  const sorted = useMemo(() => {
    let list = backedOnly ? models.filter((m) => (manuals.model(make, m.name)?.[0] ?? 0) > 0) : [...models];
    if (modelQ.trim()) {
      const q = modelQ.trim().toLowerCase();
      list = list.filter((m) => m.name.toLowerCase().includes(q));
    }
    list.sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : b.yearMax - a.yearMax));
    return list;
  }, [models, modelQ, sort, backedOnly, manuals, make]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = sorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const phoneItems = sorted.slice(0, phoneShown);
  const versionCount = summary?.version_count ?? models.reduce((n, x) => n + x.versions.length, 0);
  const modelCount = summary?.model_count ?? models.length;
  const addLabel = `Add a ${make}`;

  const resetPaging = () => {
    setPage(0);
    setPhoneShown(PHONE_STEP);
  };

  const card = (m: ModelAgg) => (
    <button
      key={m.name}
      type="button"
      data-testid="maker-model-card"
      onClick={() => onOpenModel(m.name)}
      className="pdb-glass group relative flex min-h-[148px] flex-col gap-1 overflow-hidden rounded-[24px] p-4 text-left transition hover:-translate-y-0.5 md:min-h-[184px] md:p-6"
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: makerGradient(make, 90) }} />
      <span className="pdb-head text-[17px] font-bold leading-tight md:text-[19px]">{m.name}</span>
      <span className="text-[13px] text-[var(--pdb-muted)] md:text-[15px]">
        {m.yearMin}–{m.yearMax >= 9999 ? "now" : m.yearMax}
      </span>
      <span className="pt-1"><ManualModelBadge make={make} model={m.name} /></span>
      <span className="mt-auto flex items-center justify-between gap-2 pt-3">
        <span className="pdb-num inline-flex min-h-[28px] items-center rounded-full bg-[var(--pdb-raised)] px-3 text-[13px]">
          {m.versions.length}
          <span className="hidden md:inline">&nbsp;version{m.versions.length === 1 ? "" : "s"}</span>
        </span>
        <span className="hidden h-11 w-11 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-accent)] transition group-hover:bg-[var(--pdb-raised)] md:flex">
          <PIcon name="arrow_forward" className="text-[20px]" />
        </span>
      </span>
    </button>
  );

  const from = sorted.length ? safePage * PAGE_SIZE + 1 : 0;
  const to = safePage * PAGE_SIZE + pageItems.length;

  return (
    <VehiclesFrame
      crumbs={[{ label: "Vehicles", onClick: onBack }, { label: make }]}
      title={make}
      titleOnPhoneOnly
      phoneMenu={() => setMenuOpen(true)}
      glowMake={make}
      testId="maker-screen"
    >
      <Card testId="maker-hero" className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-72 rounded-full opacity-25 blur-3xl" style={{ background: makerGradient(make) }} />
        <div className="relative flex flex-wrap items-center gap-4 md:gap-6">
          <span className="md:hidden">
            <MakerTile make={make} logoPath={logoPath} size={64} />
          </span>
          <span className="hidden md:inline-flex">
            <MakerTile make={make} logoPath={logoPath} size={72} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="pdb-head truncate text-[28px] font-extrabold leading-tight tracking-tight md:text-[40px]">{make}</h2>
            <p className="text-[15px] text-[var(--pdb-muted)]" data-testid="maker-counts">
              {nf.format(versionCount)} version{versionCount === 1 ? "" : "s"} · {nf.format(modelCount)} model{modelCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="hidden shrink-0 gap-3 md:flex">
            <Btn icon="edit" onClick={() => setMakerEditOpen(true)} data-testid="maker-edit">
              Edit maker
            </Btn>
            <Btn kind="primary" icon="add" onClick={onAddCar} data-testid="maker-add">
              {addLabel}
            </Btn>
          </div>
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 md:max-w-[520px]">
          <SearchBox
            value={modelQ}
            onChange={(v) => {
              setModelQ(v);
              resetPaging();
            }}
            placeholder={`Search ${make} models`}
            label={`Search ${make} models`}
            testId="maker-search"
          />
        </div>
        <div className="ml-auto hidden gap-2 md:flex">
          <Pill on={sort === "name"} onClick={() => { setSort("name"); resetPaging(); }} testId="maker-sort-name">A–Z</Pill>
          <Pill on={sort === "years"} onClick={() => { setSort("years"); resetPaging(); }} testId="maker-sort-years">Newest first</Pill>
        </div>
        <button
          type="button"
          data-testid="maker-sort-phone"
          aria-label={sort === "name" ? "Sorted A–Z. Switch to newest first" : "Sorted newest first. Switch to A–Z"}
          onClick={() => {
            setSort((s) => (s === "name" ? "years" : "name"));
            resetPaging();
          }}
          className="pdb-num flex h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 text-[13px] font-semibold text-[var(--pdb-accent)] md:hidden"
        >
          <PIcon name="swap_vert" className="text-[18px]" />
          {sort === "name" ? "A–Z" : "New"}
        </button>
      </div>

      {backed.length > 0 && backed.length < models.length ? (
        <div>
          <Pill on={backedOnly} onClick={() => { setBackedOnly(!backedOnly); resetPaging(); }} testId="maker-manual">
            {MANUAL_WORDS.verified} <span className="pdb-num">{backed.length}</span>
          </Pill>
        </div>
      ) : null}

      {models.length === 0 ? (
        <Empty title={`No ${make} models yet.`} action={<Btn kind="primary" icon="add" onClick={onAddCar}>{addLabel}</Btn>} />
      ) : sorted.length === 0 ? (
        <NoMatch text={`No ${make} model matches “${modelQ.trim()}”`} onClear={() => { setModelQ(""); setBackedOnly(false); resetPaging(); }} />
      ) : (
        <>
          <div className="hidden grid-cols-2 gap-6 md:grid lg:grid-cols-3 xl:grid-cols-4" data-testid="maker-grid">
            {pageItems.map(card)}
          </div>
          <div className="grid grid-cols-2 gap-3 md:hidden" data-testid="maker-grid-phone">
            {phoneItems.map(card)}
          </div>

          <div className="hidden flex-wrap items-center justify-between gap-3 md:flex" data-testid="maker-pager">
            <p className="text-[15px] text-[var(--pdb-muted)]">
              Showing {from}–{to} of {sorted.length}
            </p>
            {pageCount > 1 ? (
              <div className="flex items-center gap-2">
                <Btn disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</Btn>
                {Array.from({ length: pageCount }, (_, i) => i)
                  .filter((i) => pageCount <= 7 || Math.abs(i - safePage) <= 2 || i === 0 || i === pageCount - 1)
                  .map((i) => (
                    <Pill key={i} on={i === safePage} onClick={() => setPage(i)}>{i + 1}</Pill>
                  ))}
                <Btn disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>Next</Btn>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 md:hidden">
            <p className="text-[13px] text-[var(--pdb-muted)]">
              Showing {phoneItems.length} of {sorted.length}
            </p>
            {phoneItems.length < sorted.length ? (
              <Btn className="w-full" onClick={() => setPhoneShown((n) => n + PHONE_STEP)} data-testid="maker-show-more">
                Show more
              </Btn>
            ) : null}
          </div>
        </>
      )}

      <PhoneBottom>
        <Btn kind="primary" icon="add" className="w-full" onClick={onAddCar} data-testid="maker-add-phone">
          {addLabel}
        </Btn>
      </PhoneBottom>

      {menuOpen ? (
        <Sheet label={`${make} menu`} onClose={() => setMenuOpen(false)} testId="maker-menu">
          <div className="flex flex-col gap-2">
            <MenuRow
              icon="edit"
              title="Edit maker"
              testId="maker-menu-edit"
              onClick={() => {
                setMenuOpen(false);
                setMakerEditOpen(true);
              }}
            />
          </div>
        </Sheet>
      ) : null}
      <EditMakerDialog
        make={make}
        country={summary?.country}
        logoPath={logoPath}
        open={makerEditOpen}
        onOpenChange={setMakerEditOpen}
      />
    </VehiclesFrame>
  );
}
