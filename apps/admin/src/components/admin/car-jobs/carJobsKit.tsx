// Every car is a little road with four stops. Stitch "Dominion Pending catalog" web 1–10, phone 1–10 (31 Dec).
import { PIcon } from "../parts-database/kit/pdbKit";
import { roadOf, type StepState, type Steps, type Stop } from "./carJobsApi";

export const STOPS: Array<{ id: Stop; name: string; icon: string }> = [
  { id: "car", name: "Car", icon: "directions_car" },
  { id: "book", name: "Book", icon: "menu_book" },
  { id: "page", name: "Pages", icon: "layers" },
  { id: "parts", name: "Parts", icon: "settings" },
];
const SAID: Record<StepState, string> = { done: "done", closed: "not found", open: "to do" };

/** Done = green tick, not found = amber dash, the one to do now = violet, later = grey. */
export function StopDot({ state, now, icon, size = 28 }: { state: StepState; now?: boolean; icon: string; size?: number }) {
  const look = state === "done" ? "bg-[var(--pdb-ok)] text-[var(--pdb-solid)]"
    : state === "closed" ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]"
    : now ? "bg-[#6d4aff] text-[#ffffff] shadow-[0_0_0_5px_rgba(109,74,255,0.22)]"
    : "border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] text-[var(--pdb-muted)]";
  return (
    <span aria-hidden className={`relative z-[1] flex shrink-0 items-center justify-center rounded-full ${look}`} style={{ width: size, height: size }}>
      <PIcon name={state === "done" ? "check" : state === "closed" ? "remove" : icon} size={Math.round(size * 0.6)} />
    </span>
  );
}

export function Road({ steps, now, big, names = true, onPick }: { steps: Steps; now: Stop | null; big?: boolean; names?: boolean; onPick?: (stop: Stop) => void }) {
  const at = roadOf(steps);
  const size = big ? 44 : 28;
  const last = STOPS.reduce((far, s, i) => (at[s.id] !== "open" ? i : far), 0);
  return (
    <ol className="relative flex w-full" aria-label="Steps" data-testid="job-road">
      <span aria-hidden className="absolute h-1 rounded-full bg-[var(--pdb-tint)]" style={{ top: size / 2 - 2, left: "12.5%", right: "12.5%" }} />
      <span aria-hidden className="absolute h-1 rounded-full" style={{ top: size / 2 - 2, left: "12.5%", width: `${last * 25}%`, background: "linear-gradient(90deg,#6d4aff,#ff7a59)" }} />
      {STOPS.map((s) => {
        const on = now === s.id;
        const inside = (
          <>
            <StopDot state={at[s.id]} now={on} icon={s.icon} size={size} />
            {names ? <span className={`${big ? "text-[15px]" : "text-[13px]"} font-semibold ${on ? "text-[var(--pdb-accent)]" : "text-[var(--pdb-muted)]"}`}>{s.name}</span> : null}
            <span className="sr-only">{names ? "" : s.name} {SAID[at[s.id]]}</span>
          </>
        );
        return (
          <li key={s.id} data-stop={s.id} data-state={at[s.id]} className="flex flex-1 flex-col items-center">
            {onPick ? <button type="button" onClick={() => onPick(s.id)} className="flex min-h-[48px] min-w-[48px] flex-col items-center gap-2 rounded-[12px]">{inside}</button> : <span className="flex flex-col items-center gap-1.5">{inside}</span>}
          </li>
        );
      })}
    </ol>
  );
}
