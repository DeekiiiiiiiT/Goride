// Stitch "Add a catalogue page", "Reading the main page", "Main page added" (web + phone, 29 Dec). Plan S5–S7.
// Works out what the file is: a main page is unpacked here (no AI); a section page goes to the normal reader.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../../auth/AuthContext";
import { formatSize, SavedPageOverlay } from "../../research-engine/SavedPageOverlay";
import { Btn, Dialog, InfoTip, PIcon } from "../kit/pdbKit";
import { readCataloguePage } from "./cataloguePage";
import { answerName, CatalogueError, catalogueKey, retryDrawings, saveMainPage, uploadDrawings, useCarCatalogue, useDrawingUpload, type CatalogueSection, type MainPageSaved, type NameToMatch } from "./catalogueApi";
import { countWord } from "./sectionShared";
import { SectionPicker } from "./SectionPicker";

type Stop = { title: string; detail: string | null };
type View =
  | { kind: "pick" }
  | { kind: "checking"; found: number | null }
  | { kind: "main"; saved: MainPageSaved; site: string; pictures: number }
  | { kind: "section"; file: File }
  | { kind: "stop"; stop: Stop };

const STOP_TITLE = { not_web_page: "That isn't a saved web page", too_big: "This file is too big", no_reader: "This site's main page can't be read yet" } as const;

export function AddCataloguePage({ carId, model, carLabel, about, savedPageId, onClose, onSeeSections, onPlaceParts }: {
  carId: string;
  /** "Roomy" */
  model: string;
  carLabel: string;
  /** The section it was opened from, if any. */
  about?: string;
  /** Open one earlier page's result instead ("Sort these"). */
  savedPageId?: string | null;
  onClose: () => void;
  onSeeSections: () => void;
  onPlaceParts: () => void;
}) {
  const { session } = useAuth();
  const client = useQueryClient();
  const car = useCarCatalogue(carId);
  const upload = useDrawingUpload(carId);
  const [view, setView] = useState<View>({ kind: "pick" });
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = useRef(true);
  const refresh = () => { void client.invalidateQueries({ queryKey: catalogueKey(carId) }); };
  const refreshAll = () => {
    refresh();
    void client.invalidateQueries({ queryKey: ["fp-car", carId] });
    void client.invalidateQueries({ queryKey: ["find-parts-coverage", carId] });
  };
  const close = () => { open.current = false; onClose(); };

  async function read() {
    if (!file) return;
    setView({ kind: "checking", found: null });
    try {
      const page = await readCataloguePage(file);
      if (page.kind === "section") return setView({ kind: "section", file });
      if (page.kind === "stop") return setView({ kind: "stop", stop: { title: STOP_TITLE[page.code], detail: page.detail } });
      setView({ kind: "checking", found: page.sections.length });
      const saved = await saveMainPage(carId, page);
      refreshAll();
      setView({ kind: "main", saved, site: page.site, pictures: page.drawings.size });
      void uploadDrawings(carId, saved.pageId, saved.wanted, page.drawings, (ok, refused) => {
        refresh();
        if (open.current) return;
        if (ok && refused) toast.warning(`The ${model}'s drawings are saved, except ${countWord(refused, "drawing")} that can't be used`);
        else if (ok) toast.success(`The ${model}'s drawings are saved`);
        else toast.error("Some drawings weren't saved. Press Finish on the car's page.");
      });
    } catch (e) {
      const known = e instanceof CatalogueError;
      setView({ kind: "stop", stop: { title: known ? e.message : "The page couldn't be read", detail: known ? e.detail : "Save it again with Ctrl+S, then try once more." } });
    }
  }

  if (view.kind === "section" || savedPageId) {
    return (
      <SavedPageOverlay
        token={session?.access_token ?? ""}
        carId={carId}
        carLabel={carLabel}
        savedPageId={savedPageId}
        startFile={view.kind === "section" ? view.file : null}
        sectionName={(url) => {
          const number = /\/(?:engine|chassis|body|electric)\/([A-Za-z0-9_-]{2,20})\/?(?:[?#]|$)/.exec(url)?.[1];
          const s = number ? car.data?.sections.find((x) => x.number === number) : undefined;
          return s ? `${s.number} ${s.name}` : null;
        }}
        owner
        onClose={close}
        onChanged={refreshAll}
        onCheckPart={() => {}}
      />
    );
  }

  if (view.kind === "pick") {
    return (
      <Dialog
        testId="fp-add-page"
        onClose={close}
        title={
          <span className="flex flex-col">
            <span className="flex items-center gap-2">Add a catalogue page <InfoTip label="How to save the page" text={<>Open the page on the catalogue's website. Press Ctrl+S and save it as "Webpage, Single File".<br />The main page sets up every section. A section's page adds its parts.</>} /></span>
            <span className="text-[14px] font-medium text-[var(--pdb-muted)]">{about ?? carLabel}</span>
          </span>
        }
        footer={<>
          <Btn onClick={close}>Cancel</Btn>
          <Btn kind="primary" disabled={!file} onClick={() => { void read(); }} data-testid="fp-read-page">Read this page</Btn>
        </>}
      >
        <div className="flex flex-col gap-4">
          <input ref={input} type="file" accept=".mhtml,.mht,.html,.htm,text/html,multipart/related" className="hidden" data-testid="fp-page-file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          <div
            className="flex flex-col items-center gap-3 rounded-[24px] border-2 border-dashed border-[var(--pdb-control)] bg-[var(--pdb-raised)] px-4 py-8 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); setFile(e.dataTransfer.files?.[0] ?? null); }}
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name="upload_file" className="text-[28px]" /></span>
            <p className="pdb-head hidden text-[16px] font-bold md:block">Drop the saved page here</p>
            <Btn onClick={() => input.current?.click()}>Choose a file</Btn>
          </div>
          {file ? (
            <div className="flex items-center gap-3 rounded-[18px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-3" data-testid="fp-page-chosen">
              <PIcon name="description" className="text-[24px] text-[var(--pdb-accent)]" />
              <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words text-[14px] font-semibold">{file.name}</span><span className="block text-[13px] text-[var(--pdb-muted)]">{formatSize(file.size)}</span></span>
              <button type="button" aria-label="Remove this file" onClick={() => setFile(null)} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-solid)] md:h-11 md:w-11"><PIcon name="close" className="text-[20px]" /></button>
            </div>
          ) : null}
        </div>
      </Dialog>
    );
  }

  if (view.kind === "stop") {
    return (
      <Dialog testId="fp-page-stop" title={view.stop.title} onClose={close} width={480} footer={<Btn kind="primary" onClick={() => { setFile(null); setView({ kind: "pick" }); }}>Choose another file</Btn>}>
        {view.stop.detail ? <p className="text-[15px] text-[var(--pdb-muted)]">{view.stop.detail}</p> : null}
      </Dialog>
    );
  }

  const saving = view.kind === "main" && upload !== null && upload.state !== "done";
  if (view.kind === "checking" || saving) {
    const found = view.kind === "main" ? view.saved.onPage : view.found;
    const failed = saving && upload.state === "failed";
    const share = saving && upload.total ? upload.saved / upload.total : 0;
    return (
      <Dialog testId="fp-page-reading" title={`Setting up the ${model}'s catalogue`} onClose={close} busy={view.kind === "checking"} footer={
        view.kind === "main" ? <>
          <Btn onClick={close}>{failed ? "Not now" : "Keep working"}</Btn>
          {failed ? <Btn kind="primary" icon="refresh" onClick={retryDrawings}>Try again</Btn> : null}
        </> : undefined
      }>
        <div className="flex flex-col gap-4 pb-2">
          <Step done={found != null}>{found != null ? `${found} sections found` : "Reading the page"}</Step>
          <Step done={view.kind === "main"} later={found == null}>{view.kind === "main" ? "It's the right car" : "Checking it's this car"}</Step>
          <Step later={view.kind !== "main"} failed={failed} right={saving ? `${upload.saved} of ${upload.total}` : undefined}>{failed ? "Some drawings weren't saved" : "Saving drawings"}</Step>
          <div role="progressbar" aria-label="Drawings saved" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="h-2.5 overflow-hidden rounded-full bg-[var(--pdb-raised)]">
            <div className="h-full rounded-full bg-gradient-to-r from-[#6d4aff] to-[#8127cf] transition-all" style={{ width: `${share * 100}%` }} />
          </div>
          <div className="hidden grid-cols-6 gap-2 md:grid" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => {
              const src = saving ? upload.thumbs[i] : undefined;
              return <span key={i} className={`flex aspect-square items-center justify-center overflow-hidden rounded-[14px] border border-[var(--pdb-border)] ${src ? "bg-[#ffffff]" : "bg-[var(--pdb-raised)]"}`}>{src ? <img src={src} alt="" className="h-full w-full object-contain p-1" /> : null}</span>;
            })}
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <MainPageAdded
      saved={view.saved}
      site={view.site}
      model={model}
      drawings={upload?.saved ?? 0}
      refused={upload?.refused ?? 0}
      withoutPictures={!view.pictures}
      first={(car.data?.pages.length ?? 1) < 2}
      counts={car.data?.counts ?? view.saved.counts}
      sectionCount={car.data?.sections.filter((s) => s.listed).length ?? view.saved.listed}
      notListed={car.data?.sections.filter((s) => !s.listed).length ?? view.saved.notListed}
      names={car.data?.names ?? view.saved.names}
      sections={car.data?.sections ?? []}
      onAnswered={refreshAll}
      onClose={close}
      onSee={() => { close(); onSeeSections(); }}
      onPlace={() => { close(); onPlaceParts(); }}
    />
  );
}

function Step({ done, later, failed, right, children }: { done?: boolean; later?: boolean; failed?: boolean; right?: string; children: string }) {
  return (
    <p className={`flex items-center gap-3 text-[15px] font-semibold ${later ? "text-[var(--pdb-faint)]" : ""}`}>
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${done ? "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]" : failed ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"}`}>
        {done ? <PIcon name="check" className="text-[18px]" /> : failed ? <PIcon name="priority_high" className="text-[18px]" /> : later ? null : <PIcon name="progress_activity" className="animate-spin text-[18px]" />}
      </span>
      <span className="flex-1">{children}</span>
      {right ? <span className="pdb-num text-[14px] text-[var(--pdb-muted)]">{right}</span> : null}
    </p>
  );
}

function MainPageAdded({ saved, site, model, drawings, refused, withoutPictures, first, counts, sectionCount, notListed, names, sections, onAnswered, onClose, onSee, onPlace }: {
  saved: MainPageSaved;
  site: string;
  model: string;
  drawings: number;
  refused: number;
  withoutPictures: boolean;
  first: boolean;
  counts: MainPageSaved["counts"];
  sectionCount: number;
  notListed: number;
  names: NameToMatch[];
  sections: CatalogueSection[];
  onAnswered: () => void;
  onClose: () => void;
  onSee: () => void;
  onPlace: () => void;
}) {
  const nothingNew = !saved.added && !drawings;
  return (
    <Dialog testId="fp-page-added" title="" onClose={onClose} width={680} footer={<>
      {counts.unplaced ? <Btn onClick={onPlace}>Place {countWord(counts.unplaced, "part")}</Btn> : null}
      <Btn kind="primary" onClick={onSee} data-testid="fp-see-sections">See the sections</Btn>
    </>}>
      <div className="flex flex-col items-center gap-5 pb-2">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"><PIcon name="check" className="text-[32px]" /></span>
        <h2 className="pdb-head text-center text-[22px] font-extrabold leading-7 md:text-[28px] md:leading-8">
          {nothingNew ? "You've added this page before. Nothing new on it." : first ? `The ${model}'s catalogue is set up` : `Added from ${site}`}
        </h2>
        <dl className="grid w-full grid-cols-2 gap-3 md:grid-cols-4">
          <Tile n={sectionCount} label="sections" />
          <Tile n={drawings} label={first ? "drawings" : "new drawings"} />
          <Tile n={counts.placed} label="parts placed" />
          <Tile n={counts.unplaced} label="not placed yet" warn={counts.unplaced > 0} />
        </dl>
        {notListed ? <p className="text-[14px] text-[var(--pdb-muted)]">{countWord(notListed, "section")} not listed for this version</p> : null}
        {refused ? <p className="text-[14px] text-[var(--pdb-muted)]">{countWord(refused, "drawing")} on this page can't be used</p> : null}
        {withoutPictures ? <p className="rounded-[16px] bg-[var(--pdb-warn-bg)] px-4 py-3 text-[14px] font-semibold text-[var(--pdb-warn)]">This file has no drawings in it. Save the page again as "Webpage, Single File" and add it once more.</p> : null}
        <NamesToMatch names={names} sections={sections} onAnswered={onAnswered} />
      </div>
    </Dialog>
  );
}
function Tile({ n, label, warn }: { n: number; label: string; warn?: boolean }) {
  return (
    <div className={`flex flex-col rounded-[18px] px-4 py-3 md:items-center ${warn ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]" : "bg-[var(--pdb-raised)]"}`}>
      <dd className="pdb-head pdb-num text-[26px] font-extrabold leading-8">{n}</dd>
      <dt className="text-[13px]">{label}</dt>
    </div>
  );
}

/** Names a site gave with no section number: the same as one of the maker's, or one of its own. */
export function NamesToMatch({ names, sections, onAnswered }: { names: NameToMatch[]; sections: CatalogueSection[]; onAnswered: () => void }) {
  const [same, setSame] = useState<NameToMatch | null>(null);
  const [busy, setBusy] = useState("");
  if (!names.length) return null;
  async function answer(name: NameToMatch, sameAs: string | null) {
    setBusy(name.id);
    try {
      await answerName(name, sameAs);
      setSame(null);
      onAnswered();
      toast.success(sameAs ? "Matched" : "Kept as its own section");
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="flex w-full flex-col gap-3 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] p-4" data-testid="fp-names">
      <h3 className="text-[14px] font-semibold">{countWord(names.length, "name")} to match</h3>
      {names.map((n) => (
        <div key={n.id} className="flex flex-col gap-3 md:flex-row md:items-center">
          <p className="flex-1 text-[15px] font-semibold">{n.name}</p>
          <span className="grid grid-cols-2 gap-2 md:flex">
            <Btn disabled={Boolean(busy)} onClick={() => setSame(n)}>Same as…</Btn>
            <Btn busy={busy === n.id && !same} disabled={Boolean(busy)} className="whitespace-nowrap" onClick={() => { void answer(n, null).catch((e) => toast.error(e instanceof Error ? e.message : "That couldn't be saved. Try again.")); }}>Keep as its own</Btn>
          </span>
        </div>
      ))}
      {same ? <SectionPicker title="Same as…" about={same.name} words={same.name} confirm="It's this one" sections={sections.filter((s) => s.number)} onPick={(s) => answer(same, s.id)} onClose={() => setSame(null)} /> : null}
    </div>
  );
}
