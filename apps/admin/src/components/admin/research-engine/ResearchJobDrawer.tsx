/**
 * S1 request drawer — Stitch screens 2 (Roam found), 3 (browser check), 4 (two makers disagree) and 18 (phone sheet).
 * Keep / Drop / Add: docs/research-engine-audit.md §4b. Every value comes from the job, its proposals and the page
 * reads the engine saved; nothing about who asked, when, or how many (RE-23).
 */
import { ManualBadge } from "../vehicle-catalog/ManualBadge";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  researchApi,
  type BrowserCheckAnswersPayload,
  type PartProposal,
  type QuestionAnswer,
  type ResearchJobDetail,
  type SavedPageRow,
  type SpecProposal,
} from "../../../services/researchEngineService";
import { AnsweredLine, QuestionCard } from "./QuestionCard";
import { patchPendingPartsGroup, type PendingPartsQueueGroup } from "../../../services/pendingPartsCatalogService";
import { AddedPickPartPanel } from "../vehicle-catalog/pending-parts/AddedPickPartPanel";
import { SavedPageOverlay } from "./SavedPageOverlay";
import { useAuth } from "../../auth/AuthContext";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { picturesForNumbers, type PartPicture } from "../part-pictures/partPicturesApi";
import {
  AI_LINE,
  PartPictureFrame,
  PartPictureOverlay,
  PictureButtons,
  PictureStatePill,
  pictureWord,
  plainDay as pictureDay,
  usePictureActions,
  waitingLine,
} from "../part-pictures/PartPictureBits";
import {
  D_CARD,
  D_MONO,
  D_MUTED,
  D_TXT,
  DIcon,
  PartsButton,
  RE_LABEL,
  RE_SOFT,
  ReDrawer,
  RePill,
  ReSavedText,
  ReSection,
  ReSkeleton,
  ReStatePill,
} from "./ReKit";
import {
  buildDates,
  buildRange,
  EMPTY_ROW_DATES,
  missingRanges,
  monthIndexText,
  rangesCoverBuild,
  rowCheck,
  rowSpan,
  type CheckPosition,
  type RowCheck,
  type RowDates,
  MONTHS,
  catalogueVersionRow,
  checkPositions,
  catalogueEngineCode,
  partFinder,
  specFinder,
  anyPageLinkOk,
  carLabel,
  howSureLine,
  keptSources,
  placeLabel,
  proposalChecks,
  partNameOnly,
  proposalConfirmed,
  specConfirmed,
  readOnLabel,
  siteName,
  statePill,
  closedNoteOf,
  shortDate,
  type StatePill,
} from "./researchModel";

export type DrawerOutcome = { message: string; undoJobId?: string };

type Props = {
  token: string;
  jobId: string | null;
  /** The pending request group this row stands for, when a fleet asked (hand actions live on it). */
  group?: PendingPartsQueueGroup | null;
  /** Fallback title + car while the job loads, or for a request with no research job. */
  fallbackTitle?: string;
  fallbackCar?: string;
  browserChecks?: { open: number; max: number } | null;
  onClose: () => void;
  onChanged: (outcome?: DrawerOutcome) => void;
};

export function ResearchJobDrawer({ token, jobId: jobIdProp, group, fallbackTitle, fallbackCar, browserChecks, onClose, onChanged }: Props) {
  // Saved pages (docs/saved-page-parts-audit.md S1 / S5): "Check this part" may open another job in this same drawer.
  const [jobOverride, setJobOverride] = useState<string | null>(null);
  const { role } = useAuth();
  // Look-only staff see what Roam found and no buttons. The server refuses them too.
  const canWrite = dominionCan(role, "catalog.write");
  useEffect(() => setJobOverride(null), [jobIdProp]);
  const jobId = jobOverride ?? jobIdProp;
  const [savedPageOpen, setSavedPageOpen] = useState(false);
  const [detail, setDetail] = useState<ResearchJobDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  // Answers teach Roam §5.2: "Or check it on the website step by step", and the answered card.
  const [stepsOpen, setStepsOpen] = useState(false);
  const [answered, setAnswered] = useState<SavedPageRow | null>(null);
  const open = Boolean(jobId || group);

  const load = useCallback(async () => {
    if (!jobId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    try {
      setDetail(await researchApi.job(token, jobId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load this item");
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [token, jobId]);

  useEffect(() => {
    setEditing(false);
    setPicking(false);
    setStepsOpen(false);
    setAnswered(null);
    void load();
  }, [load]);

  // Answers teach Roam §5.2 (Stitch screens 8–9): a check that carries a question opens on the question card.
  const question = detail?.question ?? null;
  const questionMode = Boolean(question && detail?.job.state === "browser_check" && !stepsOpen);
  async function answerQuestion(a: QuestionAnswer) {
    if (!question) return;
    const reply = await researchApi.answerQuestion(token, question.savedPageId, question.lineNo, a);
    const row = (reply.result?.rows ?? []).find((r) => r.lineNo === question.lineNo) ?? null;
    if (row?.question?.answer === "yes") {
      setAnswered(row);
      onChanged({ message: `Saved ${itemName} for ${carName}.` });
      return;
    }
    if (row?.question?.answer === "no") {
      // A plain browser check now: the usual steps.
      setStepsOpen(true);
      onChanged({ message: `${itemName} is a browser check.` });
    }
    // Still something to ask (the part is settled, the place isn't): the card shows the next question.
    await load();
  }

  const job = detail?.job ?? null;
  const itemName = detail?.spec?.label || fallbackTitle || partNameOnly(detail?.partType?.name) || "Part";
  const place = placeLabel(job?.fit_descriptor);
  const carName = detail?.car ? carLabel(detail.car) : fallbackCar || "";
  const openConflict = (detail?.conflicts ?? []).find((c) => !c.closed_at) ?? null;
  const closedNote = closedNoteOf(job?.state ?? null, job?.last_error ?? null);
  const basePill = statePill(job?.state ?? null, Boolean(openConflict), closedNote, detail?.proposals?.find((p) => p.trust_route)?.trust_route);
  const readAt = useMemo(() => new Map((detail?.reads ?? []).map((r) => [r.id, r.read_at])), [detail]);

  const shownProposals = useMemo(() => {
    const all = detail?.proposals ?? [];
    const live = all.filter((p) => p.status !== "rejected");
    return live.length ? live : [];
  }, [detail]);
  const reviewProposal = shownProposals.find((p) => p.status === "open") ?? null;

  // S2 part pictures: the picture of each number this job added; every 10 s while one is being made.
  const [pictures, setPictures] = useState<{ aiOn: boolean; byNumber: Map<string, PartPicture | null> }>({ aiOn: false, byNumber: new Map() });
  const addedNumbers = useMemo(
    () => shownProposals.filter((p) => p.status === "promoted" && p.part_number).map((p) => String(p.part_number)),
    [shownProposals],
  );
  const loadPictures = useCallback(async () => {
    if (!addedNumbers.length) return;
    try {
      const r = await picturesForNumbers(addedNumbers);
      setPictures({ aiOn: r.aiPicturesOn, byNumber: new Map(r.items.map((i) => [i.number, i.picture])) });
    } catch {
      // Pictures are extra: the card shows as before.
    }
  }, [addedNumbers]);
  useEffect(() => {
    void loadPictures();
  }, [loadPictures]);
  const pictureMaking = [...pictures.byNumber.values()].some((p) => p?.status === "being_made");
  useEffect(() => {
    if (!pictureMaking) return;
    const t = window.setInterval(() => void loadPictures(), 10_000);
    return () => window.clearInterval(t);
  }, [pictureMaking, loadPictures]);
  const setPicture = (picture: PartPicture) =>
    setPictures((cur) => {
      const next = new Map(cur.byNumber);
      for (const [n, p] of next) if (p?.id === picture.id) next.set(n, picture);
      return { ...cur, byNumber: next };
    });
  const openSpec = (detail?.specProposals ?? []).find((p) => p.status === "open") ?? null;
  const promotedSpec = (detail?.specProposals ?? []).find((p) => p.status === "promoted") ?? null;

  async function run(label: string, fn: () => Promise<unknown>, outcome?: DrawerOutcome, close = true) {
    setBusy(true);
    try {
      await fn();
      onChanged(outcome ?? { message: label });
      if (close) onClose();
      else await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  const pill: StatePill = answered
    ? { label: "Added", tone: "green", icon: "check" }
    : questionMode
      ? { label: "Needs you", tone: "amber", icon: "help" }
      : basePill;
  const header = (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={`pdb-head truncate text-[22px] font-bold tracking-tight md:text-[26px] ${D_TXT}`} data-testid="drawer-title">
          {itemName}
        </h2>
        {job ? <ReStatePill pill={pill} testId="drawer-state-pill" /> : null}
      </div>
      <p className={`mt-0.5 truncate text-[13px] ${D_MUTED}`}>{[carName, place].filter(Boolean).join(" · ")}</p>
      <ManualBadge carId={detail?.car?.id} />
    </div>
  );

  // ---------------------------------------------------------------- footers
  const state = job?.state ?? null;
  const groupOpen = Boolean(group && !group.groupId.startsWith("legacy:") && group.status !== "resolved");
  const handOnly = !jobId || (state === "added" && shownProposals.length === 0 && !promotedSpec);

  let footer: ReactNode = null;
  if (state === "browser_check" && detail) {
    footer = null; // the browser-check card carries its own sticky footer (below)
  } else if (openConflict) {
    footer = null;
  } else if (state === "needs_review" && (reviewProposal || openSpec)) {
    // NR-03: one click adds only an answer Roam proved on a trusted site; a guess is never one click from the catalogue.
    const proven = reviewProposal
      ? proposalConfirmed(reviewProposal) || (reviewProposal.evidence_read_ids ?? []).length > 0
      : specConfirmed(openSpec!);
    footer = (
      <>
        {!proven ? (
          <span className={`text-[13px] ${D_MUTED}`} data-testid="unproven-note">
            Roam couldn&apos;t prove this on a trusted site. Check it before adding.
          </span>
        ) : (
        <PartsButton
          variant="primary"
          className="w-full"
          disabled={busy}
          data-testid="looks-right"
          onClick={() =>
            reviewProposal
              ? void run("Added", () => researchApi.looksRight(token, jobId!, reviewProposal.id), {
                  message: `Added ${itemName}${reviewProposal.part_number ? ` (${reviewProposal.part_number})` : ""} for ${carName}.`,
                })
              : void run("Added", () => researchApi.approveSpec(token, openSpec!.id), {
                  message: `Added ${itemName} ${openSpec!.value}${openSpec!.unit ? ` ${openSpec!.unit}` : ""} for ${carName}.`,
                })
          }
        >
          <DIcon name="check" className="text-[16px]" /> Looks right — add it
        </PartsButton>
        )}
        <PhoneMore>
          {reviewProposal ? (
            <PartsButton variant="secondary" disabled={busy} onClick={() => setEditing((v) => !v)} data-testid="edit-and-add">
              Edit and add
            </PartsButton>
          ) : null}
          <PartsButton variant="secondary" disabled={busy} onClick={() => void run("Researching again", () => researchApi.retry(token, jobId!), { message: `${itemName} is back in the queue.` })}>
            Research again
          </PartsButton>
          <PartsButton variant="danger" disabled={busy} data-testid="couldnt-find" onClick={() => void run("Couldn't find", () => researchApi.notFound(token, jobId!), { message: `${itemName} marked Couldn't find.` })}>
            Couldn&apos;t find it
          </PartsButton>
        </PhoneMore>
      </>
    );
  } else if (state === "auto_added") {
    footer = (
      <>
        <span className={`text-[13px] ${D_MUTED}`}>{detail?.proposals?.some((p) => p.trust_route === "owner_browser") ? "From the page you saved." : "It was already on file."}</span>
        <PartsButton variant="danger" disabled={busy} data-testid="undo-auto-add" onClick={() => void run("Undone", () => researchApi.undo(token, jobId!), { message: `Undone. ${itemName} is back for review.` })}>
          Undo
        </PartsButton>
      </>
    );
  } else if (state === "queued" || state === "browser_check_queued") {
    footer = (
      <PartsButton variant="secondary" disabled={busy} data-testid="research-next" onClick={() => void run("Next", () => researchApi.researchNext(token, jobId!), { message: `${itemName} moves to the front of the queue.` }, false)}>
        <DIcon name="vertical_align_top" className="text-[16px]" /> Research next
      </PartsButton>
    );
  } else if (state === "not_found" || state === "failed") {
    footer = (
      <PartsButton variant="secondary" disabled={busy} onClick={() => void run("Again", () => researchApi.retry(token, jobId!), { message: `${itemName} is back in the queue.` })}>
        <DIcon name="refresh" className="text-[16px]" /> Research again
      </PartsButton>
    );
  }

  // Hand actions on the fleet request (live since 412399b0); no robot buttons on hand-added requests.
  const groupFooter =
    groupOpen && !openConflict && state !== "browser_check" && state !== "auto_added" ? (
      picking ? null : (
        <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="group-actions">
          <PartsButton variant="secondary" disabled={busy} data-testid="added-pick-part-open" onClick={() => setPicking(true)}>
            Added — pick the part
          </PartsButton>
          <div className="flex gap-2">
            <PartsButton
              variant="danger"
              disabled={busy}
              onClick={() => void run("Can't find", () => patchPendingPartsGroup(token, group!.groupId, { action: "cant_find" }), { message: `${itemName} marked Can't find.` })}
            >
              Can&apos;t find it
            </PartsButton>
            <PartsButton
              variant="primary"
              disabled={busy}
              onClick={() => void run("Looking", () => patchPendingPartsGroup(token, group!.groupId, { action: "looking" }), { message: `${itemName} marked as looking.` })}
            >
              Mark as looking
            </PartsButton>
          </div>
        </div>
      )
    ) : null;

  const footerNode = canWrite && (footer || groupFooter) ? (
    <div className="flex w-full flex-col gap-3">
      {footer ? <div className="flex w-full flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">{footer}</div> : null}
      {groupFooter}
    </div>
  ) : undefined;

  const savedPageCarId = detail?.job.vehicle_catalog_id ?? null;
  return (
    <>
    <ReDrawer open={open} onClose={savedPageOpen ? () => undefined : onClose} header={header} footer={state === "browser_check" ? undefined : footerNode} testId="research-drawer">
      {loading && !detail ? <ReSkeleton rows={3} /> : null}

      {picking && group ? (
        <AddedPickPartPanel
          accessToken={token}
          groupId={group.groupId}
          onCancel={() => setPicking(false)}
          onDone={() => {
            setPicking(false);
            onChanged({ message: `${itemName} answered with a part on file.` });
            onClose();
          }}
        />
      ) : null}

      {detail && openConflict ? (
        <MakersDisagree
          detail={detail}
          conflictId={openConflict.id}
          proposalIds={openConflict.proposal_ids}
          readAt={readAt}
          busy={busy}
          canWrite={canWrite}
          onPick={(p) =>
            void run("Picked", () => researchApi.resolveConflict(token, openConflict.id, { resolution: "picked", proposalId: p.id }), {
              message: `Added ${itemName} (${p.brand} ${p.part_number}) for ${carName}. The other number is set aside.`,
            })
          }
          onNeither={() =>
            void run("Neither", () => researchApi.resolveConflict(token, openConflict.id, { resolution: "both_wrong" }), {
              message: `Neither number added. ${itemName} marked Couldn't find.`,
            })
          }
        />
      ) : null}

      {detail && answered ? (
        <div className="flex flex-col gap-4" data-testid="drawer-answered">
          <AnsweredLine row={{ ...answered, question: answered.question! }} />
          <PartsButton variant="primary" className="!min-h-[44px] w-full" onClick={onClose} data-testid="drawer-answered-done">
            Done
          </PartsButton>
        </div>
      ) : null}

      {detail && !answered && !openConflict && questionMode && question ? (
        <div className="flex flex-col gap-4" data-testid="drawer-question">
          <p className={`flex items-center gap-2 text-[14px] ${D_MUTED}`}>
            <DIcon name="language" className="text-[18px]" />
            From your saved page{question.domain ? ` · ${question.domain}` : ""} · {shortDate(question.readAt)}
          </p>
          <QuestionCard
            row={{ ...question, question: question.question }}
            canAnswer={role === "platform_owner"}
            onAnswer={answerQuestion}
          />
          {canWrite ? <PartsButton variant="secondary" className="!min-h-[44px] w-full" onClick={() => setStepsOpen(true)} data-testid="drawer-question-steps">
            <DIcon name="open_in_new" className="text-[18px]" /> Or check it on the website step by step
          </PartsButton> : null}
          {browserChecks ? (
            <p className={`text-[13px] ${D_MUTED}`}>
              Browser checks open: {browserChecks.open} · a check left for 30 days closes as Couldn&apos;t find.
            </p>
          ) : null}
        </div>
      ) : null}

      {detail && !answered && !openConflict && state === "browser_check" && !questionMode ? !canWrite ? (
        <p className={`${D_CARD} p-5 text-[14px] ${D_MUTED}`} data-testid="drawer-look-only">Somebody has to check this one on the website.</p>
      ) : (
        <BrowserCheckCard
          detail={detail}
          itemName={itemName}
          browserChecks={browserChecks ?? null}
          busy={busy}
          onConfirm={(payload) =>
            void run("Confirmed", () => researchApi.confirmBrowserCheckAnswers(token, jobId!, payload), {
              message: `Confirmed ${itemName} for ${carName} from your browser check.`,
            })
          }
          onNotOnPage={() =>
            void run("Not on page", () => researchApi.notOnPage(token, jobId!), { message: `${itemName} marked Couldn't find.` })
          }
          onUseSavedPage={detail.job.job_type === "part" && detail.job.vehicle_catalog_id ? () => setSavedPageOpen(true) : undefined}
        />
      ) : null}

      {detail && !openConflict && state !== "browser_check" ? (
        <>
          {shownProposals.length > 0 ? (
            <ReSection title="Roam found">
              {shownProposals.map((p) => (
                <RoamFoundCard
                  key={p.id}
                  p={p}
                  carName={carName}
                  chassis={detail.car?.chassis_code ?? null}
                  readAt={readAt}
                  picture={
                    p.status === "promoted" && p.part_number && (pictures.aiOn || pictures.byNumber.get(String(p.part_number)))
                      ? { value: pictures.byNumber.get(String(p.part_number)) ?? null, onChanged: setPicture }
                      : undefined
                  }
                />
              ))}
            </ReSection>
          ) : null}
          {openSpec || promotedSpec ? (
            <ReSection title="Roam found">
              <SpecFoundCard p={(openSpec ?? promotedSpec)!} carName={carName} readAt={readAt} />
            </ReSection>
          ) : null}
          {reviewProposal ? (
            <ReSection title="Checks">
              <div className={`${D_CARD} flex flex-col gap-1 p-2`} data-testid="checks-list">
                {proposalChecks(reviewProposal).map((row) => (
                  <div key={row.label} className="flex items-center gap-2 rounded-[20px] px-4 py-2">
                    {row.ok ? (
                      <DIcon name="check_circle" filled className="text-[18px] text-[var(--pdb-ok)]" />
                    ) : (
                      <span className="flex h-[18px] w-[18px] items-center justify-center" data-testid="check-amber-dot">
                        <span className="h-2.5 w-2.5 rounded-full bg-[var(--pdb-warn)]" />
                      </span>
                    )}
                    <span className={`text-[14px] ${D_TXT}`}>{row.label}</span>
                  </div>
                ))}
              </div>
            </ReSection>
          ) : null}
          {editing && reviewProposal ? (
            <EditAndAdd
              p={reviewProposal}
              itemName={itemName}
              busy={busy}
              onCancel={() => setEditing(false)}
              onSave={(body) =>
                void run("Added", () => researchApi.editAndAdd(token, jobId!, body), {
                  message: `Added ${itemName} (${body.partNumber}) for ${carName}.`,
                })
              }
            />
          ) : null}
          {shownProposals.length === 0 && !openSpec && !promotedSpec && !handOnly ? (
            <div className={`${D_CARD} p-5 text-[14px] ${D_MUTED}`} data-testid="nothing-found-yet">
              {closedNote
                ? `Closed: ${closedNote}.`
                : state === "not_found" || state === "failed"
                ? "Roam didn't find a trusted catalogue that lists this."
                : state === "added"
                  ? "Added. Nothing more to do."
                  : "Roam hasn't found anything yet."}
            </div>
          ) : null}
          {handOnly && !picking ? (
            <p className={`text-center text-[13px] ${D_MUTED}`} data-testid="drawer-hand-added">
              {state === "added" ? "Added by hand. Nothing more to do." : "No research for this one. Answer it by hand below."}
            </p>
          ) : null}
        </>
      ) : null}
    </ReDrawer>
    {savedPageOpen && savedPageCarId ? (
      <SavedPageOverlay
        token={token}
        carId={savedPageCarId}
        carLabel={[detail?.car ? `${detail.car.make} ${detail.car.model}` : carName, detail?.car?.chassis_code].filter(Boolean).join(" · ")}
        jobId={jobId}
        owner={role === "platform_owner"}
        onClose={() => setSavedPageOpen(false)}
        onChanged={() => {
          onChanged();
          void load();
        }}
        onCheckPart={(nextJobId) => {
          setSavedPageOpen(false);
          if (nextJobId === jobId) void load();
          else setJobOverride(nextJobId);
        }}
      />
    ) : null}
    </>
  );
}

// ------------------------------------------------------------------ Screen 2: Roam found

/** S2: picture tile beside the number (Stitch screen 5), its state line, and Remake / Hide from Fleet / Show in Fleet. */
function useCardPicture(slot: { value: PartPicture | null; onChanged: (p: PartPicture) => void } | undefined) {
  const [open, setOpen] = useState(false);
  const actions = usePictureActions((p) => slot?.onChanged(p));
  if (!slot) return null;
  const picture = slot.value;
  const icon = "category";
  const word = pictureWord(picture);
  const line = !picture
    ? "No picture yet"
    : picture.status === "made" || picture.status === "hidden"
      ? [AI_LINE, pictureDay(picture.madeAt)].filter(Boolean).join(" · ")
      : picture.status === "being_made"
        ? "Making the picture"
        : picture.status === "waiting"
          ? waitingLine(picture.waitingReason)
          : "The picture couldn't be made";
  const buttons = picture ? (
    <PictureButtons
      picture={picture}
      busy={actions.busy}
      onRemake={() => actions.askRemake(picture)}
      onHide={() => void actions.hide(picture)}
      onShow={() => void actions.show(picture)}
    />
  ) : null;
  return {
    tile: (
      <PartPictureFrame picture={picture} size={112} icon={icon} onOpen={picture?.url ? () => setOpen(true) : undefined} />
    ),
    state: (
      <div className="flex flex-wrap items-center gap-2" data-testid="card-picture-state">
        {word ? <PictureStatePill word={word} /> : null}
        <span className={`text-[13px] ${D_MUTED}`}>{line}</span>
        {picture?.status === "hidden" ? <span className={`w-full text-[13px] ${D_MUTED}`}>Roam Fleet doesn&apos;t show this picture.</span> : null}
      </div>
    ),
    footer: (
      <>
        {buttons ? <div data-testid="card-picture-buttons">{buttons}</div> : null}
        {actions.error ? <p className="text-[13px] text-[var(--pdb-danger)]">{actions.error}</p> : null}
        {actions.confirm}
        {open && picture ? <PartPictureOverlay picture={picture} onClose={() => setOpen(false)} actions={buttons} /> : null}
      </>
    ),
  };
}

function RoamFoundCard({
  p,
  carName,
  chassis,
  readAt,
  picture,
}: {
  p: PartProposal;
  carName: string;
  chassis: string | null;
  readAt: Map<string, string>;
  picture?: { value: PartPicture | null; onChanged: (p: PartPicture) => void };
}) {
  const [showText, setShowText] = useState(false);
  const pic = useCardPicture(picture);
  const kept = keptSources(p);
  const first = kept[0];
  const confirmed = proposalConfirmed(p);
  const place = placeLabel(p.position_key);
  const fit = [carName, place, chassis ? `frame ${chassis}` : null].filter(Boolean).join(" · ");
  const firstRead = first?.readId ? readAt.get(first.readId) : undefined;
  return (
    <div className={`${D_CARD} flex flex-col gap-4 p-6`} data-testid="roam-found-card">
      <div className="flex items-start gap-4">
        {pic?.tile}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {pic?.state}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-[18px] font-semibold tracking-tight ${D_MONO} ${D_TXT}`} data-testid="found-number">
              {[p.brand, p.part_number].filter(Boolean).join(" ")}
            </span>
            {p.status === "promoted" ? (
              <RePill tone="green" icon="check">Added</RePill>
            ) : confirmed ? (
              <RePill tone="green" icon="check">Confirmed</RePill>
            ) : (
              <RePill tone="amber">Needs checking</RePill>
            )}
          </div>
        </div>
      </div>
      <div className={`rounded-[20px] p-4 ${RE_SOFT}`}>
        <p className={`text-[14px] ${D_TXT}`}>
          <span className={`font-medium ${D_MUTED}`}>Fits:</span> {fit}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {kept.length ? (
            kept.map((s) => (
              <span
                key={`${s.domain}-${s.readId}`}
                className={`inline-flex items-center gap-1.5 rounded-[12px] bg-[var(--pdb-raised)] px-2 py-1 text-[13px] ${D_MONO} ${D_TXT}`}
                data-testid="found-site"
              >
                <DIcon name="language" className="text-[14px] text-[var(--pdb-accent)]" />
                {s.domain}
              </span>
            ))
          ) : (
            <span className={`text-[13px] ${D_MUTED}`}>No page saved</span>
          )}
          {firstRead ? <span className={`text-[13px] ${D_MUTED}`}>{readOnLabel(firstRead)}</span> : null}
        </div>
        {first?.block ? (
          <PartsButton variant="secondary" onClick={() => setShowText((v) => !v)} data-testid="see-saved-text">
            See the saved page text
          </PartsButton>
        ) : null}
      </div>
      {showText && first?.block ? (
        <ReSavedText title={`Saved page text · ${first.domain}`} text={kept.map((s) => `${s.domain}: ${s.block}`).join("\n\n")} onHide={() => setShowText(false)} />
      ) : null}
      <div className={`flex items-start gap-2 rounded-[16px] px-4 py-2 ${RE_SOFT}`}>
        <DIcon name="info" className={`mt-0.5 text-[18px] ${D_MUTED}`} />
        <p className={`text-[13px] ${D_MUTED}`} data-testid="how-sure">
          {howSureLine(p)}
        </p>
      </div>
      {pic?.footer}
    </div>
  );
}

function SpecFoundCard({ p, carName, readAt }: { p: SpecProposal; carName: string; readAt: Map<string, string> }) {
  const first = p.evidence_read_ids[0];
  const when = first ? readAt.get(first) : undefined;
  return (
    <div className={`${D_CARD} flex flex-col gap-4 p-6`} data-testid="roam-found-spec">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[18px] font-semibold ${D_MONO} ${D_TXT}`}>{[p.value, p.unit].filter(Boolean).join(" ")}</span>
        {p.status === "promoted" ? <RePill tone="green" icon="check">Added</RePill> : <RePill tone="amber">Needs checking</RePill>}
      </div>
      <div className={`rounded-[20px] p-4 ${RE_SOFT}`}>
        <p className={`text-[14px] ${D_TXT}`}>
          <span className={`font-medium ${D_MUTED}`}>For:</span> {carName}
        </p>
      </div>
      {when ? <span className={`text-[13px] ${D_MUTED}`}>{readOnLabel(when)}</span> : null}
    </div>
  );
}

function EditAndAdd({
  p,
  itemName,
  busy,
  onCancel,
  onSave,
}: {
  p: PartProposal;
  itemName: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: { brand: string; partNumber: string; partName: string; sourceUrl: string }) => void;
}) {
  const firstUrl = keptSources(p).find((s) => s.url)?.url ?? "";
  const [brand, setBrand] = useState(p.brand ?? "");
  const [number, setNumber] = useState(p.part_number ?? "");
  const [url, setUrl] = useState(firstUrl);
  const urlOk = /^https:\/\//.test(url.trim());
  const input =
    "h-12 w-full rounded-[16px] border border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-3 text-[14px] text-[var(--pdb-text)] outline-none focus:ring-2 focus:ring-[var(--pdb-primary)]";
  return (
    <div className={`${D_CARD} flex flex-col gap-3 p-5`} data-testid="edit-and-add-form">
      <h3 className={RE_LABEL}>Edit and add</h3>
      <label className={`flex flex-col gap-1 text-[13px] ${D_MUTED}`}>
        Brand
        <input className={input} value={brand} onChange={(e) => setBrand(e.target.value)} />
      </label>
      <label className={`flex flex-col gap-1 text-[13px] ${D_MUTED}`}>
        Part number
        <input className={`${input} ${D_MONO}`} value={number} onChange={(e) => setNumber(e.target.value)} />
      </label>
      <label className={`flex flex-col gap-1 text-[13px] ${D_MUTED}`}>
        Catalogue page it is on
        <input className={input} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        {url && !urlOk ? <span className="text-[12px] text-[var(--pdb-danger)]">Needs https</span> : null}
      </label>
      <div className="flex justify-end gap-2">
        <PartsButton variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </PartsButton>
        <PartsButton
          variant="primary"
          disabled={busy || !number.trim() || !urlOk}
          onClick={() => onSave({ brand: brand.trim(), partNumber: number.trim(), partName: p.part_name || itemName, sourceUrl: url.trim() })}
        >
          Add it
        </PartsButton>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Screen 3 / 18: browser check

function BrowserCheckCard({
  onUseSavedPage,
  detail,
  itemName,
  browserChecks,
  busy,
  onConfirm,
  onNotOnPage,
}: {
  detail: ResearchJobDetail;
  itemName: string;
  browserChecks: { open: number; max: number } | null;
  busy: boolean;
  onConfirm: (payload: BrowserCheckAnswersPayload) => void;
  onNotOnPage: () => void;
  /** S1: open the saved-page upload for this car and job (part checks only). */
  onUseSavedPage?: () => void;
}) {
  // RE-68: the owner looks and answers; nothing is copied (owner, 21 Nov).
  const [versionOk, setVersionOk] = useState<boolean | null>(null);
  const [versionCode, setVersionCode] = useState("");
  const [partFound, setPartFound] = useState<boolean | null>(null);
  const [picked, setPicked] = useState("");
  const [typed, setTyped] = useState("");
  const [typedAgain, setTypedAgain] = useState("");
  const [datesOk, setDatesOk] = useState<boolean | null>(null);
  const [sideOk, setSideOk] = useState<boolean | null>(null);
  // Owner 27 Nov: the page a spec was found on, when it isn't a parts catalogue (owner's manual, finder site…).
  const [pageLink, setPageLink] = useState("");
  // One number entry (tapped or typed, typed twice), keyed "<place>#<row>".
  const [posVals, setPosVals] = useState<Record<string, { picked: string; typed: string; again: string }>>({});
  // Owner 25 Nov: every number the site lists, per place, each with the dates shown next to it (any site, any count).
  const [rows, setRows] = useState<Record<string, number[]>>({});
  const [nextRow, setNextRow] = useState(1);
  const [rowDates, setRowDates] = useState<Record<string, RowDates>>({});
  const [stepAt, setStepAt] = useState(0);
  // Another check opened in the same drawer starts clean (keyed on the job only, so a refetch keeps the answers).
  useEffect(() => {
    setStepAt(0);
    setRows({});
    setNextRow(1);
    setRowDates({});
    setVersionOk(null);
    setVersionCode("");
    setPartFound(null);
    setPicked("");
    setTyped("");
    setTypedAgain("");
    setDatesOk(null);
    setSideOk(null);
    setPageLink("");
    setPosVals({});
  }, [detail.job.id]);

  const url = detail.browserCheckUrl;
  const openUrl = detail.knownVersion?.url || url;
  // The button names the site it really opens (RE-69: it said Partsouq while opening the remembered Amayama page).
  const site = siteName(openUrl);
  const jobType = detail.job.job_type === "spec" ? "spec" : "part";
  // Owner 27 Nov: bulbs, tyres, oil… aren't in a parts catalogue; they're checked on any page about the car.
  const anyPage = jobType === "spec" && detail.specSource === "any_page";
  const pageLinkOk = anyPage ? anyPageLinkOk(pageLink) : true;
  const finder = partFinder(itemName, detail.car?.make, detail.job.fit_descriptor, detail.makerPartName, detail.makerSearch);
  const known = detail.knownVersion ?? null;
  const versionRow = catalogueVersionRow(detail.car, known).filter((c) => c.label !== "Model code" && c.value !== "—");
  const dates = buildDates(detail.car);
  const fit = String(detail.job.fit_descriptor ?? "").toLowerCase();
  const side = fit.includes("rear") ? "rear" : fit.includes("front") ? "front" : null;
  const specLabel = (detail.spec?.label ?? itemName).toLowerCase();
  const specHint = specFinder(detail.spec?.key, specLabel);
  // Roam's suggestions to tap (part numbers, or a spec's suggested value).
  const suggestions = [
    ...new Set(
      (jobType === "part"
        ? detail.proposals.filter((p) => p.status === "open").map((p) => String(p.part_number ?? ""))
        : detail.specProposals.filter((p) => p.status === "open").map((p) => String(p.value ?? ""))
      ).map((v) => v.trim()).filter(Boolean),
    ),
  ].slice(0, 6);

  // Spec value: a tapped suggestion, else what was typed — typed values are typed twice (no typo becomes a value).
  const value = picked || typed.trim();
  const needsAgain = !picked && Boolean(typed.trim());
  const againOk = !needsAgain || typedAgain.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") === typed.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const frame = String(detail.car?.chassis_code ?? "").trim().toUpperCase().replace(/^[A-Z0-9]{2,3}-(?=[A-Z])/, "");
  const pickOf = (label: string) => versionRow.find((c) => c.label === label)?.value ?? "";
  const pickBuilt = pickOf("Built");
  const pickEngine = pickOf("Engine");
  const pickGrade = pickOf("Grade");
  const typedModel = versionCode.trim().toUpperCase();
  const modelOk = frame ? typedModel.startsWith(`${frame}-`) && typedModel.length > frame.length + 3 : typedModel.length >= 4;
  const versionAnswered = anyPage || known ? versionOk === true : modelOk;
  const positions = jobType === "part" ? checkPositions(detail.partType?.position_scheme, detail.job.fit_descriptor) : null;
  const pv = (k: string) => posVals[k] ?? { picked: "", typed: "", again: "" };
  const setPv = (k: string, patch: Partial<{ picked: string; typed: string; again: string }>) =>
    setPosVals((old) => ({ ...old, [k]: { ...(old[k] ?? { picked: "", typed: "", again: "" }), ...patch } }));
  const posValue = (k: string) => pv(k).picked || pv(k).typed.trim();
  const posAgainOk = (k: string) => Boolean(pv(k).picked) || !pv(k).typed.trim() || pv(k).again.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") === pv(k).typed.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

  // Owner 25 Nov: the numbers list. A part without places has one place ("one").
  const places: CheckPosition[] = positions ?? [{ key: "one", axle: (side as "front" | "rear" | null) ?? "front", side: null, label: "" }];
  const rowIdsOf = (pk: string) => rows[pk] ?? [0];
  const rk = (pk: string, id: number) => `${pk}#${id}`;
  const rdOf = (k: string): RowDates => rowDates[k] ?? EMPTY_ROW_DATES;
  const setRd = (k: string, patch: Partial<RowDates>) => setRowDates((old) => ({ ...old, [k]: { ...(old[k] ?? EMPTY_ROW_DATES), ...patch } }));
  // Owner 25 Nov: "Same as rear left" copies that place's numbers and dates; the owner then changes what differs.
  const copyPlace = (fromPk: string, toPk: string) => {
    const ids = rowIdsOf(fromPk);
    setRows((old) => ({ ...old, [toPk]: [...ids] }));
    setPosVals((old) => {
      const next = { ...old };
      for (const id of ids) next[rk(toPk, id)] = { ...(old[rk(fromPk, id)] ?? { picked: "", typed: "", again: "" }) };
      return next;
    });
    setRowDates((old) => {
      const next = { ...old };
      for (const id of ids) next[rk(toPk, id)] = { ...(old[rk(fromPk, id)] ?? EMPTY_ROW_DATES) };
      return next;
    });
  };
  const build = buildRange(detail.car);
  const placeStates = places.map((p) => {
    const keys = rowIdsOf(p.key).map((id) => rk(p.key, id));
    const filled = keys.filter((k) => posValue(k));
    const rowState = (k: string) => rowCheck(rdOf(k), build);
    const valid = filled.every((k) => posAgainOk(k) && rowState(k) === "ok");
    const dated = filled.filter((k) => !rdOf(k).none);
    const covered =
      filled.length > 0 && valid && dated.length === filled.length
        ? rangesCoverBuild(dated.map((k) => rowSpan(rdOf(k))!), build)
        : null;
    // Owner 25 Nov: say which part of the build no number covers yet.
    const missing =
      covered === false
        ? missingRanges(dated.map((k) => rowSpan(rdOf(k))!), build).map((g) => `${monthIndexText(g.from)} – ${monthIndexText(g.to)}`)
        : [];
    return { place: p, keys, filled, valid, covered, missing, undated: filled.length - dated.length, rowState };
  });
  const anyFilled = placeStates.some((s) => s.filled.length > 0);
  const numbersOk = anyFilled && placeStates.every((s) => s.valid && s.covered !== false);
  // Roam works the dates out itself; it only asks when a number shows no dates (or the car's build isn't on file).
  const needDatesAnswer = jobType === "spec" || placeStates.some((s) => s.undated > 0) || !build.start;
  const canConfirm = Boolean(
    openUrl &&
      versionAnswered &&
      partFound === true &&
      (!needDatesAnswer || datesOk === true) &&
      (jobType === "part" ? numbersOk && (positions || !side || sideOk === true) : Boolean(value) && againOk && pageLinkOk && (!side || sideOk === true)),
  );
  const dateYears = (() => {
    const now = new Date().getFullYear();
    const from = (detail.car?.production_start_year || now - 30) - 10;
    const to = Math.min((detail.car?.production_end_year || now) + 10, now + 1);
    const out: number[] = [];
    for (let y = from; y <= to; y++) out.push(y);
    return out;
  })();
  const input =
    `h-12 w-full rounded-[16px] bg-[var(--pdb-solid)] px-3 text-[14px] text-[var(--pdb-text)] shadow-sm outline-none focus:ring-2 focus:ring-[var(--pdb-primary)] ${D_MONO}`;

  const numberPick = (k: string, testid: string) => (
    <>
      {suggestions.length ? (
        <p className={`text-[13px] ${D_MUTED}`}>Roam's guesses. Tap one only if it's exactly what the site shows; otherwise type it.</p>
      ) : null}
      {suggestions.length ? (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((sug) => (
            <span key={sug} className="inline-flex items-center gap-1">
              <PartsButton
                variant={pv(k).picked === sug ? "primary" : "secondary"}
                className={` ${D_MONO}`}
                onClick={() => setPv(k, { picked: pv(k).picked === sug ? "" : sug, typed: "", again: "" })}
                data-testid={`${testid}-suggestion`}
              >
                {sug}
              </PartsButton>
              <CopyIcon text={sug} />
            </span>
          ))}
        </div>
      ) : null}
      <input
        value={pv(k).typed}
        onChange={(e) => setPv(k, { typed: e.target.value, picked: "" })}
        placeholder={suggestions.length ? "Or type it" : "Type it"}
        maxLength={60}
        className={input}
        data-testid={`${testid}-value`}
      />
      {!pv(k).picked && pv(k).typed.trim() ? (
        <>
          <input
            value={pv(k).again}
            onChange={(e) => setPv(k, { again: e.target.value })}
            placeholder="Type it again"
            maxLength={60}
            className={input}
            data-testid={`${testid}-again`}
          />
          {pv(k).again.trim() && !posAgainOk(k) ? <p className="text-[var(--pdb-danger)]">They don&apos;t match.</p> : null}
        </>
      ) : null}
    </>
  );

  const monthYear = (m: number, setM: (v: number) => void, y: number, setY: (v: number) => void, id: string, disabled = false) => (
    <>
      <select
        value={m || ""}
        onChange={(e) => setM(Number(e.target.value) || 0)}
        disabled={disabled}
        className={`${input} !w-auto`}
        data-testid={`${id}-month`}
      >
        <option value="">Month (if shown)</option>
        {MONTHS.map((name, i) => (
          <option key={name} value={i + 1}>
            {name}
          </option>
        ))}
      </select>
      <select
        value={y || ""}
        onChange={(e) => setY(Number(e.target.value) || 0)}
        disabled={disabled}
        className={`${input} !w-auto`}
        data-testid={`${id}-year`}
      >
        <option value="">Year</option>
        {dateYears.map((yr) => (
          <option key={yr} value={yr}>
            {yr}
          </option>
        ))}
      </select>
    </>
  );
  const yesNo = (v: boolean | null, set: (b: boolean) => void, id: string, noLabel = "No") => (
    <div className="flex gap-2">
      <PartsButton variant={v === true ? "primary" : "secondary"} onClick={() => set(true)} data-testid={`${id}-yes`}>
        Yes
      </PartsButton>
      <PartsButton variant={v === false ? "danger" : "secondary"} onClick={() => set(false)} data-testid={`${id}-no`}>
        {noLabel}
      </PartsButton>
    </div>
  );

  const numberRow = (pk: string, id: number, i: number, count: number, rowState: (k: string) => RowCheck) => {
    const k = rk(pk, id);
    const rd = rdOf(k);
    const state = posValue(k) ? rowState(k) : "ok";
    return (
      <div key={k} className="flex flex-col gap-2 rounded-[20px] bg-[var(--pdb-solid)]/60 p-3" data-testid="q-row">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium">Number {i + 1}</span>
          {count > 1 ? (
            <PartsButton
              variant="secondary"
             
              data-testid="q-remove-number"
              onClick={() => setRows((old) => ({ ...old, [pk]: rowIdsOf(pk).filter((x) => x !== id) }))}
            >
              Remove
            </PartsButton>
          ) : null}
        </div>
        {numberPick(k, positions ? "q-position" : "q")}
        <span>The dates shown next to it:</span>
        <div className="flex flex-wrap items-center gap-2">
          {monthYear(rd.fm, (v) => setRd(k, { fm: v }), rd.fy, (v) => setRd(k, { fy: v }), "q-row-from", rd.none)}
          <span>to</span>
          {monthYear(rd.tm, (v) => setRd(k, { tm: v }), rd.ty, (v) => setRd(k, { ty: v }), "q-row-to", rd.none)}
        </div>
        <div>
          <PartsButton
            variant={rd.none ? "primary" : "secondary"}
           
            data-testid="q-row-no-dates"
            onClick={() => setRd(k, { none: !rd.none })}
          >
            No dates shown
          </PartsButton>
        </div>
        {state === "backwards" ? <p className="text-[var(--pdb-danger)]">The end date is before the start date.</p> : null}
        {state === "outside" ? (
          <p className="text-[var(--pdb-danger)]">
            These dates are outside your car&apos;s build ({dates}). Remove this number if it isn&apos;t for your car.
          </p>
        ) : null}
      </div>
    );
  };

  // Owner 25 Nov: one question on screen at a time; Next moves on, Back goes back.
  type Step = { id: string; node: ReactNode; ok: boolean; no?: boolean };
  const steps: Step[] = [
    { id: "open", ok: Boolean(openUrl), node: (
      <div className="flex w-full flex-col gap-2">
        <p>
          {anyPage ? (
            <>
              Search for your car&apos;s <span className="font-semibold">{specLabel}</span>. Use a page for your exact car: the
              owner&apos;s manual, the car maker&apos;s site, or a bulb, tyre or battery finder. It opens in a new tab; come back
              here to answer.
            </>
          ) : (
            "Open the parts site. It opens in a new tab; come back here to answer."
          )}
        </p>
        {openUrl ? (
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="parts-btn parts-btn--primary !min-h-[40px] w-full justify-center md:w-auto"
            data-testid="open-catalogue-page"
          >
            {anyPage ? "Open the search" : `Open ${site}`} <DIcon name="open_in_new" className="text-[16px]" />
          </a>
        ) : (
          <span className={D_MUTED}>No {site} link for this one. Use Not on this page.</span>
        )}
      </div>
    ) },
    { id: "version", ok: versionAnswered, no: versionOk === false, node: (
      <div className="flex w-full flex-col gap-2" data-testid="browser-check-instruction">
        {anyPage ? (
          <>
            <p data-testid="guide-any-page-car">
              Is the page you opened for your car: <span className="font-semibold">{detail.car ? carLabel(detail.car) : "this car"}</span>
              {pickEngine ? (
                <>
                  , engine <span className="font-semibold">{pickEngine}</span>
                </>
              ) : null}
              ?
            </p>
            {yesNo(versionOk, setVersionOk, "q-version")}
          </>
        ) : known ? (
          <>
            <p>{known.url ? "Check the site shows your car:" : "Pick your car in the site's list:"}</p>
            <ul className="flex flex-col gap-0.5" data-testid="guide-version-row">
              {catalogueVersionRow(detail.car, known).map((c) => (
                <li key={c.label}>
                  {c.label}: <span className="font-semibold">{c.value}</span>
                  {(c.label === "Model code" || c.label === "Engine") && c.value !== "—" ? <CopyIcon text={c.value} /> : null}
                </li>
              ))}
            </ul>
            {yesNo(versionOk, setVersionOk, "q-version")}
          </>
        ) : (
          <>
            {/* Owner 27 Nov: an engine code finds no car on a parts site (Amayama: "No models found"). Every catalogue
                lists the versions under the car's model code, so that is what to copy; the row is then matched by
                the build dates and engine, which every site prints the same way. Grade only breaks a tie. */}
            <div className="flex flex-col gap-1.5" data-testid="guide-version-row">
              <p data-testid="guide-find-model">
                {frame ? (
                  <>
                    1. Find <span className="font-semibold">{frame}</span>
                    <CopyIcon text={frame} /> on the site. If the page doesn&apos;t list it, type it in the site&apos;s search box.
                  </>
                ) : (
                  <>1. Find your car&apos;s list of versions on the site.</>
                )}
              </p>
              <p data-testid="guide-pick-row">
                2. In that list, pick the row
                {pickBuilt ? (
                  <>
                    {" "}built <span className="font-semibold">{pickBuilt}</span>
                  </>
                ) : null}
                {pickEngine ? (
                  <>
                    {" "}with engine <span className="font-semibold">{pickEngine}</span>
                  </>
                ) : null}
                .
              </p>
              {pickGrade ? (
                <p className={D_MUTED} data-testid="guide-pick-grade">
                  More than one row? Pick grade <span className="font-semibold">{pickGrade}</span>. Sites often shorten grade names to a few capital letters.
                </p>
              ) : null}
            </div>
            <label className="flex flex-col gap-1">
              <span>3. Type the model code shown on that row:</span>
              <input value={versionCode} onChange={(e) => setVersionCode(e.target.value)} maxLength={40} className={input} data-testid="q-version-code" />
            </label>
          </>
        )}
      </div>
    ) },
    { id: "part", ok: partFound === true, no: partFound === false, node: (
      <div className="flex w-full flex-col gap-2" data-testid="guide-find-part">
        {/* Owner 27 Nov: the number first, on any site. A word search can land on a different part with the same word
            ("THERMOSTAT ASSY" in the heater piping); Roam's number finds the one row. The word is the fallback. */}
        {jobType === "part" && detail.savedPage ? (
          <a
            href={detail.savedPage.url}
            target="_blank"
            rel="noopener noreferrer"
            className="parts-btn parts-btn--secondary !min-h-[44px] w-full justify-center"
            data-testid="guide-open-saved-page"
          >
            <DIcon name="history" className="text-[18px]" /> Open the page you saved before
            {detail.savedPage.domain ? ` (${detail.savedPage.domain})` : ""}
            <DIcon name="open_in_new" className="text-[16px]" />
          </a>
        ) : null}
        {jobType === "part" && suggestions.length ? (
          <ul className="flex flex-col gap-1.5" data-testid="guide-number-first">
            <li data-testid="guide-search-number">
              Search <span className="font-semibold">{suggestions[0]}</span>
              <CopyIcon text={suggestions[0]} />
              {suggestions.length > 1 ? (
                <>
                  {" "}(or{" "}
                  {suggestions.slice(1, 3).map((n, i) => (
                    <span key={n}>
                      {i ? ", " : ""}
                      <span className="font-semibold">{n}</span>
                      <CopyIcon text={n} />
                    </span>
                  ))}
                  )
                </>
              ) : null}
              . Open what it finds and look for that number.
            </li>
            <li data-testid="guide-search-word">
              Nothing found? Search <span className="font-semibold">{finder.search}</span>
              <CopyIcon text={finder.search} />
              {finder.section ? (
                <>
                  , open the section for the <span className="font-semibold">{finder.section}</span>,
                </>
              ) : null}{" "}
              and look for a row called{" "}
              <span className="font-semibold">{finder.rowName ?? itemName.toUpperCase()}</span>
              {finder.rowName ? <CopyIcon text={finder.rowName} /> : null}.
            </li>
            <li className="font-semibold" data-testid="guide-found-it">
              Found it? Press Yes. Not there? Press No, then Not on this page.
            </li>
          </ul>
        ) : jobType === "part" && finder.section ? (
          <ul className="flex flex-col gap-1.5">
            <li>
              Search <span className="font-semibold">{finder.search}</span>
              <CopyIcon text={finder.search} />
            </li>
            <li data-testid="guide-section">
              Open the section for the <span className="font-semibold">{finder.section}</span>
            </li>
            <li>
              {finder.rowContains ? (
                <>
                  Do you see a row with <span className="font-semibold">{finder.rowName}</span> in its name?
                </>
              ) : (
                <>
                  Do you see <span className="font-semibold">{finder.rowName ?? `the ${finder.section}`}</span>
                  {finder.rowName ? <CopyIcon text={finder.rowName} /> : null}?
                </>
              )}
            </li>
          </ul>
        ) : (
          <p>
            {jobType === "part" ? (
              <>
                Search <span className="font-semibold">{finder.search}</span>
                <CopyIcon text={finder.search} />. Do you see{" "}
                <span className="font-semibold">{finder.rowName ?? `the ${itemName.toLowerCase()}`}</span>
                {finder.rowName ? <CopyIcon text={finder.rowName} /> : null}?
              </>
            ) : (
              <span className="flex flex-col gap-1.5" data-testid="spec-hint">
                <span>
                  {anyPage ? null : (
                    <>
                      Search <span className="font-semibold">{specHint.search}</span>
                      <CopyIcon text={specHint.search} />.
                    </>
                  )}
                  {specHint.looksLike ? (
                    <>
                      {" "}It is written like <span className="font-semibold">{specHint.looksLike}</span>.
                    </>
                  ) : null}
                </span>
                <span>
                  Do you see the <span className="font-semibold">{specLabel}</span>?
                </span>
                <span className="text-xs text-muted-foreground">
                  {anyPage
                    ? "Not written there? Try another page for your car. None shows it? Press No, then Not on this page."
                    : "Only a part number, not the value itself? Press No, then Not on this page."}
                </span>
              </span>
            )}
          </p>
        )}
        {yesNo(partFound, setPartFound, "q-part")}
      </div>
    ) },
    ...(jobType === "part"
      ? [
        // Owner 25 Nov: one step per place, each saying how to read the site; a later place can copy the one before.
        ...placeStates.map((s, i) => ({
          id: positions ? `numbers-${s.place.key}` : "numbers",
          // An empty place may be skipped (Confirm still needs a number somewhere); a part without places needs one.
          ok: s.filled.length === 0 ? Boolean(positions) : s.valid && s.covered !== false,
          node: (
            <div className="flex w-full flex-col gap-3" data-testid={positions ? `q-position-${s.place.key}` : "q-number"}>
              <p className="font-semibold" data-testid="q-place-title">
                {s.place.label ? `${s.place.label}: add its part numbers` : "Add the part numbers"}
              </p>
              <ul className="flex list-disc flex-col gap-1 pl-5" data-testid="q-place-howto">
                {s.place.label ? (
                  <li>
                    Find the row for the <span className="font-semibold">{s.place.label.toLowerCase()}</span>
                    {s.place.side ? ` (sites often write ${s.place.side === "left" ? "LH" : "RH"} for ${s.place.side})` : ""}.
                  </li>
                ) : null}
                <li>Under that row the site lists one or more part numbers, each with its own dates.</li>
                <li>Enter the number with the earliest dates first, with the dates shown next to it.</li>
                <li>
                  If there&apos;s another number under the row, press <span className="font-semibold">Add another number</span> and enter
                  it the same way.
                </li>
              </ul>
              {i > 0 && positions ? (
                <div>
                  <PartsButton
                    variant="secondary"
                    className="!min-h-[44px]"
                    data-testid="q-same-as"
                    onClick={() => copyPlace(placeStates[i - 1].place.key, s.place.key)}
                  >
                    <DIcon name="content_copy" className="text-[18px]" /> Same as {placeStates[i - 1].place.label.toLowerCase()}
                  </PartsButton>
                </div>
              ) : null}
              {rowIdsOf(s.place.key).map((id, n) => numberRow(s.place.key, id, n, rowIdsOf(s.place.key).length, s.rowState))}
              <div>
                <PartsButton
                  variant="secondary"
                  className="!min-h-[44px]"
                  data-testid="q-add-number"
                  onClick={() => {
                    setRows((old) => ({ ...old, [s.place.key]: [...rowIdsOf(s.place.key), nextRow] }));
                    setNextRow((x) => x + 1);
                  }}
                >
                  <DIcon name="add" className="text-[18px]" /> Add another number
                </PartsButton>
              </div>
              {s.covered === true && build.start ? (
                <p className="text-[13px] font-medium text-[var(--pdb-ok)]" data-testid="q-cover">
                  These dates cover your car&apos;s build ({dates}).
                </p>
              ) : null}
              {s.covered === false ? (
                <p className="font-medium text-[var(--pdb-danger)]" data-testid="q-cover">
                  Missing: {s.missing.join(", ")}. Your car was built {dates}; add the number for those dates, or press Not on this
                  page.
                </p>
              ) : null}
              {positions && s.filled.length === 0 ? (
                <p className={`text-[13px] ${D_MUTED}`}>Leave this empty only if the site doesn&apos;t list this place.</p>
              ) : null}
            </div>
          ),
        })),
      ]
      : [
        { id: "numbers", ok: Boolean(value) && againOk && pageLinkOk, node: (
          <div className="flex w-full flex-col gap-2">
            {anyPage ? (
              <label className="flex flex-col gap-1">
                <span>Copy the link of the page that shows it (from the address bar) and paste it here:</span>
                <input
                  value={pageLink}
                  onChange={(e) => setPageLink(e.target.value)}
                  placeholder="https://…"
                  maxLength={2000}
                  className={input}
                  data-testid="q-page-link"
                />
                {pageLink.trim() && !pageLinkOk ? (
                  <span className="text-[var(--pdb-danger)]">Paste the page&apos;s own link (starting https://), not the search page.</span>
                ) : null}
              </label>
            ) : null}
            <p>The value shown:</p>
            {suggestions.length ? (
              <p className={`text-[13px] ${D_MUTED}`}>Roam's guesses. Tap one only if it's exactly what the site shows; otherwise type it.</p>
            ) : null}
            {suggestions.length ? (
              <div className="flex flex-wrap gap-2" data-testid="q-suggestions">
                {suggestions.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <PartsButton
                      variant={picked === s ? "primary" : "secondary"}
                      className={` ${D_MONO}`}
                      onClick={() => {
                        setPicked(picked === s ? "" : s);
                        setTyped("");
                        setTypedAgain("");
                      }}
                      data-testid="q-suggestion"
                    >
                      {s}
                    </PartsButton>
                    <CopyIcon text={s} />
                  </span>
                ))}
              </div>
            ) : null}
            <input
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setPicked("");
              }}
              placeholder={suggestions.length ? "Or type it" : "Type it"}
              maxLength={60}
              className={input}
              data-testid="q-value"
            />
            {needsAgain ? (
              <>
                <input
                  value={typedAgain}
                  onChange={(e) => setTypedAgain(e.target.value)}
                  placeholder="Type it again"
                  maxLength={60}
                  className={input}
                  data-testid="q-value-again"
                />
                {typedAgain.trim() && !againOk ? <p className="text-[var(--pdb-danger)]">They don&apos;t match.</p> : null}
              </>
            ) : null}
          </div>
        ) },
      ]),
    ...(needDatesAnswer
      ? [{ id: "dates", ok: datesOk === true, no: datesOk === false, node: (
        <div className="flex w-full flex-col gap-2">
          <p>
            {jobType === "part" ? "Does the site say it fits your car, built " : "Do its dates include "}
            <span className="font-semibold">{dates || "your car's years"}</span>?
          </p>
          {yesNo(datesOk, setDatesOk, "q-dates")}
        </div>
      ) }]
      : []),
    ...(side && !positions ? [{ id: "side", ok: sideOk === true, no: sideOk === false, node: (
      <div className="flex w-full flex-col gap-2">
        <p>
          Is it for the <span className="font-semibold">{side}</span>?
        </p>
        {yesNo(sideOk, setSideOk, "q-side")}
      </div>
    ) }] : []),
  ];
  const at = Math.min(stepAt, steps.length - 1);
  const cur = steps[at];
  const last = at === steps.length - 1;

  const numbersPayload = () =>
    placeStates.flatMap((s) =>
      s.filled.map((k) => {
        const rd = rdOf(k);
        return {
          axle: positions ? s.place.axle : null,
          side: positions ? s.place.side : null,
          value: posValue(k),
          valueAgain: pv(k).picked ? null : pv(k).again.trim(),
          dates: rd.none ? null : { fromMonth: rd.fm || null, fromYear: rd.fy, toMonth: rd.tm || null, toYear: rd.ty },
        };
      }),
    );

  return (
    <div className="flex flex-col gap-6" data-testid="browser-check-card">
      <div className="flex flex-col gap-4 rounded-2xl bg-[var(--pdb-tint)] p-6 text-[14px] text-[var(--pdb-text)]">
        <p className="text-[13px] font-medium" data-testid="browser-check-step-count">
          Step {at + 1} of {steps.length}
        </p>
        <div className="flex items-start gap-2" data-testid={`step-${cur.id}`}>
          <StepDot n={at + 1} />
          {cur.node}
        </div>
        {cur.no ? (
          <p className="font-semibold text-[var(--pdb-danger)]" data-testid="q-no-hint">
            Then press Not on this page.
          </p>
        ) : null}
      </div>

      <div className="sticky bottom-0 -mx-5 -mb-4 mt-auto flex flex-col gap-3 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-5 py-4 md:-mx-8 md:px-8">
        {browserChecks ? (
          <p className={`text-[13px] ${D_MUTED}`} data-testid="browser-check-counter">
            Browser checks open: <span className={`font-medium ${D_TXT}`}>{browserChecks.open}</span> · a check
            left for 30 days closes as <span className={`font-medium ${D_TXT}`}>Couldn&apos;t find</span>.
          </p>
        ) : null}
        <div className="flex flex-col gap-2 md:flex-row">
          {at > 0 ? (
            <PartsButton variant="secondary" className="!min-h-[44px]" disabled={busy} data-testid="browser-check-back" onClick={() => setStepAt(at - 1)}>
              Back
            </PartsButton>
          ) : null}
          {last ? (
            <PartsButton
              variant="primary"
              className="!min-h-[44px] flex-1"
              disabled={busy || !canConfirm}
              data-testid="browser-check-confirm"
              onClick={() =>
                openUrl &&
                onConfirm({
                  url: anyPage ? pageLink.trim() : openUrl,
                  answers: {
                    versionOk: known ? versionOk === true : null,
                    versionCode: known ? null : versionCode.trim(),
                    partFound: partFound === true,
                    ...(jobType === "part"
                      ? { value: "", valueAgain: null, positions: null, numbers: numbersPayload() }
                      : { value, valueAgain: needsAgain ? typedAgain.trim() : null, positions: null }),
                    datesOk: needDatesAnswer ? datesOk === true : true,
                    sideOk: side && !positions ? sideOk === true : null,
                  },
                  rowName: jobType === "part" ? finder.rowName : detail.spec?.label ?? null,
                  buildText: dates || null,
                  knownCode: known?.code ?? null,
                })
              }
            >
              <DIcon name="check" className="text-[18px]" /> Confirm
            </PartsButton>
          ) : (
            <PartsButton
              variant="primary"
              className="!min-h-[44px] flex-1"
              disabled={busy || !cur.ok}
              data-testid="browser-check-next"
              onClick={() => setStepAt(at + 1)}
            >
              Next
            </PartsButton>
          )}
          <PartsButton variant="danger" className="!min-h-[44px]" disabled={busy} data-testid="not-on-page" onClick={onNotOnPage}>
            Not on this page
          </PartsButton>
        </div>
        {/* Owner 26 Nov: offer the upload once the user is on the parts page (the number steps), not on step 1. */}
        {cur?.id.startsWith("numbers") && onUseSavedPage ? (
          <div className="mt-2 flex flex-col gap-3 rounded-2xl border border-[var(--pdb-border)] p-4 sm:flex-row sm:items-center" data-testid="use-saved-page-card">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[20px] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
              <DIcon name="upload_file" className="text-[20px]" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className={`text-[15px] font-semibold ${D_TXT}`}>Faster: upload the page instead</span>
              <span className={`text-[13px] ${D_MUTED}`}>You&apos;re on the right page now. Save it with Ctrl+S and upload it, and Roam fills in every number and date for you.</span>
            </div>
            <PartsButton variant="secondary" className="!min-h-[44px]" disabled={busy} onClick={onUseSavedPage} data-testid="use-saved-page">
              <DIcon name="upload" className="text-[18px]" /> Use a saved page
            </PartsButton>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A small copy icon: puts the text on the clipboard so the owner can paste it into the catalogue's search. */
function CopyIcon({ text }: { text: string }) {
  return (
    <button
      type="button"
      aria-label={`Copy ${text}`}
      title={`Copy ${text}`}
      data-testid="copy-icon"
      onClick={() => {
        void navigator.clipboard
          .writeText(text)
          .then(() => toast.success(`Copied ${text}`))
          .catch(() => toast.error("Couldn't copy"));
      }}
      className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded align-middle text-[var(--pdb-accent)] hover:bg-[var(--pdb-solid)]/70"
    >
      <DIcon name="content_copy" className="text-[15px]" />
    </button>
  );
}

function StepDot({ n }: { n: number }) {
  return (
    <span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-primary)] text-[12px] font-medium text-[#ffffff]">
      {n}
    </span>
  );
}

// ------------------------------------------------------------------ Screen 4: two makers disagree

function MakersDisagree({
  detail,
  proposalIds,
  readAt,
  busy,
  canWrite,
  onPick,
  onNeither,
}: {
  detail: ResearchJobDetail;
  conflictId: string;
  proposalIds: string[];
  readAt: Map<string, string>;
  busy: boolean;
  canWrite: boolean;
  onPick: (p: PartProposal) => void;
  onNeither: () => void;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const cards = proposalIds
    .map((id) => detail.proposals.find((p) => p.id === id))
    .filter((p): p is PartProposal => Boolean(p));
  const shownCard = cards.find((c) => c.id === shown) ?? null;
  return (
    <div className="flex flex-col gap-6" data-testid="makers-disagree">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {cards.map((p) => {
          const first = keptSources(p)[0];
          const when = first?.readId ? readAt.get(first.readId) : undefined;
          return (
            <div key={p.id} className={`${D_CARD} flex flex-col justify-between gap-4 p-6`} data-testid="maker-card">
              <div className="flex flex-col gap-4">
                <div className="flex h-11 min-w-[44px] items-center justify-center self-start rounded-[16px] bg-[var(--pdb-raised)] px-2 text-[16px] font-semibold text-[var(--pdb-text)]">
                  {p.brand || siteName(first?.domain)}
                </div>
                <div className="flex flex-col gap-1">
                  <span className={`text-[15px] ${D_MONO} ${D_TXT}`}>{p.part_number}</span>
                  {when ? <span className={`text-[13px] ${D_MUTED}`}>{readOnLabel(when)}</span> : null}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <PartsButton variant="secondary" disabled={!first?.block} onClick={() => setShown(shown === p.id ? null : p.id)}>
                  See the saved page text
                </PartsButton>
                {canWrite ? <PartsButton variant="primary" disabled={busy} data-testid="use-this-one" onClick={() => onPick(p)}>
                  Use this one
                </PartsButton> : null}
              </div>
            </div>
          );
        })}
      </div>
      {shownCard ? (
        <ReSavedText
          title={`Saved page text · ${keptSources(shownCard)[0]?.domain ?? ""}`}
          text={keptSources(shownCard).map((s) => s.block).join("\n\n")}
          onHide={() => setShown(null)}
        />
      ) : null}
      {canWrite ? <div className="flex flex-col gap-2">
        <PartsButton variant="danger" className="w-full !min-h-[40px]" disabled={busy} data-testid="neither-is-right" onClick={onNeither}>
          Neither is right
        </PartsButton>
        <p className={`text-center text-[13px] ${D_MUTED}`}>Nothing is added until you choose. The other number is set aside.</p>
      </div> : null}
    </div>
  );
}

/** Phone: the main button stays, the rest sit behind ⋯ (one tap). Desktop: one row. */
function PhoneMore({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="hidden flex-wrap items-center gap-2 md:flex">{children}</div>
      <div className="flex flex-col gap-2 md:hidden" data-testid="drawer-more">
        {open ? <div className="flex flex-col gap-2 [&>button]:w-full">{children}</div> : null}
        <PartsButton variant="secondary" className="w-full" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <DIcon name={open ? "expand_more" : "more_horiz"} className="text-[18px]" /> {open ? "Fewer actions" : "More actions"}
        </PartsButton>
      </div>
    </>
  );
}
