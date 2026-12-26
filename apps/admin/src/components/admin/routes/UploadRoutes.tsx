import { useState } from "react";
import { Check, FileSpreadsheet, Upload } from "lucide-react";
import { PlaceIcon, readWorkbook, WORK_ICON } from "@roam/platform-ops-ui";
import { road, RoadError, words, type Town } from "./roadApi";
import { Btn, fareOf, Foot, Head, Loading, MoneyBox, TownPicker } from "./roadParts";
import { money } from "./roadFormat";
import { toRows, type SheetRow } from "./routeSheet";
import { useUnsaved } from "./leave";
import type { Page } from "./RoutesSection";

type Ask = { kind: "name"; id: string; name: string; area: string; rows: number; maybe: { id: string; name: string; area: string }[] } | { kind: "fare"; id: string; from: string; to: string; via: string | null; ours: number; file: number; live: boolean } | { kind: "row"; id: string; n: number; words: string; why: "fare" | "town" };
type Looked = { counts: { rows: number; added: number; changed: number; same: number; unreadable: number; left: number }; asks: Ask[] };
type Answers = { names: Record<string, string | null>; fares: Record<string, "new" | "ours">; fixed: Record<string, number | null> };
const NONE: Answers = { names: {}, fares: {}, fixed: {} }, FEW = 20;

export function UploadRoutes({ country, back, open, fresh, canEdit }: Page) {
  const [file, setFile] = useState<{ name: string; rows: SheetRow[] } | null>(null), [look, setLook] = useState<Looked | null>(null), [answers, setAnswers] = useState<Answers>(NONE), [said, setSaid] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ added: number; changed: number } | null>(null), [busy, setBusy] = useState<"" | "read" | "look" | "load">(""), [error, setError] = useState(""), [most, setMost] = useState(FEW), [picking, setPicking] = useState<{ id: string; name: string } | null>(null), [fixing, setFixing] = useState<{ id: string; n: number } | null>(null), [typed, setTyped] = useState("");
  useUnsaved(Boolean(file && !done));
  const step = done ? 3 : file ? 2 : 1;
  const again = async (next: Answers, now = file) => { if (!now) return; setBusy("look"); setError(""); try { setLook(await road<Looked>("/route-file/look", "POST", { country: country.code, name: now.name, rows: now.rows, answers: next })); setAnswers(next); } catch (err) { setError(words(err)); throw err; } finally { setBusy(""); } };
  const choose = async (next: File) => {
    setError(""); setLook(null); setDone(null); setSaid({}); setMost(FEW); setAnswers(NONE);
    if (next.size > 2 * 1024 * 1024) { setFile(null); setError("That file is over 2 MB. Split it and send each part"); return; }
    setBusy("read");
    try {
      let raw: Record<string, unknown>[];
      try { raw = await readWorkbook(next, "All Routes"); } catch { throw new Error("That file can't be opened. Choose an Excel or CSV file"); }
      if (!raw.length) throw new Error("There are no rows in that file");
      const rows = toRows(raw);
      if (!rows.length) throw new Error("There are no rows in that file");
      if (rows.length > 5000) throw new Error("That file has over 5,000 rows. Split it and send each part");
      const now = { name: next.name, rows };
      setFile(now);
      await again(NONE, now);
    } catch (err) { setFile(null); setError(words(err)); setBusy(""); }
  };
  const answer = (id: string, text: string, next: Answers) => { void again(next).then(() => setSaid((now) => ({ ...now, [id]: text }))).catch(() => {}); };
  const name = (ask: { id: string; name: string }, town: { id: string; name: string } | null) => answer(`name ${ask.id}`, `${ask.name}: ${town ? town.name : "left out"}`, { ...answers, names: { ...answers.names, [ask.id]: town?.id ?? null } });
  const load = async () => {
    if (!file || !look) return;
    setBusy("load"); setError("");
    try { await road("/route-file/load", "POST", { country: country.code, name: file.name, rows: file.rows, answers, added: look.counts.added, changed: look.counts.changed }); setDone({ added: look.counts.added, changed: look.counts.changed }); await fresh(); }
    catch (err) { setError(words(err)); if (err instanceof RoadError && err.body.counts) setLook({ counts: err.body.counts, asks: err.body.asks } as Looked); }
    setBusy("");
  };
  const picker = (label: string, main?: boolean) => <label className={`pm-btn${main ? " pm-btn-main" : ""} pm-filebtn`} aria-disabled={Boolean(busy) || undefined}><Upload size={18} aria-hidden="true" />{label}<input type="file" aria-label={label} accept=".xlsx,.xls,.csv" disabled={Boolean(busy)} onChange={(e) => { const next = e.target.files?.[0]; e.target.value = ""; if (next) void choose(next); }} /></label>;
  if (!canEdit) return <><Head title="Upload a file" back={back} /><section className="pm-panel pm-empty"><PlaceIcon name="shield" size="hero" /><h2>Your role can't upload</h2></section></>;
  const n = look ? look.counts.added + look.counts.changed : 0, button = <Btn kind="main" busy={busy === "load"} disabled={!look || !n || Boolean(busy)} onClick={() => void load()}>{n ? `Load ${n.toLocaleString("en-US")}` : "Nothing to load"}</Btn>;
  return (
    <>
      <Head title="Upload a file" back={back} />
      <section className="pm-panel pr-steps"><ol className="pm-stepline" aria-label="Steps">{["Choose", "Look", "Done"].map((label, i) => <li key={label} data-state={i + 1 < step || done ? "done" : i + 1 === step ? "now" : "next"} aria-current={i + 1 === step ? "step" : undefined}><span>{i + 1 < step || done ? <Check size={18} aria-hidden="true" /> : i + 1}</span>{label}</li>)}</ol></section>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      {step === 1 ? <section className="pm-panel pm-empty"><PlaceIcon name="bar-chart" colour="#dcf5e7" size="hero" /><h2>{busy ? "Reading the file…" : "Choose an Excel or CSV file"}</h2><p>Up to 5,000 rows</p>{picker("Choose file", true)}</section>
        : done ? <section className="pm-panel pm-empty" role="status"><PlaceIcon name={WORK_ICON.allDone} colour="#d5e8d4" size="hero" /><h2>{(done.added + done.changed).toLocaleString("en-US")} loaded</h2><p>They wait for a person to check them. Nothing was published.</p><div className="pm-chipset">{picker("Another file")}<Btn kind="main" onClick={() => open({ view: "list", state: "to_check" })}>See them</Btn></div></section>
        : <>
          <section className="pm-panel pr-file"><FileSpreadsheet size={28} aria-hidden="true" /><span className="pm-itemtext"><strong>{file!.name}</strong><small>{file!.rows.length.toLocaleString("en-US")} rows</small></span>{picker("Another file")}</section>
          {look ? <>
            <div className="pr-numbers pr-plainnumbers" role="group" aria-label="What will change" aria-busy={busy === "look"}>{([["added", "New"], ["changed", "Changed"], ["same", "Same"], ["unreadable", "Can't read"]] as const).map(([key, label]) => <div key={key} className="pm-panel pr-number" data-bad={(key === "unreadable" && look.counts[key] > 0) || undefined}><strong>{look.counts[key].toLocaleString("en-US")}</strong><span>{label}</span></div>)}</div>
            {look.counts.left ? <p className="pm-quiet">{look.counts.left.toLocaleString("en-US")} {look.counts.left === 1 ? "row is" : "rows are"} left out</p> : null}
            {look.asks.length ? <section className="pm-panel pr-asks" aria-label="Look at these"><h2>Look at these <span className="pm-chip pm-chip-wait">{look.asks.length.toLocaleString("en-US")}</span></h2><p className="pm-quiet">Rows you don't answer aren't loaded. You can load the rest now.</p>
              <ul>{look.asks.slice(0, most).map((a) => <li key={`${a.kind} ${a.id}`}>
                <span className={`pm-chip ${a.kind === "row" ? "pm-chip-fix" : "pm-chip-wait"}`}>{a.kind === "name" ? "Which town?" : a.kind === "fare" ? "Fare changed" : "Can't read"}</span>
                <span className="pm-itemtext"><strong>{a.kind === "name" ? a.name : a.kind === "fare" ? `${a.from} → ${a.to}, ${money(a.ours, country)} → ${money(a.file, country)}` : `Row ${a.n}: ${a.why === "fare" ? "no fare" : "no town"}`}</strong><small>{a.kind === "name" ? `${a.area ? `${a.area} · ` : ""}${a.rows} ${a.rows === 1 ? "row" : "rows"}` : a.kind === "fare" ? (a.live ? "People see ours now" : a.via ? `via ${a.via}` : "") : a.words}</small></span>
                <span className="pr-askbtns">{a.kind === "name" ? <>{a.maybe.slice(0, 2).map((m) => <Btn key={m.id} disabled={Boolean(busy)} onClick={() => name(a, m)}>{m.name}{a.maybe.filter((x) => x.name === m.name).length > 1 || (a.area && m.area && m.area !== a.area) ? `, ${m.area}` : ""}</Btn>)}<Btn disabled={Boolean(busy)} onClick={() => setPicking(a)}>{a.maybe.length ? "Another town" : "Choose a town"}</Btn><Btn disabled={Boolean(busy)} onClick={() => name(a, null)}>Leave out</Btn></>
                  : a.kind === "fare" ? <><Btn disabled={Boolean(busy)} onClick={() => answer(`fare ${a.id}`, `${a.from} → ${a.to}: ${money(a.file, country)}`, { ...answers, fares: { ...answers.fares, [a.id]: "new" } })}>Use new</Btn><Btn disabled={Boolean(busy)} onClick={() => answer(`fare ${a.id}`, `${a.from} → ${a.to}: kept ${money(a.ours, country)}`, { ...answers, fares: { ...answers.fares, [a.id]: "ours" } })}>Keep ours</Btn></>
                  : <><Btn disabled={Boolean(busy)} onClick={() => answer(`row ${a.id}`, `Row ${a.n}: skipped`, { ...answers, fixed: { ...answers.fixed, [a.n]: null } })}>Skip</Btn>{a.why === "fare" ? <Btn disabled={Boolean(busy)} onClick={() => { setTyped(""); setFixing(a); }}>Fix</Btn> : null}</>}</span>
                {fixing?.id === a.id && a.kind === "row" ? <form className="pr-fix" onSubmit={(e) => { e.preventDefault(); const fare = fareOf(typed); if (fare) { setFixing(null); answer(`row ${a.id}`, `Row ${a.n}: ${money(fare, country)}`, { ...answers, fixed: { ...answers.fixed, [a.n]: fare } }); } }}><MoneyBox label={`Fare for row ${a.n}`} sign={country.money_sign || "$"} value={typed} onChange={setTyped} /><button type="submit" className="pm-btn pm-btn-main" disabled={!fareOf(typed) || Boolean(busy)}>Use it</button></form> : null}
              </li>)}</ul>
              {look.asks.length > most ? <Btn onClick={() => setMost(most + 50)}>Show more</Btn> : null}
            </section> : null}
            {Object.keys(said).length ? <section className="pm-panel pr-asks" aria-label="Answered"><h2>Answered</h2><ul>{Object.entries(said).map(([id, text]) => <li key={id}><Check size={18} className="pm-yes" aria-hidden="true" /><span className="pm-itemtext"><strong>{text}</strong></span><Btn disabled={Boolean(busy)} onClick={() => { const [kind, ...rest] = id.split(" "), key = rest.join(" "), drop = <T,>(from: Record<string, T>) => Object.fromEntries(Object.entries(from).filter(([k]) => k !== key)) as Record<string, T>; void again(kind === "name" ? { ...answers, names: drop(answers.names) } : kind === "fare" ? { ...answers, fares: drop(answers.fares) } : { ...answers, fixed: drop(answers.fixed) }).then(() => setSaid((now) => Object.fromEntries(Object.entries(now).filter(([k]) => k !== id)))).catch(() => {}); }}>Undo</Btn></li>)}</ul></section> : null}
            <div className="pr-endrow pm-notphone">{button}</div>
          </> : <Loading />}
          <Foot>{button}</Foot>
        </>}
      {picking ? <TownPicker country={country.code} title={`Which town is ${picking.name}?`} start={picking.name.slice(0, 5)} onClose={() => setPicking(null)} onPick={(town: Town) => { const ask = picking; setPicking(null); name(ask, town); }} /> : null}
    </>
  );
}
