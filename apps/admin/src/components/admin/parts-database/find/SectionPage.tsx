// Stitch "Section page" (web + phone, 29 Dec): the big drawing beside the parts on it. Plan S2, S3.
import { useState } from "react";
import { toast } from "sonner";
import { Btn, Card, Chip, CouldNotLoad, IconBtn, PIcon, Pill, StatusChip, btnClass } from "../kit/pdbKit";
import { useCatalogueSection, type CatalogueSection, type SectionNumber, type SectionPart } from "./catalogueApi";
import { DrawingBox, ROUND, countWord, placeWords } from "./sectionShared";
import { DrawingViewer } from "./DrawingViewer";

type Filter = "all" | "front" | "rear" | "check";

export function SectionPage({ carId, section, owner, onStep, onAddPage, onPart, onNumber, onSort }: {
  carId: string;
  section: CatalogueSection;
  owner: boolean;
  /** Previous / next section, or null at the ends. */
  onStep: { prev: (() => void) | null; next: (() => void) | null };
  onAddPage: () => void;
  onPart: (componentId: string) => void;
  onNumber: (n: SectionNumber) => void;
  onSort: (savedPageId: string) => void;
}) {
  const detail = useCatalogueSection(carId, section.id);
  const [at, setAt] = useState(0);
  const [big, setBig] = useState(false);
  // A drawing that did not load: "Try again" asks for its link again and draws it afresh.
  const [broken, setBroken] = useState("");
  const [tries, setTries] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [fold, setFold] = useState(false);
  const d = detail.data;
  const drawings = d?.drawings.length ? d.drawings : section.drawing ? [section.drawing] : [];
  const index = Math.min(at, Math.max(0, drawings.length - 1));
  const parts = d?.parts ?? [];
  const has = {
    front: parts.some((p) => p.position?.includes("front")),
    rear: parts.some((p) => p.position?.includes("rear")),
    check: parts.some((p) => p.numbers.some((n) => n.checking)),
  };
  // Confirming the last part to check takes its button away, so the list goes back to all of them.
  const on: Filter = (filter === "check" ? has.check : has.front && has.rear) ? filter : "all";
  const shown = parts.filter((p) => on === "all" || (on === "check" ? p.numbers.some((n) => n.checking) : p.position?.includes(on)));
  const site = drawings[index]?.site ?? null;
  const from = site ? [`From ${site}`, drawings[index]?.grade].filter(Boolean).join(" · ") : "";
  const siteUrl = d?.site?.url ?? section.siteUrl;
  const steps = (
    <span className="flex shrink-0 items-center gap-2">
      <IconBtn icon="chevron_left" label="Previous section" disabled={!onStep.prev} onClick={() => onStep.prev?.()} />
      <IconBtn icon="chevron_right" label="Next section" disabled={!onStep.next} onClick={() => onStep.next?.()} />
    </span>
  );

  return (
    <div className="flex flex-col gap-4 md:gap-5" data-testid="fp-section-page">
      <div className="hidden items-center justify-between gap-4 md:flex">
        <h2 className="pdb-head text-[28px] font-extrabold leading-tight lg:text-[32px]">
          {section.name}{" "}
          <span className="whitespace-nowrap text-[15px] font-medium text-[var(--pdb-muted)]">{[section.number, section.parts ? countWord(section.parts, "part number") : ""].filter(Boolean).join(" · ")}</span>
        </h2>
        {steps}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 md:gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card className="!p-3 md:!p-5 xl:sticky xl:top-20" testId="fp-section-drawing">
          <div className="relative">
            <button type="button" disabled={!drawings.length} onClick={() => setBig(true)} aria-label={`Make the drawing of ${section.name} bigger`} className="block w-full overflow-hidden rounded-[18px] border border-[var(--pdb-border)]">
              <DrawingBox
                key={`${index}-${tries}`}
                onBroken={() => setBroken(drawings[index]?.url ?? "")}
                drawing={drawings[index] ?? null}
                chapter={section.chapter}
                alt={`Drawing of ${section.name}`}
                icon={72}
                className="aspect-[4/3] w-full p-2"
                fallback={<span className="text-[14px] font-semibold text-[var(--pdb-muted)]" data-testid="fp-drawing-broken">Drawing couldn't load</span>}
              />
            </button>
            {drawings.length ? (
              <button type="button" onClick={() => setBig(true)} className="absolute right-2 top-2 inline-flex h-12 min-w-12 items-center justify-center gap-2 rounded-full border border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-3 text-[14px] font-semibold text-[var(--pdb-accent)] md:h-11 md:px-4" aria-label="Make bigger" data-testid="fp-make-bigger">
                <PIcon name="open_in_full" className="text-[18px]" /><span className="hidden md:inline">Make bigger</span>
              </button>
            ) : null}
          </div>
          {broken && broken === drawings[index]?.url ? (
            <Btn icon="refresh" className="mt-3 w-full" onClick={() => { setBroken(""); void detail.refetch().finally(() => setTries((n) => n + 1)); }}>Try again</Btn>
          ) : null}
          {site || drawings.length > 1 ? (
            <div className="flex min-h-12 items-center justify-between gap-3 px-1 pt-2">
              <span className="text-[13px] text-[var(--pdb-muted)]">{from}</span>
              {drawings.length > 1 ? (
                <span className="flex items-center gap-1">
                  <button type="button" aria-label="Previous drawing" onClick={() => setAt((index - 1 + drawings.length) % drawings.length)} className={`${ROUND} md:!h-11 md:!w-11`}><PIcon name="chevron_left" className="text-[20px]" /></button>
                  <span className="pdb-num whitespace-nowrap px-1 text-[13px] font-semibold">{index + 1} of {drawings.length}</span>
                  <button type="button" aria-label="Next drawing" onClick={() => setAt((index + 1) % drawings.length)} className={`${ROUND} md:!h-11 md:!w-11`}><PIcon name="chevron_right" className="text-[20px]" /></button>
                </span>
              ) : null}
            </div>
          ) : null}
          {d?.otherVersion ? (
            <p className="mt-2 rounded-[14px] bg-[var(--pdb-warn-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--pdb-warn)]" data-testid="fp-other-version">
              Page is for {d.otherVersion.page}. This car is {d.otherVersion.car}.
            </p>
          ) : null}
        </Card>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-3 md:hidden">
            <p className="text-[14px] text-[var(--pdb-muted)]">{[section.number, section.parts ? countWord(section.parts, "part number") : ""].filter(Boolean).join(" · ")}</p>
            {steps}
          </div>
          {detail.isError && !d ? <CouldNotLoad onRetry={() => { void detail.refetch(); }} /> : null}
          {detail.isLoading ? <div aria-busy="true" aria-label="Loading" data-testid="pdb-loading" className="flex flex-col gap-3">{[0, 1, 2].map((i) => <div key={i} className="pdb-skel h-20 rounded-[20px]" />)}</div> : null}
          {d && !parts.length ? (
            <Card className="flex flex-col items-center gap-4 py-10 text-center" testId="fp-section-empty">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name="upload_file" className="text-[30px]" /></span>
              <h3 className="pdb-head text-[18px] font-bold">No parts yet</h3>
              {owner ? <span className="hidden md:block"><Btn kind="primary" onClick={onAddPage} data-testid="fp-section-add">Add this section's page</Btn></span> : null}
              {siteUrl ? <OpenSite url={siteUrl} /> : null}
            </Card>
          ) : null}
          {has.check || (has.front && has.rear) ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              <Pill on={on === "all"} onClick={() => setFilter("all")}>All</Pill>
              {has.front && has.rear ? <><Pill on={on === "front"} onClick={() => setFilter("front")}>Front</Pill><Pill on={on === "rear"} onClick={() => setFilter("rear")}>Rear</Pill></> : null}
              {has.check ? <Pill on={on === "check"} onClick={() => setFilter("check")}>Needs checking</Pill> : null}
            </div>
          ) : null}
          {shown.length ? (
            <ul className="flex flex-col gap-3 md:gap-0 md:overflow-hidden md:rounded-[24px] md:border md:border-[var(--pdb-border)] md:bg-[var(--pdb-solid)] md:shadow-[var(--pdb-shadow)]" data-testid="fp-section-parts">
              {shown.map((p) => <PartRow key={p.key} part={p} owner={owner} onPart={onPart} onNumber={onNumber} />)}
            </ul>
          ) : null}
          {d?.notKept.length ? (
            <div className="rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)]" data-testid="fp-not-kept">
              <button type="button" aria-expanded={fold} onClick={() => setFold(!fold)} className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left text-[14px] font-semibold">
                Also on the page, not kept · {d.notKept.length}
                <PIcon name={fold ? "expand_less" : "expand_more"} className="text-[22px]" />
              </button>
              {fold ? (
                <div className="flex flex-col gap-3 border-t border-[var(--pdb-border)] p-4">
                  <ul className="flex flex-col gap-2">
                    {d.notKept.map((r) => (
                      <li key={r.number} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
                        {r.code ? <Code>{r.code}</Code> : null}
                        <span className="min-w-0 flex-1">{r.name}</span>
                        <span className="pdb-num whitespace-nowrap text-[var(--pdb-muted)]">{r.number}</span>
                      </li>
                    ))}
                  </ul>
                  {owner && d.lastPageId ? <Btn className="self-start" onClick={() => onSort(d.lastPageId!)}>Sort these</Btn> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {big && drawings.length ? <DrawingViewer drawings={drawings} index={index} title={section.name} number={section.number} onIndex={setAt} onClose={() => setBig(false)} /> : null}
    </div>
  );
}

export function OpenSite({ url }: { url: string }) {
  return <a href={url} target="_blank" rel="noreferrer" className={btnClass("secondary", "w-full md:w-auto")}>Open the catalogue page<PIcon name="open_in_new" className="text-[18px]" /></a>;
}
const Code = ({ children }: { children: string }) => (
  <span className="pdb-num inline-flex min-w-[68px] items-center justify-center rounded-[10px] bg-[var(--pdb-tint)] px-2 py-1 text-[13px] font-semibold text-[var(--pdb-accent)]">{children}</span>
);

function PartRow({ part, owner, onPart, onNumber }: { part: SectionPart; owner: boolean; onPart: (id: string) => void; onNumber: (n: SectionNumber) => void }) {
  async function copy(number: string) {
    try {
      await navigator.clipboard.writeText(number);
      toast.success("Part number copied");
    } catch {
      toast.error("Couldn't copy. Select the number instead.");
    }
  }
  const allSame = part.numbers.every((n) => n.checking === part.numbers[0].checking);
  const where = placeWords(part.position, part.side);
  return (
    <li data-testid="fp-section-part" className="flex flex-col gap-3 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-4 md:flex-row md:rounded-none md:border-0 md:border-b md:last:border-b-0">
      <div className="flex min-w-0 items-start gap-3 md:w-[34%] md:shrink-0">
        {part.codes.length ? <span className="flex shrink-0 flex-col gap-1">{part.codes.map((c) => <Code key={c}>{c}</Code>)}</span> : null}
        <span className="min-w-0 flex-1">
          <span className="pdb-head block text-[15px] font-bold leading-5">{part.name}</span>
          {where ? <span className="block text-[13px] text-[var(--pdb-muted)]">{where}</span> : null}
          {allSame ? <span className="mt-2 block"><StatusChip status={part.numbers[0].checking ? "needs_checking" : "verified"} /></span> : null}
        </span>
        {part.componentId ? <IconBtn icon="chevron_right" label={`Open ${part.name}${where ? `, ${where.toLowerCase()}` : ""}`} onClick={() => onPart(part.componentId!)} /> : null}
      </div>
      <ul className="flex min-w-0 flex-1 flex-col gap-3">
        {part.numbers.map((n) => (
          <li key={`${n.number}-${n.brand}`} className="flex min-w-0 flex-col gap-1.5">
            <span className="flex items-center gap-2">
              <button type="button" onClick={() => onNumber(n)} data-testid="fp-section-number" className="min-h-[48px] min-w-0 flex-1 rounded-[14px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] px-3 py-1.5 text-left hover:bg-[var(--pdb-raised)] md:min-h-[44px]">
                <span className="pdb-num block break-words text-[15px] font-semibold text-[var(--pdb-accent)]">{n.number}</span>
                {n.brand || n.dates ? <span className="block text-[13px] leading-4 text-[var(--pdb-muted)]">{[n.brand, n.dates].filter(Boolean).join(" · ")}</span> : null}
              </button>
              <IconBtn icon="content_copy" label={`Copy ${n.number}`} onClick={() => { void copy(n.number); }} />
              {!allSame ? <span className="hidden w-[156px] shrink-0 md:block"><StatusChip status={n.checking ? "needs_checking" : "verified"} /></span> : null}
            </span>
            {!allSame || n.grade ? (
              <span className={`flex flex-wrap gap-2 ${n.grade ? "" : "md:hidden"}`}>
                {!allSame ? <span className="md:hidden"><StatusChip status={n.checking ? "needs_checking" : "verified"} /></span> : null}
                {n.grade ? <Chip>{n.grade} only</Chip> : null}
              </span>
            ) : null}
            {n.others.map((o) => (
              <span key={o.number} className="flex flex-wrap items-center gap-2 rounded-[14px] bg-[var(--pdb-warn-bg)] px-3 py-2 text-[13px] font-semibold text-[var(--pdb-warn)]">
                <span className="flex-1">{o.grade ?? "Another version"} uses <span className="whitespace-nowrap">{o.number}</span></span>
                {owner ? <Btn onClick={() => onNumber(n)}>Check this part</Btn> : null}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </li>
  );
}
