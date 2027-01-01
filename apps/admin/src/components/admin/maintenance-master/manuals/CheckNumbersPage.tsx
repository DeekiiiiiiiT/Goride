import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { MaintenanceServiceCategory } from "../../../../types/maintenance";
import { approveManualRows, getManual, rejectManual, type ManualDetail, type ManualRow } from "./manualsApi";
import { EditManualRowDrawer } from "./EditManualRowDrawer";
import { everyText } from "./manualsUi";
import { CheckSpecsView } from "./CheckSpecsView";
import { pageListText } from "./specsFormat";
import { BottomBar, CheckHeader, GlassDialog, PagePanel, PagePicker, TEXTAREA, type Crumbs } from "./library/checkUi";
import { MissingVehiclesBanner } from "./library/MissingVehicles";
import { BTN_GLASS, BTN_MAIN, BTN_STOP, Chip, CountryChip, GLASS_SOFT, HEAD, LIcon, LibraryCanvas, SOFT } from "./library/libraryUi";

/**
 * A maintenance note's numbers (docs/stitch/manuals-library-check-dominion, screens 2 and 8): the page on the left,
 * one card per interval on the right. An owner's manual is checked for its specs instead (CheckSpecsView).
 */
type Props = {
  token: string;
  manualId: string;
  modelName: string;
  categories: MaintenanceServiceCategory[];
  canApprove: boolean;
  canEdit: boolean;
  onBack: () => void;
  onChanged: () => void;
  /** Breadcrumb: Library and the maker (the model is onBack). */
  crumbs?: Omit<Crumbs, "onModel">;
};

function severeText(r: ManualRow): string {
  if (r.severe_same_as_normal) return "";
  if (r.severe_interval_km == null && r.severe_interval_months == null) return "";
  return everyText(r.severe_interval_km, r.severe_interval_months, r.severe_interval_km_max, r.severe_interval_months_max);
}

function normalText(r: ManualRow): string {
  // The book prints only a harder-driving figure (「100」): no scheduled change under normal driving.
  if (r.interval_km == null && r.interval_months == null && (r.severe_interval_km != null || r.severe_interval_months != null)) {
    return "No scheduled change";
  }
  if (r.first_interval_km != null || r.first_interval_months != null) {
    const first = everyText(r.first_interval_km, r.first_interval_months).replace(/^Every /, "");
    return `First at ${first}, then ${everyText(r.interval_km, r.interval_months, r.interval_km_max, r.interval_months_max).toLowerCase()}`;
  }
  return everyText(r.interval_km, r.interval_months, r.interval_km_max, r.interval_months_max) + (r.interval_is_guide ? ", as a guide" : "");
}

export function CheckNumbersPage({ token, manualId, modelName, categories, canApprove, canEdit, onBack, onChanged, crumbs }: Props) {
  const [detail, setDetail] = useState<ManualDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState<number | null>(null);
  const [editing, setEditing] = useState<ManualRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [approveAllOpen, setApproveAllOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await getManual(token, manualId);
      setDetail(d);
      setLoadError("");
      setPage((p) => p ?? (d.rows.find((r) => r.evidence_page)?.evidence_page ?? d.progress.page_from));
    } catch (e: unknown) {
      setLoadError(e instanceof Error ? e.message : "This manual could not be loaded.");
    }
  }, [token, manualId]);

  useEffect(() => {
    void load();
  }, [load]);

  const pages = useMemo(() => {
    if (!detail) return [];
    // Only the pages this document was told to read (DOC-03).
    const listed = (detail.manual.pages ?? []).filter((p) => Number.isInteger(p));
    if (listed.length) return [...new Set(listed)].sort((a, b) => a - b);
    const out: number[] = [];
    for (let p = detail.progress.page_from; p <= detail.progress.page_to; p += 1) out.push(p);
    return out;
  }, [detail]);

  const rows = detail?.rows ?? [];
  const onPage = rows.filter((r) => r.evidence_page === page);
  const approved = rows.filter((r) => r.status === "active").length;
  const left = rows.filter((r) => r.status !== "active");
  const certainLeft = left.filter((r) => !r.needs_checking);
  const readOnly = detail?.manual.status === "checked" && left.length === 0;

  const approveOne = async (id: string) => {
    setBusy(true);
    try {
      const res = await approveManualRows(token, manualId, { rule_ids: [id] });
      if (res.message) toast.message(res.message);
      await load();
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "That row could not be approved.");
    } finally {
      setBusy(false);
    }
  };

  const approveAll = async () => {
    setBusy(true);
    try {
      const res = await approveManualRows(token, manualId, { all: true });
      toast.success(
        `${res.approved ?? 0} number${res.approved === 1 ? "" : "s"} approved.${
          res.skipped_uncertain ? ` ${res.skipped_uncertain} left for you to check.` : ""
        }`,
      );
      setApproveAllOpen(false);
      await load();
      onChanged();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The numbers could not be approved.");
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (reason.trim().length < 10) return;
    setBusy(true);
    try {
      await rejectManual(token, manualId, reason.trim());
      toast.success("Manual rejected. Its numbers were not used.");
      setRejectOpen(false);
      onChanged();
      onBack();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The manual could not be rejected.");
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <LibraryCanvas>
        <button type="button" className={BTN_GLASS} onClick={onBack}>
          <LIcon name="arrow_back" className="text-[18px]" />
          {modelName}
        </button>
        <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#e11d48]">{loadError}</p>
        <button type="button" className={BTN_GLASS} onClick={() => void load()}>
          Try again
        </button>
      </LibraryCanvas>
    );
  }
  if (!detail || page == null) {
    return (
      <LibraryCanvas>
        <p className={`text-[14px] ${SOFT}`}>Loading the numbers…</p>
      </LibraryCanvas>
    );
  }
  // An owner's manual is checked for its specs; a schedule for its numbers.
  if (detail.manual.doc_type === "owners_manual" && (detail.specs ?? []).length) {
    return (
      <CheckSpecsView
        token={token}
        detail={detail}
        modelName={modelName}
        canApprove={canApprove}
        canEdit={canEdit}
        onBack={onBack}
        crumbs={crumbs}
        onChanged={async () => {
          await load();
          onChanged();
        }}
      />
    );
  }

  const m = detail.manual;
  const total = rows.length;
  const offset = Number(detail.manual.page_offset ?? 0);
  const printed = (p: number) => (p - offset >= 1 ? String(p - offset) : `Front page ${p}`);

  return (
    <div className="relative mt-4 overflow-hidden rounded-[32px] bg-gradient-to-br from-[#f4f1ff] via-[#fcf8ff] to-[#fff4ec] p-6 text-[#1a1837] lg:p-8" data-testid="mm-check-numbers">
      <div className="pointer-events-none absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full bg-[#7c5cff]/[0.14] blur-3xl" />
      <div className="pointer-events-none absolute -right-24 top-60 h-[380px] w-[380px] rounded-full bg-[#ff7a59]/[0.10] blur-3xl" />
      <div className="relative space-y-6">
        <CheckHeader
          modelName={modelName}
          kind="schedule"
          title={readOnly ? "The numbers" : "Check the numbers"}
          line={
            <>
              <span>{m.title}</span>
              <CountryChip market={m.market} />
              <Chip tone="violet">pages {m.printed_pages?.length ? pageListText(m.printed_pages) : `${m.page_from}–${m.page_to}`}</Chip>
            </>
          }
          done={approved}
          total={total}
          needChecking={left.length - certainLeft.length}
          crumbs={{ ...crumbs, onModel: onBack }}
        />

        {!readOnly ? (
          <section className={`${GLASS_SOFT} sticky top-2 z-30 flex flex-wrap items-center gap-3 p-4`} data-testid="mm-numbers-bulk">
            <p className={`flex min-w-[240px] flex-1 items-center gap-2 text-[13px] ${SOFT}`}>
              <LIcon name="verified_user" className="text-[20px] text-[#6d4aff]" />
              Approved numbers replace Roam policy for every {modelName} right away. Numbers that need checking are never approved in bulk.
            </p>
            {canApprove ? (
              <button type="button" className={BTN_STOP} onClick={() => setRejectOpen(true)} disabled={busy}>
                <LIcon name="cancel" className="text-[18px]" />
                Reject this manual
              </button>
            ) : null}
            <button type="button" className={BTN_GLASS} onClick={onBack}>
              Save and finish later
            </button>
            {canApprove ? (
              <button type="button" className={BTN_MAIN} onClick={() => setApproveAllOpen(true)} disabled={busy || certainLeft.length === 0} data-testid="mm-approve-sure">
                Approve all {certainLeft.length} Roam is sure of
                <LIcon name="arrow_forward" className="text-[18px]" />
              </button>
            ) : null}
          </section>
        ) : null}

        <MissingVehiclesBanner
          token={token}
          manualId={manualId}
          gaps={detail.missing_vehicles ?? []}
          canEdit={canEdit}
          pageLabel={printed}
          onAdded={async () => {
            await load();
            onChanged();
          }}
        />

        <PagePicker pages={pages} page={page} hasValues={(p) => rows.some((r) => r.evidence_page === p)} label={printed} onPick={setPage} />

        <div className="grid gap-6 lg:grid-cols-[45fr_55fr]">
          <PagePanel token={token} manualId={manualId} page={page} pages={pages} label={printed} onPick={setPage} />

          <section className="space-y-3">
            {onPage.length === 0 ? (
              <div className={`${GLASS_SOFT} p-6 text-[14px] ${SOFT}`}>Roam found no maintenance numbers on this page.</div>
            ) : (
              <ul className="space-y-3">
                {onPage.map((r) => {
                  const isApproved = r.status === "active";
                  const sev = severeText(r);
                  const unsure = r.needs_checking && !isApproved;
                  return (
                    <li
                      key={r.id}
                      className={`${GLASS_SOFT} p-5 ${unsure ? "border-l-4 border-[#ffb020] shadow-[0_18px_36px_-12px_rgba(255,176,32,0.45)]" : ""}`}
                      data-testid="mm-check-row"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className={`${HEAD} text-[19px] font-bold`}>{r.part_name ?? r.task_name ?? "Not matched to a part"}</span>
                            {isApproved ? (
                              <Chip tone="mint" icon="check">Approved</Chip>
                            ) : unsure ? (
                              <Chip tone="amber" icon="warning">Needs checking</Chip>
                            ) : (
                              <Chip tone="violet">Found on page {r.printed_page ?? r.evidence_page}</Chip>
                            )}
                          </p>
                          {/* The printed line, so "Engine oil (Except turbo)" and "(Turbo)" can be told apart. */}
                          {r.task_name && r.task_name !== r.part_name ? <p className={`text-[13px] ${SOFT}`}>As printed: {r.task_name}</p> : null}
                        </div>
                        {!isApproved && (canEdit || canApprove) ? (
                          <div className="flex gap-2">
                            {canEdit ? (
                              <button type="button" className={`${BTN_GLASS} min-h-[40px] px-4 py-1.5`} onClick={() => setEditing(r)}>
                                Edit
                              </button>
                            ) : null}
                            {canApprove && !r.needs_checking ? (
                              <button
                                type="button"
                                className={`${BTN_MAIN} min-h-[40px] px-4 py-1.5`}
                                disabled={busy || !r.component_id}
                                onClick={() => void approveOne(r.id)}
                              >
                                <LIcon name="check" className="text-[18px]" />
                                Approve
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      {r.needs_checking && r.draft_note && !isApproved ? (
                        <p className="mt-3 flex items-start gap-2 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] text-[#b45309]">
                          <LIcon name="info" className="text-[18px]" />
                          {r.draft_note}
                        </p>
                      ) : null}
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <div className="rounded-2xl bg-[#f6f2ff] p-4">
                          <p className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>Normal driving</p>
                          <p className="mt-1 text-[15px] font-semibold">{normalText(r)}</p>
                        </div>
                        <div className="rounded-2xl bg-[#f6f2ff] p-4">
                          <p className={`text-[11px] font-bold uppercase tracking-wider ${SOFT}`}>Harder driving</p>
                          <p className="mt-1 text-[15px] font-semibold">
                            {r.severe_same_as_normal ? "Same as normal (the manual gives one figure)" : sev || "—"}
                          </p>
                        </div>
                      </div>
                      {isApproved || unsure ? <p className={`mt-3 text-[13px] ${SOFT}`}>Found on page {r.printed_page ?? r.evidence_page}</p> : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {readOnly ? (
          <BottomBar text={`Every ${modelName} uses these numbers.`}>
            <button type="button" className={BTN_GLASS} onClick={onBack}>
              <LIcon name="arrow_back" className="text-[18px]" />
              Back to the model
            </button>
          </BottomBar>
        ) : null}
      </div>

      {approveAllOpen ? (
        <GlassDialog
          badge="approve"
          title={`Approve ${certainLeft.length} numbers?`}
          line={`Every ${modelName} switches to them now.`}
          onClose={() => setApproveAllOpen(false)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setApproveAllOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className={BTN_MAIN} onClick={() => void approveAll()} disabled={busy}>
                <LIcon name="check_circle" className="text-[20px]" />
                Approve {certainLeft.length}
              </button>
            </>
          }
        >
          {left.length > certainLeft.length ? (
            <p className="flex items-center gap-3 rounded-2xl bg-[#fff3d6] px-4 py-3 text-[14px] font-semibold text-[#b45309]">
              <LIcon name="auto_awesome" className="text-[20px]" />
              {left.length - certainLeft.length} that need checking are left for you to check one by one.
            </p>
          ) : null}
        </GlassDialog>
      ) : null}

      {rejectOpen ? (
        <GlassDialog
          badge="reject"
          title="Reject this manual?"
          line={`None of its numbers will be used. Every ${modelName} keeps what it has now.`}
          onClose={() => setRejectOpen(false)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setRejectOpen(false)} disabled={busy}>
                Keep it
              </button>
              <button type="button" className={BTN_STOP} onClick={() => void reject()} disabled={busy || reason.trim().length < 10}>
                Reject
              </button>
            </>
          }
        >
          <label className="block text-[14px] font-semibold">
            Why?
            <textarea className={TEXTAREA} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: wrong car, these are the Japan figures" />
          </label>
          <p className={`mt-1 text-[13px] ${SOFT}`}>At least 10 characters.</p>
        </GlassDialog>
      ) : null}

      <EditManualRowDrawer
        open={Boolean(editing)}
        token={token}
        manualId={manualId}
        manualTitle={m.title}
        row={editing}
        categories={categories}
        canApprove={canApprove}
        onClose={() => setEditing(null)}
        onSaved={(id, approve) => {
          setEditing(null);
          if (approve) void approveOne(id);
          else void load();
        }}
      />
    </div>
  );
}
