/**
 * S5 Parts database → Trusted sources — Stitch screens 10 (list), 11 (Add a site) and 12 (a site's lookup rules).
 * The one trusted list (RE-11): trusted_site + trusted_source. Edits are the platform owner's alone (RE-21) and are
 * logged on the server. "Pages confirmed" = trusted_site.pages_confirmed; "Worked N times" = job reads with a row found.
 * Shown inside the Parts database frame (a `.pdb` element), so the kit colours apply.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../../auth/AuthContext";
import { researchApi, type SiteRead, type TrustedSite } from "../../../services/researchEngineService";
import { deleteTrustedSourceMaker, renameTrustedSourceMaker } from "../parts-database/partsDatabaseApi";
import { Btn, Chip, ConfirmDanger, CouldNotLoad, Dialog, Empty, FIELD, GroupTitle, LoadingTiles, PIcon, Pill } from "../parts-database/kit/pdbKit";
import { shortDate, siteName } from "./researchModel";
import { AddTrustedSiteDialog, type TrustedSiteKind } from "./AddTrustedSiteDialog";
import { LookupRulesSheet, OWNER_ONLY } from "./LookupRulesSheet";

export { AddTrustedSiteDialog, type TrustedSiteKind } from "./AddTrustedSiteDialog";

type Kind = TrustedSiteKind;
type EditableMaker = { kind: "car_maker" | "part_maker"; maker: string };

const GROUPS: Array<{ kind: Kind; title: string; dot: string; line: string }> = [
  {
    kind: "part_maker",
    title: "Part makers",
    dot: "var(--pdb-ok)",
    line: "A part maker's own catalogue confirms its own parts. Two part makers naming the same factory number confirm it too.",
  },
  {
    kind: "car_maker",
    title: "Car-maker catalogues",
    dot: "var(--pdb-primary)",
    line: "The car maker's catalogue confirms a part for its own cars. Sites that block Roam are checked in your browser.",
  },
  {
    kind: "reference",
    title: "Reference only",
    dot: "var(--pdb-faint)",
    line: "Reference sites can suggest a number. They never confirm one.",
  },
];

const CARD = "rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] shadow-[var(--pdb-shadow)]";

function siteKind(s: TrustedSite): Kind {
  const kinds = new Set(s.makers.map((m) => m.kind));
  if (kinds.has("car_maker")) return "car_maker";
  if (kinds.has("part_maker")) return "part_maker";
  return "reference";
}

function editableMakers(s: TrustedSite): EditableMaker[] {
  return s.makers.filter((m): m is EditableMaker => m.kind !== "reference" && m.maker !== "All makers");
}

/** Logo tile text: a short name as is ("SB", "NiBK"), else its first two letters ("Am"). */
export function logoText(domain: string): string {
  const n = siteName(domain);
  return n.length <= 4 ? n : n.slice(0, 2);
}

function ReadChip({ s }: { s: TrustedSite }) {
  const date = s.automated_read_checked_at ? ` · checked ${shortDate(s.automated_read_checked_at)}` : "";
  if (s.automated_read === "allowed") return <Chip tone="ok" icon="check_circle">Roam can read it{date}</Chip>;
  if (s.automated_read === "blocked") return <Chip tone="violet" icon="web">Browser check only{date}</Chip>;
  return <Chip tone="plain">Not checked yet</Chip>;
}

export function TrustedSitesScreen({ owner }: { owner: boolean }) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const [sites, setSites] = useState<TrustedSite[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [recipesFor, setRecipesFor] = useState<TrustedSite | null>(null);
  const [removing, setRemoving] = useState<TrustedSite | null>(null);
  const [makerAction, setMakerAction] = useState<{ site: TrustedSite; mode: "rename" | "remove" } | null>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try {
      setSites(await researchApi.trustedSites(token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load trusted sources");
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, msg: string): Promise<boolean> {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      await load();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const knownMakers = useMemo(() => {
    const out: Record<Kind, string[]> = { car_maker: [], part_maker: [], reference: [] };
    for (const s of sites ?? []) for (const m of s.makers) if (m.maker !== "All makers" && !out[m.kind].includes(m.maker)) out[m.kind].push(m.maker);
    for (const k of Object.keys(out) as Kind[]) out[k].sort();
    return out;
  }, [sites]);

  if (error && !sites) return <CouldNotLoad onRetry={() => void load()} />;
  if (!sites) return <LoadingTiles count={4} testId="trusted-loading" />;

  const addButton = (
    <Btn kind="primary" icon="add" disabled={!owner} title={owner ? undefined : OWNER_ONLY} onClick={() => setAdding(true)} data-testid="add-site">
      Add a site
    </Btn>
  );

  return (
    <div className="flex flex-col gap-6 p-2 md:p-4" data-testid="trusted-sites">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="pdb-head text-[24px] font-bold leading-tight text-[var(--pdb-text)]">Trusted sources</h2>
          <p className="text-[14px] text-[var(--pdb-muted)]">Where Roam is allowed to confirm parts and specs.</p>
        </div>
        {addButton}
      </div>

      {sites.length === 0 ? (
        <Empty title="No trusted sites yet.">Add the catalogues Roam may use to confirm parts.</Empty>
      ) : (
        GROUPS.map((g) => {
          const rows = sites.filter((s) => siteKind(s) === g.kind);
          return (
            <section key={g.kind} className={`${CARD} flex flex-col gap-4 p-4 md:gap-0 md:overflow-hidden md:p-0`} data-testid={`site-group-${g.kind}`}>
              <div className="flex flex-col gap-2 md:p-6">
                <GroupTitle dot={g.dot} right={<Chip tone="plain">{rows.length} {rows.length === 1 ? "site" : "sites"}</Chip>}>
                  {g.title}
                </GroupTitle>
                <p className="text-[14px] text-[var(--pdb-muted)]">{g.line}</p>
              </div>
              {rows.length === 0 ? <p className="text-[14px] text-[var(--pdb-muted)] md:border-t md:border-[var(--pdb-border)] md:px-6 md:py-5">No sites yet.</p> : null}
              {rows.map((s) => (
                <SiteRow
                  key={s.domain}
                  site={s}
                  showPages={g.kind !== "reference"}
                  owner={owner}
                  busy={busy}
                  logOpen={openLog === s.domain}
                  token={token}
                  onToggleLog={() => setOpenLog(openLog === s.domain ? null : s.domain)}
                  onRules={() => setRecipesFor(s)}
                  onMark={() =>
                    void run(
                      () => researchApi.markSite(token, s.domain, s.automated_read === "allowed" ? "blocked" : "allowed"),
                      s.automated_read === "allowed" ? `${s.domain} is now a browser-check site` : `Roam may read ${s.domain}`,
                    )
                  }
                  onRemove={() => setRemoving(s)}
                  onMaker={(mode) => setMakerAction({ site: s, mode })}
                />
              ))}
            </section>
          );
        })
      )}

      <div className={`${CARD} flex items-start gap-4 p-5`} data-testid="trust-rule-card">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
          <PIcon name="gavel" className="text-[20px]" />
        </span>
        <p className="text-[14px] leading-6 text-[var(--pdb-text)]">
          Confirmed when the car maker&apos;s catalogue lists it, the part maker&apos;s own catalogue lists its own part, or two part makers agree.
          Reference sites can suggest but never confirm.
        </p>
      </div>

      {adding ? <AddTrustedSiteDialog knownMakers={knownMakers} onClose={() => setAdding(false)} onAdded={() => void load()} /> : null}

      {recipesFor ? (
        <LookupRulesSheet
          token={token}
          site={recipesFor}
          owner={owner}
          onClose={() => {
            setRecipesFor(null);
            void load();
          }}
        />
      ) : null}

      {removing ? (
        <div data-testid="remove-site-dialog">
          <ConfirmDanger
            title={`Remove ${removing.domain}?`}
            body="Roam stops using it. Its lookup rules are turned off. Parts it already confirmed stay on file."
            confirmLabel="Remove site"
            keepLabel="Keep it"
            busy={busy}
            onClose={() => setRemoving(null)}
            onConfirm={() => {
              const d = removing.domain;
              void run(() => researchApi.removeSite(token, d), `${d} removed`).then((ok) => ok && setRemoving(null));
            }}
          />
        </div>
      ) : null}

      {makerAction ? (
        <MakerDialog
          key={`${makerAction.site.domain}-${makerAction.mode}`}
          site={makerAction.site}
          mode={makerAction.mode}
          busy={busy}
          onClose={() => setMakerAction(null)}
          onRename={(m, to) =>
            void run(() => renameTrustedSourceMaker({ kind: m.kind, from: m.maker, to }), `Renamed to ${to}`).then((ok) => ok && setMakerAction(null))
          }
          onRemove={(m) => void run(() => deleteTrustedSourceMaker({ kind: m.kind, maker: m.maker }), `${m.maker} removed`).then((ok) => ok && setMakerAction(null))}
        />
      ) : null}
    </div>
  );
}

function SiteRow({
  site: s,
  showPages,
  owner,
  busy,
  logOpen,
  token,
  onToggleLog,
  onRules,
  onMark,
  onRemove,
  onMaker,
}: {
  site: TrustedSite;
  showPages: boolean;
  owner: boolean;
  busy: boolean;
  logOpen: boolean;
  token: string;
  onToggleLog: () => void;
  onRules: () => void;
  onMark: () => void;
  onRemove: () => void;
  onMaker: (mode: "rename" | "remove") => void;
}) {
  const makers = s.makers.filter((m) => m.maker !== "All makers");
  const canEditMakers = editableMakers(s).length > 0;
  return (
    <div
      className="flex flex-col gap-4 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 md:rounded-none md:border-x-0 md:border-b-0 md:p-6"
      data-testid="site-row"
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span className="pdb-head flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[var(--pdb-text)] text-[14px] font-bold text-[var(--pdb-solid)]">
            {logoText(s.domain)}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <a
                href={`https://${s.domain}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] min-w-0 items-center gap-1.5 break-all text-[16px] font-semibold text-[var(--pdb-text)] hover:text-[var(--pdb-accent)]"
              >
                {s.domain}
                <PIcon name="open_in_new" className="text-[18px] text-[var(--pdb-faint)]" />
              </a>
            <div className="flex flex-wrap items-center gap-2">
              <ReadChip s={s} />
              {showPages ? <Chip tone="slate" testId="pages-confirmed">Pages confirmed: {s.pages_confirmed}</Chip> : null}
            </div>
            {makers.length ? (
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--pdb-muted)]">
                <span>Makers:</span>
                {makers.map((m) => (
                  <Chip key={`${m.kind}-${m.maker}`} tone="plain">
                    {m.maker}
                  </Chip>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2 xl:shrink-0">
          <Btn kind="secondary" icon="history" className="flex-1 xl:flex-none" onClick={onToggleLog} aria-expanded={logOpen} data-testid="site-reads">
            Last reads
          </Btn>
          <Btn kind="secondary" icon="receipt_long" className="flex-1 xl:flex-none" onClick={onRules} data-testid="site-recipes">
            Lookup rules ({s.recipeCount})
          </Btn>
          <SiteMenu site={s} owner={owner} busy={busy} canEditMakers={canEditMakers} onMark={onMark} onRemove={onRemove} onMaker={onMaker} />
        </div>
      </div>
      {logOpen ? <ReadLog token={token} domain={s.domain} /> : null}
    </div>
  );
}

/** The site's ⋯ menu: the owner's changes. */
function SiteMenu({
  site: s,
  owner,
  busy,
  canEditMakers,
  onMark,
  onRemove,
  onMaker,
}: {
  site: TrustedSite;
  owner: boolean;
  busy: boolean;
  canEditMakers: boolean;
  onMark: () => void;
  onRemove: () => void;
  onMaker: (mode: "rename" | "remove") => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  const off = !owner || busy;
  const item = "flex min-h-[48px] w-full items-center gap-3 rounded-[12px] px-3 text-left text-[14px] font-semibold hover:bg-[var(--pdb-raised)] disabled:cursor-not-allowed disabled:text-[var(--pdb-disabled)] disabled:hover:bg-transparent md:min-h-[44px]";
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`More for ${s.domain}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="site-menu"
        onClick={() => setOpen((v) => !v)}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] transition hover:bg-[var(--pdb-raised)] md:h-11 md:w-11"
      >
        <PIcon name="more_horiz" className="text-[22px]" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-14 z-30 flex w-64 flex-col rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 text-[var(--pdb-text)] shadow-[var(--pdb-shadow)]">
          {!owner ? <p className="px-3 py-2 text-[13px] text-[var(--pdb-muted)]">{OWNER_ONLY}</p> : null}
          {canEditMakers ? (
            <>
              <button role="menuitem" type="button" className={item} disabled={off} onClick={pick(() => onMaker("rename"))}>
                <PIcon name="edit" className="text-[20px]" /> Rename maker
              </button>
              <button role="menuitem" type="button" className={item} disabled={off} onClick={pick(() => onMaker("remove"))}>
                <PIcon name="person_remove" className="text-[20px]" /> Remove maker
              </button>
            </>
          ) : null}
          <button role="menuitem" type="button" className={item} disabled={off} onClick={pick(onMark)} data-testid="site-mark">
            <PIcon name="language" className="text-[20px]" />
            {s.automated_read === "allowed" ? "Mark as browser check" : "Mark as readable"}
          </button>
          <button role="menuitem" type="button" className={`${item} text-[var(--pdb-danger)]`} disabled={off} onClick={pick(onRemove)} data-testid="site-remove">
            <PIcon name="delete" className="text-[20px]" /> Remove site
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Rename or remove one of a site's makers. The change is for that maker on every trusted site. Remove always asks first. */
function MakerDialog({
  site,
  mode,
  busy,
  onClose,
  onRename,
  onRemove,
}: {
  site: TrustedSite;
  mode: "rename" | "remove";
  busy: boolean;
  onClose: () => void;
  onRename: (m: EditableMaker, to: string) => void;
  onRemove: (m: EditableMaker) => void;
}) {
  const makers = editableMakers(site);
  const [picked, setPicked] = useState<EditableMaker | null>(makers.length === 1 ? makers[0] : null);
  const [confirming, setConfirming] = useState(mode === "remove" && makers.length === 1);
  const [name, setName] = useState(makers.length === 1 ? makers[0].maker : "");
  const keyOf = (m: EditableMaker) => `${m.kind}-${m.maker}`;

  if (mode === "remove" && confirming && picked) {
    return (
      <ConfirmDanger
        title={`Remove ${picked.maker}?`}
        body={`This takes ${picked.maker} off every trusted site, not only ${site.domain}.`}
        confirmLabel="Remove maker"
        keepLabel="Keep it"
        busy={busy}
        onClose={onClose}
        onConfirm={() => onRemove(picked)}
      />
    );
  }

  const chooser =
    makers.length > 1 ? (
      <div className="flex flex-col gap-2">
        <span className="text-[14px] font-semibold text-[var(--pdb-muted)]">Which maker?</span>
        <div className="flex flex-wrap gap-2">
          {makers.map((m) => (
            <Pill
              key={keyOf(m)}
              on={picked ? keyOf(picked) === keyOf(m) : false}
              onClick={() => {
                setPicked(m);
                setName(m.maker);
              }}
            >
              {m.maker}
            </Pill>
          ))}
        </div>
      </div>
    ) : null;

  if (mode === "remove") {
    return (
      <Dialog
        title="Remove maker"
        onClose={onClose}
        busy={busy}
        width={480}
        footer={
          <>
            <Btn kind="secondary" onClick={onClose}>
              Cancel
            </Btn>
            <Btn kind="danger" disabled={!picked} onClick={() => setConfirming(true)}>
              Remove maker
            </Btn>
          </>
        }
      >
        {chooser}
      </Dialog>
    );
  }

  const to = name.trim();
  const canSave = Boolean(picked) && Boolean(to) && to !== picked?.maker;
  return (
    <Dialog
      title="Rename maker"
      onClose={onClose}
      busy={busy}
      width={480}
      footer={
        <>
          <Btn kind="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn kind="primary" busy={busy} disabled={!canSave} onClick={() => picked && onRename(picked, to)}>
            Save name
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {chooser}
        <label className="flex flex-col gap-1.5 text-[14px] font-semibold text-[var(--pdb-muted)]">
          New name
          <input className={FIELD} value={name} disabled={!picked} onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="text-[13px] text-[var(--pdb-muted)]">The new name shows on every trusted site with this maker.</p>
      </div>
    </Dialog>
  );
}

function ReadLog({ token, domain }: { token: string; domain: string }) {
  const [rows, setRows] = useState<SiteRead[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setFailed(false);
    researchApi
      .siteReads(token, domain)
      .then((r) => !cancelled && setRows(r))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [token, domain, attempt]);
  return (
    <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-raised)] p-4" data-testid="site-read-log">
      <h4 className="pdb-head text-[15px] font-bold text-[var(--pdb-text)]">Last reads</h4>
      {failed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--pdb-muted)]">
          Couldn&apos;t load the last reads.
          <Btn kind="secondary" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Btn>
        </div>
      ) : null}
      {!failed && rows === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
          <div className="pdb-skel h-10 rounded-[12px]" />
          <div className="pdb-skel h-10 rounded-[12px]" />
        </div>
      ) : null}
      {rows?.length === 0 ? <p className="text-[14px] text-[var(--pdb-muted)]">Roam hasn&apos;t read this site yet.</p> : null}
      {rows?.map((r) => (
        <div key={r.id} className="flex flex-col gap-2 border-t border-[var(--pdb-border)] pt-2 first-of-type:border-t-0 md:flex-row md:items-center md:justify-between">
          <span className="min-w-0 break-all text-[13px] text-[var(--pdb-muted)]">{r.url}</span>
          <span className="flex flex-wrap items-center gap-2">
            {r.purpose === "recipe_test" ? <Chip tone="plain">Test</Chip> : null}
            {r.path === "owner_browser" ? <Chip tone="violet">You checked it</Chip> : null}
            {r.path === "roam_saved_page" ? <Chip tone="violet">Roam, from a saved page</Chip> : null}
            {r.foundRow ? <Chip tone="ok">Row found</Chip> : <Chip tone="plain">{r.httpStatus ? `No row · ${r.httpStatus}` : "No row"}</Chip>}
            <span className="text-[13px] text-[var(--pdb-muted)]">{shortDate(r.readAt)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
