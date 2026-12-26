import { DAYS, type Hours } from "./roadFormat";

export function HoursField({ value, onChange }: { value: Hours | null; onChange: (next: Hours) => void }) {
  if (!value) return <div className="pm-field"><span>Hours</span><p className="pm-quiet">The hours differ from day to day</p><button type="button" className="pm-btn" onClick={() => onChange({ mode: "some", from: "05:00", to: "22:00", days: DAYS.map(([d]) => d) })}>Set one time for every day</button></div>;
  const set = (next: Partial<Hours>) => onChange({ ...value, ...next });
  return (
    <fieldset className="pm-field pr-hours"><legend>Hours</legend>
      <div className="pm-chipset">{([["unknown", "Not known"], ["some", "Set hours"], ["all", "Always open"]] as const).map(([mode, label]) => <button key={mode} type="button" className="pm-pickchip" aria-pressed={value.mode === mode} onClick={() => set({ mode })}>{label}</button>)}</div>
      {value.mode === "some" ? <>
        <div className="pr-times"><label>From<input type="time" value={value.from} onChange={(e) => set({ from: e.target.value })} /></label><label>To<input type="time" value={value.to} onChange={(e) => set({ to: e.target.value })} /></label></div>
        <div className="pm-chipset" role="group" aria-label="Days">{DAYS.map(([d, label]) => <button key={d} type="button" className="pm-pickchip" aria-pressed={value.days.includes(d)} onClick={() => set({ days: value.days.includes(d) ? value.days.filter((x) => x !== d) : [...value.days, d] })}>{label}</button>)}</div>
      </> : null}
    </fieldset>
  );
}
