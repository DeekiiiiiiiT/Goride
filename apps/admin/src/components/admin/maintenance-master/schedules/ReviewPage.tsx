// Drawings: web 19–22 (review, same cars twice, approval, all done), phone 25–29
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FileText, Pencil } from "lucide-react";
import { PlaceIcon } from "@roam/platform-ops-ui/places/look/PlaceIcon.tsx";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { approveProposal, rejectProposal, resolveConflict, retireBothConflictRules, type MaintenanceRule, type ModelCard, type ScheduleOverview } from "../maintenanceMasterApi";
import { useCars, useDesk, useRefresh, useReview, useRules } from "./desk";
import { SourceChip } from "./ByPart";
import { Chevron, Failed, Loading, NumberCard, PartIcon, Stale } from "./parts";
import { PagePopup, RetirePopup, cardsOf } from "./ScheduleSheet";
import { KIND_WORD, requestChange, waitingItems, type Waiting } from "./reviewModel";
import { SURE_WORD, carName, onlyForWords, partName, ruleHard, ruleText, sureChip, whoOf } from "./scheduleWords";

const day = (v: unknown) => { const d = new Date(String(v ?? "")); return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; };

export function ReviewPage({ data }: { data: ScheduleOverview }) {
  const { token, phone, canWrite, owner, filters, go, say, form } = useDesk();
  const query = useReview(token);
  const rules = useRules(token);
  const { cars } = useCars(token);
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState("");
  const [asking, setAsking] = useState<"" | "both" | "down">("");
  const [retiring, setRetiring] = useState<MaintenanceRule | null>(null);
  const [why, setWhy] = useState("");
  const [error, setError] = useState("");
  const list = useMemo(() => (query.data && rules.data ? waitingItems(query.data, rules.data) : []), [query.data, rules.data]);
  const shown = filters.wait ? list.filter((i) => i.kind === filters.wait) : list;
  const open = shown.find((i) => i.id === filters.item) ?? (phone ? undefined : shown[0]);
  const all = rules.data ?? [];
  const cards = useMemo(() => cardsOf(all), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setError(""); }, [open?.id]);
  const partOf = (item: Waiting) => data.parts.find((p) => p.id === item.component);
  const whoName = (item: Waiting) => {
    const r = item.a ?? item.b ?? item.rule;
    if (r) return whoOf(r, cards, cars).title;
    const p = item.payload ?? {};
    if (p.platform_id) { const card = cards.find((_, i) => i >= 0 && all.some((x) => x.platform_id === p.platform_id && x.model_card)) && (all.find((x) => x.platform_id === p.platform_id)?.model_card as ModelCard | undefined); return card?.name ?? data.models.find((m) => m.platform_id === p.platform_id)?.name ?? "One model"; }
    if (p.vehicle_catalog_id) { const car = cars.find((c) => c.id === p.vehicle_catalog_id); return car ? carName(car) : "One version"; }
    return p.engine_family_id ? "One engine" : "Every car";
  };
  const act = async (work: () => Promise<unknown>, done: string) => {
    if (!open || busy) return;
    setBusy(true); setError("");
    try {
      const res = await work() as { proposal?: unknown; status?: string } | undefined;
      setAsking(""); setWhy("");
      setLeaving(open.id);
      const at = shown.findIndex((i) => i.id === open.id);
      const next = shown[at + 1] ?? shown[at - 1];
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) await new Promise((r) => setTimeout(r, 200));
      go({ item: phone ? "" : next?.id ?? "" });
      await refresh();
      say(res?.proposal ? "Sent to the owner" : res?.status === "needs_checking" ? "Approved. These cars already have a schedule, so it waits here" : done);
    } catch (e) { setError(navigator.onLine ? (e instanceof Error && e.message) || "Couldn't save. Nothing was changed." : "You're offline. Nothing was changed."); }
    finally { setBusy(false); setLeaving(""); }
  };

  const head = <header className="pm-head"><h1>Review</h1></header>;
  if (query.isLoading || rules.isLoading) return <>{head}<Loading rows={5} cards={3} /></>;
  if (!query.data || !rules.data) return <>{head}<Failed what="Review" busy={query.isFetching || rules.isFetching} onRetry={() => { void query.refetch(); void rules.refetch(); }} /></>;
  const count = (kind: string) => list.filter((i) => i.kind === kind).length;

  const detail = open ? (
    <section className="pm-panel pm-reviewcard" data-leaving={leaving === open.id || undefined} aria-label={partName(open.name)}>
      <div className="pm-hero"><PartIcon code={partOf(open)?.code} area={partOf(open)?.area_code} size="hero" /><div className="pm-herotext"><h2>{partName(open.name)}</h2><p>{whoName(open)}</p><div className="pm-chips"><span className="pm-chip pm-chip-wait">{KIND_WORD[open.kind]}</span></div></div></div>
      <div className="pm-reviewbody">
        {open.kind === "pair" ? <div className="ss-pair">{[open.a, open.b].map((r, i) => <Side key={i} rule={r} />)}</div>
          : open.kind === "request" ? <Request item={open} />
            : open.rule ? <div className="ss-pair ss-one"><Side rule={open.rule} /></div> : null}
        {error && !asking ? <p className="pm-error" role="alert">{error}</p> : null}
        {open.kind === "request" && !owner ? <p className="pm-quiet">Waiting for the owner</p> : null}
      </div>
      {canWrite && !(open.kind === "request" && !owner) ? (
        <footer className="pm-actions">
          {open.kind === "pair" ? <>{owner ? <button type="button" className="pm-btn pm-btn-stop pm-first" disabled={busy} onClick={() => setAsking("both")}>Retire both</button> : null}
            {[open.a, open.b].map((r, i) => r ? <button key={r.id} type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={() => void act(() => resolveConflict(token, open.id, r.id), "Kept. The other is retired")}><Check size={18} aria-hidden="true" />{phone ? `Keep ${ruleText(r).split(" or ")[0] || (i ? "right" : "left")}` : `Keep ${ruleText(r) || (i ? "right" : "left")}`}</button> : null)}</>
            : open.kind === "request" ? <><button type="button" className="pm-btn pm-btn-stop pm-first" disabled={busy} onClick={() => setAsking("down")}>Turn down</button><button type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={() => void act(() => approveProposal(token, open.id), "Approved. It's live")}><Check size={18} aria-hidden="true" />Approve</button></>
              : <><button type="button" className="pm-btn pm-btn-stop pm-first" disabled={busy} onClick={() => open.rule && setRetiring(open.rule)}>Retire</button><button type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={() => open.rule && form({ rule: open.rule })}><Pencil size={18} aria-hidden="true" />Check and edit</button></>}
        </footer>) : null}
    </section>
  ) : null;

  const popups = open && asking ? (
    <Popup title={asking === "both" ? "Retire both?" : "Turn this down?"} icon="card-file-box" colour="#f8cecc" busy={busy} onClose={() => { setAsking(""); setError(""); }}
      footer={<><button type="button" className="pm-btn" disabled={busy} onClick={() => { setAsking(""); setError(""); }}>Back</button><button type="button" className="pm-btn pm-btn-stopmain" disabled={busy || (asking === "down" && !why.trim())}
        onClick={() => void act(() => (asking === "both" ? retireBothConflictRules(token, open.id) : rejectProposal(token, open.id, why.trim())), asking === "both" ? "Both retired" : "Turned down")}>{busy ? "Saving…" : asking === "both" ? "Retire both" : "Turn down"}</button></>}>
      {asking === "down" ? <label className="pm-field"><span>Why?</span><textarea rows={3} value={why} onChange={(event) => setWhy(event.target.value)} /></label> : <p>These cars will use every car&apos;s number, or have no schedule for this part.</p>}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  ) : retiring ? <RetirePopup rule={retiring} rules={all} data={data} cars={cars} owner={owner} onClose={() => setRetiring(null)} onDone={() => { setRetiring(null); go({ item: "" }); }} /> : null;

  if (phone && open) return <div className="pm-review ss-stack"><header className="pm-head"><div className="pm-titlerow"><button type="button" className="pm-iconbtn pm-round" aria-label="Back to Review" onClick={() => window.history.back()}><ArrowLeft size={20} /></button><h1>{KIND_WORD[open.kind]}</h1></div>{shown.length > 1 ? <span className="pm-chip">{shown.indexOf(open) + 1} of {shown.length}</span> : null}</header>{detail}{popups}</div>;
  return (
    <div className="ss-stack">
      {head}
      <div className="pm-counts pm-counts4 ss-scroll" role="group" aria-label="Show">
        {([["", "All", "inbox-tray", "#dbe6ff"], ["pair", KIND_WORD.pair, "automobile", "#f8cecc"], ["request", KIND_WORD.request, "hourglass-not-done", "#fff2cc"], ["check", KIND_WORD.check, "magnifying-glass-tilted-left", "#d5e8d4"]] as const).map(([id, label, icon, colour]) => <NumberCard key={id || "all"} icon={icon} colour={colour} label={label} count={id ? count(id) : list.length} on={filters.wait === id} onClick={() => go({ wait: id, item: "" })} />)}
      </div>
      {!shown.length ? <section className="pm-panel pm-empty pm-caughtup"><PlaceIcon name="party-popper" colour="#d5e8d4" size="hero" /><h2>{list.length ? "None of these waiting" : "All caught up"}</h2><button type="button" className="pm-btn" onClick={() => (list.length ? go({ wait: "", item: "" }) : go({ tab: "schedules", wait: "", item: "" }, true))}>{list.length ? "See all" : "Back to Schedules"}</button></section> : (
        <div className="pm-reviewcols">
          <ul className="pm-reviewrows">{shown.map((item) => <li key={item.id} data-leaving={leaving === item.id || undefined}><button type="button" className="pm-panel pm-placecard" aria-current={!phone && item.id === open?.id ? "true" : undefined} onClick={() => go({ item: item.id }, phone)}><PartIcon code={partOf(item)?.code} area={partOf(item)?.area_code} /><span className="pm-itemtext"><strong>{partName(item.name)}</strong><small>{whoName(item)} · {day(item.at)}</small></span>{phone ? <Chevron /> : <span className="pm-chip">{KIND_WORD[item.kind]}</span>}</button></li>)}</ul>
          {phone ? null : detail}
        </div>
      )}
      {popups}<Stale query={query} />
    </div>
  );
}

function Side({ rule }: { rule?: MaintenanceRule }) {
  const { token } = useDesk();
  const [page, setPage] = useState(false);
  if (!rule) return <section className="ss-numbercard"><strong className="ss-soft">Already retired</strong></section>;
  const sure = String(rule.confidence ?? "uncertain");
  const only = onlyForWords(rule.applies_to as string | null);
  return (
    <section className="ss-numbercard"><strong>{ruleText(rule) || "No number yet"}</strong>{ruleHard(rule) ? <span>Hard use: {ruleHard(rule)}</span> : null}
      <div className="pm-chips"><SourceChip source={String(rule.source_type ?? "roam_policy")} /><span className={`pm-chip${sureChip(sure)}`}>{SURE_WORD[sure]}</span>{only ? <span className="pm-chip">{only}</span> : null}</div>
      <small>{[rule.manual_title ? `${rule.manual_title}${rule.printed_page != null ? `, page ${rule.printed_page}` : ""}` : "", day(rule.created_at) ? `Added ${day(rule.created_at)}` : ""].filter(Boolean).join(" · ")}</small>
      {rule.manual_id && rule.evidence_page != null ? <button type="button" className="pm-btn" onClick={() => setPage(true)}><FileText size={18} aria-hidden="true" />Open the page</button> : null}
      {page && rule.manual_id ? <PagePopup token={token} manualId={String(rule.manual_id)} page={Number(rule.evidence_page)} title={`${rule.manual_title ?? "Book"}, page ${rule.printed_page ?? rule.evidence_page}`} onClose={() => setPage(false)} /> : null}</section>
  );
}

function Request({ item }: { item: Waiting }) {
  const change = requestChange(item);
  const reason = String(item.payload?.reason ?? item.payload?.change_reason ?? "").trim();
  return <><h3 className="ss-ask">{change.title}</h3><div className="ss-nownew"><section><h3>Now</h3><strong>{change.now}</strong></section><span className="pm-arrow" aria-hidden="true"><ArrowRight size={20} /></span><section data-new><h3>New</h3><strong>{change.next}</strong></section></div>
    <p className="pm-quiet">{[item.by ? `Asked by ${item.by}` : "Asked by staff", day(item.at)].filter(Boolean).join(" · ")}</p>{reason ? <p className="ss-inset">{reason}</p> : null}</>;
}
