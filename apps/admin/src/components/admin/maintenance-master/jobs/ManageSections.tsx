/**
 * Manage sections for one group. Look: docs/stitch/jobs-library-dominion screen 8 (cards, drag handles + arrows,
 * phone preview "How mechanics see Engine"). Content kept (review §3 Screen 8): group switcher, Add section group,
 * Rename / Move / Add section / Delete (only when empty), section Edit / Move / Delete, jobs Move / Remove, Add jobs
 * picker with the once-per-group rule. Drag saves through the same reorder routes as the arrows.
 */
import { useMemo, useState, type DragEvent } from "react";
import { toast } from "sonner";
import {
  createSection,
  createSectionGroup,
  deleteSection,
  deleteSectionGroup,
  JOB_ICON_KEYS,
  renameSectionGroup,
  reorderSectionGroups,
  reorderSections,
  setSectionJobs,
  updateSection,
  type Job,
  type JobSection,
  type JobsPayload,
} from "./jobsApi";
import { jobMatches, moveId, searchSections, sectionHoldingJob } from "./jobsModel";
import { partIconKey } from "../MmChips";
import { LibraryCanvas } from "../manuals/library/libraryUi";
import {
  BTN_CANCEL,
  BTN_MAIN,
  BTN_ROW,
  BTN_STOP,
  Blob,
  CARD,
  Crumbs,
  FIELD,
  HEAD,
  JobChips,
  LIcon,
  Pill,
  SOFT,
  worldOf,
} from "./jobsLook";
import { sectionIcon } from "./JobsTab";

type Props = {
  token: string;
  canWrite: boolean;
  data: JobsPayload;
  groupId: string;
  onGroupChange: (groupId: string) => void;
  onBack: () => void;
  onHome?: () => void;
  onChanged: () => Promise<void> | void;
};

const sortBy = <T extends { sortOrder: number; name: string }>(list: T[]) =>
  [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

/** Move `id` to where `targetId` sits (drag and drop). */
function dropOrder(ids: string[], id: string, targetId: string): string[] {
  if (id === targetId) return ids;
  const rest = ids.filter((x) => x !== id);
  const at = rest.indexOf(targetId);
  if (at < 0) return ids;
  const from = ids.indexOf(id);
  const to = ids.indexOf(targetId);
  rest.splice(from < to ? at + 1 : at, 0, id);
  return rest;
}

const ARROW = "flex h-11 w-11 items-center justify-center rounded-full bg-[#f6f2ff] text-[#484556] transition hover:bg-[#e9e5ff] disabled:opacity-40";

function Arrow({ dir, label, disabled, onClick }: { dir: "up" | "down"; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className={ARROW}>
      <LIcon name={dir === "up" ? "arrow_upward" : "arrow_downward"} className="text-[18px]" />
    </button>
  );
}

function Handle({ label }: { label: string }) {
  return (
    <span className="flex h-11 w-6 shrink-0 cursor-grab items-center justify-center text-[#797588]" aria-hidden title={label}>
      <LIcon name="drag_indicator" className="text-[20px]" />
    </span>
  );
}

function dragProps(kind: string, id: string, onDrop: (fromId: string) => void, enabled: boolean) {
  if (!enabled) return {};
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.setData(`text/x-${kind}`, id);
      e.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (e: DragEvent) => {
      if (e.dataTransfer.types.includes(`text/x-${kind}`)) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      const from = e.dataTransfer.getData(`text/x-${kind}`);
      if (!from) return;
      e.preventDefault();
      e.stopPropagation();
      onDrop(from);
    },
  };
}

export function ManageSections({ token, canWrite, data, groupId, onGroupChange, onBack, onHome, onChanged }: Props) {
  const group = data.groups.find((g) => g.id === groupId);
  const sectionGroups = useMemo(() => sortBy(data.sectionGroups.filter((sg) => sg.groupId === groupId)), [data, groupId]);
  const jobsById = useMemo(() => new Map(data.jobs.map((j) => [j.id, j])), [data.jobs]);
  const groupName = useMemo(() => new Map(data.groups.map((g) => [g.id, g.name])), [data.groups]);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set(sectionGroups.slice(0, 1).map((sg) => sg.id)));
  const [expanded, setExpanded] = useState<Set<string>>(new Set(sectionGroups[0]?.sections.slice(0, 1).map((s) => s.id)));
  const [busy, setBusy] = useState(false);
  const [newGroupName, setNewGroupName] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const search = useMemo(() => searchSections(data.sectionGroups, data.jobs, groupId, query), [data, groupId, query]);
  const shownGroups = search.hits ? sectionGroups.filter((sg) => search.hits!.has(sg.id)) : sectionGroups;
  const q = query.trim().toLowerCase();
  const groupsWithJobs = data.groups.filter(
    (g) => data.jobs.some((j) => j.homeGroupId === g.id) || data.sectionGroups.some((sg) => sg.groupId === g.id),
  );

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      await onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  const flip = (set: Set<string>, id: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setter(next);
  };

  return (
    <LibraryCanvas testId="jobs-sections">
      <Crumbs
        parts={[
          { label: "Jobs", onClick: onHome ?? onBack },
          { label: group?.name ?? "Group", onClick: onBack },
          { label: "Sections" },
        ]}
      />
      <div>
        <h1 className={`${HEAD} text-[40px] font-extrabold leading-[48px] tracking-[-0.02em]`}>Sections · {group?.name}</h1>
        <p className={`mt-1 text-[15px] ${SOFT}`}>
          Sections decide how {group?.name} jobs are grouped in the mechanics&apos; apps. Drag to reorder.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex min-h-[48px] items-center gap-2 rounded-[16px] border border-[#ffffff]/70 bg-[#ffffff]/80 pl-2 pr-3 backdrop-blur-md">
          <Blob world={worldOf(group)} size={28} iconSize={16} />
          <select
            value={groupId}
            onChange={(e) => onGroupChange(e.target.value)}
            className="min-h-[44px] cursor-pointer appearance-none bg-transparent pr-6 text-[14px] font-semibold focus:outline-none"
            aria-label="Group"
          >
            {groupsWithJobs.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <LIcon name="expand_more" className="pointer-events-none absolute right-2 text-[18px] text-[#484556]" />
        </label>
        <div className="relative min-w-[240px] flex-1">
          <LIcon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[#797588]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a section or job…"
            aria-label="Find a section or job"
            data-testid="sections-search"
            className={`${FIELD} min-h-[48px] py-2.5 pl-10`}
          />
        </div>
        {canWrite ? (
          <button type="button" className={BTN_MAIN} disabled={busy} onClick={() => setNewGroupName("")}>
            + Add section group
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          {newGroupName !== null ? (
            <InlineName
              label="New section group"
              initial=""
              busy={busy}
              onCancel={() => setNewGroupName(null)}
              onSave={(name) => void run(() => createSectionGroup(token, groupId, name), `${name} added`).then(() => setNewGroupName(null))}
            />
          ) : null}

          {sectionGroups.length === 0 ? (
            <p className={`${CARD} p-8 text-center text-[15px] ${SOFT}`}>
              {group?.name} has no sections yet. Jobs show as one list in the apps until you add some.
            </p>
          ) : null}

          {search.hits && shownGroups.length === 0 && search.unplaced.length === 0 ? (
            <p className={`${CARD} p-8 text-center text-[15px] ${SOFT}`} data-testid="sections-search-empty">
              Nothing in {group?.name} matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : null}

          {search.unplaced.length ? (
            <section className={`${CARD} p-5`} data-testid="sections-search-unplaced">
              <h2 className={`${HEAD} text-[18px] font-bold`}>Not in a section yet</h2>
              <p className={`mt-1 text-[13px] ${SOFT}`}>
                These match but sit in no section. Open a section and use &ldquo;+ Add jobs to section&rdquo; to place one.
              </p>
              <ul className="mt-3 space-y-1.5">
                {search.unplaced.map((j) => (
                  <li key={j.id} className="rounded-[14px] bg-[#f6f2ff] px-3 py-2 text-[14px] font-semibold">
                    {j.name}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {shownGroups.map((sg) => (
            <SectionGroupCard
              key={sg.id}
              index={sectionGroups.indexOf(sg)}
              total={sectionGroups.length}
              sg={sg}
              onlySections={search.hits?.get(sg.id) ?? null}
              highlight={q}
              open={search.hits ? true : openGroups.has(sg.id)}
              onOpen={() => flip(openGroups, sg.id, setOpenGroups)}
              canWrite={canWrite}
              searching={Boolean(search.hits)}
              busy={busy}
              expanded={expanded}
              onToggle={(id) => flip(expanded, id, setExpanded)}
              jobsById={jobsById}
              groupName={groupName}
              groupId={groupId}
              allSectionGroups={data.sectionGroups}
              allJobs={data.jobs}
              onDropGroup={(fromId) =>
                void run(() => reorderSectionGroups(token, groupId, dropOrder(sectionGroups.map((x) => x.id), fromId, sg.id)), "Order saved")
              }
              onRename={(name) => void run(() => renameSectionGroup(token, sg.id, name), "Renamed")}
              onMove={(dir) => void run(() => reorderSectionGroups(token, groupId, moveId(sectionGroups.map((x) => x.id), sg.id, dir)), "Order saved")}
              onDelete={() => void run(() => deleteSectionGroup(token, sg.id), `${sg.name} deleted`)}
              onAddSection={(input) => void run(() => createSection(token, sg.id, input), `${input.name} added`)}
              onUpdateSection={(s, input) => void run(() => updateSection(token, s.id, input), "Saved")}
              onDeleteSection={(s) => void run(() => deleteSection(token, s.id), `${s.name} deleted`)}
              onMoveSection={(s, dir) => void run(() => reorderSections(token, sg.id, moveId(sortBy(sg.sections).map((x) => x.id), s.id, dir)), "Order saved")}
              onDropSection={(fromId, s) =>
                void run(() => reorderSections(token, sg.id, dropOrder(sortBy(sg.sections).map((x) => x.id), fromId, s.id)), "Order saved")
              }
              onSetJobs={(s, ids, msg) => void run(() => setSectionJobs(token, s.id, ids), msg)}
            />
          ))}
        </div>

        <PhonePreview data={data} groupId={groupId} groupLabel={group?.name ?? ""} />
      </div>
    </LibraryCanvas>
  );
}

/** "How mechanics see Engine": section groups → sections → job counts, read-only, updates as you change things. */
function PhonePreview({ data, groupId, groupLabel }: { data: JobsPayload; groupId: string; groupLabel: string }) {
  const sgs = sortBy(data.sectionGroups.filter((sg) => sg.groupId === groupId));
  const placed = new Set(sgs.flatMap((sg) => sg.sections.flatMap((s) => s.jobIds)));
  const others = data.jobs.filter((j) => j.homeGroupId === groupId && j.status === "active" && !placed.has(j.id)).length;
  return (
    <aside className={`${CARD} sticky top-4 p-6`} aria-label={`How mechanics see ${groupLabel}`}>
      <p className={`${HEAD} mb-4 text-center text-[15px] font-bold`}>How mechanics see {groupLabel}</p>
      <div className="mx-auto w-full max-w-[240px] rounded-[32px] border-[3px] border-[#1a1837] bg-[#ffffff] p-3 shadow-lg">
        <div className="mx-auto mb-3 h-2.5 w-16 rounded-full bg-[#1a1837]" />
        <p className={`${HEAD} px-1 text-[17px] font-bold`}>{groupLabel}</p>
        <div className="mt-2 max-h-[520px] space-y-3 overflow-y-auto">
          {sgs.map((sg) => (
            <div key={sg.id}>
              <p className={`px-1 text-[10px] font-semibold uppercase tracking-[0.08em] ${SOFT}`}>{sg.name}</p>
              <div className="mt-1 space-y-1.5">
                {sortBy(sg.sections).map((s) => (
                  <div key={s.id} className="flex items-center gap-2 rounded-[12px] bg-[#f6f2ff] px-2 py-1.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#6d4aff] text-[#ffffff]">
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{sectionIcon(s.iconKey)}</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{s.name}</span>
                    <span className={`text-[11px] ${SOFT}`}>{s.jobIds.length}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {others > 0 || sgs.length === 0 ? (
            <div className="flex items-center justify-between rounded-[12px] bg-[#f0ebff] px-3 py-2">
              <span className="text-[11px] font-semibold">{sgs.length ? `Other ${groupLabel.toLowerCase()} jobs` : "All jobs, A to Z"}</span>
              <span className={`text-[11px] ${SOFT}`}>{others}</span>
            </div>
          ) : null}
        </div>
      </div>
      <p className={`mt-4 text-center text-[12px] ${SOFT}`}>Updates as you change things on the left.</p>
    </aside>
  );
}

type CardProps = {
  index: number;
  total: number;
  sg: JobsPayload["sectionGroups"][number];
  /** While searching: only these sections show, opened. */
  onlySections?: Set<string> | null;
  /** While searching: the search text, to mark matching jobs. */
  highlight?: string;
  /** While searching: the list is filtered, so ordering and collapsing are off (clear the search to use them). */
  searching?: boolean;
  open: boolean;
  onOpen: () => void;
  canWrite: boolean;
  busy: boolean;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  jobsById: Map<string, Job>;
  groupName: Map<string, string>;
  groupId: string;
  allSectionGroups: JobsPayload["sectionGroups"];
  allJobs: Job[];
  onDropGroup: (fromId: string) => void;
  onRename: (name: string) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  onAddSection: (input: { name: string; description: string; iconKey: string }) => void;
  onUpdateSection: (s: JobSection, input: { name: string; description: string; iconKey: string }) => void;
  onDeleteSection: (s: JobSection) => void;
  onMoveSection: (s: JobSection, dir: -1 | 1) => void;
  onDropSection: (fromId: string, s: JobSection) => void;
  onSetJobs: (s: JobSection, ids: string[], msg: string) => void;
};

function SectionGroupCard(props: CardProps) {
  const { sg, canWrite, busy, open } = props;
  const [renaming, setRenaming] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  const sections = sortBy(sg.sections);

  return (
    <section className={`${CARD} p-5`} {...dragProps("sg", sg.id, props.onDropGroup, canWrite && !busy && !props.searching)}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {canWrite && !props.searching ? <Handle label="Drag to reorder" /> : null}
          <h2 className={`${HEAD} text-[22px] font-bold leading-[30px]`}>{sg.name}</h2>
          <Pill tone="plain">
            {sections.length} section{sections.length === 1 ? "" : "s"}
          </Pill>
        </div>
        {props.searching ? null : (
        <button
          type="button"
          aria-label={open ? `Collapse ${sg.name}` : `Expand ${sg.name}`}
          aria-expanded={open}
          onClick={props.onOpen}
          className={ARROW}
        >
          <LIcon name={open ? "expand_less" : "expand_more"} className="text-[20px]" />
        </button>
        )}
      </header>

      {open ? (
        <>
          {canWrite ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className={BTN_ROW} disabled={busy} onClick={() => setRenaming(true)}>
                Rename
              </button>
              <Arrow dir="up" label="Move up" disabled={busy || props.searching || props.index === 0} onClick={() => props.onMove(-1)} />
              <Arrow dir="down" label="Move down" disabled={busy || props.searching || props.index === props.total - 1} onClick={() => props.onMove(1)} />
              <button type="button" className={BTN_ROW} disabled={busy} onClick={() => setAddingSection(true)}>
                + Add section
              </button>
              <span title={sections.length ? "Has sections — delete them first" : undefined}>
                <button type="button" className={BTN_STOP} disabled={busy || sections.length > 0} onClick={props.onDelete}>
                  Delete
                </button>
              </span>
            </div>
          ) : null}

          {renaming ? (
            <InlineName
              label="Section group name"
              initial={sg.name}
              busy={busy}
              onCancel={() => setRenaming(false)}
              onSave={(name) => {
                props.onRename(name);
                setRenaming(false);
              }}
            />
          ) : null}

          {addingSection ? (
            <SectionForm
              title="New section"
              initial={{ name: "", description: "", iconKey: "wrench" }}
              busy={busy}
              onCancel={() => setAddingSection(false)}
              onSave={(input) => {
                props.onAddSection(input);
                setAddingSection(false);
              }}
            />
          ) : null}

          {sections.length === 0 ? (
            <p className={`mt-4 rounded-[16px] border border-dashed border-[#c9c4d9] p-4 text-[14px] ${SOFT}`}>0 sections — add one</p>
          ) : null}

          <div className="mt-4 space-y-3">
            {sections.map((s, si) =>
              props.onlySections && !props.onlySections.has(s.id) ? null : (
                <SectionRow key={s.id} s={s} si={si} count={sections.length} {...props} />
              ),
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

function SectionRow(props: CardProps & { s: JobSection; si: number; count: number }) {
  const { s, canWrite, busy, jobsById, groupName, groupId } = props;
  const open = Boolean(props.onlySections) || props.expanded.has(s.id);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const jobs = s.jobIds.map((id) => jobsById.get(id)).filter((j): j is Job => Boolean(j));

  return (
    <div
      className={`rounded-[20px] border bg-[#ffffff]/80 p-4 ${open ? "border-[#c9bfff]" : "border-[#c9c4d9]/40"}`}
      {...dragProps("sec", s.id, (fromId) => props.onDropSection(fromId, s), canWrite && !busy && !props.searching)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          {canWrite && !props.searching ? <Handle label="Drag to reorder" /> : null}
          <Blob world={{ from: "#6d4aff", to: "#5427e6", icon: sectionIcon(s.iconKey) }} size={40} iconSize={20} fill />
          <div className="min-w-0 pl-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold">{s.name}</span>
              <Pill tone="violet">
                {jobs.length} job{jobs.length === 1 ? "" : "s"}
              </Pill>
            </div>
            <p className={`text-[13px] ${SOFT}`}>{s.description}</p>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canWrite ? (
          <>
            <button type="button" className={BTN_ROW} disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </button>
            <Arrow dir="up" label="Move section up" disabled={busy || props.searching || props.si === 0} onClick={() => props.onMoveSection(s, -1)} />
            <Arrow
              dir="down"
              label="Move section down"
              disabled={busy || props.searching || props.si === props.count - 1}
              onClick={() => props.onMoveSection(s, 1)}
            />
            <span title={jobs.length ? "Has jobs — remove them first" : undefined}>
              <button type="button" className={BTN_STOP} disabled={busy || jobs.length > 0} onClick={() => props.onDeleteSection(s)}>
                Delete
              </button>
            </span>
          </>
        ) : null}
        {props.searching ? null : (
        <button
          type="button"
          className={ARROW}
          aria-label={open ? `Collapse ${s.name}` : `Expand ${s.name}`}
          aria-expanded={open}
          onClick={() => props.onToggle(s.id)}
        >
          <LIcon name={open ? "expand_less" : "expand_more"} className="text-[20px]" />
        </button>
        )}
      </div>

      {editing ? (
        <SectionForm
          title="Edit section"
          initial={{ name: s.name, description: s.description, iconKey: s.iconKey }}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSave={(input) => {
            props.onUpdateSection(s, input);
            setEditing(false);
          }}
        />
      ) : null}

      {open ? (
        <div className="mt-4 space-y-2 border-l-2 border-[#e9e5ff] pl-3">
          {jobs.length === 0 ? (
            <p className={`rounded-[14px] border border-dashed border-[#c9c4d9] px-3 py-3 text-[14px] ${SOFT}`}>0 jobs — add some</p>
          ) : null}
          {jobs.map((job, ji) => (
            <div
              key={job.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#f6f2ff] px-3 py-1.5"
              {...dragProps(`job-${s.id}`, job.id, (fromId) => props.onSetJobs(s, dropOrder(s.jobIds, fromId, job.id), "Order saved"), canWrite && !busy)}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {canWrite ? <Handle label="Drag to reorder" /> : null}
                <span className={`w-5 text-center text-[12px] font-semibold ${SOFT}`}>{ji + 1}</span>
                <span className={`text-[14px] font-semibold ${props.highlight && jobMatches(job, props.highlight) ? "rounded-[6px] bg-[#fff1a8] px-1" : ""}`}>
                  {job.name}
                </span>
                <JobChips job={{ ...job, items: [], description: "x", quickJobEligible: false }} fromGroup={job.homeGroupId !== groupId ? groupName.get(job.homeGroupId) : undefined} />
              </div>
              {canWrite ? (
                <div className="flex items-center gap-2">
                  <Arrow dir="up" label={`Move ${job.name} up`} disabled={busy || ji === 0} onClick={() => props.onSetJobs(s, moveId(s.jobIds, job.id, -1), "Order saved")} />
                  <Arrow
                    dir="down"
                    label={`Move ${job.name} down`}
                    disabled={busy || ji === jobs.length - 1}
                    onClick={() => props.onSetJobs(s, moveId(s.jobIds, job.id, 1), "Order saved")}
                  />
                  <button
                    type="button"
                    className={BTN_STOP}
                    disabled={busy}
                    onClick={() => props.onSetJobs(s, s.jobIds.filter((id) => id !== job.id), `${job.name} removed from ${s.name}`)}
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </div>
          ))}
          {canWrite ? (
            picking ? (
              <JobPicker
                section={s}
                groupId={groupId}
                allJobs={props.allJobs}
                allSectionGroups={props.allSectionGroups}
                groupName={groupName}
                onCancel={() => setPicking(false)}
                onAdd={(ids) => {
                  props.onSetJobs(s, [...s.jobIds, ...ids], `${ids.length} job${ids.length === 1 ? "" : "s"} added to ${s.name}`);
                  setPicking(false);
                }}
              />
            ) : (
              <button type="button" className={`${BTN_ROW} mt-2`} disabled={busy} onClick={() => setPicking(true)} aria-expanded={picking}>
                + Add jobs to section
              </button>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function JobPicker({
  section,
  groupId,
  allJobs,
  allSectionGroups,
  groupName,
  onCancel,
  onAdd,
}: {
  section: JobSection;
  groupId: string;
  allJobs: Job[];
  allSectionGroups: JobsPayload["sectionGroups"];
  groupName: Map<string, string>;
  onCancel: () => void;
  onAdd: (ids: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const rows = allJobs
    .filter((j) => j.status === "active" && !section.jobIds.includes(j.id))
    .filter((j) => !q.trim() || j.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(b.homeGroupId === groupId) - Number(a.homeGroupId === groupId) || a.name.localeCompare(b.name))
    .slice(0, 50);

  return (
    <div className="mt-2 rounded-[20px] border border-[#e9e5ff] bg-[#ffffff] p-4 shadow-[0_16px_32px_-12px_rgba(109,74,255,0.25)]">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <LIcon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[#797588]" />
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a job…"
            aria-label="Find a job"
            className={`${FIELD} py-2.5 pl-10`}
          />
        </div>
        <span className="text-[13px] font-semibold text-[#5427e6]">{picked.length} selected</span>
      </div>
      <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
        {rows.map((j) => {
          const holding = sectionHoldingJob(allSectionGroups, groupId, j.id);
          const disabled = Boolean(holding);
          return (
            <li key={j.id}>
              <label
                className={`flex min-h-[44px] items-center gap-3 rounded-[12px] px-3 ${
                  disabled ? "opacity-50" : "cursor-pointer bg-[#f6f2ff]/60 hover:bg-[#f6f2ff]"
                }`}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#6d4aff]"
                  disabled={disabled}
                  checked={picked.includes(j.id)}
                  onChange={(e) => setPicked((prev) => (e.target.checked ? [...prev, j.id] : prev.filter((x) => x !== j.id)))}
                />
                <span className="flex-1 text-[14px] font-semibold">{j.name}</span>
                <span className={`text-[12px] ${SOFT}`}>
                  {groupName.get(j.homeGroupId)}
                  {holding ? ` · in ${holding.name}` : ""}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={BTN_CANCEL} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={BTN_MAIN} disabled={!picked.length} onClick={() => onAdd(picked)}>
          <LIcon name="check" className="text-[18px]" />
          Add {picked.length} job{picked.length === 1 ? "" : "s"}
        </button>
      </div>
    </div>
  );
}

function InlineName({
  label,
  initial,
  busy,
  onCancel,
  onSave,
}: {
  label: string;
  initial: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (name: string) => void;
}) {
  const [v, setV] = useState(initial);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[20px] border border-[#e9e5ff] bg-[#ffffff] p-4">
      <input autoFocus aria-label={label} placeholder={label} value={v} onChange={(e) => setV(e.target.value)} className={`${FIELD} min-w-[220px] flex-1`} />
      <button type="button" className={BTN_CANCEL} onClick={onCancel} disabled={busy}>
        Cancel
      </button>
      <button type="button" className={BTN_MAIN} disabled={busy || !v.trim()} onClick={() => onSave(v.trim())}>
        Save
      </button>
    </div>
  );
}

function SectionForm({
  title,
  initial,
  busy,
  onCancel,
  onSave,
}: {
  title: string;
  initial: { name: string; description: string; iconKey: string };
  busy: boolean;
  onCancel: () => void;
  onSave: (input: { name: string; description: string; iconKey: string }) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [iconKey, setIconKey] = useState(initial.iconKey);
  const ok = name.trim() && description.trim();
  const keys: string[] = [...JOB_ICON_KEYS];
  if (iconKey && !keys.includes(iconKey)) keys.push(iconKey);
  return (
    <div className="mt-3 space-y-3 rounded-[20px] border border-[#e9e5ff] bg-[#ffffff] p-4">
      <p className="text-[15px] font-semibold">{title}</p>
      <input aria-label="Section name" placeholder="Section name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
      <textarea
        aria-label="Description"
        rows={2}
        placeholder="One plain sentence — shown when someone taps ⓘ while logging."
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        className={`${FIELD} resize-none`}
      />
      <div className="flex flex-wrap gap-2">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            aria-label={`Icon ${k}`}
            aria-pressed={iconKey === k}
            onClick={() => setIconKey(k)}
            className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
              iconKey === k ? "bg-[#e5deff] text-[#5427e6] ring-2 ring-[#6d4aff] ring-offset-2" : "bg-[#f6f2ff] text-[#484556] hover:bg-[#e9e5ff]"
            }`}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{partIconKey(k)}</span>
          </button>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={BTN_CANCEL} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className={BTN_MAIN} disabled={busy || !ok} onClick={() => onSave({ name: name.trim(), description: description.trim(), iconKey })}>
          Save
        </button>
      </div>
    </div>
  );
}
