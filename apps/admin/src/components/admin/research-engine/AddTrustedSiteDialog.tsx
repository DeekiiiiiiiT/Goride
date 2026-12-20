/**
 * Add a trusted site (Stitch screen 11). Self-contained: it makes its own save call, shows the toast and tells
 * the caller through onAdded, so the Trusted sources page and the Add parts step can both open it.
 * Edits are the platform owner's alone (RE-21); the server checks that too.
 */
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../../auth/AuthContext";
import { researchApi } from "../../../services/researchEngineService";
import { Btn, Dialog, FIELD, PIcon } from "../parts-database/kit/pdbKit";

export type TrustedSiteKind = "part_maker" | "car_maker" | "reference";

const PICKED = "bg-[var(--pdb-tint)] ring-2 ring-[var(--pdb-primary)]";
const UNPICKED = "bg-[var(--pdb-raised)] hover:bg-[var(--pdb-tint)]";

function Step({ n, children }: { n: number; children: string }) {
  return (
    <span className="flex items-center gap-2 text-[15px] font-semibold text-[var(--pdb-text)]">
      <span className="pdb-num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[13px] text-[var(--pdb-accent)]">{n}</span>
      {children}
    </span>
  );
}

export function AddTrustedSiteDialog({
  initialDomain = "",
  initialMaker,
  initialKind = "part_maker",
  knownMakers,
  onClose,
  onAdded,
}: {
  /** Fills the address box, e.g. the site the person was just looking at. */
  initialDomain?: string;
  /** Ticks this maker from the start. */
  initialMaker?: string;
  initialKind?: TrustedSiteKind;
  /** Makers already on file, offered as one-tap choices per kind. */
  knownMakers?: Partial<Record<TrustedSiteKind, string[]>>;
  onClose: () => void;
  /** Called after the site is saved (the dialog then closes itself). */
  onAdded?: (domain: string) => void;
}) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const [address, setAddress] = useState(initialDomain);
  const [kind, setKind] = useState<TrustedSiteKind>(initialKind);
  const [makers, setMakers] = useState<string[]>(initialMaker && initialKind !== "reference" ? [initialMaker] : []);
  const [extra, setExtra] = useState("");
  const [read, setRead] = useState<"allowed" | "blocked">("allowed");
  const [checkedAt, setCheckedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  const trimmed = address.trim();
  const needsHttps = /^http:\/\//i.test(trimmed);
  const domain = trimmed.replace(/^https?:\/\//i, "").split("/")[0].toLowerCase();
  const domainOk = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain);
  const choices = [...new Set([...(knownMakers?.[kind] ?? []), ...makers])];
  const canSave = Boolean(token) && domainOk && !needsHttps && (kind === "reference" || makers.length > 0);

  async function save() {
    setBusy(true);
    try {
      await researchApi.addSite(token, { domain, kind, makers: kind === "reference" ? [] : makers, automatedRead: read, checkedAt });
      toast.success(`${domain} added`);
      onAdded?.(domain);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  const kindCard = (k: TrustedSiteKind, title: string, line: string) => (
    <label key={k} className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-[16px] p-4 transition ${kind === k ? PICKED : UNPICKED}`}>
      <input
        type="radio"
        name="site_kind"
        className="mt-1 h-5 w-5 shrink-0 accent-[var(--pdb-primary)]"
        checked={kind === k}
        onChange={() => {
          setKind(k);
          setMakers([]);
        }}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`text-[15px] font-semibold ${kind === k ? "text-[var(--pdb-accent)]" : "text-[var(--pdb-text)]"}`}>{title}</span>
        <span className="text-[13px] text-[var(--pdb-muted)]">{line}</span>
      </span>
    </label>
  );

  return (
    <Dialog
      title="Add a trusted site"
      onClose={onClose}
      busy={busy}
      width={600}
      testId="add-site-dialog"
      footer={
        <>
          <Btn kind="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn kind="primary" icon="add_circle" busy={busy} disabled={!canSave} onClick={() => void save()} data-testid="add-site-save">
            Add site
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <p className="text-[14px] text-[var(--pdb-muted)]">A catalogue Roam may use to confirm parts and specs.</p>

        <div className="flex flex-col gap-2">
          <Step n={1}>Website address</Step>
          <label className="relative block">
            <span className="sr-only">Website address</span>
            <PIcon name="language" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-faint)]" />
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. sbparts.jp or https://parts.example.com"
              data-testid="site-address"
              className={`${FIELD} pl-12`}
            />
          </label>
          {needsHttps ? (
            <p className="text-[13px] font-semibold text-[var(--pdb-danger)]" data-testid="needs-https">
              Needs https
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <Step n={2}>What kind of site is it?</Step>
          <div role="radiogroup" aria-label="What kind of site is it?" className="flex flex-col gap-2">
            {kindCard("part_maker", "Part maker", "The maker's own parts catalogue (for example SB, NiBK). It confirms its own parts.")}
            {kindCard("car_maker", "Car-maker catalogue", "A catalogue of the car maker's own parts. It confirms parts for that maker's cars.")}
            {kindCard("reference", "Reference only (can suggest, can't confirm)", "A cross-reference list. Its numbers always need checking.")}
          </div>
        </div>

        {kind !== "reference" ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <Step n={3}>Which makers does it cover?</Step>
              <span className="text-[13px] font-semibold text-[var(--pdb-accent)]">{makers.length} chosen</span>
            </div>
            {choices.length ? (
              <div className="flex flex-wrap gap-2">
                {choices.map((m) => {
                  const on = makers.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setMakers((prev) => (on ? prev.filter((x) => x !== m) : [...prev, m]))}
                      className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition md:min-h-[44px] ${
                        on ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "border border-[var(--pdb-border)] bg-[var(--pdb-raised)] text-[var(--pdb-text)]"
                      }`}
                    >
                      <PIcon name={on ? "check" : "add"} className="text-[18px]" />
                      {m}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className="flex gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Add another maker</span>
                <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add another maker" data-testid="add-another-maker" className={FIELD} />
              </label>
              <Btn
                kind="secondary"
                disabled={!extra.trim()}
                onClick={() => {
                  const m = extra.trim();
                  setMakers((prev) => (prev.includes(m) ? prev : [...prev, m]));
                  setExtra("");
                }}
              >
                Add
              </Btn>
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Step n={kind === "reference" ? 3 : 4}>Does it allow automatic reading?</Step>
          <div role="radiogroup" aria-label="Does it allow automatic reading?" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(
              [
                ["allowed", "Yes, I checked its rules", "Roam reads its pages directly"],
                ["blocked", "No, browser checks only", "You check its pages in your browser"],
              ] as const
            ).map(([v, title, line]) => (
              <label key={v} className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-[16px] p-4 transition ${read === v ? PICKED : UNPICKED}`}>
                <input type="radio" name="auto_read" className="mt-1 h-5 w-5 shrink-0 accent-[var(--pdb-primary)]" checked={read === v} onChange={() => setRead(v)} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className={`text-[15px] font-semibold ${read === v ? "text-[var(--pdb-accent)]" : "text-[var(--pdb-text)]"}`}>{title}</span>
                  <span className="text-[13px] text-[var(--pdb-muted)]">{line}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-[var(--pdb-muted)] sm:max-w-[260px]">
            Checked on
            <input type="date" value={checkedAt} onChange={(e) => setCheckedAt(e.target.value)} className={FIELD} />
          </label>
        </div>
      </div>
    </Dialog>
  );
}
