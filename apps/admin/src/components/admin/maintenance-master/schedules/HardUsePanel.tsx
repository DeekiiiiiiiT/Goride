// Drawings: web 18 "hard use rule", phone 24
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Popup } from "@roam/platform-ops-ui/places/look/Popup.tsx";
import { fetchHardUsePolicy, saveHardUsePolicy, type HardUsePolicy } from "../maintenanceMasterApi";
import { HARD_USE_FIELDS, baselineLine, fieldText, fieldValue, logChanges, type HardUseField } from "../hardUseRuleModel";
import { useDesk } from "./desk";
import { Failed, Hint, Loading, HardUseIcon } from "./parts";

const GROUPS: Array<{ title: string; keys: Array<keyof HardUsePolicy>; hint: string }> = [
  { title: "Driving a lot", keys: ["baseline_km_per_year", "high_use_multiple"], hint: "A car far above normal use moves to hard use numbers." },
  { title: "Short trips", keys: ["short_trip_share", "short_trip_km", "min_trips"], hint: "Many short trips wear a car sooner, even with few km." },
  { title: "Timing", keys: ["window_days", "min_span_days", "clear_days", "kept_normal_days", "kept_hard_days"], hint: "How long a car is watched before it changes." },
];

export function HardUsePanel({ onClose }: { onClose: () => void }) {
  const { token, owner, say } = useDesk();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["service-schedules", "hard-use"], queryFn: () => fetchHardUsePolicy(token), staleTime: 60_000, networkMode: "always", retry: 1 });
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const policy = query.data?.policy ?? null;
  const textOf = (f: HardUseField) => typed[f.key] ?? fieldText(f, policy);
  const patch: Partial<HardUsePolicy> = {};
  let bad = "";
  for (const f of HARD_USE_FIELDS) {
    const v = fieldValue(f, textOf(f));
    if (policy && (v == null || !(v > 0) || (f.percent && v > 1))) bad = `Check "${f.label}"`;
    else if (policy && v != null && Number(policy[f.key]) !== v) (patch as Record<string, number>)[f.key] = v;
  }
  const changed = Object.keys(patch).length > 0 || Boolean(bad);
  const baseline = fieldValue(HARD_USE_FIELDS[0], textOf(HARD_USE_FIELDS[0]));
  const multiple = fieldValue(HARD_USE_FIELDS[1], textOf(HARD_USE_FIELDS[1]));
  const close = () => { if (changed && owner) setLeaving(true); else onClose(); };
  const save = async () => {
    if (bad) { setError(bad); return; }
    setBusy(true); setError("");
    try {
      await saveHardUsePolicy(token, patch);
      await client.invalidateQueries({ queryKey: ["service-schedules", "hard-use"] });
      say("Hard use rule saved");
      onClose();
    } catch (e) { setBusy(false); setError(navigator.onLine ? (e instanceof Error && e.message) || "Couldn't save. Nothing was changed." : "You're offline. Nothing was changed."); }
  };
  return (
    <>
      <Popup title="Hard use rule" picture={<HardUseIcon />} side width={560} busy={busy} onClose={close}
        footer={owner && policy ? <><button type="button" className="pm-btn" disabled={busy} onClick={close}>Cancel</button><button type="button" className="pm-btn pm-btn-main pm-grow" disabled={busy || !changed} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></> : undefined}>
        {query.isLoading ? <Loading rows={4} /> : !policy ? <Failed what="the hard use rule" busy={query.isFetching} onRetry={() => void query.refetch()} /> : <>
          {baseline && multiple ? <section className="ss-gauge" aria-label="Where hard use starts"><div><span>Normal<b>{baseline.toLocaleString("en-US")} km a year</b></span><span>Hard use from<b>{Math.round(baseline * multiple).toLocaleString("en-US")} km a year</b></span></div><i aria-hidden="true" style={{ "--ss-line": `${Math.min(80, Math.max(20, 100 / multiple * 0.9 + 15))}%` } as React.CSSProperties} />{baselineLine(baseline) ? <small>Normal is {baselineLine(baseline)}</small> : null}</section> : null}
          {owner ? null : <p className="pm-quiet">Only the owner can change this</p>}
          {GROUPS.map((g) => <section key={g.title} className="ss-inset"><h3 className="ss-hinted">{g.title}<Hint label={`About ${g.title.toLowerCase()}`}>{g.hint}</Hint></h3><ul className="ss-limits">{g.keys.map((key) => { const f = HARD_USE_FIELDS.find((x) => x.key === key)!; return (
            <li key={key}><span>{f.label}</span>{owner ? <label className="ss-num"><input inputMode="decimal" autoComplete="off" aria-label={`${f.label}, ${f.unit}`} value={textOf(f)} onChange={(event) => { setError(""); setTyped({ ...typed, [key]: event.target.value }); }} /><span aria-hidden="true">{f.unit}</span></label> : <b>{Number(textOf(f)).toLocaleString("en-US")} {f.unit}</b>}</li>); })}</ul></section>)}
          {error ? <p className="pm-error" role="alert">{error}</p> : null}
          {query.data?.log.length ? <section><h3>Changes</h3><ul className="pm-latest">{query.data.log.slice(0, 10).map((row, i) => <li key={i}><span className="ss-face" aria-hidden="true">{(row.changed_by_label ?? "R").charAt(0)}</span><span>{logChanges(row.before_json, row.after_json).join(", ") || "First saved"}<small className="ss-by">{row.changed_by_label ?? "Roam"}</small></span><time dateTime={row.changed_at}>{new Date(row.changed_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</time></li>)}</ul></section> : null}
        </>}
      </Popup>
      {leaving ? <Popup title="Leave without saving?" icon="warning" colour="#fff2cc" onClose={() => setLeaving(false)} footer={<><button type="button" className="pm-btn" onClick={() => setLeaving(false)}>Keep editing</button><button type="button" className="pm-btn pm-btn-stopmain" onClick={onClose}>Leave</button></>}><p>What you typed will be lost.</p></Popup> : null}
    </>
  );
}
