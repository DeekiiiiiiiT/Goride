// Drawings: web 9 "one schedule", web 16 "retire", phone 12, 13, 22
import { useMemo, useState, type CSSProperties } from "react";
import { Archive, CarFront, ExternalLink, FileText, History, Pencil } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { retireMaintenanceRule, type MaintenanceRule, type ModelCard, type ScheduleOverview } from "../maintenanceMasterApi";
import { PdfPagePreview } from "../manuals/PdfPagePreview";
import { marketLabel } from "../manuals/manualsApi";
import { useCars, useDesk, useRefresh, useRules } from "./desk";
import { Failed, Loading, More, PartIcon } from "./parts";
import { SOURCE_ICON, SOURCE_WORD, STATUS_WORD, SURE_WORD, areaColour, every, onlyForWords, partName, ruleHard, ruleHardOnly, ruleText, rung, statusChip, sureChip, whoOf, type CatalogCar } from "./scheduleWords";

type Num = number | null | undefined;
const keyOf = (r: MaintenanceRule) => `${r.component_id}|${rung(r)}|${r.platform_id ?? r.engine_family_id ?? r.vehicle_catalog_id ?? ""}`;
export const cardsOf = (rules: MaintenanceRule[]) => [...new Map(rules.filter((r) => r.model_card).map((r) => [String(r.platform_id), r.model_card as ModelCard])).values()];

export function ScheduleSheet({ data }: { data: ScheduleOverview }) {
  const desk = useDesk();
  const { token, canWrite, owner, phone, filters, go, form, openSchedule, closeSchedule } = desk;
  const query = useRules(token);
  const { cars } = useCars(token);
  const [page, setPage] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const rules = useMemo(() => query.data ?? [], [query.data]);
  const rule = rules.find((r) => r.id === filters.schedule);
  if (!rule) return <Popup title="Schedule" side width={560} onClose={closeSchedule}>{query.isLoading ? <Loading rows={3} /> : query.data ? <div className="pm-empty"><PlaceIcon name="card-file-box" size="hero" /><h3>This schedule was retired</h3></div> : <Failed what="this schedule" onRetry={() => void query.refetch()} />}</Popup>;
  const part = data.parts.find((p) => p.id === String(rule.component_id));
  const who = whoOf(rule, cardsOf(rules), cars);
  const twins = rules.filter((r) => keyOf(r) === keyOf(rule));
  const everyone = rules.find((r) => r.component_id === rule.component_id && rung(r) === "global" && r.status === "active");
  const hardSame = Boolean(rule.severe_same_as_normal);
  const hasHard = rule.severe_interval_km != null || rule.severe_interval_months != null;
  const link = String(rule.evidence_url ?? "");
  const sure = String(rule.confidence ?? "uncertain");
  const source = String(rule.source_type ?? "roam_policy");
  const car = rung(rule) === "variant" ? String(rule.vehicle_catalog_id) : rule.model_card?.car_id;
  const more = [
    ...(car && filters.car !== car ? [{ icon: CarFront, label: "Open this car", onClick: () => go({ schedule: "", part: "", car }, true) }] : []),
    { icon: History, label: "See its history", onClick: () => go({ schedule: "", part: "", car: "", tab: "history", kind: "schedules", days: "0", find: rule.task_name }, true) },
    ...(canWrite && phone ? [{ icon: Archive, label: "Retire", stop: true, onClick: () => setRetiring(true) }] : []),
  ];
  const label = (r: MaintenanceRule) => onlyForWords(r.applies_to as string | null) || (r.printed_page != null ? `Page ${r.printed_page}` : ruleText(r)) || STATUS_WORD[r.status];
  const band = (
    <div className="pm-hero" style={{ "--pm-group": areaColour(part?.area_code) } as CSSProperties}><PartIcon code={part?.code} area={part?.area_code} size="hero" />
      <div className="pm-herotext"><h2>{partName(part?.name ?? rule.task_name)}</h2><p>{[who.title, who.years].filter(Boolean).join(" · ")}</p><div className="pm-chips"><span className={`pm-chip${statusChip(rule.status)}`}>{STATUS_WORD[rule.status] ?? rule.status}</span></div></div></div>
  );
  return (
    <>
      <Popup title={`${partName(part?.name ?? rule.task_name)}, ${who.title}`} band={band} side width={560} onClose={closeSchedule}
        footer={<>{canWrite ? <button type="button" className="pm-btn pm-btn-main pm-grow" onClick={() => form({ rule })}><Pencil size={18} aria-hidden="true" />Edit</button> : null}{canWrite && !phone ? <button type="button" className="pm-btn pm-btn-stop" onClick={() => setRetiring(true)}>Retire</button> : null}<More items={more} up /></>}>
        {twins.length > 1 ? <div className="pm-chipset" role="group" aria-label="Schedules for this car">{twins.map((r) => <button key={r.id} type="button" className="pm-pickchip" aria-pressed={r.id === rule.id} onClick={() => openSchedule(r.id)}>{label(r)}</button>)}</div> : null}
        <div className="pm-two ss-numbers">
          <NumberBox title="Normal" km={rule.interval_km} months={rule.interval_months} kmMax={rule.interval_km_max as Num} monthsMax={rule.interval_months_max as Num} none={ruleHardOnly(rule) ? "Not given in the book" : "No number yet"} />
          <NumberBox title="Hard use" warm km={hardSame ? null : rule.severe_interval_km as Num} months={hardSame ? null : rule.severe_interval_months as Num} kmMax={rule.severe_interval_km_max as Num} monthsMax={rule.severe_interval_months_max as Num} none={hardSame ? "Same as normal" : hasHard ? "" : "Not set"} />
        </div>
        <section className="ss-inset"><h3>Where it comes from</h3>
          <div className="ss-from"><PlaceIcon name={SOURCE_ICON[source] ?? "shield"} colour={source === "maker_manual" ? "#d5e8d4" : "#dbe6ff"} />
            <div className="pm-itemtext"><strong>{rule.manual_title ?? (source === "part_maker" ? "Part maker's page" : source === "maker_manual" ? "Car maker" : "Roam's own number")}</strong>
              {rule.manual_title ? <small>{[rule.printed_page != null ? `Page ${rule.printed_page}` : "", rule.manual_market ? marketLabel(rule.manual_market).label : ""].filter(Boolean).join(" · ")}</small> : null}</div></div>
          <div className="pm-chips"><span className="pm-chip">{SOURCE_WORD[source]}</span><span className={`pm-chip${sureChip(sure)}`}>{SURE_WORD[sure]}</span>{rule.interval_is_guide ? <span className="pm-chip">The book calls it a guide</span> : null}</div>
          {rule.manual_id && rule.evidence_page != null ? <button type="button" className="pm-btn" onClick={() => setPage(true)}><FileText size={18} aria-hidden="true" />Open the page</button> : /^https?:\/\//.test(link) ? <a className="pm-btn" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} aria-hidden="true" />Open the page</a> : null}
        </section>
        <Covers rule={rule} title={who.title} years={who.years} />
        {everyone && everyone.id !== rule.id ? <p className="pm-quiet ss-instead">Used in place of every car&apos;s {ruleText(everyone)}</p> : null}
      </Popup>
      {page && rule.manual_id ? <PagePopup token={token} manualId={String(rule.manual_id)} page={Number(rule.evidence_page)} title={`${rule.manual_title ?? "Book"}, page ${rule.printed_page ?? rule.evidence_page}`} onClose={() => setPage(false)} /> : null}
      {retiring ? <RetirePopup rule={rule} rules={rules} data={data} cars={cars} owner={owner} onClose={() => setRetiring(false)} onDone={() => { setRetiring(false); closeSchedule(); }} /> : null}
    </>
  );
}

const NumberBox = ({ title, km, months, kmMax, monthsMax, none, warm }: { title: string; km: Num; months: Num; kmMax?: Num; monthsMax?: Num; none: string; warm?: boolean }) => (
  <section className={`ss-numbercard${warm ? " ss-warm" : ""}`}><h3>{title}</h3>{km != null || months != null ? <><strong>{every(km ?? null, km != null ? null : months, kmMax, monthsMax)}</strong>{km != null && months != null ? <span>or {every(null, months, null, monthsMax)}</span> : null}</> : <strong className="ss-soft">{none}</strong>}</section>
);

function Covers({ rule, title, years }: { rule: MaintenanceRule; title: string; years: string }) {
  const names = rung(rule) === "platform" ? [title, ...(rule.model_card?.also ?? [])] : [title];
  const only = onlyForWords(rule.applies_to as string | null);
  return <section className="ss-inset"><h3>Covers</h3><ul className="ss-covers">{names.map((n) => <li key={n}><CarFront size={18} aria-hidden="true" />{n}</li>)}</ul>{only || years ? <div className="pm-chips">{years ? <span className="pm-chip">{years}</span> : null}{only ? <span className="pm-chip">{only}</span> : null}</div> : null}</section>;
}

/** The book's own page, over the screen. */
export function PagePopup({ token, manualId, page, title, onClose }: { token: string; manualId: string; page: number; title: string; onClose: () => void }) {
  const { phone } = useDesk();
  return <Popup title={title} icon="green-book" colour="#d5e8d4" full width={860} onClose={onClose}><div className="ss-page"><PdfPagePreview token={token} manualId={manualId} page={page} width={phone ? 345 : 780} showNumber={false} /></div></Popup>;
}

export function RetirePopup({ rule, rules, data, cars, owner, onClose, onDone }: { rule: MaintenanceRule; rules: MaintenanceRule[]; data: ScheduleOverview; cars: CatalogCar[]; owner: boolean; onClose: () => void; onDone: () => void }) {
  const { token, say } = useDesk();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const part = data.parts.find((p) => p.id === String(rule.component_id));
  const who = whoOf(rule, cardsOf(rules), cars);
  const left = rules.filter((r) => r.id !== rule.id && r.component_id === rule.component_id && r.status === "active");
  const twin = left.find((r) => keyOf(r) === keyOf(rule) && String(r.applies_to ?? "") === String(rule.applies_to ?? ""));
  const everyone = rung(rule) === "global" ? undefined : left.find((r) => rung(r) === "global");
  // Cars use a schedule that still needs checking too, when nothing live is set for the same cars.
  const live = rule.status === "active" || (rule.status === "needs_checking" && !left.some((r) => keyOf(r) === keyOf(rule)));
  const after = !live ? "It isn't live, so no car changes."
    : twin ? `These cars will use their other schedule: ${ruleText(twin)}`
      : rung(rule) === "global" ? "Cars without their own number will have no schedule for this part"
        : everyone ? `These cars will use every car's number: ${ruleText(everyone)}` : "These cars will have no schedule for this part";
  const retire = async () => {
    setBusy(true); setError("");
    try {
      const res = await retireMaintenanceRule(token, rule.id);
      await refresh();
      say(res.proposal ? "Sent to the owner" : "Schedule retired");
      onDone();
    } catch (e) { setBusy(false); setError(navigator.onLine ? (e instanceof Error && e.message) || "Couldn't save. Nothing was changed." : "You're offline. Nothing was changed."); }
  };
  return (
    <Popup title="Retire this schedule?" icon="card-file-box" colour="#f8cecc" busy={busy} onClose={onClose} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Keep it</button><button type="button" className="pm-btn pm-btn-stopmain" disabled={busy} onClick={() => void retire()}>{busy ? "Saving…" : owner ? "Retire" : "Ask the owner"}</button></>}>
      <div className="ss-box ss-still"><PartIcon code={part?.code} area={part?.area_code} /><span className="pm-itemtext"><strong>{partName(part?.name ?? rule.task_name)}</strong><small>{who.title}</small></span><span className="ss-number">{ruleText(rule) || ruleHard(rule)}</span></div>
      <p className="ss-after"><PlaceIcon name="globe-showing-americas" colour="#dbe6ff" size="small" />{after}</p>
      {owner ? null : <p className="pm-quiet">The owner approves it first</p>}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
