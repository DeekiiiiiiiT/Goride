/**
 * Quick look tabs (Stitch: quick_look_side_sheet / quick_look_sheet): Specs / Maker part numbers / Matched parts /
 * Changes. Lives inside VehicleSpecificationSheet's kit Sheet. Every data field and action of the old
 * Specification / Factory part numbers / Derived matches / Revision audit tabs is kept; the SYS_ID chip and the
 * DOMINION / MASTER DATA breadcrumb are gone; confirms and notes use in-page dialogs (no browser pop-ups).
 */
import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { normalizePartPositionSide } from "@roam/types/partPositionNorm";
import { useAuth } from "../../auth/AuthContext";
import {
  createVehicleOeNumber,
  deleteVehicleOeNumber,
  fetchPartMatchHealth,
  fetchVehicleDerivedFits,
  fetchVehicleOeNumbers,
  fetchVehicleOeRevisions,
  keepDerivedBatch,
  normalizeOeNumberPreview,
  removeDerivedBatch,
  resolveAutoMatchConflict,
  updateVehicleOeNumber,
} from "../../../services/partsAutoMatchApi";
import { fetchPartsBrowse } from "../parts-database/partsDatabaseApi";
import { goDominionPage, writeCatalogSearch } from "../parts-database/partsCatalogUrl";
import { type VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import {
  Btn,
  Chip,
  CloseX,
  ConfirmDanger,
  CouldNotLoad,
  Dialog,
  Empty,
  FIELD,
  GroupTitle,
  IconBtn,
  InfoTip,
  LoadingTiles,
  NoMatch,
  PIcon,
  Pill,
  RowBtn,
  SearchBox,
} from "../parts-database/kit/pdbKit";
import { Code, ErrorLine, MakerDot, TabBar } from "./vehicles-stitch/vehKit";

type TabId = "spec" | "factory" | "derived" | "audit";

function oeScopeKey(position: unknown, side: unknown): string {
  const norm = (v: unknown) => {
    if (v == null || v === "") return "any";
    const s = String(v).trim().toLowerCase();
    return s === "any" ? "any" : s;
  };
  return `${norm(position)}|${norm(side)}`;
}

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Source on file";
  }
}

function formatOeSideChip(side: unknown): string {
  const s = side == null || side === "" ? "both" : String(side).trim().toLowerCase();
  if (s === "left") return "Left";
  if (s === "right") return "Right";
  return "Both sides";
}

function formatPositionChip(position: unknown): string {
  if (position == null || position === "") return "Any place";
  const p = String(position).trim().toLowerCase();
  if (p === "front") return "Front";
  if (p === "rear") return "Rear";
  if (p === "any") return "Any place";
  return p.charAt(0).toUpperCase() + p.slice(1);
}

function timeAgo(iso: string | undefined): string {
  if (!iso) return "never";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "never";
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function plainField(name: unknown): string {
  const s = String(name || "").trim();
  if (!s) return "—";
  const words: Record<string, string> = {
    oe_number: "Part number",
    oe_brand: "Brand",
    evidence_url: "Source link",
    position: "Place",
    side: "Side",
    year_from: "From year",
    year_to: "To year",
    maintenance_component_id: "Part type",
  };
  if (words[s]) return words[s];
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function yearsLabel(r: VehicleCatalogRecord): string {
  const end = r.production_end_year;
  return `${r.production_start_year}–${end && end < 9999 ? end : "now"}`;
}

function groupRows(rows: Array<Record<string, unknown>>) {
  const map = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const key = String(row.part_type_name || row.maintenance_component_id || "Other");
    const list = map.get(key) || [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

const SEG_BTN = "min-h-[44px] flex-1 rounded-[12px] px-2 text-[13px] font-semibold transition";

export function VehicleAutoMatchTabs({
  record: r,
  onClose,
  onOpenPlatform,
  specCards,
}: {
  record: VehicleCatalogRecord;
  onClose: () => void;
  onOpenPlatform?: (platformId: string) => void;
  specCards: React.ReactNode;
}) {
  const { session, role } = useAuth();
  const token = session?.access_token ?? "";
  const owner = role === "platform_owner";
  const client = useQueryClient();
  const [tab, setTab] = useState<TabId>("spec");
  const [area, setArea] = useState("all");
  const [search, setSearch] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [draftBrand, setDraftBrand] = useState("");
  const [draftNumber, setDraftNumber] = useState("");
  const [draftEvidence, setDraftEvidence] = useState("");
  const [draftPosition, setDraftPosition] = useState("front");
  const [draftSide, setDraftSide] = useState("both");
  const [draftComponentId, setDraftComponentId] = useState("");
  const [draftYearFrom, setDraftYearFrom] = useState("");
  const [draftYearTo, setDraftYearTo] = useState("");
  const [normPreview, setNormPreview] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<{ action: "keep" | "remove"; row: Record<string, unknown> } | null>(null);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  const platformId = (r as VehicleCatalogRecord & { platform_id?: string | null }).platform_id;

  const health = useQuery({
    queryKey: ["part-match-health", r.id],
    queryFn: () => fetchPartMatchHealth(token, r.id),
    enabled: Boolean(token),
  });
  const oe = useQuery({
    queryKey: ["vehicle-oe-numbers", r.id],
    queryFn: () => fetchVehicleOeNumbers(token, r.id),
    enabled: Boolean(token) && (tab === "factory" || tab === "spec"),
  });
  const derived = useQuery({
    queryKey: ["vehicle-derived-fits", r.id],
    queryFn: () => fetchVehicleDerivedFits(token, r.id),
    enabled: Boolean(token) && tab === "derived",
  });
  const revisions = useQuery({
    queryKey: ["vehicle-oe-revisions", r.id],
    queryFn: () => fetchVehicleOeRevisions(token, r.id),
    enabled: Boolean(token) && tab === "audit",
  });

  const platformCode = (r as VehicleCatalogRecord & { platform_code?: string | null }).platform_code
    || (oe.data?.platformCode as string | undefined);
  const rows = oe.data?.rows ?? [];
  const browse = useQuery({
    queryKey: ["parts-browse-vehicle-oe"],
    queryFn: fetchPartsBrowse,
    enabled: Boolean(token) && panelOpen,
  });
  const componentOptions = useMemo(() => {
    const fromRows = rows.map((row) => ({
      id: String(row.maintenance_component_id || ""),
      label: String(row.part_type_name || row.op_code || "Part"),
    })).filter((row) => row.id);
    const fromBrowse = (browse.data?.systems ?? []).flatMap((sys) =>
      (sys.components ?? []).map((c) => ({ id: c.id, label: c.plainName })),
    );
    const map = new Map<string, { id: string; label: string }>();
    for (const opt of [...fromRows, ...fromBrowse]) map.set(opt.id, opt);
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [rows, browse.data]);
  const areaChipList = useMemo(() => {
    return (oe.data as { areaChips?: Array<{ id: string; label: string; count: number }> } | undefined)?.areaChips ?? [];
  }, [oe.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (area !== "all") {
        const ids = Array.isArray(row.catalog_area_ids) ? row.catalog_area_ids as string[] : [];
        if (!ids.includes(area)) return false;
      }
      if (!q) return true;
      return [row.oe_number, row.part_type_name, row.oe_brand].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [rows, search, area]);

  const grouped = useMemo(() => groupRows(filtered), [filtered]);
  const factoryCount = oe.data ? rows.length : null;
  const derivedCount = health.data
    ? Number(health.data?.derived?.live ?? 0) + Number(health.data?.derived?.needsChecking ?? 0)
    : null;
  const lastRun = oe.data?.lastRun || health.data?.lastRun;
  const lastErr = health.data?.lastRun?.error;
  const pending = r.source === "pending_approve";
  const market = (r as { market?: string }).market;
  const drive = (() => {
    const d = (r.drivetrain ?? "").toLowerCase();
    if (d.includes("4wd") || d.includes("awd")) return "4WD";
    if (d.includes("2wd") || d.includes("fwd")) return "2WD";
    return r.drivetrain || null;
  })();
  const series = String(r.trim_series ?? "").toLowerCase();
  const phase = series.includes("facelift") || series.includes("the update")
    ? (series.includes("pre") || series.includes("before") ? "before the update" : "after the update")
    : null;
  const softLine = [drive, phase, r.catalog_trim].filter(Boolean).join(" · ");
  const chassisLabel = r.full_model_code || r.chassis_code;

  async function refreshNormPreview(number: string, brand: string) {
    if (!token || !number.trim()) {
      setNormPreview("");
      return;
    }
    try {
      const out = await normalizeOeNumberPreview(token, {
        brand,
        oe_number: number,
        position: draftPosition === "any" ? undefined : draftPosition,
        side: draftSide === "any" ? undefined : draftSide,
      });
      setNormPreview(String(out.oe_number_norm || ""));
    } catch {
      setNormPreview("");
    }
  }

  function openAddPanel() {
    setEditId(null);
    setDraftBrand(String(r.make || ""));
    setDraftNumber("");
    setDraftEvidence("");
    setDraftPosition("front");
    setDraftSide("both");
    setDraftComponentId(String(rows[0]?.maintenance_component_id || componentOptions[0]?.id || ""));
    setDraftYearFrom(r.production_start_year ? String(r.production_start_year) : "");
    setDraftYearTo(r.production_end_year ? String(r.production_end_year) : "");
    setNormPreview("");
    setFormError(null);
    setPanelOpen(true);
  }

  function openEditPanel(row: Record<string, unknown>) {
    setEditId(String(row.id));
    setDraftBrand(String(row.oe_brand || r.make || ""));
    setDraftNumber(String(row.oe_number || ""));
    setDraftEvidence(String(row.evidence_url || ""));
    setDraftPosition(row.position == null || row.position === "" ? "any" : String(row.position));
    setDraftSide(row.side == null || row.side === "" ? "any" : String(row.side));
    setDraftComponentId(String(row.maintenance_component_id || ""));
    setDraftYearFrom(row.year_from != null ? String(row.year_from) : "");
    setDraftYearTo(row.year_to != null ? String(row.year_to) : "");
    setFormError(null);
    setPanelOpen(true);
    void refreshNormPreview(String(row.oe_number || ""), String(row.oe_brand || ""));
  }

  function openFindPartsMatches() {
    goDominionPage("parts-catalog");
    writeCatalogSearch({ tab: "Find parts", variant: r.id, car: r.id }, "push");
  }

  function openImportCsv() {
    goDominionPage("parts-catalog");
    writeCatalogSearch({ tab: "Add parts" }, "push");
  }

  const duplicateOeWarning = useMemo(() => {
    if (!draftNumber.trim() || !draftComponentId) return "";
    const norm = normPreview || draftNumber.trim();
    const hit = rows.find((row) =>
      String(row.maintenance_component_id) === draftComponentId
      && String(row.oe_number_norm || row.oe_number || "").toLowerCase() === norm.toLowerCase()
      && oeScopeKey(row.position, row.side) === oeScopeKey(
        draftPosition === "any" ? null : draftPosition,
        draftSide === "any" ? null : draftSide,
      )
      && String(row.id) !== String(editId || ""),
    );
    if (!hit) return "";
    return `This number is already on this car for ${String(hit.part_type_name || "this part type")} · ${formatPositionChip(draftPosition === "any" ? null : draftPosition)}. Saving keeps a record of the change.`;
  }, [draftNumber, draftComponentId, draftPosition, draftSide, normPreview, rows, editId]);

  async function saveOeNumber() {
    if (!owner || !token) return;
    if (!draftBrand.trim() || !draftNumber.trim() || !draftEvidence.trim()) {
      setFormError("Brand, part number and source link are needed.");
      return;
    }
    if (!draftComponentId) {
      setFormError("Pick a part type first.");
      return;
    }
    if (duplicateOeWarning && !editId) {
      setFormError(duplicateOeWarning);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const body = {
        oe_brand: draftBrand.trim(),
        oe_number: draftNumber.trim(),
        evidence_url: draftEvidence.trim(),
        position: draftPosition === "any" ? null : draftPosition,
        side: draftSide === "any" ? null : draftSide,
        maintenance_component_id: draftComponentId,
        year_from: draftYearFrom.trim() ? Number(draftYearFrom) : null,
        year_to: draftYearTo.trim() ? Number(draftYearTo) : null,
      };
      if (editId) {
        await updateVehicleOeNumber(token, r.id, editId, body);
        toast.success("Part number saved");
      } else {
        await createVehicleOeNumber(token, r.id, body);
        toast.success("Part number added");
      }
      setPanelOpen(false);
      await client.invalidateQueries({ queryKey: ["vehicle-oe-numbers", r.id] });
    } catch (e) {
      setFormError(e instanceof Error && e.message ? `Couldn't save. ${e.message}` : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  async function removeOeNumber(id: string) {
    if (!owner || !token) return;
    setBusy(true);
    try {
      await deleteVehicleOeNumber(token, r.id, id);
      toast.success("Removed");
      setRemoveId(null);
      await client.invalidateQueries({ queryKey: ["vehicle-oe-numbers", r.id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  async function runNoteAction() {
    if (!noteFor) return;
    const text = note.trim();
    if (!text) {
      setNoteError("Write a short note first.");
      return;
    }
    setBusy(true);
    setNoteError(null);
    const row = noteFor.row;
    try {
      if (noteFor.action === "keep") {
        await keepDerivedBatch(token, [String(row.id)], text);
        toast.success("Kept");
      } else {
        await (row.conflict_id
          ? resolveAutoMatchConflict(token, String(row.conflict_id), "remove", text)
          : removeDerivedBatch(token, [String(row.id)], text));
        toast.success("Removed");
      }
      setNoteFor(null);
      void derived.refetch();
    } catch (e) {
      setNoteError(e instanceof Error && e.message ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const removeRow = removeId ? rows.find((row) => String(row.id) === removeId) : null;

  return (
    <div className="flex flex-col gap-5" data-testid="quick-look">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="pdb-head flex items-center gap-2.5 text-[22px] font-bold leading-7">
            <MakerDot make={r.make} size={12} />
            <span className="min-w-0">{r.make} {r.model} {yearsLabel(r)}</span>
          </h2>
          {softLine ? <p className="text-[15px] text-[var(--pdb-muted)]">{softLine}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            {chassisLabel ? <Code>{chassisLabel}</Code> : null}
            {r.engine_code ? <Code>{r.engine_code}</Code> : null}
            {market ? <Chip tone="violet">{market}</Chip> : null}
            {pending ? <Chip tone="warn" icon="schedule">Waiting for approval</Chip> : null}
            {platformId ? (
              <RowBtn onClick={() => onOpenPlatform?.(String(platformId))} data-testid="quick-look-platform">
                <PIcon name="hub" className="text-[16px]" /> Platform {platformCode || ""}
              </RowBtn>
            ) : null}
          </div>
        </div>
        <CloseX onClick={onClose} />
      </header>

      <TabBar<TabId>
        label="Quick look"
        value={tab}
        onChange={setTab}
        testIdPrefix="quick-look-tab"
        tabs={[
          { id: "spec", label: "Specs" },
          { id: "factory", label: "Maker part numbers", count: factoryCount },
          { id: "derived", label: "Matched parts", count: derivedCount },
          { id: "audit", label: "Changes" },
        ]}
      />

      {tab === "spec" ? <div>{specCards}</div> : null}

      {tab === "factory" ? (
        <div className="flex flex-col gap-4" data-testid="quick-look-factory">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchBox value={search} onChange={setSearch} placeholder="Search part type or number" label="Search part type or number" testId="quick-look-factory-search" />
            </div>
            <InfoTip
              text={
                <>
                  Numbers this car came with from the maker. Dominion uses them to match parts automatically. New numbers are
                  matched within a minute; removing a number removes its automatic matches, never your own listings.
                  <br />
                  <br />
                  Automatic matching: {health.data?.enabled ? "on" : "off"}. Last run {timeAgo(String(lastRun?.finished_at || lastRun?.started_at || "") || undefined)}
                  {lastErr ? " (it hit a problem)" : ""}.
                </>
              }
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {areaChipList.length ? (
              <Pill on={area === "all"} onClick={() => setArea("all")}>All</Pill>
            ) : null}
            {areaChipList.map((chip) => (
              <Pill key={chip.id} on={area === chip.id} onClick={() => setArea(chip.id)}>
                {chip.label} <span className="pdb-num">{chip.count}</span>
              </Pill>
            ))}
            <Btn icon="add" className="ml-auto" disabled={!owner} onClick={openAddPanel} data-testid="quick-look-add-number">
              Add number
            </Btn>
          </div>

          {oe.isLoading ? (
            <LoadingTiles count={2} testId="quick-look-factory-loading" />
          ) : oe.isError ? (
            <CouldNotLoad onRetry={() => void oe.refetch()} />
          ) : rows.length === 0 ? (
            <Empty
              title="No maker part numbers yet."
              action={
                <>
                  <Btn disabled={!owner} onClick={openAddPanel}>Add number</Btn>
                  <Btn icon="upload" onClick={openImportCsv}>Import a file</Btn>
                </>
              }
            />
          ) : filtered.length === 0 ? (
            <NoMatch
              text="No part number matches"
              onClear={() => {
                setSearch("");
                setArea("all");
              }}
            />
          ) : (
            <div className="flex flex-col gap-5">
              {grouped.map(([partType, typeRows]) => (
                <section key={partType} className="flex flex-col gap-3">
                  <GroupTitle right={<Chip>{typeRows.length}</Chip>}>{partType}</GroupTitle>
                  {typeRows.map((row) => {
                    const norm = normalizePartPositionSide(String(row.position || ""), String(row.side || ""));
                    const num = String(row.oe_number || "");
                    const matchCount = Number(row.match_count ?? 0);
                    const matching = Boolean(row.matching);
                    const superseded = String(row.supersession_note || "");
                    return (
                      <div key={String(row.id)} data-testid="quick-look-number" className="flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="pdb-num break-all text-[17px] font-bold">{num}</span>
                            <span className="text-[13px] text-[var(--pdb-muted)]">
                              {[String(row.oe_brand || ""), row.year_from || row.year_to ? `${row.year_from || "…"}–${row.year_to || "…"}` : "All years"].filter(Boolean).join(" · ")}
                            </span>
                            {superseded ? (
                              <span className="text-[13px] text-[var(--pdb-muted)]">
                                Changed to{" "}
                                <span className="font-semibold text-[var(--pdb-accent)]">
                                  {superseded.replace(/.*?(?:to|with)\s+/i, "").split(/[·.]/)[0]?.trim() || superseded}
                                </span>
                                {/interchange/i.test(superseded) ? " · fully interchangeable" : ""}
                              </span>
                            ) : null}
                          </div>
                          <IconBtn
                            icon="content_copy"
                            label="Copy number"
                            onClick={() => {
                              void navigator.clipboard.writeText(num);
                              toast.success("Copied");
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip>{formatPositionChip(norm.position)}</Chip>
                          <Chip>{formatOeSideChip(norm.side)}</Chip>
                          {matching ? (
                            <Chip tone="violet">
                              <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--pdb-accent)]" /> Matching…
                            </Chip>
                          ) : (
                            <RowBtn onClick={openFindPartsMatches}>
                              {matchCount} part{matchCount === 1 ? "" : "s"} <PIcon name="arrow_forward" className="text-[16px]" />
                            </RowBtn>
                          )}
                          {row.evidence_url ? (
                            <a
                              href={String(row.evidence_url)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-[12px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-4 text-[13px] font-semibold text-[var(--pdb-accent)] hover:bg-[var(--pdb-raised)]"
                            >
                              <span className="truncate">{hostLabel(String(row.evidence_url))}</span>
                              <PIcon name="open_in_new" className="text-[16px]" />
                            </a>
                          ) : null}
                          <span className="ml-auto flex gap-2">
                            <IconBtn icon="edit" label="Edit number" disabled={!owner} onClick={() => openEditPanel(row)} />
                            <IconBtn icon="delete" label="Remove number" disabled={!owner || busy} onClick={() => setRemoveId(String(row.id))} />
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {tab === "derived" ? (
        <div className="flex flex-col gap-3" data-testid="quick-look-derived">
          {derived.isLoading ? (
            <LoadingTiles count={2} testId="quick-look-derived-loading" />
          ) : derived.isError ? (
            <CouldNotLoad onRetry={() => void derived.refetch()} />
          ) : (derived.data?.rows?.length ?? 0) === 0 ? (
            <Empty title="No matched parts yet.">
              <span className="flex flex-wrap justify-center gap-2">
                <Chip tone="ok">Live {health.data?.derived?.live ?? 0}</Chip>
                <Chip tone="warn">Needs checking {health.data?.derived?.needsChecking ?? 0}</Chip>
              </span>
            </Empty>
          ) : (
            (derived.data?.rows ?? []).map((row) => (
              <div key={String(row.id)} data-testid="quick-look-match" className="flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold">{String(row.part_name || "")}</span>
                  {row.matched_key ? <Code>{String(row.matched_key)}</Code> : null}
                  {row.match_status || row.status ? <Chip>{String(row.match_status || row.status)}</Chip> : null}
                </div>
                <div className="flex gap-2">
                  <Btn disabled={!owner} onClick={() => { setNote(""); setNoteError(null); setNoteFor({ action: "keep", row }); }}>Keep</Btn>
                  <Btn kind="danger" disabled={!owner} onClick={() => { setNote(""); setNoteError(null); setNoteFor({ action: "remove", row }); }}>Remove</Btn>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === "audit" ? (
        <div className="flex flex-col gap-3" data-testid="quick-look-changes">
          {revisions.isLoading ? (
            <LoadingTiles count={2} testId="quick-look-changes-loading" />
          ) : revisions.isError ? (
            <CouldNotLoad onRetry={() => void revisions.refetch()} />
          ) : (revisions.data?.rows?.length ?? 0) === 0 ? (
            <Empty title="No changes yet." />
          ) : (
            (revisions.data?.rows ?? []).map((row) => (
              <div key={String(row.id)} className="flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-4">
                <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">
                  {row.created_at ? new Date(String(row.created_at)).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
                </span>
                <span className="text-[15px] font-semibold">{plainField(row.field_name)}</span>
                <span className="flex flex-wrap items-center gap-2 text-[13px]">
                  <Code>{String(row.old_value || "—")}</Code>
                  <PIcon name="arrow_forward" className="text-[16px] text-[var(--pdb-muted)]" />
                  <Code>{String(row.new_value || "—")}</Code>
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}

      {panelOpen ? (
        <Dialog
          title={editId ? "Edit part number" : "Add a part number"}
          onClose={() => setPanelOpen(false)}
          busy={busy}
          testId="quick-look-number-dialog"
          footer={
            <>
              <Btn onClick={() => setPanelOpen(false)} disabled={busy}>Cancel</Btn>
              <Btn kind="primary" busy={busy} disabled={!owner} onClick={() => void saveOeNumber()} data-testid="quick-look-number-save">
                Save number
              </Btn>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <p className="text-[13px] text-[var(--pdb-muted)]">
              {r.make} {r.model}{r.chassis_code ? ` · ${r.chassis_code}` : ""}
            </p>
            <label className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Part type</span>
              <select className={FIELD} value={draftComponentId} onChange={(e) => setDraftComponentId(e.target.value)}>
                <option value="">Pick a part type…</option>
                {componentOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Place</span>
              <div className="flex gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-1">
                {(["front", "rear", "any"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={draftPosition === p}
                    className={`${SEG_BTN} ${draftPosition === p ? "bg-[var(--pdb-solid)] text-[var(--pdb-accent)] shadow-sm" : "text-[var(--pdb-muted)]"}`}
                    onClick={() => setDraftPosition(p)}
                  >
                    {p === "any" ? "Any" : p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Side</span>
              <div className="flex gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-1">
                {([["left", "Left"], ["right", "Right"], ["both", "Both"], ["any", "Any"]] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={draftSide === val}
                    className={`${SEG_BTN} ${draftSide === val ? "bg-[var(--pdb-solid)] text-[var(--pdb-accent)] shadow-sm" : "text-[var(--pdb-muted)]"}`}
                    onClick={() => setDraftSide(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Maker or brand</span>
              <input className={FIELD} value={draftBrand} onChange={(e) => setDraftBrand(e.target.value)} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Part number</span>
              <input
                className={`${FIELD} pdb-num`}
                value={draftNumber}
                data-testid="quick-look-number-input"
                onChange={(e) => {
                  setDraftNumber(e.target.value);
                  void refreshNormPreview(e.target.value, draftBrand);
                }}
              />
              {normPreview ? (
                <span className="text-[13px] text-[var(--pdb-muted)]">
                  Matched as <span className="pdb-num font-semibold text-[var(--pdb-text)]">{normPreview}</span>
                </span>
              ) : null}
              {duplicateOeWarning ? (
                <span className="flex items-start gap-2 rounded-[12px] bg-[var(--pdb-warn-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--pdb-warn)]">
                  <PIcon name="warning" className="text-[18px]" />
                  {duplicateOeWarning}
                </span>
              ) : null}
            </label>
            <div className="flex flex-col gap-2">
              <span className="flex items-center gap-2 text-[12px] font-semibold text-[var(--pdb-muted)]">
                Years (from / to)
                <InfoTip text="Leave both empty to cover every build year." />
              </span>
              <div className="grid grid-cols-2 gap-3">
                <input className={FIELD} inputMode="numeric" placeholder="From" aria-label="From year" value={draftYearFrom} onChange={(e) => setDraftYearFrom(e.target.value)} />
                <input className={FIELD} inputMode="numeric" placeholder="To" aria-label="To year" value={draftYearTo} onChange={(e) => setDraftYearTo(e.target.value)} />
              </div>
            </div>
            <label className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Where did you find it? (link)</span>
              <input className={FIELD} type="url" placeholder="https://…" value={draftEvidence} onChange={(e) => setDraftEvidence(e.target.value)} />
            </label>
            {formError ? <ErrorLine>{formError}</ErrorLine> : null}
          </div>
        </Dialog>
      ) : null}

      {removeId ? (
        <ConfirmDanger
          title="Remove this part number?"
          body={removeRow ? `${String(removeRow.oe_number || "")} comes off this car, and its automatic matches go with it. Your own listings are not touched.` : undefined}
          confirmLabel="Remove"
          busy={busy}
          onConfirm={() => void removeOeNumber(removeId)}
          onClose={() => setRemoveId(null)}
        />
      ) : null}

      {noteFor ? (
        <Dialog
          title={noteFor.action === "keep" ? "Keep this match?" : "Remove this match?"}
          onClose={() => setNoteFor(null)}
          busy={busy}
          width={480}
          testId="quick-look-note-dialog"
          footer={
            <>
              <Btn onClick={() => setNoteFor(null)} disabled={busy}>Cancel</Btn>
              <Btn kind={noteFor.action === "keep" ? "primary" : "dangerSolid"} busy={busy} onClick={() => void runNoteAction()}>
                {noteFor.action === "keep" ? "Keep" : "Remove"}
              </Btn>
            </>
          }
        >
          <label className="flex flex-col gap-2">
            <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Note (why)</span>
            <textarea
              className={`${FIELD} min-h-[96px] py-3`}
              value={note}
              autoFocus
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {noteError ? <div className="mt-3"><ErrorLine>{noteError}</ErrorLine></div> : null}
        </Dialog>
      ) : null}
    </div>
  );
}
