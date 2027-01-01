/**
 * What the books need to know, asked once (docs/plans/manual-conditions.md). Two kinds: a fact about a car, and
 * words in a book that nobody has explained. One answer sorts every service line that waits for it; until then those
 * lines are on no car's schedule.
 */
import { useCallback, useEffect, useState } from "react";
import { answerCarQuestion, explainWording, getManualQuestions, type CarQuestionGroup, type FactQuestion, type ManualQuestions as Answer, type WordingQuestion } from "./manualsApi";
import { PdfPagePreview } from "./PdfPagePreview";
import { everyText } from "./manualsUi";
import { GlassDialog } from "./library/checkUi";
import { BTN_GLASS, BTN_MAIN, Chip, GLASS, GLASS_SOFT, HEAD, LIcon, SOFT } from "./library/libraryUi";

const PICK = "inline-flex min-h-[48px] items-center justify-center rounded-2xl border px-4 text-[15px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 md:min-h-[44px]";
const PICK_OFF = "border-[#c9bfff] bg-[#ffffff] text-[#5427e6] hover:bg-[#f6f2ff]";
const PICK_ON = "border-[#6d4aff] bg-[#6d4aff] text-[#ffffff]";
const FIELD = "min-h-[48px] w-full rounded-2xl border border-[#c9bfff] bg-[#ffffff] px-4 text-[16px] text-[#1a1837] focus:outline-none focus:ring-2 focus:ring-[#6d4aff]/40";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const message = (e: unknown, otherwise: string) => (e instanceof Error && e.message ? e.message : otherwise);

/** On the library: shown only when something is asked. */
export function ManualQuestionsBanner({ token, refreshKey, onOpen }: { token: string; refreshKey: number; onOpen: () => void }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    // A banner that cannot load stays away; the page itself says what went wrong.
    getManualQuestions(token).then((a) => live && setCount(a.count), (e) => console.warn("[manuals] questions not counted", e));
    return () => { live = false; };
  }, [token, refreshKey]);
  if (!count) return null;
  return (
    <section className={`${GLASS} flex flex-wrap items-center gap-4 p-5`} data-testid="mm-questions-banner">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#ede9fe] text-[#5427e6]"><LIcon name="help" className="text-[26px]" /></span>
      <div className="min-w-0 flex-1">
        <h2 className={`${HEAD} text-[18px] font-extrabold`}>{plural(count, "quick question")} about your cars</h2>
        <p className={`text-[14px] ${SOFT}`}>Some service lines wait for the answers.</p>
      </div>
      <button type="button" className={`${BTN_MAIN} w-full sm:w-auto`} onClick={onOpen}>Answer</button>
    </section>
  );
}

type Done = { text: string; undo: (() => Promise<unknown>) | null };

export function ManualQuestions({ token, canAnswer, onBack, onChanged }: { token: string; canAnswer: boolean; onBack: () => void; onChanged: () => void }) {
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [page, setPage] = useState<{ manualId: string; page: number; title: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getManualQuestions(token));
      setError("");
    } catch (e) {
      setError(message(e, "The questions could not be loaded."));
    }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, run: () => Promise<unknown>, next: Done | null) => {
    setBusy(key);
    setError("");
    try {
      await run();
      setDone(next);
      onChanged();
      await load();
      return true;
    } catch (e) {
      setError(message(e, "That answer was not saved. Please try again."));
      return false;
    } finally {
      setBusy("");
    }
  };

  const answerCar = (q: FactQuestion, car: CarQuestionGroup, value: string, label: string) =>
    act(`${q.key}:${car.ids[0]}`, () => answerCarQuestion(token, { cars: car.ids, fact: q.key, value }), {
      text: `${car.name}: ${label}. ${plural(car.lines.length, "service line")} sorted.`,
      undo: () => answerCarQuestion(token, { cars: car.ids, fact: q.key, value: null }),
    });

  return (
    <section className="space-y-5" data-testid="mm-questions">
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_GLASS} onClick={onBack}><LIcon name="arrow_back" className="text-[18px]" />Library</button>
        <h2 className={`${HEAD} min-w-0 flex-1 text-[24px] font-extrabold md:text-[32px]`}>Questions</h2>
        {data?.count ? <Chip tone="violet">{data.count} left</Chip> : null}
      </header>

      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[14px] text-[#be123c]">
          <span className="min-w-0 flex-1">{error}</span>
          {!data ? <button type="button" className={BTN_GLASS} onClick={() => void load()}>Try again</button> : null}
        </div>
      ) : null}
      {done ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#dcfce7] px-4 py-3 text-[14px] font-semibold text-[#047857]">
          <LIcon name="check_circle" className="text-[20px]" /><span className="min-w-0 flex-1">{done.text}</span>
          {done.undo ? <button type="button" className={BTN_GLASS} disabled={busy !== ""} onClick={() => void act("undo", done.undo!, { text: "Answer taken back.", undo: null })}>Undo</button> : null}
        </div>
      ) : null}

      {!data && !error ? <div className="space-y-4" aria-label="Loading">{[0, 1].map((i) => <div key={i} className={`${GLASS_SOFT} h-40 animate-pulse`} />)}</div> : null}
      {data && data.count === 0 ? (
        <div className={`${GLASS_SOFT} p-10 text-center`}>
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#dcfce7] text-[#047857]"><LIcon name="done_all" className="text-[34px]" /></span>
          <h3 className={`${HEAD} mt-4 text-[20px] font-extrabold`}>Nothing to answer</h3>
          <p className={`mt-1 text-[14px] ${SOFT}`}>Every service line knows its cars.</p>
        </div>
      ) : null}

      {data?.facts.map((q) => (
        <article key={q.key} className={`${GLASS} p-4 md:p-6`}>
          <h3 className={`${HEAD} text-[20px] font-extrabold`}>{q.question}</h3>
          <ul className="mt-3 divide-y divide-[#ede9fe]">
            {q.cars.map((car) => (
              <CarRow key={car.ids[0]} q={q} car={car} disabled={!canAnswer || busy !== ""} saving={busy === `${q.key}:${car.ids[0]}`}
                onAnswer={(value, label) => void answerCar(q, car, value, label)} onPage={setPage} />
            ))}
          </ul>
        </article>
      ))}
      {data?.wordings.map((w) => (
        <WordingCard key={w.printed} w={w} kinds={data.kinds} disabled={!canAnswer || busy !== ""} onPage={setPage}
          onSave={(body) => act(`w:${w.printed}`, () => explainWording(token, { printed: w.printed, ...body }), { text: `“${w.printed}” is explained. It is never asked again.`, undo: null })} />
      ))}
      {data && data.count > 0 && !canAnswer ? <p className={`text-[14px] ${SOFT}`}>Only an owner can answer these.</p> : null}

      {page ? (
        <GlassDialog title={page.title} width={860} onClose={() => setPage(null)} footer={<button type="button" className={BTN_GLASS} onClick={() => setPage(null)}>Close</button>}>
          <div className="max-h-[65vh] overflow-auto"><PdfPagePreview token={token} manualId={page.manualId} page={page.page} width={Math.min(760, window.innerWidth - 110)} /></div>
        </GlassDialog>
      ) : null}
    </section>
  );
}

type OpenPage = (p: { manualId: string; page: number; title: string }) => void;
const PageButton = ({ id, page, title, onPage }: { id: string; page: number | null; title: string; onPage: OpenPage }) =>
  page == null ? null : <button type="button" className={`${BTN_GLASS} min-h-[48px] md:min-h-[44px]`} onClick={() => onPage({ manualId: id, page, title })}><LIcon name="description" className="text-[18px]" />See the page</button>;

function CarRow({ q, car, disabled, saving, onAnswer, onPage }: { q: FactQuestion; car: CarQuestionGroup; disabled: boolean; saving: boolean; onAnswer: (value: string, label: string) => void; onPage: OpenPage }) {
  const [typed, setTyped] = useState("");
  const line = car.lines[0];
  return (
    <li className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center" aria-busy={saving}>
      <div className="min-w-0">
        <p className="text-[16px] font-bold">{car.name}</p>
        <p className={`text-[13px] ${SOFT}`}>{[car.detail, car.ids.length > 1 ? plural(car.ids.length, "version") : ""].filter(Boolean).join(" · ")}</p>
        <ul className={`mt-1 text-[13px] ${SOFT}`}>
          {car.lines.map((l) => <li key={`${l.manual_id}${l.job}${l.remark ?? ""}`}>{l.job}{l.remark ? ` (${l.remark})` : ""}: {everyText(l.interval_km, l.interval_months).toLowerCase()}</li>)}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        {q.answers.map((a) => <button key={a.value} type="button" className={`${PICK} ${PICK_OFF} flex-1 sm:flex-none`} disabled={disabled} onClick={() => onAnswer(a.value, a.label)}>{a.label}</button>)}
        {q.answers.length === 0 ? (
          <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onAnswer(typed.trim(), typed.trim()); }}>
            <input className={FIELD} aria-label={`${q.question} ${car.name}`} value={typed} maxLength={20} disabled={disabled} onChange={(e) => setTyped(e.target.value)} />
            <button type="submit" className={BTN_MAIN} disabled={disabled || !typed.trim()}>Save</button>
          </form>
        ) : null}
        <PageButton id={line.manual_id} page={line.evidence_page} title={line.manual_title} onPage={onPage} />
      </div>
    </li>
  );
}

type Body = { about: "car" | "part" | "words"; fact?: string; answers?: string[]; new_question?: string };
function WordingCard({ w, kinds, disabled, onSave, onPage }: { w: WordingQuestion; kinds: Answer["kinds"]; disabled: boolean; onSave: (b: Body) => Promise<boolean>; onPage: OpenPage }) {
  const [about, setAbout] = useState<Body["about"] | "">("");
  const [fact, setFact] = useState("");
  const [answers, setAnswers] = useState<string[]>([]);
  const [asked, setAsked] = useState("");
  const isNew = fact === "+";
  const kind = kinds.find((k) => k.key === fact);
  const choices = isNew ? [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] : kind?.answers ?? [];
  const ready = about === "words" || (about !== "" && answers.length > 0 && answers.length < choices.length && (!isNew || asked.trim().length > 3));
  const choose = (next: Body["about"]) => { setAbout(next); setFact(""); setAnswers([]); };
  return (
    <article className={`${GLASS} p-4 md:p-6`}>
      <h3 className={`${HEAD} text-[20px] font-extrabold`}>What does “{w.printed}” mean?</h3>
      <div className={`mt-1 flex flex-wrap items-center gap-3 text-[13px] ${SOFT}`}>
        <span>On {w.job} · {w.manual_title}</span>
        <PageButton id={w.manual_id} page={w.evidence_page} title={w.manual_title} onPage={onPage} />
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-3" role="group" aria-label="What it is about">
        {([["car", "Only some cars"], ["part", "One kind of the part"], ["words", "Every car"]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={about === value} disabled={disabled} className={`${PICK} ${about === value ? PICK_ON : PICK_OFF}`} onClick={() => choose(value)}>{label}</button>
        ))}
      </div>
      {about === "car" || about === "part" ? (
        <div className="mt-4 space-y-3">
          <label className="block text-[14px] font-semibold">What decides it?
            <select className={`${FIELD} mt-1`} value={fact} disabled={disabled} onChange={(e) => { setFact(e.target.value); setAnswers([]); }}>
              <option value="">Choose</option>
              {kinds.filter((k) => k.answers.length).map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}
              <option value="+">Something else</option>
            </select>
          </label>
          {isNew ? <label className="block text-[14px] font-semibold">Ask it as a yes or no question
            <input className={`${FIELD} mt-1`} value={asked} maxLength={160} disabled={disabled} placeholder="Does it have the snow package?" onChange={(e) => setAsked(e.target.value)} /></label> : null}
          {choices.length ? (
            <div><p className="text-[14px] font-semibold">This line is for cars where the answer is</p>
              <div className="mt-2 flex flex-wrap gap-2">{choices.map((a) => {
                const on = answers.includes(a.value);
                return <button key={a.value} type="button" aria-pressed={on} disabled={disabled} className={`${PICK} ${on ? PICK_ON : PICK_OFF}`} onClick={() => setAnswers(on ? answers.filter((x) => x !== a.value) : [...answers, a.value])}>{a.label}</button>;
              })}</div></div>
          ) : null}
        </div>
      ) : null}
      {about ? <button type="button" className={`${BTN_MAIN} mt-4 min-h-[48px] w-full sm:w-auto md:min-h-[44px]`} disabled={disabled || !ready}
        onClick={() => void onSave(about === "words" ? { about } : isNew ? { about, answers, new_question: asked.trim() } : { about, fact, answers })}>Save</button> : null}
    </article>
  );
}
