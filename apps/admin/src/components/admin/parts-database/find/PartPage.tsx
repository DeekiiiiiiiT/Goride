// Stitch: desktop screens 7 (Part page), 8 (Select mode), 9 (Not on file yet); phone same numbers. Plan F5, F5b, F5c.
// Number rows are two lines (owner, 19 Dec): brand + number + copy + name on top; place, status, source chips and buttons under.
import { ManualBadge } from "../../vehicle-catalog/ManualBadge";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../../auth/AuthContext";
import { keepDerivedBatch } from "../../../../services/partsAutoMatchApi";
import { fetchFindParts, fetchPartsBrowse, type FoundPartRow } from "../partsDatabaseApi";
import { goDominionPage } from "../partsCatalogUrl";
import { sectionsFrom } from "./findSections";
import { PartDrawingCard } from "./PartDrawingCard";
import { Blob, Btn, Card, Chip, CouldNotLoad, Empty, FIELD, GroupTitle, LoadingTiles, PIcon, Pill, RowBtn, Sheet, StatusChip, areaWorld } from "../kit/pdbKit";
import { placeText } from "./findShared";

const GROUPS: Record<number, { name: string; dot: string }> = {
  1: { name: "Made for this car", dot: "#6d4aff" },
  2: { name: "Same car, other badge", dot: "#e11d48" },
  3: { name: "Fits the same engine", dot: "#0e7490" },
  4: { name: "Other brands", dot: "#14b8a6" },
  5: { name: "Fits by size", dot: "#1d4ed8" },
};

export function howItGotHere(fitSource?: string | null) {
  if (fitSource === "kept") return "Kept by you";
  if (fitSource === "derived") return "Found by Roam";
  return "Added by hand";
}

type Filters = { tiers: number[]; status: "" | "verified" | "needs_checking"; source: "" | "hand" | "kept" | "roam" };
const NO_FILTERS: Filters = { tiers: [], status: "", source: "" };

export function PartPage({
  carId,
  make,
  model,
  componentId,
  pos,
  side,
  owner,
  carLabel,
  onPlace,
  onOpen,
  onWhy,
  onAddPart,
  onSearchAnother,
}: {
  carId: string;
  make: string;
  model: string;
  componentId: string;
  pos: string;
  side: string;
  owner: boolean;
  carLabel: string;
  onPlace: (pos: string, side: string) => void;
  onOpen: (row: FoundPartRow, all: FoundPartRow[]) => void;
  onWhy: (row: FoundPartRow) => void;
  onAddPart: () => void;
  onSearchAnother: () => void;
}) {
  const { session } = useAuth();
  const any = carId === "any";
  const browse = useQuery({ queryKey: ["parts-browse"], queryFn: fetchPartsBrowse, staleTime: 10 * 60_000 });
  const found = useQuery({
    queryKey: ["fp-part", carId, make, model, componentId, pos, side],
    queryFn: () => fetchFindParts({ ...(any ? { make, model, variantId: "any" } : { variantId: carId }), componentId, position: pos || undefined, side: side || undefined }),
  });
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const comp = useMemo(() => {
    for (const sys of browse.data?.systems ?? []) {
      const c = sys.components.find((x) => x.id === componentId);
      if (c) return { ...c, areaName: sys.plainName, icon: sys.icon };
    }
    return null;
  }, [browse.data, componentId]);
  const world = areaWorld(comp?.areaName ?? "", comp?.icon);
  const sections = useMemo(() => (found.data ? sectionsFrom(found.data) : []), [found.data]);
  const all = sections.flatMap((s) => s.items);
  const checking = all.filter((r) => r.status === "needs_checking").length;
  const filtered = sections
    .map((s) => ({
      ...s,
      items: s.items.filter((r) => {
        if (filters.tiers.length && !filters.tiers.includes(s.tier)) return false;
        if (filters.status && r.status !== filters.status) return false;
        if (filters.source === "kept" && r.fitSource !== "kept") return false;
        if (filters.source === "roam" && r.fitSource !== "derived") return false;
        if (filters.source === "hand" && (r.fitSource === "kept" || r.fitSource === "derived")) return false;
        return true;
      }),
    }))
    .filter((s) => s.items.length);
  const filtersOn = filters.tiers.length > 0 || Boolean(filters.status || filters.source);
  const name = comp?.plainName ?? "Part";

  async function keep() {
    const token = session?.access_token ?? "";
    if (!token || !picked.length || !note.trim()) return;
    setSaving(true);
    try {
      await keepDerivedBatch(token, picked, note.trim());
      toast.success(`Kept ${picked.length} fit${picked.length === 1 ? "" : "s"}`);
      setSelecting(false);
      setPicked([]);
      setNote("");
      void found.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't keep these fits. Nothing was changed.");
    } finally {
      setSaving(false);
    }
  }

  const placeOn = (p: string) => (p === "both" ? !pos : pos === p);
  const sideOn = (s: string) => (s === "both" ? !side : side === s);

  return (
    <div className={`flex flex-col gap-6 ${selecting ? "pb-40 md:pb-0" : ""}`} data-testid="fp-part-page">
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Blob from={world.from} to={world.to} icon={world.icon} size={56} />
          <div className="min-w-0">
            <h2 className="pdb-head text-[28px] font-extrabold leading-tight md:text-[34px]">{name}</h2>
            <p className="text-[15px] text-[var(--pdb-muted)]">{carLabel}</p>
            {any ? null : <span className="mt-1 block"><ManualBadge carId={carId} /></span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selecting ? (
            <Btn onClick={() => { setSelecting(false); setPicked([]); setNote(""); }}>Cancel</Btn>
          ) : (
            <>
              {checking > 0 && !any ? (
                <button
                  type="button"
                  data-testid="fp-review"
                  onClick={() => goDominionPage("pending-motor-vehicles", { tab: "conflicts", vehicle: carId })}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[#fcd34d] bg-[var(--pdb-warn-bg)] px-4 text-[13px] font-semibold text-[var(--pdb-warn)] md:min-h-[44px]"
                >
                  <PIcon name="schedule" fill className="text-[16px]" />
                  {checking} need{checking === 1 ? "s" : ""} checking · Review
                </button>
              ) : null}
              <Btn icon="tune" onClick={() => setFilterOpen(true)}>Filter{filtersOn ? " · on" : ""}</Btn>
              {owner && all.some((r) => r.fitSource === "derived" && r.derivedId) ? (
                <Btn icon="check_box" onClick={() => setSelecting(true)} data-testid="fp-select">Select</Btn>
              ) : null}
            </>
          )}
        </div>
      </div>

      {found.isLoading || browse.isLoading ? <LoadingTiles count={4} /> : null}
      {found.isError ? <CouldNotLoad onRetry={() => { void found.refetch(); }} /> : null}

      {found.data && !all.length && !pos && !side ? (
        <Empty title={`No ${name.toLowerCase()} on file for this car yet.`} action={<>
          {owner ? <Btn kind="primary" icon="add" onClick={onAddPart}>Add this part</Btn> : null}
          <Btn onClick={onSearchAnother}>Search another part</Btn>
        </>} />
      ) : null}

      {found.data && (all.length || pos || side) ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(260px,1fr)_2fr]">
          <div className="flex flex-col gap-6">
            <PartDrawingCard partIds={all.map((r) => r.partId)} world={world} areaName={comp?.areaName} />
            {comp?.positionAware ? (
              <Card className="flex flex-col gap-3" testId="fp-where">
                <h3 className="pdb-head text-[17px] font-bold">Where</h3>
                <div className="flex flex-wrap gap-2">
                  <Pill on={placeOn("front")} onClick={() => onPlace("front", side)}>Front</Pill>
                  <Pill on={placeOn("rear")} onClick={() => onPlace("rear", side)}>Back</Pill>
                  <Pill on={placeOn("both")} onClick={() => onPlace("", side)}>Both</Pill>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Pill on={sideOn("left")} onClick={() => onPlace(pos, "left")}>Left</Pill>
                  <Pill on={sideOn("right")} onClick={() => onPlace(pos, "right")}>Right</Pill>
                  <Pill on={sideOn("both")} onClick={() => onPlace(pos, "")}>Both sides</Pill>
                </div>
              </Card>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            {!filtered.length ? (
              <Empty title="Nothing matches these filters" action={<Btn onClick={() => { setFilters(NO_FILTERS); onPlace("", ""); }}>Clear filters</Btn>} />
            ) : null}
            {filtered.map((s) => {
              const g = GROUPS[s.tier] ?? { name: s.plainLabel, dot: "#6d4aff" };
              return (
                <Card key={s.tier} className="flex flex-col gap-4" testId={`fp-group-${s.tier}`}>
                  <GroupTitle dot={g.dot}>{g.name} · {s.items.length}</GroupTitle>
                  <div className="flex flex-col gap-3">
                    {s.items.map((r) => (
                      <NumberRow
                        key={`${r.partId}-${r.derivedId ?? ""}`}
                        row={r}
                        any={any}
                        selecting={selecting}
                        picked={Boolean(r.derivedId && picked.includes(r.derivedId))}
                        onPick={() => r.derivedId && setPicked((p) => (p.includes(r.derivedId!) ? p.filter((x) => x !== r.derivedId) : [...p, r.derivedId!]))}
                        onOpen={() => onOpen(r, all)}
                        onWhy={() => onWhy(r)}
                      />
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : null}

      {selecting ? (
        <div className="fixed inset-x-0 bottom-0 z-40 md:sticky md:bottom-4" data-testid="fp-select-bar">
          <div className="pdb-glass flex flex-col gap-3 rounded-t-[24px] p-4 md:flex-row md:items-center md:rounded-[24px]">
            <span className="pdb-head shrink-0 text-[17px] font-bold">{picked.length} selected</span>
            <label className="min-w-0 flex-1">
              <span className="sr-only">Why you're keeping these</span>
              <input className={FIELD} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you're keeping these" />
            </label>
            <Btn kind="primary" busy={saving} disabled={!picked.length || !note.trim()} onClick={() => { void keep(); }}>
              Keep {picked.length || ""} fit{picked.length === 1 ? "" : "s"}
            </Btn>
          </div>
        </div>
      ) : null}

      {filterOpen ? (
        <Sheet label="Filter" onClose={() => setFilterOpen(false)} width={480} footer={<>
          <Btn onClick={() => setFilters(NO_FILTERS)}>Clear filters</Btn>
          <Btn kind="primary" className="md:ml-auto" onClick={() => setFilterOpen(false)}>Show results</Btn>
        </>}>
          <div className="flex flex-col gap-6">
            <h2 className="pdb-head text-[22px] font-bold">Filter</h2>
            <FilterGroup label="Match type">
              {Object.entries(GROUPS).map(([tier, g]) => {
                const t = Number(tier);
                const on = filters.tiers.includes(t);
                return <Pill key={tier} on={on} onClick={() => setFilters((f) => ({ ...f, tiers: on ? f.tiers.filter((x) => x !== t) : [...f.tiers, t] }))}>{g.name}</Pill>;
              })}
            </FilterGroup>
            <FilterGroup label="Status">
              <Pill on={!filters.status} onClick={() => setFilters((f) => ({ ...f, status: "" }))}>All</Pill>
              <Pill on={filters.status === "verified"} onClick={() => setFilters((f) => ({ ...f, status: "verified" }))}>Confirmed</Pill>
              <Pill on={filters.status === "needs_checking"} onClick={() => setFilters((f) => ({ ...f, status: "needs_checking" }))}>Needs checking</Pill>
            </FilterGroup>
            <FilterGroup label="How it got here">
              <Pill on={!filters.source} onClick={() => setFilters((f) => ({ ...f, source: "" }))}>All</Pill>
              <Pill on={filters.source === "hand"} onClick={() => setFilters((f) => ({ ...f, source: "hand" }))}>Added by hand</Pill>
              <Pill on={filters.source === "kept"} onClick={() => setFilters((f) => ({ ...f, source: "kept" }))}>Kept by you</Pill>
              <Pill on={filters.source === "roam"} onClick={() => setFilters((f) => ({ ...f, source: "roam" }))}>Found by Roam</Pill>
            </FilterGroup>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function NumberRow({
  row,
  any,
  selecting,
  picked,
  onPick,
  onOpen,
  onWhy,
}: {
  row: FoundPartRow;
  any: boolean;
  selecting: boolean;
  picked: boolean;
  onPick: () => void;
  onOpen: () => void;
  onWhy: () => void;
}) {
  const roam = row.fitSource === "derived";
  const canPick = selecting && roam && Boolean(row.derivedId);
  const place = placeText(row.position, row.side);
  async function copy() {
    try {
      await navigator.clipboard.writeText(row.number);
      toast.success("Part number copied");
    } catch {
      toast.error("Couldn't copy. Select the number instead.");
    }
  }
  return (
    <div
      data-testid="fp-number-row"
      className={`flex gap-3 rounded-[16px] border px-4 py-3 transition ${picked ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)]"}`}
    >
      {canPick ? (
        <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
          <span className="sr-only">Select {row.brand} {row.number}</span>
          <input type="checkbox" checked={picked} onChange={onPick} className="h-5 w-5 accent-[#6d4aff]" />
        </label>
      ) : null}
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[15px] font-bold">
        {(row.brand || "?").charAt(0).toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[15px] font-semibold">{row.brand}</span>
          <span className="pdb-num text-[15px]">{row.number}</span>
          <button type="button" aria-label={`Copy ${row.number}`} onClick={() => { void copy(); }} className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--pdb-faint)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-accent)]">
            <PIcon name="content_copy" className="text-[18px]" />
          </button>
          {row.name ? <span className="text-[13px] text-[var(--pdb-muted)]">{row.name}</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {place ? <Chip tone="plain">{place}</Chip> : null}
          <StatusChip status={row.status} />
          <Chip tone={roam ? "violet" : "plain"}>{howItGotHere(row.fitSource)}</Chip>
          {any && row.fitsVariantIds?.length ? <Chip tone="plain">Fits {row.fitsVariantIds.length} version{row.fitsVariantIds.length === 1 ? "" : "s"}</Chip> : null}
          <span className="ml-auto flex flex-wrap gap-2">
            {roam ? <RowBtn onClick={onWhy}>Why it fits</RowBtn> : null}
            <RowBtn onClick={onOpen}>Details</RowBtn>
          </span>
        </div>
      </div>
    </div>
  );
}
