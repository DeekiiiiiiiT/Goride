/**
 * A site's lookup rules (Stitch screen 12): "How Roam looks things up". Code and API keep the old name "recipe";
 * the screen says "lookup rule". Edits are the platform owner's alone (RE-21).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { researchApi, type LookupRecipe, type TrustedSite } from "../../../services/researchEngineService";
import { listVehicleCatalogPicker } from "../../../services/vehicleCatalogService";
import type { VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import { Btn, Chip, CloseX, CouldNotLoad, Dialog, Empty, FIELD, PIcon, Sheet } from "../parts-database/kit/pdbKit";
import { shortDate, siteName } from "./researchModel";
import { makesOf, modelsOf, partNumberOptions, type PickOption, versionLabels, versionsFor, yearOptions } from "./carPick";
import { SearchPick } from "./SearchPick";

export const OWNER_ONLY = "Only the platform owner can change trusted sites.";

const RULE_STEPS: Record<LookupRecipe["kind"], Array<{ title: string; line: (site: string) => string }>> = {
  search_then_page: [
    { title: "Search for the car", line: (s) => `Puts the car's model and frame code into ${s}'s search` },
    { title: "Open the matching result", line: () => "Opens the result for this car version" },
    { title: "Read the row with the number", line: () => "Keeps the row only when the number and the car are in it" },
  ],
  by_part_number: [
    { title: "Search for the part number", line: (s) => `Puts the part number into ${s}'s search` },
    { title: "Check the car", line: () => "The car's frame code must be in the same row" },
    { title: "Save the row", line: () => "Keeps a copy of the row it found" },
  ],
  form_then_page: [
    { title: "Fill in the search form", line: (s) => `Puts the part number into ${s}'s search form and sends it` },
    { title: "Open the page it leads to", line: () => "Reads the part page the site opens" },
    { title: "Check the car's row", line: () => "Keeps it only when the page lists the number and the car's row points to this part for that position" },
  ],
  browser_check_link: [
    { title: "Make the catalogue link", line: (s) => `Builds the ${s} page link for this car` },
    { title: "You open it in your browser", line: () => "Roam never reads this site itself" },
    { title: "You paste the matching line", line: () => "Roam checks the car and the value are in it" },
  ],
};

const KIND_LABEL: Record<LookupRecipe["kind"], string> = {
  search_then_page: "Search by car, then open the result",
  by_part_number: "Search by part number",
  browser_check_link: "Browser check link",
  form_then_page: "Fill the site's search form, then read the page it opens",
};

const CARD = "rounded-[24px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] shadow-[var(--pdb-shadow)]";
const LABEL = "flex flex-col gap-1.5 text-[14px] font-semibold text-[var(--pdb-muted)]";
const HINT = "text-[13px] font-normal text-[var(--pdb-faint)]";
const BAD = "text-[13px] font-semibold text-[var(--pdb-danger)]";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function LookupRulesSheet({ token, site, owner, onClose }: { token: string; site: TrustedSite; owner: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<LookupRecipe[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<LookupRecipe | "new" | null>(null);
  const [testing, setTesting] = useState<LookupRecipe | null>(null);
  const [busy, setBusy] = useState(false);
  const name = siteName(site.domain);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setRows(await researchApi.recipes(token, site.domain));
    } catch {
      setFailed(true);
    }
  }, [token, site.domain]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      setEditing(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  }

  const active = (rows ?? []).filter((r) => r.active).length;

  return (
    <Sheet label="How Roam looks things up" onClose={onClose} width={640} testId="recipes-drawer" footer={<p className="py-2 text-[14px] text-[var(--pdb-muted)]">Changes take effect on the next run.</p>}>
      <div className="flex flex-col gap-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h2 className="pdb-head text-[22px] font-bold leading-7 text-[var(--pdb-text)]">How Roam looks things up</h2>
            <p className="break-words text-[14px] text-[var(--pdb-muted)]">
              {name} ({site.domain})
            </p>
            {rows ? (
              <span>
                <Chip tone={active ? "ok" : "plain"}>{plural(active, "lookup rule on", "lookup rules on")}</Chip>
              </span>
            ) : null}
          </div>
          <CloseX onClick={onClose} />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">Lookup rules</h3>
          <Btn kind="primary" icon="add" disabled={!owner} title={owner ? undefined : OWNER_ONLY} onClick={() => setEditing("new")} data-testid="add-recipe">
            Add a lookup rule
          </Btn>
        </div>

        {editing === "new" ? <LookupRuleForm busy={busy} onCancel={() => setEditing(null)} onSave={(b) => void run(() => researchApi.addRecipe(token, site.domain, b), "Lookup rule added")} /> : null}

        {failed && !rows ? <CouldNotLoad onRetry={() => void load()} /> : null}
        {!failed && rows === null ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
            <div className="pdb-skel h-48 rounded-[24px]" />
            <div className="pdb-skel h-48 rounded-[24px]" />
          </div>
        ) : null}
        {rows?.length === 0 && editing !== "new" ? <Empty title="No lookup rules yet.">Roam only uses search results on this site.</Empty> : null}

        {(rows ?? []).map((r) =>
          editing !== "new" && editing?.id === r.id ? (
            <LookupRuleForm key={r.id} recipe={r} busy={busy} onCancel={() => setEditing(null)} onSave={(b) => void run(() => researchApi.patchRecipe(token, r.id, b), "Lookup rule saved")} />
          ) : (
            <article key={r.id} className={`${CARD} flex flex-col gap-4 p-5 md:p-6`} data-testid="recipe-card">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
                    <PIcon name={r.kind === "by_part_number" || r.kind === "form_then_page" ? "pin" : r.kind === "browser_check_link" ? "web" : "directions_car"} className="text-[20px]" />
                  </span>
                  <h4 className="pdb-head min-w-0 break-words text-[16px] font-bold text-[var(--pdb-text)]">{r.name || KIND_LABEL[r.kind]}</h4>
                </div>
                {r.active ? <Chip tone="ok" icon="check">On</Chip> : <Chip tone="plain">Off</Chip>}
              </div>
              <ol className="flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4">
                {RULE_STEPS[r.kind].map((s, i) => (
                  <li key={s.title} className="flex items-start gap-3">
                    <span className="pdb-num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-primary)] text-[13px] text-[var(--pdb-on-primary)]">{i + 1}</span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[14px] font-semibold text-[var(--pdb-text)]">{s.title}</span>
                      <span className="text-[13px] leading-snug text-[var(--pdb-muted)]">{s.line(name)}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="flex items-center gap-2 text-[13px] text-[var(--pdb-muted)]" data-testid="recipe-worked">
                <PIcon name="auto_awesome" className="text-[18px] text-[var(--pdb-accent)]" />
                {r.worked > 0 ? `Worked ${r.worked} ${r.worked === 1 ? "time" : "times"} · last on ${shortDate(r.lastWorkedAt)}` : "Not run yet"}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                {r.kind !== "browser_check_link" ? (
                  <Btn kind="secondary" icon="science" disabled={!owner} title={owner ? undefined : OWNER_ONLY} onClick={() => setTesting(r)} data-testid="recipe-test">
                    Test on a car
                  </Btn>
                ) : null}
                <Btn kind="secondary" icon="edit" disabled={!owner} title={owner ? undefined : OWNER_ONLY} onClick={() => setEditing(r)}>
                  Edit
                </Btn>
                {r.active ? (
                  <Btn kind="secondary" disabled={!owner || busy} title={owner ? undefined : OWNER_ONLY} onClick={() => void run(() => researchApi.patchRecipe(token, r.id, { active: false }), "Lookup rule turned off")}>
                    Turn off
                  </Btn>
                ) : (
                  <Btn kind="secondary" disabled={!owner || busy} title={owner ? undefined : OWNER_ONLY} onClick={() => void run(() => researchApi.patchRecipe(token, r.id, { active: true }), "Lookup rule turned on")}>
                    Turn on
                  </Btn>
                )}
              </div>
            </article>
          ),
        )}
      </div>
      {testing ? <TestOnCarDialog key={testing.id} token={token} recipe={testing} onClose={() => setTesting(null)} /> : null}
    </Sheet>
  );
}

function LookupRuleForm({
  recipe,
  busy,
  onCancel,
  onSave,
}: {
  recipe?: LookupRecipe;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: { name: string; kind: LookupRecipe["kind"]; searchUrlTemplate: string; formBodyTemplate?: string; resultLinkRule?: string; notes?: string }) => void;
}) {
  const [name, setName] = useState(recipe?.name ?? "");
  const [kind, setKind] = useState<LookupRecipe["kind"]>(recipe?.kind ?? "by_part_number");
  const [tpl, setTpl] = useState(recipe?.search_url_template ?? "");
  const [linkRule, setLinkRule] = useState(recipe?.result_link_rule ?? "");
  const [formBody, setFormBody] = useState(recipe?.form_body_template ?? "");
  const [notes, setNotes] = useState(recipe?.notes ?? "");
  const usesLink = kind === "search_then_page" || kind === "form_then_page";
  const tplOk = /^https:\/\//.test(tpl.trim());
  const formOk = kind !== "form_then_page" || /^[^=&\s]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(formBody.trim());
  const canSave = !busy && Boolean(name.trim()) && tplOk && formOk && !(kind === "form_then_page" && !formBody.trim());

  return (
    <div className={`${CARD} flex flex-col gap-4 p-5 md:p-6`} data-testid="recipe-form">
      <h4 className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">{recipe ? "Edit lookup rule" : "New lookup rule"}</h4>
      <label className={LABEL}>
        Name
        <input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} placeholder="Search by part number" />
      </label>
      <label className={LABEL}>
        How it looks things up
        <select className={FIELD} value={kind} onChange={(e) => setKind(e.target.value as LookupRecipe["kind"])}>
          <option value="by_part_number">{KIND_LABEL.by_part_number}</option>
          <option value="search_then_page">{KIND_LABEL.search_then_page}</option>
          <option value="form_then_page">{KIND_LABEL.form_then_page}</option>
          <option value="browser_check_link">{KIND_LABEL.browser_check_link}</option>
        </select>
      </label>
      <label className={LABEL}>
        Lookup address
        <input className={`${FIELD}`} value={tpl} onChange={(e) => setTpl(e.target.value)} placeholder="https://example.com/search?q={number}" />
        <span className={HINT}>
          Use {"{number}"}, {"{chassis}"}, {"{model}"}, {"{make}"} or {"{engine}"} where the value goes.
        </span>
        {tpl && !tplOk ? <span className={BAD}>Needs https</span> : null}
      </label>
      {kind === "form_then_page" ? (
        <label className={LABEL}>
          Form fields
          <input
            className={`${FIELD}`}
            value={formBody}
            onChange={(e) => setFormBody(e.target.value)}
            placeholder="txtPartNo={number}&txtClass=1"
            maxLength={1000}
            data-testid="recipe-form-fields"
          />
          <span className={HINT}>The fields the site&apos;s search form sends, joined with &amp;. Put {"{number}"} where the part number goes.</span>
          {formBody && !formOk ? <span className={BAD}>Write them like name=value&amp;name=value</span> : null}
        </label>
      ) : null}
      {usesLink ? (
        <label className={LABEL}>
          {kind === "form_then_page" ? "Result link contains (only if the form opens a list)" : "Result link contains"}
          <input className={FIELD} value={linkRule} onChange={(e) => setLinkRule(e.target.value)} placeholder="/catalog/" />
        </label>
      ) : null}
      <label className={LABEL}>
        Notes
        <input className={FIELD} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Btn kind="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Btn>
        <Btn
          kind="primary"
          busy={busy}
          disabled={!canSave}
          data-testid="recipe-save"
          onClick={() =>
            onSave({
              name: name.trim(),
              kind,
              searchUrlTemplate: tpl.trim(),
              formBodyTemplate: kind === "form_then_page" ? formBody.trim() : undefined,
              resultLinkRule: usesLink ? linkRule.trim() : "",
              notes: notes.trim() || undefined,
            })
          }
        >
          Save lookup rule
        </Btn>
      </div>
    </div>
  );
}

/**
 * Escape closes only this dialog, not the sheet under it: the capture listener runs first and stops the
 * sheet's own Escape listener from also firing.
 */
function useEscClosesTopOnly(onClose: () => void, busy: boolean) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose, busy]);
}

/** "Test on a car": runs once for a chosen car, shows the row found or "Nothing found", saves no data. */
function TestOnCarDialog({ token, recipe, onClose }: { token: string; recipe: LookupRecipe; onClose: () => void }) {
  const [cars, setCars] = useState<VehicleCatalogRecord[] | null>(null);
  const [carsFailed, setCarsFailed] = useState(false);
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [versionId, setVersionId] = useState("");
  const [onFile, setOnFile] = useState<PickOption[]>([]);
  const [onFileState, setOnFileState] = useState<"idle" | "loading" | "ok" | "failed">("idle");
  // Each run gets a number; a reply for an older run (or an older car) is ignored.
  const runId = useRef(0);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ found: boolean; block?: string; reason?: string } | null>(null);
  const needsNumber = recipe.kind === "by_part_number" || recipe.kind === "form_then_page";
  useEscClosesTopOnly(onClose, false);

  const loadCars = useCallback(() => {
    setCarsFailed(false);
    void listVehicleCatalogPicker(token)
      .then((r) => setCars(r.items))
      .catch(() => {
        setCars([]);
        setCarsFailed(true);
      });
  }, [token]);
  useEffect(() => {
    loadCars();
  }, [loadCars]);

  // Make → model → year → version, in plain words (owner rule: no frame or engine codes to type).
  const list = useMemo(() => cars ?? [], [cars]);
  const makes = useMemo(() => makesOf(list).map((m) => ({ value: m, label: m })), [list]);
  const models = useMemo(() => (make ? modelsOf(list, make).map((m) => ({ value: m, label: m })) : []), [list, make]);
  const years = useMemo(() => (make && model ? yearOptions(list, make, model) : []), [list, make, model]);
  const versions = useMemo(() => (make && model && year ? versionsFor(list, make, model, year) : []), [list, make, model, year]);
  const versionOptions = useMemo(() => {
    const labels = versionLabels(versions);
    return versions.map((c) => ({ value: c.id, label: labels.get(c.id) ?? `${c.make} ${c.model}` }));
  }, [versions]);
  // One version that year → it is the car; several → the person picks one.
  const car = versions.length === 1 ? versions[0] : versions.find((c) => c.id === versionId) ?? null;

  // Part numbers already on file for this car, so a number can be picked instead of typed.
  useEffect(() => {
    setOnFile([]);
    setOnFileState("idle");
    if (!car || !needsNumber) return;
    let live = true;
    setOnFileState("loading");
    void researchApi
      .coverage(token, car.id)
      .then((cov) => {
        if (!live) return;
        setOnFile(partNumberOptions(cov.parts ?? []));
        setOnFileState("ok");
      })
      .catch(() => {
        if (live) setOnFileState("failed");
      });
    return () => {
      live = false;
    };
  }, [token, car, needsNumber]);

  // Any change of car or number makes an older reply stale.
  useEffect(() => {
    runId.current += 1;
    setBusy(false);
  }, [car, number]);

  async function test() {
    if (!car) return;
    const mine = ++runId.current;
    setBusy(true);
    setResult(null);
    try {
      const reply = await researchApi.testRecipe(token, recipe.id, car.id, number.trim() || undefined);
      if (mine === runId.current) setResult(reply);
    } catch (e) {
      if (mine === runId.current) toast.error(e instanceof Error ? e.message : "The test didn't run");
    } finally {
      if (mine === runId.current) setBusy(false);
    }
  }

  return (
    <Dialog
      title="Test on a car"
      onClose={onClose}
      width={680}
      testId="recipe-test-panel"
      footer={
        <>
          <Btn kind="secondary" onClick={onClose}>
            Close
          </Btn>
          <Btn kind="primary" icon="science" busy={busy} disabled={!car || (needsNumber && !number.trim())} onClick={() => void test()} data-testid="recipe-test-run">
            {busy ? "Testing…" : "Run test"}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-[var(--pdb-muted)]">
          {recipe.name || KIND_LABEL[recipe.kind]}. Nothing is saved.
        </p>
        {cars === null ? <div className="pdb-skel h-12 rounded-[16px]" aria-busy="true" aria-label="Loading cars" /> : null}
        {carsFailed ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--pdb-warn-bg)] p-4 text-[14px] text-[var(--pdb-warn)]">
            Couldn&apos;t load the cars.
            <Btn kind="secondary" icon="refresh" onClick={loadCars}>
              Try again
            </Btn>
          </div>
        ) : null}
        {cars !== null && !carsFailed && cars.length === 0 ? <p className="text-[14px] text-[var(--pdb-muted)]">No cars on file yet.</p> : null}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <SearchPick
            label="Make"
            placeholder="Choose a make"
            options={makes}
            value={make}
            testId="recipe-test-make"
            onChange={(v) => {
              setMake(v);
              setModel("");
              setYear("");
              setVersionId("");
              setNumber("");
              setResult(null);
            }}
          />
          <SearchPick
            label="Model"
            placeholder={make ? "Choose a model" : "Choose a make first"}
            options={models}
            value={model}
            disabled={!make}
            testId="recipe-test-model"
            onChange={(v) => {
              setModel(v);
              setYear("");
              setVersionId("");
              setNumber("");
              setResult(null);
            }}
          />
          <SearchPick
            label="Year"
            placeholder={model ? "Choose a year" : "Choose a model first"}
            options={years}
            value={year}
            disabled={!model}
            testId="recipe-test-year"
            onChange={(v) => {
              setYear(v);
              setVersionId("");
              setNumber("");
              setResult(null);
            }}
          />
        </div>
        {versions.length > 1 ? (
          <SearchPick
            label="Version"
            placeholder="Choose the version"
            options={versionOptions}
            value={versionId}
            testId="recipe-test-version"
            onChange={(v) => {
              setVersionId(v);
              setNumber("");
              setResult(null);
            }}
          />
        ) : null}
        {car && versions.length === 1 ? (
          <p className="text-[14px] text-[var(--pdb-muted)]" data-testid="recipe-test-only-version">
            {versionOptions[0]?.label}
          </p>
        ) : null}
        {needsNumber ? (
          <SearchPick
            label="Part number to look for"
            placeholder={
              !car ? "Choose the car first" : onFileState === "loading" ? "Loading the parts on file…" : onFile.length ? "Choose a part on file, or type a number" : "Type the number to look for"
            }
            options={onFile}
            value={number}
            disabled={!car}
            testId="recipe-test-number"
            allowTyped="Look for"
            emptyText={
              onFileState === "failed"
                ? "Couldn't load the numbers on file. Type one."
                : onFileState === "loading"
                  ? "Loading the parts on file…"
                  : "No numbers on file for this car yet. Type one."
            }
            onChange={(v) => {
              setNumber(v);
              setResult(null);
            }}
          />
        ) : null}
        {result ? (
          result.found && result.block ? (
            <div className="flex flex-col gap-2 rounded-[16px] bg-[var(--pdb-ok-bg)] p-4" data-testid="saved-page-text">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-[15px] font-semibold text-[var(--pdb-ok)]">
                  <PIcon name="check_circle" fill className="text-[20px]" />
                  Row found
                </span>
                <Btn kind="quiet" onClick={() => setResult(null)}>
                  Hide
                </Btn>
              </div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--pdb-text)]">{result.block}</p>
            </div>
          ) : (
            <p className="rounded-[16px] bg-[var(--pdb-raised)] p-4 text-[14px] text-[var(--pdb-muted)]" data-testid="recipe-test-nothing">
              Nothing found.
            </p>
          )
        ) : null}
      </div>
    </Dialog>
  );
}
