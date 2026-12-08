/**
 * Supply drawer — Details + Used on tabs (Stitch docs/stitch/supplies-library-dominion Screens 3, 4).
 * Content: docs/supplies-section-full-review.md §3 (S4, S7, S8, S9). Also opened from a job's
 * "Add to May need → New supply" (supply = null, initialName set).
 */
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { createSupply, removeMayNeed, updateSupply, type Job, type JobsPayload, type Supply } from "../jobs/jobsApi";
import { BTN_GLASS, BTN_MAIN, BTN_STOP, CloseX, FIELD, HEAD, INK, LIcon, Pill, SOFT, gradient, worldOf } from "../jobs/jobsLook";
import { RetireSupplyDialog } from "./RetireSupplyDialog";
import {
  SUPPLY_FAMILIES,
  SUPPLY_ICONS,
  familyOf,
  isFamilyKey,
  loggedLine,
  needSplit,
  qtyWithUnit,
  supplySymbol,
  usedOnGroups,
  type SupplyFamilyKey,
} from "./supplyModel";

export type SupplyDrawerTab = "details" | "usedon";

type Props = {
  token: string;
  data: JobsPayload;
  /** null = add a new supply. */
  supply: Supply | null;
  canWrite: boolean;
  initialTab?: SupplyDrawerTab;
  /** New supply: family preset from the selected family pill. */
  initialFamily?: SupplyFamilyKey;
  /** Prefills the name (from the Add to May need dialog's search). */
  initialName?: string;
  onClose: () => void;
  onSaved: (s: Supply) => void;
  /** A May-need link was removed from the Used on tab (parent reloads). */
  onChanged?: () => void;
  /** Called after a retire; the drawer closes itself. */
  onRetired?: (s: Supply, hiddenFromJobs: number) => void;
  /** "Open job" on the Used on tab. */
  onOpenJob?: (job: Job) => void;
  /** "+ Add to a job" on the Used on tab. */
  onAddToJob?: (s: Supply) => void;
};

const NAME_MAX = 120;
/** Used on rows shown per group before "Show N more" (Stitch Screen 4). */
const GROUP_ROWS = 6;

export function SupplyDrawer({
  token,
  data,
  supply,
  canWrite,
  initialTab = "details",
  initialFamily,
  initialName,
  onClose,
  onSaved,
  onChanged,
  onRetired,
  onOpenJob,
  onAddToJob,
}: Props) {
  const [tab, setTab] = useState<SupplyDrawerTab>(supply ? initialTab : "details");
  const [name, setName] = useState(supply?.name ?? initialName ?? "");
  const [description, setDescription] = useState(supply?.description ?? "");
  const [family, setFamily] = useState<string>(supply ? familyOf(supply).key : (initialFamily ?? ""));
  const [unitId, setUnitId] = useState(supply?.unitId ?? data.units[0]?.id ?? "");
  const [iconKey, setIconKey] = useState<string | null>(supply?.iconKey ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retireOpen, setRetireOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<string> | null>(null);
  const [moreGroups, setMoreGroups] = useState<Set<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const fam = isFamilyKey(family) ? SUPPLY_FAMILIES.find((f) => f.key === family)! : null;
  const shownFamily = fam ?? familyOf(supply);
  /** A new supply takes its family's icon until one is picked. */
  const effectiveIcon = iconKey ?? fam?.defaultIcon ?? "toolbox";
  const unit = data.units.find((u) => u.id === unitId);
  const groups = useMemo(() => (supply ? usedOnGroups(data, supply.id) : []), [data, supply]);
  const usedCount = groups.reduce((n, g) => n + g.rows.length, 0);
  const split = needSplit(groups);
  const isOpen = (gid: string, i: number) => (openGroups ? openGroups.has(gid) : i < 2);

  const tidyName = name.trim().replace(/\s+/g, " ");
  const canSave =
    canWrite && tidyName.length > 0 && tidyName.length <= NAME_MAX && description.trim() && unitId && isFamilyKey(family) && !busy;
  const retired = supply?.status === "retired";

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError("");
    try {
      const input = { name: tidyName, description: description.trim(), unitId, iconKey: effectiveIcon, family };
      const res = supply ? await updateSupply(token, supply.id, input) : await createSupply(token, input);
      toast.success(supply ? `${res.item.name} saved` : `${res.item.name} added`);
      onSaved(res.item);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't save this supply.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (linkId: string, jobName: string) => {
    setRemoving(linkId);
    setError("");
    try {
      await removeMayNeed(token, linkId);
      toast.success(`${supply?.name ?? "Supply"} taken off ${jobName}`);
      setConfirmRemove(null);
      onChanged?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't remove it from that job.");
    } finally {
      setRemoving(null);
    }
  };

  const label = "mb-2 block text-[14px] font-semibold text-[#1a1837]";
  const title = supply ? supply.name : tidyName || "New supply";

  return (
    <>
      <div className="fixed inset-0 z-[69] bg-[#2f2d4d]/35 backdrop-blur-md" />
      <div
        className="fixed inset-0 z-[70] flex justify-end"
        onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          if (!busy) onClose();
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={supply ? supply.name : "Add supply"}
          className={`flex h-full w-full max-w-[600px] flex-col overflow-hidden rounded-l-[32px] bg-[#ffffff] [color-scheme:light] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] ${INK}`}
        >
          <div className="shrink-0 px-8 pb-4 pt-8">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-3">
                <span className={`text-[13px] font-semibold ${SOFT}`}>{supply ? "Edit supply" : "New supply"}</span>
                <div className="flex items-center gap-4">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#ffffff] shadow-md"
                    style={{ background: gradient({ from: shownFamily.from, to: shownFamily.to, icon: "" }) }}
                  >
                    <LIcon name={supplySymbol(effectiveIcon)} fill className="text-[24px]" />
                  </span>
                  <h2 className={`${HEAD} min-w-0 truncate text-[28px] font-extrabold leading-[34px] tracking-[-0.02em]`}>{title}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {fam || supply ? (
                    <span
                      className="inline-flex items-center rounded-full px-3 py-1 text-[13px] font-semibold"
                      style={{ background: shownFamily.tint, color: shownFamily.ink }}
                    >
                      {shownFamily.label}
                    </span>
                  ) : null}
                  {unit ? <Pill tone="plain">{unit.labelOne}</Pill> : null}
                  {supply ? (
                    retired ? (
                      <Pill tone="plain" icon="archive">
                        Retired
                      </Pill>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dcfce7] px-2.5 py-0.5 text-[12px] font-semibold leading-5 text-[#047857]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#10b981]" />
                        Active
                      </span>
                    )
                  ) : null}
                  {supply ? <span className={`text-[12px] font-semibold ${SOFT}`}>{supply.code}</span> : null}
                </div>
              </div>
              <CloseX onClick={onClose} disabled={busy} label="Close drawer" />
            </div>
            {supply ? (
              <div className="mt-5 inline-flex gap-1 rounded-full bg-[#f6f2ff] p-1" role="tablist" aria-label="Supply parts">
                {(
                  [
                    { id: "details", label: "Details" },
                    { id: "usedon", label: `Used on ${usedCount}` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={`min-h-[44px] rounded-full px-5 text-[14px] font-semibold transition ${
                      tab === t.id ? "bg-[#6d4aff] text-[#ffffff] shadow-md shadow-[#5427e6]/25" : "text-[#484556] hover:text-[#1a1837]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto px-8 pb-8 pt-2">
            {tab === "details" ? (
              <>
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="mm-supply-name" className={label}>
                      Name <span className="text-[#ba1a1a]">*</span>
                    </label>
                    <span className={`mb-2 text-[12px] ${name.length > NAME_MAX ? "text-[#ba1a1a]" : SOFT}`}>
                      {name.length} / {NAME_MAX}
                    </span>
                  </div>
                  <input id="mm-supply-name" className={FIELD} value={name} disabled={!canWrite} onChange={(e) => setName(e.target.value)} />
                </div>

                <div>
                  <label htmlFor="mm-supply-description" className={label}>
                    Description <span className="text-[#ba1a1a]">*</span>
                  </label>
                  <textarea
                    id="mm-supply-description"
                    rows={3}
                    className={`${FIELD} resize-none leading-relaxed`}
                    value={description}
                    disabled={!canWrite}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                  <p className={`mt-2 flex items-center gap-1.5 text-[13px] ${SOFT}`}>
                    <LIcon name="info" className="text-[16px]" />
                    Shown when a mechanic taps ⓘ while logging.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="mm-supply-family" className={label}>
                      Family <span className="text-[#ba1a1a]">*</span>
                    </label>
                    <div className="relative">
                      {fam ? (
                        <span className="pointer-events-none absolute left-4 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full" style={{ background: fam.from }} />
                      ) : null}
                      <select
                        id="mm-supply-family"
                        className={`${FIELD} cursor-pointer appearance-none pr-10 ${fam ? "pl-9" : ""}`}
                        value={family}
                        disabled={!canWrite}
                        onChange={(e) => setFamily(e.target.value)}
                      >
                        <option value="" disabled>
                          Choose a family
                        </option>
                        {SUPPLY_FAMILIES.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      <LIcon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[#797588]" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="mm-supply-unit" className={label}>
                      Unit <span className="text-[#ba1a1a]">*</span>
                    </label>
                    <div className="relative">
                      <select
                        id="mm-supply-unit"
                        className={`${FIELD} cursor-pointer appearance-none pr-10`}
                        value={unitId}
                        disabled={!canWrite}
                        onChange={(e) => setUnitId(e.target.value)}
                      >
                        {data.units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.labelOne}
                          </option>
                        ))}
                      </select>
                      <LIcon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[#797588]" />
                    </div>
                  </div>
                </div>

                <div>
                  <span className={label}>Icon</span>
                  <div role="radiogroup" aria-label="Icon choices" className="grid grid-cols-8 gap-3 rounded-[20px] bg-[#f6f2ff] p-4">
                    {SUPPLY_ICONS.map((ic) => {
                      const on = effectiveIcon === ic.key;
                      return (
                        <button
                          key={ic.key}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          aria-label={`Icon ${ic.label}`}
                          disabled={!canWrite}
                          onClick={() => setIconKey(ic.key)}
                          className={`relative flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                            on
                              ? "bg-[#ffffff] text-[#5427e6] shadow-[0_0_0_2px_#6d4aff]"
                              : "bg-[#ffffff]/80 text-[#484556] hover:text-[#1a1837]"
                          }`}
                        >
                          <LIcon name={ic.symbol} fill={on} className="text-[20px]" />
                          {on ? (
                            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#6d4aff] text-[#ffffff]">
                              <LIcon name="check" className="text-[11px]" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* How mechanics see it (S9): same row shape as Roam Fleet's "Items used". */}
                <div className="rounded-[24px] bg-[#f6f2ff] p-5">
                  <div className="mb-3 text-[14px] font-semibold">How mechanics see it</div>
                  <div className="rounded-[20px] border border-[#c9c4d9]/60 bg-[#ffffff] p-4">
                    <div className={`mb-2 text-[12px] font-semibold ${SOFT}`}>Usually used</div>
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#ffffff]"
                        style={{ background: gradient({ from: shownFamily.from, to: shownFamily.to, icon: "" }) }}
                      >
                        <LIcon name={supplySymbol(effectiveIcon)} fill className="text-[18px]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-semibold">{tidyName || "Supply name"}</span>
                          <Pill tone="violet">Supply</Pill>
                        </div>
                        <div className={`flex items-center gap-1.5 text-[13px] ${SOFT}`}>
                          {unit ? qtyWithUnit(1, unit.labelOne, unit.labelMany) : "1"}
                          <LIcon name="info" className="text-[14px]" />
                        </div>
                      </div>
                      <span aria-hidden className="h-6 w-6 shrink-0 rounded-full border-2 border-[#c9c4d9]" />
                    </div>
                  </div>
                  <p className={`mt-2 text-[12px] ${SOFT}`}>Updates as you type.</p>
                </div>

                {supply ? (
                  <div className={`space-y-1.5 rounded-[20px] bg-[#f6f2ff]/70 p-4 text-[13px] ${SOFT}`}>
                    <div>Created by · {supply.createdByName ?? (supply.createdAt ? "Set up with the catalogue" : "—")}</div>
                    <div>Created · {formatWhen(supply.createdAt)}</div>
                    <div>
                      Last modified · {formatWhen(supply.updatedAt)}
                      {supply.updatedByName ? ` · ${supply.updatedByName}` : ""}
                    </div>
                  </div>
                ) : null}
              </>
            ) : supply ? (
              <>
                <div className="flex items-start gap-3 rounded-[16px] bg-[#f1f5f9] px-4 py-3.5 text-[14px] text-[#334155]">
                  <LIcon name="assignment" className="mt-0.5 text-[20px]" />
                  {loggedLine(supply)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className={`${HEAD} text-[18px] font-bold`}>
                    {usedCount === 0
                      ? "Not on any job yet"
                      : `On ${usedCount} job${usedCount === 1 ? "" : "s"} · ${split.usually} usually, ${split.sometimes} sometimes`}
                  </div>
                  {canWrite && !retired && onAddToJob ? (
                    <button type="button" className={BTN_MAIN} onClick={() => onAddToJob(supply)}>
                      <LIcon name="add" className="text-[18px]" />
                      Add to a job
                    </button>
                  ) : null}
                </div>
                {usedCount === 0 ? (
                  <p className={`text-[15px] ${SOFT}`}>Mechanics never see it until it's on a job's May need list.</p>
                ) : null}
                <div className="space-y-4">
                  {groups.map((g, i) => {
                    const open = isOpen(g.groupId, i);
                    const more = moreGroups.has(g.groupId);
                    const rows = more ? g.rows : g.rows.slice(0, GROUP_ROWS);
                    const groupDot = worldOf(data.groups.find((x) => x.id === g.groupId)).from;
                    return (
                      <section key={g.groupId} className="rounded-[20px] bg-[#f6f2ff]/70">
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() =>
                            setOpenGroups((prev) => {
                              const next = new Set(prev ?? groups.filter((_, k) => k < 2).map((x) => x.groupId));
                              if (next.has(g.groupId)) next.delete(g.groupId);
                              else next.add(g.groupId);
                              return next;
                            })
                          }
                          className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 text-left text-[14px] font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: groupDot }} />
                            {g.groupName} · {g.rows.length}
                          </span>
                          <LIcon name={open ? "expand_less" : "expand_more"} className="text-[20px] text-[#797588]" />
                        </button>
                        {open ? (
                          <ul className="space-y-2 px-3 pb-3">
                            {rows.map(({ job, link }) => (
                              <li key={link.linkId} className="flex items-center justify-between gap-3 rounded-[16px] bg-[#ffffff] px-4 py-3">
                                <div className="min-w-0">
                                  <div className="truncate text-[15px] font-semibold">{job.name}</div>
                                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
                                    <Pill tone={link.need === "usually" ? "violet" : "aqua"}>
                                      {link.need === "usually" ? "Usually" : "Sometimes"}
                                    </Pill>
                                    <span className={SOFT}>
                                      {unit ? qtyWithUnit(link.qtyHint, unit.labelOne, unit.labelMany) : (link.qtyHint ?? "")}
                                    </span>
                                    {link.note ? <span className={SOFT}>· {link.note}</span> : null}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  {confirmRemove === link.linkId ? (
                                    <>
                                      <button type="button" className={BTN_GLASS} onClick={() => setConfirmRemove(null)}>
                                        Keep
                                      </button>
                                      <button
                                        type="button"
                                        className={BTN_STOP}
                                        disabled={removing === link.linkId}
                                        aria-label={`Take ${supply.name} off ${job.name}`}
                                        onClick={() => void remove(link.linkId, job.name)}
                                      >
                                        {removing === link.linkId ? "Removing…" : "Take it off"}
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      {onOpenJob ? (
                                        <button type="button" className={BTN_GLASS} onClick={() => onOpenJob(job)} aria-label={`Open job ${job.name}`}>
                                          Open job
                                        </button>
                                      ) : null}
                                      {canWrite ? (
                                        <button
                                          type="button"
                                          className={BTN_STOP}
                                          onClick={() => setConfirmRemove(link.linkId)}
                                          aria-label={`Remove ${supply.name} from ${job.name}`}
                                        >
                                          Remove
                                        </button>
                                      ) : null}
                                    </>
                                  )}
                                </div>
                              </li>
                            ))}
                            {!more && g.rows.length > GROUP_ROWS ? (
                              <li>
                                <button
                                  type="button"
                                  className={`${BTN_GLASS} w-full`}
                                  onClick={() => setMoreGroups((prev) => new Set(prev).add(g.groupId))}
                                >
                                  Show {g.rows.length - GROUP_ROWS} more
                                </button>
                              </li>
                            ) : null}
                          </ul>
                        ) : null}
                      </section>
                    );
                  })}
                </div>
              </>
            ) : null}

            {error ? (
              <p role="alert" className="rounded-[16px] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#9f1239]">
                {error}
              </p>
            ) : null}
          </div>

          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[#c9c4d9]/30 bg-[#ffffff] px-8 py-5">
            {supply && canWrite && !retired ? (
              <button type="button" className={BTN_STOP} disabled={busy} onClick={() => setRetireOpen(true)}>
                <LIcon name="archive" className="text-[18px]" />
                Retire supply
              </button>
            ) : (
              <span />
            )}
            {tab === "details" ? (
              <div className="flex items-center gap-3">
                <button type="button" className={BTN_GLASS} onClick={onClose} disabled={busy}>
                  Cancel
                </button>
                {canWrite ? (
                  <button type="button" className={BTN_MAIN} disabled={!canSave} onClick={() => void save()}>
                    <LIcon name="check" className="text-[18px]" />
                    {busy ? "Saving…" : "Save supply"}
                  </button>
                ) : null}
              </div>
            ) : (
              <button type="button" className={BTN_GLASS} onClick={onClose}>
                Close
              </button>
            )}
          </footer>
        </aside>
      </div>

      {retireOpen && supply ? (
        <RetireSupplyDialog
          token={token}
          supply={supply}
          jobs={groups.flatMap((g) => g.rows.map((r) => r.job))}
          onClose={() => setRetireOpen(false)}
          onRetired={(s, hidden) => {
            setRetireOpen(false);
            onRetired?.(s, hidden);
          }}
        />
      ) : null}
    </>
  );
}

function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-JM", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}
