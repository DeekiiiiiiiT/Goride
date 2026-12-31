/**
 * Dominion → Vehicles → Car pictures (audit §5.2 D1–D7; Stitch desktop 35–38, phone 38–41).
 * Rev 6 rule: Dominion shows only its own data — no fleet names, plates, drivers, vehicle counts or "used by".
 * Look: Dominion Aurora kit (pdbKit + vehKit). Real car pictures always show; the pale box is only for
 * "no picture yet / failed / waiting / being made".
 */
import { spoken } from "../../research-engine/plug-car/plugWaitingApi";
import { ManualModelBadge } from "../ManualBadge";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Btn,
  Chip,
  CloseX,
  ConfirmDanger,
  CouldNotLoad,
  Dialog,
  Empty,
  FIELD,
  IconBtn,
  InfoTip,
  NoMatch,
  PIcon,
  Pill,
  SearchBox,
  Sheet,
} from "../../parts-database/kit/pdbKit";
import { Bar, ErrorLine, MenuRow, VehiclesFrame } from "../vehicles-stitch/vehKit";
import {
  getPicture,
  listPictures,
  listPlugCars,
  previewRemake,
  ratePicture,
  regeneratePicture,
  removePicture,
  replacePicture,
  restorePicture,
  setAiPictures,
  startRemake,
  type AdminPicture,
  type PlugCarWaiting,
  type AdminPictureDetail,
  type AdminPictureList,
  type PictureFilters,
  type RemakePreview,
} from "./vehiclePicturesApi";

export const PICTURE_COLOURS = [
  "white", "pearl white", "black", "silver", "grey", "dark grey", "blue", "dark blue",
  "red", "maroon", "green", "brown", "beige", "gold", "yellow", "orange",
] as const;

/** Real paint swatches: the same in light and dark mode. */
const SWATCH: Record<string, string> = {
  white: "#ffffff", "pearl white": "#f7f4ec", black: "#111111", silver: "#c0c4c8", grey: "#8a8f96",
  "dark grey": "#4b5058", blue: "#2563eb", "dark blue": "#1e3a8a", red: "#dc2626", maroon: "#7f1d1d",
  green: "#15803d", brown: "#78350f", beige: "#d6c7a1", gold: "#c9a227", yellow: "#facc15", orange: "#f97316",
};

const PAGE_SIZE = 24;
/** Keep in sync with GEMINI_PICTURE_USD in supabase/functions/_fleet-server/api_pricing.ts. */
const PICTURE_COST = 0.04;

export const colourName = (c: string) => c.replace(/\b\w/g, (ch) => ch.toUpperCase());

export function plainDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

const money = (n: number) => `US$${n.toFixed(2)}`;

const UPPER_MAKES = new Set(["bmw", "mg", "byd", "gmc", "jac", "baic", "gac", "faw", "dfsk"]);

/** Picture rows keep names lower case (they are part of the look key); show them as people write them. */
function displayName(raw: string, isMake: boolean): string {
  return raw.trim().split(/\s+/).map((word) => {
    if (isMake && UPPER_MAKES.has(word.toLowerCase())) return word.toUpperCase();
    return word.split("-").map((part) => {
      if (/\d/.test(part) || (/^[a-z]{1,2}$/i.test(part) && word.includes("-"))) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    }).join("-");
  }).join(" ");
}

export function carTitle(p: Pick<AdminPicture, "make" | "model">) {
  return `${displayName(p.make, true)} ${displayName(p.model, false)}`;
}

export function carLine(p: Pick<AdminPicture, "generation" | "startYear" | "endYear" | "bodyType">) {
  const years = p.startYear ? `${p.startYear}–${p.endYear ?? "now"}` : "";
  return [p.generation, years, p.bodyType].filter(Boolean).join(" · ");
}

/** "Made 16 Nov 2026 · AI" / "Queued · AI" / "Being made · AI". */
export function madeLine(p: AdminPicture) {
  const how = p.source === "upload" ? "Uploaded" : "AI";
  if (p.status === "queued") return `Queued · ${how}`;
  if (p.status === "generating") return `Being made · ${how}`;
  if (!p.madeAt) return how;
  return `Made ${plainDay(p.madeAt)} · ${how}`;
}

/** Restore is offered while the newest retired version still has its file and is ≤ 30 days old (§3.7). */
export function restorableVersion(d: AdminPictureDetail, now = new Date()) {
  const retired = d.versions
    .filter((v) => v.retiredAt && v.url)
    .sort((a, b) => b.version - a.version)[0];
  if (!retired?.retiredAt) return null;
  const age = now.getTime() - new Date(retired.retiredAt).getTime();
  return age <= 30 * 24 * 60 * 60 * 1000 ? retired : null;
}

const firstOfNextMonth = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// ─── small pieces ─────────────────────────────────────────────

/** Coral chip (the kit has no danger tone): Failed / Looks wrong. */
function DangerChip({ icon, children }: { icon?: string; children: ReactNode }) {
  return (
    <span className="inline-flex min-h-[28px] items-center gap-1 whitespace-nowrap rounded-full bg-[var(--pdb-danger-bg)] px-3 py-1 text-[13px] font-semibold text-[var(--pdb-danger)]">
      {icon ? <PIcon name={icon} fill className="text-[14px]" /> : null}
      {children}
    </span>
  );
}

function ColourChip({ colour }: { colour: string }) {
  return (
    <Chip tone="plain">
      <span
        className="h-3 w-3 shrink-0 rounded-full border border-[var(--pdb-control)]"
        style={{ background: SWATCH[colour] ?? "#e6e7ee" }}
        aria-hidden
      />
      <span className="text-[var(--pdb-text)]">{colourName(colour)}</span>
    </Chip>
  );
}

function StatusPill({ status }: { status: AdminPicture["status"] }) {
  if (status === "ready") return <Chip tone="ok">Ready</Chip>;
  if (status === "failed") return <DangerChip>Failed</DangerChip>;
  if (status === "queued") return <Chip tone="slate">Waiting its turn</Chip>;
  return <Chip tone="violet">Being made</Chip>;
}

function RatingPill({ rating }: { rating: AdminPicture["rating"] }) {
  if (rating === "good") return <Chip tone="ok" icon="thumb_up">Looks good</Chip>;
  if (rating === "wrong") return <DangerChip icon="thumb_down">Looks wrong</DangerChip>;
  return null;
}

function PictureBox({ p, large, ratio = "aspect-[4/3]" }: { p: AdminPicture; large?: boolean; ratio?: string }) {
  if (p.status === "ready" && p.url) {
    return (
      <div className={`${ratio} w-full overflow-hidden rounded-[16px] bg-[var(--pdb-raised)]`}>
        <img
          src={p.url.src}
          srcSet={p.url.srcSet || undefined}
          sizes={large ? "560px" : "(min-width: 1024px) 25vw, 50vw"}
          alt={`Studio picture of a ${colourName(p.color)} ${carTitle(p)}`}
          className="h-full w-full bg-[#f5f3ff] object-contain"
          loading="lazy"
        />
      </div>
    );
  }
  if (p.status === "failed") {
    return (
      <div className={`${ratio} flex w-full flex-col items-center justify-center gap-2 rounded-[16px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]`}>
        <PIcon name="warning" className="text-[28px]" />
        <span className="text-[14px] font-semibold">Picture failed</span>
      </div>
    );
  }
  const making = p.status === "queued" || p.status === "generating";
  return (
    <div className={`${ratio} flex w-full flex-col items-center justify-center gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]`}>
      <PIcon name="directions_car" className={large ? "text-[56px] opacity-70" : "text-[40px] opacity-70"} />
      {making ? (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold">
          <span className="h-2 w-2 rounded-full bg-[var(--pdb-accent)] motion-safe:animate-pulse" />
          {p.status === "queued" ? "Waiting its turn" : "Making the picture…"}
        </span>
      ) : null}
    </div>
  );
}

function PictureRow({ p }: { p: AdminPicture }) {
  return (
    <div className="mb-4 flex items-center gap-4 rounded-[16px] bg-[var(--pdb-raised)] p-3">
      <div className="w-28 shrink-0"><PictureBox p={p} /></div>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="pdb-head truncate text-[15px] font-bold">{carTitle(p)}</div>
        <div className="truncate text-[13px] text-[var(--pdb-muted)]">{carLine(p)}</div>
        <div><ColourChip colour={p.color} /></div>
      </div>
    </div>
  );
}

/** Choice field (Colour / Status / Looks). */
function Select({
  label,
  value,
  onChange,
  options,
  testId,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
  testId?: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${FIELD} appearance-none pr-10`}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
      <PIcon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-muted)]" />
    </label>
  );
}

// ─── dialogs: Make a new picture?, Remove this picture?, Remake older pictures? ──

function RegenerateDialog({ p, onClose, onDone }: { p: AdminPicture; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await regeneratePicture(p.id);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start a new picture");
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Make a new picture?"
      onClose={onClose}
      busy={busy}
      testId="pictures-make-new-dialog"
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn kind="primary" icon="auto_fix_high" busy={busy} onClick={go} data-testid="pictures-make-new-confirm">
            {busy ? "Starting…" : "Make a new one"}
          </Btn>
        </>
      }
    >
      <PictureRow p={p} />
      <div className="flex flex-col gap-3 text-[15px] text-[var(--pdb-text)]">
        <Chip tone="violet" icon="payments">About {money(PICTURE_COST)}</Chip>
        <p>The new one replaces it everywhere. You can bring this one back for 30 days.</p>
        {err ? <ErrorLine>{err}</ErrorLine> : null}
      </div>
    </Dialog>
  );
}

function RemoveDialog({ p, onClose, onDone }: { p: AdminPicture; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await removePicture(p.id);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not remove the picture");
      setBusy(false);
    }
  };
  return (
    <ConfirmDanger
      title="Remove this picture?"
      confirmLabel="Remove picture"
      keepLabel="Cancel"
      busy={busy}
      onClose={onClose}
      onConfirm={go}
      body={
        <div className="flex flex-col gap-3">
          <PictureRow p={p} />
          <p>It will be deleted after 30 days. If it's needed again later, Roam will make a new one.</p>
          {err ? <ErrorLine>{err}</ErrorLine> : null}
        </div>
      }
    />
  );
}

/** "about N will finish this month, the rest from 1 Dec" (§5.2 D1). */
export function remakeBudgetSentence(preview: RemakePreview, spend: { usedUsd: number; budgetUsd: number }, now = new Date()) {
  const left = Math.max(0, spend.budgetUsd - spend.usedUsd);
  if (preview.fitsThisMonth) return null;
  const fit = Math.floor(left / PICTURE_COST);
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const nextLabel = next.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `This month has ${money(left)} of picture budget left. About ${fit.toLocaleString()} pictures will be remade this month; the rest continue from ${nextLabel}.`;
}

function hoursLabel(h: number) {
  if (h < 1) return `About ${Math.max(1, Math.round(h * 60))} min`;
  return `About ${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}`;
}

function SpendStrip({ spend }: { spend: { usedUsd: number; budgetUsd: number } }) {
  const pct = spend.budgetUsd > 0 ? Math.min(100, (spend.usedUsd / spend.budgetUsd) * 100) : 0;
  const high = pct >= 80;
  return (
    <div
      data-testid="pictures-remake-budget"
      className={`flex flex-col gap-2 rounded-[16px] border p-4 text-[14px] ${
        high ? "border-[var(--pdb-danger-border)] bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]" : "border-[var(--pdb-border)] bg-[var(--pdb-raised)] text-[var(--pdb-text)]"
      }`}
    >
      <div className="flex items-center justify-between gap-3 font-semibold">
        <span>This month: {money(spend.usedUsd)} of {money(spend.budgetUsd)}</span>
        <span className="pdb-num">{Math.round(pct)}%</span>
      </div>
      <Bar value={spend.usedUsd} total={spend.budgetUsd} colour={high ? "#c2410c" : "#6d4aff"} />
    </div>
  );
}

function RemakeTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-[96px] flex-col gap-1 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-tint)] p-4">
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      <span className="pdb-head text-[24px] font-bold leading-tight">{value}</span>
    </div>
  );
}

function RemakeDialog({
  spend,
  onClose,
  onDone,
}: {
  spend: { usedUsd: number; budgetUsd: number };
  onClose: () => void;
  onDone: (queued: number) => void;
}) {
  const [preview, setPreview] = useState<RemakePreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    previewRemake().then(setPreview, (e) => setErr(e instanceof Error ? e.message : "Could not count the pictures"));
  }, []);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await startRemake();
      onDone(r.queued);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start remaking");
      setBusy(false);
    }
  };
  const warn = preview ? remakeBudgetSentence(preview, spend) : null;
  return (
    <Dialog
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          {preview ? `Remake ${preview.count.toLocaleString()} older ${preview.count === 1 ? "picture" : "pictures"}?` : "Remake older pictures?"}
          <InfoTip text="New pictures always come first — this runs in the background. Every picture can be brought back for 30 days." />
        </span>
      }
      onClose={onClose}
      busy={busy}
      testId="pictures-remake-dialog"
      footer={
        <>
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn kind="primary" icon="refresh" busy={busy} disabled={!preview || preview.count === 0} onClick={go} data-testid="pictures-remake-start">
            {busy ? "Starting…" : "Start remaking"}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]">
          <PIcon name="refresh" className="text-[30px]" />
        </span>
        {!preview && !err ? (
          <div aria-busy="true" aria-label="Counting pictures" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="pdb-skel h-24 rounded-[16px]" />)}
          </div>
        ) : null}
        {preview ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <RemakeTile label="Pictures" value={preview.count.toLocaleString()} />
              <RemakeTile label="About" value={money(preview.costUsd)} />
              <RemakeTile label="Time" value={hoursLabel(preview.hours)} />
            </div>
            <SpendStrip spend={spend} />
            {warn ? (
              <p className="flex gap-2 text-[14px] text-[var(--pdb-muted)]">
                <PIcon name="schedule" className="text-[20px]" />
                <span>{warn}</span>
              </p>
            ) : null}
            {preview.count === 0 ? <p className="text-[14px] text-[var(--pdb-muted)]">Every picture already has the newest look.</p> : null}
          </>
        ) : null}
        {err ? <ErrorLine>{err}</ErrorLine> : null}
      </div>
    </Dialog>
  );
}

// ─── Upload my own (inside the picture sheet) ──────────────────

const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp"];
const UPLOAD_MAX = 5 * 1024 * 1024;

export function uploadProblem(file: File): string | null {
  if (!UPLOAD_TYPES.includes(file.type)) return "Use a PNG, JPEG or WebP picture.";
  if (file.size > UPLOAD_MAX) return "That picture is bigger than 5 MB.";
  return null;
}

function useReplace(id: string, onDone: () => void) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = uploadProblem(f);
    setErr(problem);
    if (problem) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };
  const reset = () => {
    setFile(null);
    setPreview(null);
    setErr(null);
    setBusy(false);
  };
  const go = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      await replacePicture(id, file);
      reset();
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not upload the picture");
      setBusy(false);
    }
  };
  return { file, preview, err, busy, pick, go, reset };
}

function ReplacePanel({ p, rep }: { p: AdminPicture; rep: ReturnType<typeof useReplace> }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-5" data-testid="pictures-upload-panel">
      <div className="flex flex-col gap-1">
        <h3 className="pdb-head flex items-center gap-2 text-[22px] font-bold">
          Upload my own picture
          <InfoTip text="Best results: the car facing right, level, cut out with nothing behind it (a see-through PNG)." />
        </h3>
        <span className="text-[14px] text-[var(--pdb-muted)]">{carTitle(p)} · {colourName(p.color)}</span>
      </div>
      <div
        data-testid="pictures-upload-drop"
        className="flex flex-col items-center gap-2 rounded-[24px] border-2 border-dashed border-[var(--pdb-control)] bg-[var(--pdb-tint)] p-6 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          rep.pick(e.dataTransfer.files?.[0]);
        }}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--pdb-solid)] text-[var(--pdb-accent)]">
          <PIcon name="cloud_upload" className="text-[24px]" />
        </span>
        <div className="pdb-head text-[15px] font-bold">Drop a PNG, JPEG or WebP here</div>
        <div className="text-[13px] text-[var(--pdb-muted)]">Up to 5 MB</div>
        <Btn icon="upload" onClick={() => input.current?.click()}>Choose file</Btn>
        <input
          ref={input}
          type="file"
          accept={UPLOAD_TYPES.join(",")}
          aria-label="Choose picture file"
          className="sr-only"
          onChange={(e) => rep.pick(e.target.files?.[0])}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Now</span>
          <PictureBox p={p} />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">New</span>
          {rep.preview ? (
            <div className="aspect-[4/3] w-full overflow-hidden rounded-[16px] bg-[var(--pdb-raised)]">
              <img src={rep.preview} alt="New picture" className="h-full w-full object-contain" />
            </div>
          ) : (
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-tint)] text-[13px] text-[var(--pdb-muted)]">
              <PIcon name="directions_car" className="text-[32px] text-[var(--pdb-accent)] opacity-70" />
              No file yet
            </div>
          )}
        </div>
      </div>
      {rep.err ? <ErrorLine>{rep.err}</ErrorLine> : null}
    </div>
  );
}

// ─── Car picture sheet (D2) ───────────────────────────────────

function FactRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[var(--pdb-border)] py-3 text-[14px] last:border-b-0">
      <dt className="text-[var(--pdb-muted)]">{label}</dt>
      <dd className="pdb-head text-right font-bold">{value}</dd>
    </div>
  );
}

function PictureDrawer({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<AdminPictureDetail | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"view" | "replace">("view");
  const [dialog, setDialog] = useState<"regenerate" | "remove" | null>(null);
  const [offerRegen, setOfferRegen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const load = useCallback(() => {
    setLoadErr(null);
    getPicture(id).then(setDetail, (e) => setLoadErr(e instanceof Error ? e.message : "Could not load this picture"));
  }, [id]);
  useEffect(load, [load]);

  const afterChange = () => {
    setDialog(null);
    setMode("view");
    onChanged();
    load();
  };
  const rep = useReplace(id, afterChange);

  const rate = async (rating: "good" | "wrong") => {
    setActionErr(null);
    try {
      await ratePicture(id, rating);
      setOfferRegen(rating === "wrong");
      setDetail((d) => (d ? { ...d, picture: { ...d.picture, rating } } : d));
      onChanged();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Could not save");
    }
  };

  const restore = async () => {
    setActionErr(null);
    setRestoring(true);
    try {
      await restorePicture(id);
      afterChange();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Could not bring it back");
    } finally {
      setRestoring(false);
    }
  };

  const p = detail?.picture;
  const previous = detail ? restorableVersion(detail) : null;
  const how = detail?.howMade;
  const removeReason = "Apps already use this picture. Make a new one or upload your own instead.";

  // Escape closes only the top layer: an open dialog or ⋯ menu handles it; the sheet ignores it then.
  const closeSheet = () => {
    if (dialog || menuOpen) return;
    onClose();
  };

  const footer = !detail || !p ? undefined : mode === "replace" ? (
    <div className="flex w-full flex-col-reverse gap-3 md:flex-row md:justify-end">
      <Btn onClick={() => { rep.reset(); setMode("view"); }} disabled={rep.busy}>Cancel</Btn>
      <Btn kind="primary" icon="check" busy={rep.busy} disabled={!rep.file} onClick={rep.go} data-testid="pictures-upload-use">
        {rep.busy ? "Uploading…" : "Use this picture"}
      </Btn>
    </div>
  ) : (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full flex-wrap items-center gap-3">
        <Btn kind="primary" icon="auto_fix_high" className="flex-1 md:flex-none" onClick={() => setDialog("regenerate")} data-testid="pictures-sheet-make-new">
          Make a new one
        </Btn>
        <div className="hidden flex-wrap items-center gap-3 md:flex">
          <Btn icon="upload" onClick={() => setMode("replace")} data-testid="pictures-sheet-upload">Upload my own</Btn>
          {previous ? (
            <Btn icon="history" busy={restoring} onClick={restore} data-testid="pictures-sheet-bring-back">Bring back earlier</Btn>
          ) : null}
          <Btn
            kind="danger"
            icon="delete"
            disabled={detail.inUse}
            title={detail.inUse ? removeReason : undefined}
            aria-describedby={detail.inUse ? "remove-hint" : undefined}
            onClick={() => setDialog("remove")}
            data-testid="pictures-sheet-remove"
          >
            Remove picture
          </Btn>
        </div>
        <span className="md:hidden" data-testid="pictures-sheet-more">
          <IconBtn icon="more_horiz" label="More picture actions" onClick={() => setMenuOpen(true)} />
        </span>
      </div>
      {detail.inUse ? (
        <p id="remove-hint" className="hidden text-[13px] text-[var(--pdb-muted)] md:block">{removeReason}</p>
      ) : null}
    </div>
  );

  return (
    <>
      <Sheet label="Picture" width={640} onClose={closeSheet} footer={footer} testId="pictures-sheet">
        {loadErr ? (
          <div className="flex flex-col gap-4">
            <div className="flex justify-end"><CloseX onClick={onClose} /></div>
            <CouldNotLoad onRetry={load} />
          </div>
        ) : !detail || !p ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading picture">
            <div className="flex justify-end"><CloseX onClick={onClose} /></div>
            <div className="pdb-skel h-8 w-1/2 rounded-[12px]" />
            <div className="pdb-skel aspect-video w-full rounded-[24px]" />
            <div className="pdb-skel h-40 w-full rounded-[24px]" />
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <header className="flex items-start gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h2 className="pdb-head text-[22px] font-bold leading-7">{carTitle(p)}</h2>
                <span className="text-[14px] text-[var(--pdb-muted)]">{carLine(p)}</span>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <ColourChip colour={p.color} />
                  <StatusPill status={p.status} />
                  <RatingPill rating={p.rating} />
                  <ManualModelBadge make={p.make} model={p.model} />
                  {p.stale ? <Chip tone="slate" icon="history">Old look</Chip> : null}
                </div>
              </div>
              <CloseX onClick={onClose} />
            </header>

            {mode === "replace" ? (
              <ReplacePanel p={p} rep={rep} />
            ) : (
              <>
                <PictureBox p={{ ...p, url: detail.versions.find((v) => !v.retiredAt)?.url ?? p.url }} large ratio="aspect-video" />

                {p.status === "ready" && detail.file ? (
                  <a href={detail.file} target="_blank" rel="noreferrer" data-testid="pictures-sheet-file" className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-4 text-[15px] font-semibold text-[var(--pdb-text)] md:self-start">
                    <PIcon name="download" className="text-[20px]" /> Open full picture
                  </a>
                ) : null}

                {p.status === "ready" ? (
                  <div className="flex flex-col gap-3" data-testid="pictures-sheet-rating">
                    <h3 className="pdb-head text-[15px] font-bold">Is this picture right?</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        aria-pressed={p.rating === "good"}
                        onClick={() => rate("good")}
                        className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border-[1.5px] px-4 text-[15px] font-semibold text-[var(--pdb-ok)] transition ${
                          p.rating === "good" ? "border-[var(--pdb-ok)] bg-[var(--pdb-ok-bg)]" : "border-[var(--pdb-ok)] bg-[var(--pdb-solid)] hover:bg-[var(--pdb-ok-bg)]"
                        }`}
                      >
                        <PIcon name="thumb_up" fill={p.rating === "good"} className="text-[20px]" /> Looks good
                      </button>
                      <button
                        type="button"
                        aria-pressed={p.rating === "wrong"}
                        onClick={() => rate("wrong")}
                        className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border-[1.5px] border-[var(--pdb-danger-border)] px-4 text-[15px] font-semibold text-[var(--pdb-danger)] transition ${
                          p.rating === "wrong" ? "bg-[var(--pdb-danger-bg)]" : "bg-[var(--pdb-solid)] hover:bg-[var(--pdb-danger-bg)]"
                        }`}
                      >
                        <PIcon name="thumb_down" fill={p.rating === "wrong"} className="text-[20px]" /> Looks wrong
                      </button>
                    </div>
                    {offerRegen ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--pdb-warn-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--pdb-warn)]">
                        Marked as wrong. Make a new one?
                        <Btn kind="primary" icon="auto_fix_high" onClick={() => setDialog("regenerate")}>Make a new one</Btn>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <section className="pdb-glass rounded-[24px] p-5" data-testid="pictures-sheet-how">
                  <h3 className="pdb-head text-[15px] font-bold">How it was made</h3>
                  <dl className="mt-1">
                    <FactRow label="Made by" value={p.source === "upload" ? "Uploaded by Roam staff" : "AI"} />
                    <FactRow label="Made on" value={plainDay(how?.madeAt) || "Not yet"} />
                    <FactRow label="Picture style" value={how?.promptVersion != null ? String(how.promptVersion) : "—"} />
                    <FactRow label="Model" value={how?.aiModel || "—"} />
                    <FactRow label="Cost" value={how?.costUsd != null ? money(Number(how.costUsd)) : "—"} />
                    <FactRow label="Tries" value={how?.attempts != null ? String(how.attempts) : "—"} />
                  </dl>
                  {how?.lastError ? <div className="mt-3"><ErrorLine>Last problem: {how.lastError}</ErrorLine></div> : null}
                </section>

                <section className="pdb-glass rounded-[24px] p-5" data-testid="pictures-sheet-versions">
                  <h3 className="pdb-head mb-3 text-[15px] font-bold">Versions</h3>
                  {detail.versions.length === 0 ? (
                    <p className="text-[14px] text-[var(--pdb-muted)]">No earlier versions.</p>
                  ) : (
                    <ul className="flex flex-col">
                      {[...detail.versions].sort((a, b) => b.version - a.version).map((v) => (
                        <li key={v.version} className="flex items-center gap-3 border-b border-[var(--pdb-border)] py-3 last:border-b-0">
                          <div className="w-16 shrink-0">
                            {v.url ? (
                              <img src={v.url.src} alt={`Version ${v.version}`} className="aspect-[4/3] w-full rounded-[12px] bg-[var(--pdb-raised)] object-contain" />
                            ) : (
                              <div className="flex aspect-[4/3] items-center justify-center rounded-[12px] border border-[var(--pdb-border)] bg-[var(--pdb-tint)] text-[11px] text-[var(--pdb-muted)]">Deleted</div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 text-[14px] text-[var(--pdb-text)]">
                            Version {v.version} · {v.source === "upload" ? "Uploaded" : "AI"} · {plainDay(v.createdAt)}
                          </div>
                          {v.retiredAt ? <Chip tone="slate">Earlier</Chip> : <Chip tone="ok">Current</Chip>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                {actionErr ? <ErrorLine>{actionErr}</ErrorLine> : null}
              </>
            )}
          </div>
        )}
      </Sheet>

      {menuOpen && detail && p ? (
        <Dialog title="More" onClose={() => setMenuOpen(false)} testId="pictures-sheet-menu">
          <div className="flex flex-col gap-2 pb-2">
            <MenuRow icon="upload" title="Upload my own" onClick={() => { setMenuOpen(false); setMode("replace"); }} testId="pictures-menu-upload" />
            {previous ? (
              <MenuRow icon="history" title="Bring back earlier" line="Within 30 days" onClick={() => { setMenuOpen(false); restore(); }} testId="pictures-menu-bring-back" />
            ) : null}
            <MenuRow
              icon="delete"
              title="Remove picture"
              danger
              disabled={detail.inUse}
              line={detail.inUse ? removeReason : undefined}
              onClick={() => { setMenuOpen(false); setDialog("remove"); }}
              testId="pictures-menu-remove"
            />
          </div>
        </Dialog>
      ) : null}
      {dialog === "regenerate" && p ? <RegenerateDialog p={p} onClose={() => setDialog(null)} onDone={afterChange} /> : null}
      {dialog === "remove" && p ? (
        <RemoveDialog
          p={p}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            onChanged();
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

// ─── D1 gallery ───────────────────────────────────────────────

function CountCard({
  label,
  value,
  icon,
  tone,
  active,
  pulse,
  onClick,
  testId,
}: {
  label: string;
  value: number;
  icon: string;
  tone: "ok" | "violet" | "danger" | "slate";
  active: boolean;
  pulse?: boolean;
  onClick: () => void;
  testId: string;
}) {
  const circle = {
    ok: "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]",
    violet: "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]",
    danger: "bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]",
    slate: "bg-[var(--pdb-slate-bg)] text-[var(--pdb-slate)]",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-testid={testId}
      className={`pdb-glass flex min-h-[88px] min-w-[148px] shrink-0 items-center gap-4 rounded-[24px] border-2 p-4 text-left transition md:min-w-0 md:p-5 ${
        active ? "border-[var(--pdb-primary)]" : "border-transparent hover:border-[var(--pdb-border)]"
      }`}
    >
      <span className={`relative hidden h-12 w-12 shrink-0 items-center justify-center rounded-full md:flex ${circle}`}>
        <PIcon name={icon} className="text-[24px]" />
        {pulse ? <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-[var(--pdb-primary)] motion-safe:animate-pulse" /> : null}
      </span>
      <span className="flex flex-col">
        <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
        <span className={`pdb-num text-[26px] leading-tight ${tone === "danger" && value > 0 ? "text-[var(--pdb-danger)]" : "text-[var(--pdb-text)]"}`}>
          {value.toLocaleString()}
        </span>
      </span>
    </button>
  );
}

function Banner({
  tone,
  icon,
  children,
  action,
  info,
  testId,
}: {
  tone: "warn" | "danger" | "slate";
  icon: string;
  children: ReactNode;
  action?: ReactNode;
  info?: ReactNode;
  testId: string;
}) {
  const cls = {
    warn: "border-[var(--pdb-danger-border)] bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]",
    danger: "border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] text-[var(--pdb-danger)]",
    slate: "border-[var(--pdb-border)] bg-[var(--pdb-slate-bg)] text-[var(--pdb-slate)]",
  }[tone];
  return (
    <div role="status" data-testid={testId} className={`flex flex-wrap items-center gap-3 rounded-[24px] border px-4 py-3 md:px-6 md:py-4 ${cls}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-solid)]">
        <PIcon name={icon} className="text-[20px]" />
      </span>
      <div className="min-w-0 flex-1 text-[15px] font-semibold">{children}</div>
      {info ? <InfoTip text={info} /> : null}
      {action}
    </div>
  );
}

function timeOfDay(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const STATUS_OPTIONS: Array<[string, string]> = [["", "Status: All"], ["ready", "Ready"], ["queued", "Waiting"], ["generating", "Being made"], ["failed", "Failed"]];
const LOOKS_OPTIONS: Array<[string, string]> = [["", "Looks: Any"], ["good", "Looks good"], ["wrong", "Looks wrong"]];
const COLOUR_OPTIONS: Array<[string, string]> = [["", "Colour: All"], ...PICTURE_COLOURS.map((c) => [c, colourName(c)] as [string, string])];

const WAITS: Record<PlugCarWaiting["why"], string> = {
  making: "Picture on its way",
  failed: "Picture failed",
  which_car: "Which car is this?",
  colour: "Colour not known",
  details: "Generation or body missing",
};

/** Cars people have on Roam Plug that still have no picture: the car and how many, never whose. */
function PlugCars({ onWhichCar }: { onWhichCar?: () => void }) {
  const [cars, setCars] = useState<PlugCarWaiting[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    listPlugCars().then(setCars, () => setFailed(true));
  }, []);
  useEffect(load, [load]);
  if (!failed && !cars?.length) return null;
  const shown = all ? cars ?? [] : (cars ?? []).slice(0, 4);
  return (
    <section className="pdb-glass flex flex-col gap-3 rounded-[24px] p-5 md:p-6" aria-label="Roam Plug cars without a picture" data-testid="pictures-plug-cars">
      <h2 className="pdb-head text-[17px] font-bold">Roam Plug cars without a picture</h2>
      {failed ? (
        <div className="flex flex-wrap items-center justify-between gap-3"><ErrorLine>Couldn't load these cars</ErrorLine><Btn icon="refresh" onClick={load}>Try again</Btn></div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((c) => (
            <li key={[c.make, c.model, c.color, c.why].join("|")} className="flex min-h-[64px] flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--pdb-raised)] px-4 py-3">
              <span className="flex min-w-0 flex-col">
                <b className="pdb-head truncate text-[15px]">{carTitle({ make: spoken(c.make), model: spoken(c.model) })}</b>
                <span className="text-[13px] text-[var(--pdb-muted)]">{[c.color ? colourName(c.color) : "No colour", `${c.cars.toLocaleString()} ${c.cars === 1 ? "car" : "cars"}`].join(" · ")}</span>
              </span>
              {c.why === "which_car" && onWhichCar ? <Btn icon="help" onClick={onWhichCar}>{WAITS.which_car}</Btn> : c.why === "failed" ? <DangerChip>{WAITS.failed}</DangerChip> : <Chip tone={c.why === "making" ? "violet" : "slate"}>{WAITS[c.why]}</Chip>}
            </li>
          ))}
        </ul>
      )}
      {(cars?.length ?? 0) > 4 && !failed ? <div><Btn onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${cars!.length}`}</Btn></div> : null}
    </section>
  );
}

export function VehiclePicturesPage({ isOwner, onBack, onWhichCar }: { isOwner: boolean; onBack: () => void; onWhichCar?: () => void }) {
  const [filters, setFilters] = useState<PictureFilters>({ page: 1 });
  const [searchText, setSearchText] = useState("");
  const [data, setData] = useState<AdminPictureList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [remakeOpen, setRemakeOpen] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [filterSheet, setFilterSheet] = useState(false);
  const [phoneMenu, setPhoneMenu] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    listPictures(filters).then(
      (d) => {
        setData(d);
        setLoading(false);
      },
      (e) => {
        setError(e instanceof Error ? e.message : "Could not load car pictures");
        setLoading(false);
      },
    );
  }, [filters]);
  useEffect(load, [load]);

  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.search === searchText ? f : { ...f, search: searchText, page: 1 }));
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const set = (patch: Partial<PictureFilters>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const clearFilters = () => {
    setSearchText("");
    setFilters({ page: 1 });
  };

  const toggleAi = async () => {
    if (!data) return;
    setToggleBusy(true);
    try {
      const r = await setAiPictures(!data.aiPicturesOn);
      setData({ ...data, aiPicturesOn: r.aiPicturesOn });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not change the setting");
    } finally {
      setToggleBusy(false);
    }
  };

  const spend = data?.pictureSpend ?? { usedUsd: 0, budgetUsd: 0 };
  const spendPct = spend.budgetUsd > 0 ? Math.min(100, (spend.usedUsd / spend.budgetUsd) * 100) : 0;
  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : (filters.page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, filters.page * PAGE_SIZE);
  const filtered = Boolean(filters.search || filters.color || filters.status || filters.rating || filters.stale);
  const filterCount = [filters.color, filters.status, filters.rating, filters.stale].filter(Boolean).length;

  const filterFields = (
    <>
      <Select label="Colour" testId="pictures-filter-colour" value={filters.color ?? ""} onChange={(v) => set({ color: v || undefined })} options={COLOUR_OPTIONS} />
      <Select label="Status" testId="pictures-filter-status" value={filters.status ?? ""} onChange={(v) => set({ status: v || undefined })} options={STATUS_OPTIONS} />
      <Select label="Looks" testId="pictures-filter-looks" value={filters.rating ?? ""} onChange={(v) => set({ rating: v || undefined })} options={LOOKS_OPTIONS} />
    </>
  );

  return (
    <VehiclesFrame
      crumbs={[{ label: "Vehicles", onClick: onBack }, { label: "Car pictures" }]}
      title="Car pictures"
      info="One studio picture per car and colour. Roam makes them as cars are added; apps show them everywhere."
      phoneMenu={isOwner ? () => setPhoneMenu(true) : undefined}
      testId="pictures-page"
    >
      {error && !data ? (
        <CouldNotLoad onRetry={load} />
      ) : !data ? (
        <div className="flex flex-col gap-6" aria-label="Loading car pictures">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className="pdb-skel h-24 rounded-[24px]" />)}
          </div>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="pdb-skel h-72 rounded-[24px]" />)}
          </div>
        </div>
      ) : (
        <>
          {/* Banners */}
          <div className="flex flex-col gap-3 empty:hidden">
            {data.pause?.reason === "key" ? (
              <Banner
                tone="danger"
                icon="key_off"
                testId="pictures-banner-key"
                info="The AI picture service turned down Roam's key. Someone with access to the server settings needs to put in a working key."
              >
                The picture service key was rejected. Roam tries again at {timeOfDay(data.pause.until)}.
              </Banner>
            ) : data.pause ? (
              <Banner
                tone="slate"
                icon="pause_circle"
                testId="pictures-banner-paused"
                action={isOwner && data.aiPicturesOn ? <Btn kind="danger" icon="toggle_off" onClick={toggleAi} busy={toggleBusy}>Turn AI pictures off</Btn> : undefined}
              >
                Paused: the picture service keeps failing. Roam will try again at {timeOfDay(data.pause.until)}.
              </Banner>
            ) : null}
            {!data.aiPicturesOn ? (
              <Banner tone="slate" icon="toggle_off" testId="pictures-banner-off">AI pictures are off. New cars wait until they're turned on.</Banner>
            ) : null}
            {spendPct >= 80 ? (
              <Banner tone="warn" icon="pie_chart" testId="pictures-banner-budget">
                80% of this month's picture budget is used ({money(spend.usedUsd)} of {money(spend.budgetUsd)}).
              </Banner>
            ) : null}
            {data.remakePausedLeft ? (
              <Banner tone="warn" icon="schedule" testId="pictures-banner-remake-paused">
                Remake paused at the monthly budget — {data.remakePausedLeft.toLocaleString()} left, resumes {firstOfNextMonth()}.
              </Banner>
            ) : null}
          </div>

          {/* Count cards that filter (phone: scroll sideways) */}
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-4 md:gap-6 md:overflow-visible md:px-0" data-testid="pictures-counts">
            <CountCard label="Ready" value={data.counts.ready} icon="check_circle" tone="ok" testId="pictures-count-ready" active={filters.status === "ready"} onClick={() => set({ status: filters.status === "ready" ? undefined : "ready", stale: false })} />
            <CountCard label="Being made" value={data.counts.beingMade} icon="autorenew" tone="violet" pulse={data.counts.beingMade > 0} testId="pictures-count-being-made" active={filters.status === "generating"} onClick={() => set({ status: filters.status === "generating" ? undefined : "generating", stale: false })} />
            <CountCard label="Failed" value={data.counts.failed} icon="error" tone="danger" testId="pictures-count-failed" active={filters.status === "failed"} onClick={() => set({ status: filters.status === "failed" ? undefined : "failed", stale: false })} />
            <CountCard label="Old look" value={data.counts.stale} icon="history" tone="slate" testId="pictures-count-old-look" active={Boolean(filters.stale)} onClick={() => set({ stale: !filters.stale, status: undefined })} />
          </div>

          {/* AI pictures card */}
          <section className="pdb-glass flex flex-col gap-4 rounded-[24px] p-5 md:p-6" aria-label="AI pictures" data-testid="pictures-ai-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="pdb-head text-[17px] font-bold">AI pictures</h2>
                {isOwner ? <Chip tone="plain" testId="pictures-owner-only">Owner only</Chip> : null}
              </div>
              {isOwner ? (
                <span className="hidden md:inline-flex">
                  <Btn icon="refresh" onClick={() => setRemakeOpen(true)} data-testid="pictures-remake">Remake older pictures</Btn>
                </span>
              ) : null}
            </div>
            <div className="flex flex-col gap-4 border-t border-[var(--pdb-border)] pt-4 md:flex-row md:items-center md:gap-8">
              <button
                type="button"
                role="switch"
                aria-checked={data.aiPicturesOn}
                aria-label="AI pictures"
                disabled={!isOwner || toggleBusy}
                onClick={toggleAi}
                data-testid="pictures-ai-switch"
                className="flex min-h-[56px] items-center justify-between gap-4 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] px-4 text-left disabled:cursor-not-allowed md:min-h-[48px] md:flex-row-reverse md:justify-end md:border-0 md:bg-transparent md:px-0"
              >
                <span className="pdb-head text-[16px] font-bold">{data.aiPicturesOn ? "AI pictures on" : "AI pictures off"}</span>
                <span
                  aria-hidden
                  className={`relative h-8 w-14 shrink-0 rounded-full transition-colors ${data.aiPicturesOn ? "bg-[var(--pdb-primary)]" : "bg-[var(--pdb-control)]"} ${!isOwner ? "opacity-50" : ""}`}
                >
                  <span className={`absolute top-1 h-6 w-6 rounded-full bg-[#ffffff] shadow transition-all ${data.aiPicturesOn ? "left-7" : "left-1"}`} />
                </span>
              </button>
              <div className="flex flex-1 flex-col gap-2" data-testid="pictures-spend">
                <div className="flex justify-between text-[13px]">
                  <span className="text-[var(--pdb-muted)]">This month {money(spend.usedUsd)} of {money(spend.budgetUsd)}</span>
                  <span className="pdb-num text-[var(--pdb-accent)]">{Math.round(spendPct)}%</span>
                </div>
                <span role="progressbar" aria-label="Picture spend" aria-valuenow={Math.round(spendPct)} aria-valuemin={0} aria-valuemax={100}>
                  <Bar value={spend.usedUsd} total={spend.budgetUsd} colour={spendPct >= 80 ? "#d97706" : "#6d4aff"} />
                </span>
              </div>
            </div>
          </section>

          <PlugCars onWhichCar={onWhichCar} />

          {/* Search + filters */}
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1 md:max-w-[360px]">
              <SearchBox value={searchText} onChange={setSearchText} placeholder="Search a car" label="Search a car" testId="pictures-search" />
            </div>
            <div className="hidden flex-1 items-center gap-3 md:flex [&>label]:flex-1">{filterFields}</div>
            <span className="hidden md:inline-flex">
              <Pill on={Boolean(filters.stale)} onClick={() => set({ stale: !filters.stale })} testId="pictures-old-look-only">Old look only</Pill>
            </span>
            <span className="relative md:hidden" data-testid="pictures-filter-button">
              <IconBtn icon="tune" label="Filters" onClick={() => setFilterSheet(true)} />
              {filterCount > 0 ? (
                <span className="pdb-num pointer-events-none absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--pdb-primary)] px-1 text-[11px] text-[var(--pdb-on-primary)]">
                  {filterCount}
                </span>
              ) : null}
            </span>
          </div>

          {error ? <ErrorLine>{error}</ErrorLine> : null}

          {/* Grid */}
          {data.items.length === 0 ? (
            filtered ? (
              <NoMatch text="No pictures match" onClear={clearFilters} clearLabel="Clear filters" />
            ) : (
              <Empty title="No pictures yet">Roam makes them as cars are added.</Empty>
            )
          ) : (
            <div className={`grid grid-cols-2 gap-3 md:gap-6 xl:grid-cols-4 ${loading ? "opacity-60" : ""}`} aria-busy={loading} data-testid="pictures-grid">
              {data.items.map((p) => (
                <article key={p.id} className="pdb-glass relative flex flex-col gap-2 rounded-[24px] p-3 md:gap-3 md:p-4" data-testid="pictures-card">
                  {/* Phone: the whole card opens the picture. */}
                  <button
                    type="button"
                    aria-label={`Open ${carTitle(p)} ${colourName(p.color)}`}
                    className="absolute inset-0 z-10 rounded-[24px] md:hidden"
                    onClick={() => setOpenId(p.id)}
                  />
                  <div className="relative">
                    <PictureBox p={p} />
                    <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                      <StatusPill status={p.status} />
                      <RatingPill rating={p.rating} />
                      {p.stale ? <Chip tone="slate">Old look</Chip> : null}
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-1 md:gap-2">
                    <h3 className="pdb-head truncate text-[15px] font-bold md:text-[17px]">{carTitle(p)}</h3>
                    <div className="hidden text-[13px] text-[var(--pdb-muted)] md:block">{carLine(p)}</div>
                    <div className="flex items-center justify-between gap-2">
                      <ColourChip colour={p.color} />
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] md:hidden" aria-hidden>
                        <PIcon name="chevron_right" className="text-[20px]" />
                      </span>
                    </div>
                    <div className="hidden text-[13px] text-[var(--pdb-muted)] md:block">{madeLine(p)}</div>
                  </div>
                  <Btn className="hidden w-full md:flex" onClick={() => setOpenId(p.id)}>Open</Btn>
                </article>
              ))}
            </div>
          )}

          {/* Pager */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between" data-testid="pictures-pager">
            <span className="text-[14px] text-[var(--pdb-muted)]">
              Showing <b className="text-[var(--pdb-text)]">{from}–{to}</b> of <b className="text-[var(--pdb-text)]">{total.toLocaleString()}</b>
            </span>
            <div className="grid grid-cols-2 gap-3 md:flex">
              <Btn icon="chevron_left" disabled={filters.page <= 1} onClick={() => set({ page: filters.page - 1 })}>Previous</Btn>
              <Btn disabled={to >= total} onClick={() => set({ page: filters.page + 1 })}>
                Next <PIcon name="chevron_right" className="text-[18px]" />
              </Btn>
            </div>
          </div>
        </>
      )}

      {filterSheet ? (
        <Dialog
          title="Filters"
          onClose={() => setFilterSheet(false)}
          testId="pictures-filter-sheet"
          footer={
            <>
              <Btn onClick={clearFilters} disabled={!filtered}>Clear filters</Btn>
              <Btn kind="primary" onClick={() => setFilterSheet(false)}>Show pictures</Btn>
            </>
          }
        >
          <div className="flex flex-col gap-3 pb-2">
            {filterFields}
            <div>
              <Pill on={Boolean(filters.stale)} onClick={() => set({ stale: !filters.stale })}>Old look only</Pill>
            </div>
          </div>
        </Dialog>
      ) : null}

      {phoneMenu && isOwner ? (
        <Dialog title="More" onClose={() => setPhoneMenu(false)} testId="pictures-more-menu">
          <div className="flex flex-col gap-2 pb-2">
            <MenuRow
              icon="refresh"
              title="Remake older pictures"
              line="Give old-look pictures the newest look"
              onClick={() => {
                setPhoneMenu(false);
                setRemakeOpen(true);
              }}
              testId="pictures-menu-remake"
            />
          </div>
        </Dialog>
      ) : null}

      {openId ? <PictureDrawer id={openId} onClose={() => setOpenId(null)} onChanged={load} /> : null}
      {remakeOpen && isOwner ? (
        <RemakeDialog
          spend={spend}
          onClose={() => setRemakeOpen(false)}
          onDone={(n) => {
            setRemakeOpen(false);
            toast.success(`${n.toLocaleString()} pictures queued for remaking.`);
            load();
          }}
        />
      ) : null}
    </VehiclesFrame>
  );
}
