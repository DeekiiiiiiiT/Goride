// Stitch: desktop screens 10 (Part sheet), 12 (Remove from this car); phone same numbers. Plan F6, F8.
// One sheet for one number, used by Find parts and All parts (replaces the old PartDetailDrawer + FullDatabaseDrawer).
import { ManualBadge } from "../../vehicle-catalog/ManualBadge";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fitLinkBadge, type FitSource, type FitVia } from "@roam/types/partMatchReason";
import { useAuth } from "../../../auth/AuthContext";
import { partsEnterpriseApi } from "../../../../services/partSourcingService";
import { createPartReferenceRow, deletePartReferenceRow, fetchPartReferenceTable } from "../../../../services/partsAutoMatchApi";
import { excludeListing, fetchMasterPart, patchListingTrust, patchListingYears, saveGuidedPart, type MasterFit, type MasterPartDetail } from "../partsDatabaseApi";
import { savePartAlias } from "../find-parts/findPartsApi";
import { Btn, Chip, ConfirmDanger, CouldNotLoad, Dialog, FIELD, GroupTitle, LoadingTiles, PIcon, Pill, Sheet, StatusChip } from "../kit/pdbKit";
import { placeText } from "../find/findShared";

type Fit = MasterFit & { via?: FitVia | string; side?: string; fitSource?: FitSource };
type TrustFilter = "all" | "confirmed" | "needs_checking";

function hostLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Source";
  }
}
function trustOf(t: string | null | undefined): "confirmed" | "needs_checking" | "other" {
  const v = String(t ?? "").toLowerCase();
  return v === "confirmed" ? "confirmed" : v === "needs_checking" ? "needs_checking" : "other";
}
function linkWords(fit: Fit) {
  const raw = fitLinkBadge((fit.via ?? "direct") as FitVia, fit.fitSource);
  if (raw === "PLATFORM TWIN") return "Same car, other badge";
  if (/engine/i.test(raw)) return "Same engine";
  return "Same car";
}
function SourceButton({ url }: { url?: string | null }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-4 text-[13px] font-semibold text-[var(--pdb-accent)] hover:bg-[var(--pdb-raised)]">
      {hostLabel(url)}
      <PIcon name="open_in_new" className="text-[16px]" />
    </a>
  );
}
function MenuItem({ children, danger, onClick }: { children: React.ReactNode; danger?: boolean; onClick: () => void }) {
  return (
    <button role="menuitem" type="button" onClick={onClick} className={`min-h-[44px] w-full rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)] ${danger ? "text-[var(--pdb-danger)]" : ""}`}>
      {children}
    </button>
  );
}

export function PartSheet({
  partId,
  owner,
  why,
  aliases = [],
  componentId,
  carLabel,
  onClose,
  onEdit,
  onAddCar,
  onSeeGroup,
  onChanged,
  onChangeSection,
}: {
  partId: string;
  owner: boolean;
  why?: string | null;
  aliases?: string[];
  componentId?: string | null;
  carLabel?: string;
  onClose: () => void;
  onEdit: (part: MasterPartDetail) => void;
  onAddCar: () => void;
  onSeeGroup: (part: MasterPartDetail) => void;
  onChanged?: () => void;
  /** Owner, on a car set up by catalogue section: put this number in another section. */
  onChangeSection?: () => void;
}) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["master-part", partId], queryFn: () => fetchMasterPart(partId) });
  const part = query.data;
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState<string[]>(aliases);
  const [nameDraft, setNameDraft] = useState("");
  const [addingName, setAddingName] = useState(false);
  useEffect(() => setNames(aliases), [partId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function refresh() {
    await query.refetch();
    void client.invalidateQueries({ queryKey: ["catalog-master"] });
    onChanged?.();
  }

  async function confirmPart() {
    if (!owner || !part || part.status === "verified") return;
    setBusy(true);
    try {
      await partsEnterpriseApi.decidePart(token, part.partId, "confirmed", part.evidenceUrl ?? undefined);
      toast.success("Part confirmed");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't confirm. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  async function addName() {
    const term = nameDraft.trim();
    if (!owner || !term || !componentId) return;
    try {
      await savePartAlias({ term, componentId, reason: "Added from the part sheet" });
      setNames((n) => [...n, term]);
      setNameDraft("");
      setAddingName(false);
      toast.success("Name added");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add this name. Nothing was changed.");
    }
  }

  async function copy() {
    if (!part?.number) return;
    try {
      await navigator.clipboard.writeText(part.number);
      toast.success("Part number copied");
    } catch {
      toast.error("Couldn't copy. Select the number instead.");
    }
  }

  const reasonText = (why ?? "").trim() || (part?.note ?? "").trim();
  const place = part ? placeText((part as { position?: string }).position, (part as { side?: string }).side) : "";

  return (
    <Sheet
      label="Part details"
      onClose={onClose}
      width={720}
      testId="part-sheet"
      footer={owner && part ? (
        <>
          <Btn icon="edit" onClick={() => onEdit(part)} data-testid="part-sheet-edit">Edit</Btn>
          {onChangeSection ? <Btn icon="drive_file_move" onClick={onChangeSection} data-testid="part-sheet-section">Change section</Btn> : null}
          {part.status === "verified" ? (
            <span className="md:ml-auto"><Chip tone="ok" icon="verified">Confirmed</Chip></span>
          ) : (
            <Btn kind="primary" icon="check_circle" className="md:ml-auto" busy={busy} onClick={() => { void confirmPart(); }} data-testid="part-sheet-confirm">Confirm part</Btn>
          )}
        </>
      ) : undefined}
    >
      {query.isPending ? <LoadingTiles count={3} /> : null}
      {query.isError ? <CouldNotLoad onRetry={() => { void query.refetch(); }} /> : null}
      {part ? (
        <div className="flex flex-col gap-8">
          <header className="flex flex-col gap-3 pr-12">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-[15px] font-semibold text-[var(--pdb-muted)]">{part.brand}</span>
              <h2 className="pdb-head pdb-num text-[26px] font-extrabold leading-tight">{part.number || part.name}</h2>
              {part.number ? (
                <button type="button" aria-label={`Copy ${part.number}`} onClick={() => { void copy(); }} className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--pdb-faint)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-accent)]">
                  <PIcon name="content_copy" className="text-[20px]" />
                </button>
              ) : null}
            </div>
            <p className="text-[16px] font-semibold">{part.name}</p>
            <div className="flex flex-wrap items-center gap-2">
              {part.partType ? <Chip tone="plain">{part.partType}</Chip> : null}
              {place ? <Chip tone="plain">{place}</Chip> : null}
              <StatusChip status={part.status} />
              {carLabel ? <Chip tone="violet">{carLabel}</Chip> : null}
            </div>
          </header>

          <section className="flex flex-col gap-3 rounded-[24px] bg-[var(--pdb-raised)] p-5" data-testid="part-sheet-why">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <GroupTitle>Why it fits</GroupTitle>
              <SourceButton url={part.evidenceUrl} />
            </div>
            <p className="text-[15px] leading-6">{reasonText || "Added to the catalogue with the source on file."}</p>
          </section>

          <CarsItFits part={part} owner={owner} onAddCar={onAddCar} onRefetch={refresh} />

          <section className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <GroupTitle>Other numbers for the same part</GroupTitle>
              {part.groupId ? <Btn icon="list" onClick={() => onSeeGroup(part)} data-testid="part-sheet-see-group">See all parts in this group</Btn> : null}
            </div>
            <References kind="oe-references" title="Factory numbers" addLabel="Add a factory number" partId={partId} token={token} owner={owner} partBrand={part.brand} />
            <References kind="index-numbers" title="Industry numbers" addLabel="Add an industry number" partId={partId} token={token} owner={owner} partBrand={part.brand} />
          </section>

          <section className="flex flex-col gap-3">
            <GroupTitle>Also called</GroupTitle>
            <div className="flex flex-wrap items-center gap-2">
              {names.map((n) => <Chip key={n} tone="plain">{n}</Chip>)}
              {!names.length ? <span className="text-[14px] text-[var(--pdb-muted)]">No other names yet.</span> : null}
              {owner && componentId && !addingName ? <Btn icon="add" onClick={() => setAddingName(true)}>Add a name</Btn> : null}
            </div>
            {addingName ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="flex-1">
                  <span className="sr-only">Other name</span>
                  <input autoFocus className={FIELD} value={nameDraft} placeholder="Another name people use" onChange={(e) => setNameDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void addName(); }} />
                </label>
                <Btn onClick={() => { setAddingName(false); setNameDraft(""); }}>Cancel</Btn>
                <Btn kind="primary" disabled={!nameDraft.trim()} onClick={() => { void addName(); }}>Save name</Btn>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </Sheet>
  );
}

function CarsItFits({ part, owner, onAddCar, onRefetch }: { part: MasterPartDetail; owner: boolean; onAddCar: () => void; onRefetch: () => Promise<unknown> }) {
  const fits = (part.fits ?? []) as Fit[];
  const [filter, setFilter] = useState<TrustFilter>("all");
  const [menu, setMenu] = useState<string | null>(null);
  const [needs, setNeeds] = useState<{ listingId: string; draft: string } | null>(null);
  const [years, setYears] = useState<{ listingId: string; from: string; to: string } | null>(null);
  const [remove, setRemove] = useState<Fit | null>(null);
  const counts = useMemo(() => ({
    all: fits.length,
    confirmed: fits.filter((f) => trustOf(f.trust) === "confirmed").length,
    needs_checking: fits.filter((f) => trustOf(f.trust) === "needs_checking").length,
  }), [fits]);
  const shown = fits.filter((f) => filter === "all" || trustOf(f.trust) === filter);
  const byMake = useMemo(() => {
    const m = new Map<string, Fit[]>();
    for (const f of shown) m.set(f.make || "Other", [...(m.get(f.make || "Other") ?? []), f]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [shown]);

  async function trust(listingId: string, next: "confirmed" | "needs_checking", reason: string | null) {
    try {
      const res = await patchListingTrust(listingId, { trust: next, reason });
      toast.success(next === "confirmed" ? "Marked confirmed" : "Marked needs checking", {
        action: {
          label: "Undo",
          onClick: () => {
            void (async () => {
              try {
                const prev = String(res.previous.trust ?? "").toLowerCase();
                const back = prev === "confirmed" || prev === "needs_checking" ? prev : "auto";
                await patchListingTrust(listingId, { trust: back as "confirmed" | "needs_checking" | "auto", reason: back === "auto" ? null : res.previous.reason ?? null });
                await onRefetch();
                toast.success("Undone");
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Couldn't undo. Try again.");
              }
            })();
          },
        },
      });
      await onRefetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't change this. Nothing was changed.");
    }
  }

  async function saveYears(listingId: string, from: number | null, to: number | null) {
    try {
      const res = await patchListingYears(listingId, { yearFrom: from, yearTo: to });
      toast.success("Years changed", {
        action: {
          label: "Undo",
          onClick: () => {
            void patchListingYears(listingId, { yearFrom: res.previous.yearFrom ?? null, yearTo: res.previous.yearTo ?? null })
              .then(() => onRefetch())
              .catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't undo. Try again."));
          },
        },
      });
      await onRefetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't change the years. Nothing was changed.");
    }
  }

  async function addTwin(fit: Fit) {
    if (!owner || !part.groupId) return;
    try {
      const members = part.groupMembers || [];
      await saveGuidedPart({
        variantId: fit.variantId,
        groupId: part.groupId,
        position: fit.position || undefined,
        tickedVariantIds: [fit.variantId],
        evidenceUrl: part.evidenceUrl ?? undefined,
        note: "",
        parts: members.length
          ? members.map((m) => ({ manufacturer: m.brand || part.brand, partNumber: m.number || part.number, name: m.name || part.name, kind: "oem" }))
          : [{ manufacturer: part.brand, partNumber: part.number, name: part.name, kind: "aftermarket" }],
      });
      toast.success("Car added to this part");
      await onRefetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add this car. Nothing was changed.");
    }
  }

  return (
    <section className="flex flex-col gap-4" data-testid="part-sheet-cars">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <GroupTitle>Cars it fits · {counts.all}</GroupTitle>
        {owner ? <Btn icon="add" onClick={onAddCar}>Add a car</Btn> : null}
      </div>
      {!fits.length ? <p className="text-[14px] text-[var(--pdb-muted)]">Not listed on any car yet.</p> : null}
      {fits.length && !counts.confirmed ? (
        <p className="rounded-[16px] bg-[var(--pdb-warn-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--pdb-warn)]">None of these cars are confirmed yet.</p>
      ) : null}
      {fits.length ? (
        <div className="flex flex-wrap gap-2">
          <Pill on={filter === "all"} onClick={() => setFilter("all")}>All · {counts.all}</Pill>
          <Pill on={filter === "confirmed"} onClick={() => setFilter("confirmed")}>Confirmed · {counts.confirmed}</Pill>
          <Pill on={filter === "needs_checking"} onClick={() => setFilter("needs_checking")}>Needs checking · {counts.needs_checking}</Pill>
        </div>
      ) : null}
      {byMake.map(([make, rows]) => (
        <div key={make} className="flex flex-col gap-2">
          <p className="pdb-head text-[15px] font-bold">{make} <span className="pdb-num text-[var(--pdb-muted)]">· {rows.length}</span></p>
          {rows.map((fit) => {
            const listingId = fit.listingId ?? "";
            const key = `${listingId}-${fit.variantId}-${fit.chassis}`;
            const t = trustOf(fit.trust);
            const twin = !listingId || fit.linkType === "PLATFORM TWIN";
            const where = placeText(fit.position, fit.side);
            return (
              <div key={key} data-testid="part-sheet-car" className="flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3">
                <div className="flex flex-wrap items-start gap-3">
                  <PIcon name="directions_car" className="mt-0.5 text-[20px] text-[var(--pdb-accent)]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{[fit.make, fit.model].filter(Boolean).join(" ")}</p>
                    <p className="text-[13px] text-[var(--pdb-muted)]">{[fit.chassis, fit.years, where].filter(Boolean).join(" · ")}</p>
                    <span className="mt-1 block"><ManualBadge carId={fit.variantId} /></span>
                  </div>
                  <div className="relative flex items-center gap-2">
                    {twin ? (
                      owner ? <Btn icon="add" onClick={() => { void addTwin(fit); }}>Add this car</Btn> : null
                    ) : owner ? (
                      <>
                        <button type="button" aria-label="Car actions" aria-expanded={menu === key} onClick={() => setMenu(menu === key ? null : key)} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--pdb-raised)]">
                          <PIcon name="more_horiz" className="text-[22px]" />
                        </button>
                        {menu === key ? (
                          <div role="menu" className="absolute right-0 top-12 z-30 flex w-60 flex-col rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
                            <MenuItem onClick={() => { setMenu(null); void trust(listingId, "confirmed", null); }}>Mark confirmed</MenuItem>
                            <MenuItem onClick={() => { setMenu(null); setNeeds({ listingId, draft: "" }); }}>Mark needs checking</MenuItem>
                            <MenuItem onClick={() => { setMenu(null); setYears({ listingId, from: fit.yearFrom != null ? String(fit.yearFrom) : "", to: fit.yearTo != null ? String(fit.yearTo) : "" }); }}>Change years</MenuItem>
                            <MenuItem danger onClick={() => { setMenu(null); setRemove(fit); }}>Remove from this car</MenuItem>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-8">
                  <Chip tone={twin ? "violet" : "plain"}>{linkWords(fit)}</Chip>
                  {t === "confirmed" ? <Chip tone="ok" icon="verified">Confirmed</Chip> : t === "needs_checking" ? <Chip tone="warn" icon="schedule">Needs checking</Chip> : null}
                  <SourceButton url={fit.evidenceUrl} />
                </div>
                {fit.trustReason && (t === "needs_checking" || fit.trustSetBy === "owner") ? <p className={`pl-8 text-[13px] ${t === "needs_checking" ? "text-[var(--pdb-warn)]" : "text-[var(--pdb-muted)]"}`}>{fit.trustReason}</p> : null}
              </div>
            );
          })}
        </div>
      ))}

      {needs ? (
        <Dialog title="Why does this need checking?" onClose={() => setNeeds(null)} width={480} footer={<>
          <Btn onClick={() => setNeeds(null)}>Cancel</Btn>
          <Btn kind="primary" className="md:ml-auto" disabled={!needs.draft.trim()} onClick={() => { const n = needs; setNeeds(null); void trust(n.listingId, "needs_checking", n.draft.trim()); }}>Save</Btn>
        </>}>
          <label className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Reason</span>
            <textarea className={`${FIELD} min-h-[96px] py-3`} value={needs.draft} onChange={(e) => setNeeds({ ...needs, draft: e.target.value })} placeholder="Shown on this car's line" />
          </label>
        </Dialog>
      ) : null}

      {years ? (
        <Dialog title="Change years" onClose={() => setYears(null)} width={480} footer={<>
          <Btn onClick={() => setYears(null)}>Cancel</Btn>
          <Btn kind="primary" className="md:ml-auto" onClick={() => {
            const y = years;
            setYears(null);
            void saveYears(y.listingId, y.from.trim() ? Number(y.from) : null, y.to.trim() ? Number(y.to) : null);
          }}>Save</Btn>
        </>}>
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">From</span>
              <input className={FIELD} inputMode="numeric" value={years.from} onChange={(e) => setYears({ ...years, from: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
            </label>
            <label className="flex flex-1 flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">To</span>
              <input className={FIELD} inputMode="numeric" value={years.to} onChange={(e) => setYears({ ...years, to: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
            </label>
          </div>
        </Dialog>
      ) : null}

      {remove && part.groupId ? (
        <RemoveFromCarDialog
          label={[part.brand, part.number].filter(Boolean).join(" ")}
          car={[remove.make, remove.model, remove.years].filter(Boolean).join(" ")}
          onClose={() => setRemove(null)}
          onRemove={async (reason, source) => {
            await excludeListing({ groupId: part.groupId!, variantId: remove.variantId, reason, evidenceUrl: source });
            toast.success("Removed from that car");
            setRemove(null);
            await onRefetch();
          }}
        />
      ) : null}
    </section>
  );
}

/** F8: reason + source link are both required (replaces the old window.prompt pair). */
export function RemoveFromCarDialog({ label, car, onClose, onRemove }: { label: string; car: string; onClose: () => void; onRemove: (reason: string, source: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = reason.trim() && /^https?:\/\/\S+$/i.test(source.trim());
  async function go() {
    if (!ok) return;
    setBusy(true);
    try {
      await onRemove(reason.trim(), source.trim());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove it. Nothing was changed.");
      setBusy(false);
    }
  }
  return (
    <Dialog title={`Remove ${label} from the ${car}?`} onClose={onClose} busy={busy} width={520} testId="remove-from-car" footer={<>
      <Btn onClick={onClose} disabled={busy}>Keep it</Btn>
      <Btn kind="dangerSolid" className="md:ml-auto" busy={busy} disabled={!ok} onClick={() => { void go(); }}>Remove</Btn>
    </>}>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Reason</span>
          <input className={FIELD} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why it doesn't fit this car" />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Source link</span>
          <input className={FIELD} type="url" inputMode="url" value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://…" />
          {source.trim() && !/^https?:\/\/\S+$/i.test(source.trim()) ? <span className="text-[13px] text-[var(--pdb-danger)]">Paste a full link starting with https://</span> : null}
        </label>
      </div>
    </Dialog>
  );
}

function refValue(row: Record<string, unknown>, keys: string[]) {
  for (const k of keys) if (row[k] != null && String(row[k]).trim()) return String(row[k]);
  return "";
}
function words(raw: unknown) {
  const t = String(raw ?? "").trim().toLowerCase();
  if (!t || t === "none") return "";
  if (t === "oe" || t === "replaces") return "Replaces";
  if (t.startsWith("cross")) return "Same part";
  return t.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function References({ kind, title, addLabel, partId, token, owner, partBrand }: {
  kind: "oe-references" | "index-numbers";
  title: string;
  addLabel: string;
  partId: string;
  token: string;
  owner: boolean;
  partBrand: string;
}) {
  const client = useQueryClient();
  const qk = kind === "oe-references" ? "part-oe-refs" : "part-index-nums";
  const rowsQ = useQuery({ queryKey: [qk, partId], queryFn: () => fetchPartReferenceTable(token, partId, kind), enabled: Boolean(token && partId) });
  const rows = rowsQ.data?.rows ?? [];
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  const [brand, setBrand] = useState(partBrand);
  const [type, setType] = useState("wva");
  const [wear, setWear] = useState("");
  const [evidence, setEvidence] = useState("");
  const [saving, setSaving] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const canSave = value.trim() && evidence.trim() && (kind === "index-numbers" || brand.trim());

  async function save() {
    if (!owner || !canSave) return;
    setSaving(true);
    try {
      await createPartReferenceRow(token, partId, kind, kind === "index-numbers"
        ? { value: value.trim(), number_type: type.trim() || "wva", index_type: type.trim() || "wva", oe_brand: brand.trim() || undefined, wear_sensor: wear.trim() || undefined, evidence_url: evidence.trim() }
        : { oe_number: value.trim(), oe_brand: brand.trim(), evidence_url: evidence.trim() });
      toast.success("Number added");
      setAdding(false);
      setValue("");
      setEvidence("");
      await client.invalidateQueries({ queryKey: [qk, partId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't add this number. Nothing was changed.");
    } finally {
      setSaving(false);
    }
  }

  async function doRemove(id: string) {
    setRemoving(true);
    try {
      await deletePartReferenceRow(token, partId, kind, id);
      toast.success("Number removed");
      setRemoveId(null);
      await client.invalidateQueries({ queryKey: [qk, partId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't remove it. Nothing was changed.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid={`part-sheet-${kind}`}>
      <p className="text-[14px] font-bold">{title} <span className="pdb-num font-semibold text-[var(--pdb-muted)]">· {rows.length}</span></p>
      {rowsQ.isError ? <CouldNotLoad onRetry={() => { void rowsQ.refetch(); }} /> : null}
      {!rowsQ.isError && !rows.length && !rowsQ.isLoading ? <p className="text-[14px] text-[var(--pdb-muted)]">None on file yet.</p> : null}
      {rows.map((row) => {
        const id = String(row.id || "");
        const num = refValue(row, kind === "oe-references" ? ["oe_number", "number"] : ["value", "number", "code"]);
        const label = kind === "oe-references"
          ? String(row.oe_brand || row.brand || "")
          : `${String(row.index_type || row.number_type || "wva").toUpperCase()}`;
        const extra = kind === "oe-references" ? words(row.reference_type || row.oe_ref_type) : words(row.wear_sensor || row.wearSensor) ? `Wear sensor: ${words(row.wear_sensor || row.wearSensor)}` : "";
        const note = String(row.supersession_note || row.supersession_line || "").trim();
        return (
          <div key={id || num} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 py-3">
            <span className="text-[14px] font-semibold text-[var(--pdb-muted)]">{label}</span>
            <span className="pdb-num text-[15px] font-semibold">{num}</span>
            {extra ? <Chip tone="plain">{extra}</Chip> : null}
            {note ? <span className="w-full text-[13px] text-[var(--pdb-muted)]">Replaced: {note}</span> : null}
            <span className="ml-auto flex items-center gap-2">
              {row.evidence_url ? <SourceButton url={String(row.evidence_url)} /> : null}
              {owner && id ? (
                <button type="button" aria-label={`Remove ${num}`} onClick={() => setRemoveId(id)} className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--pdb-danger)] hover:bg-[var(--pdb-danger-bg)]">
                  <PIcon name="delete" className="text-[20px]" />
                </button>
              ) : null}
            </span>
          </div>
        );
      })}
      {kind === "index-numbers" && rows.length ? (
        <p className="flex items-start gap-2 text-[13px] text-[var(--pdb-muted)]"><PIcon name="info" className="text-[16px]" />Parts with the same industry number and wear sensor are grouped together automatically.</p>
      ) : null}
      {owner && !adding ? <div><Btn icon="add" onClick={() => { setBrand(partBrand); setAdding(true); }}>{addLabel}</Btn></div> : null}
      {adding ? (
        <div className="grid gap-3 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Number</span><input className={FIELD} value={value} onChange={(e) => setValue(e.target.value)} /></label>
          <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Brand{kind === "index-numbers" ? " (optional)" : ""}</span><input className={FIELD} value={brand} onChange={(e) => setBrand(e.target.value)} /></label>
          {kind === "index-numbers" ? (
            <>
              <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Number type</span><input className={FIELD} value={type} onChange={(e) => setType(e.target.value)} placeholder="wva, fmsi…" /></label>
              <label className="flex flex-col gap-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Wear sensor (optional)</span><input className={FIELD} value={wear} onChange={(e) => setWear(e.target.value)} /></label>
            </>
          ) : null}
          <label className="flex flex-col gap-2 sm:col-span-2"><span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Source link</span><input className={FIELD} type="url" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://…" /></label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Btn onClick={() => setAdding(false)} disabled={saving}>Cancel</Btn>
            <Btn kind="primary" busy={saving} disabled={!canSave} onClick={() => { void save(); }}>Save number</Btn>
          </div>
        </div>
      ) : null}
      {removeId ? (
        <ConfirmDanger title="Remove this number?" body="It comes off this part's list. The part itself stays." confirmLabel="Remove" busy={removing} onConfirm={() => { void doRemove(removeId); }} onClose={() => setRemoveId(null)} />
      ) : null}
    </div>
  );
}
