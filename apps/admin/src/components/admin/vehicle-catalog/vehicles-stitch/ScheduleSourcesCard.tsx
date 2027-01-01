/**
 * Car page → Service. Stitch: vehicles desktop 17 (car_page_service), phone 18.
 * The car's service schedule with where each number comes from. Dominion only.
 */
import { useEffect, useState } from "react";
import { fetchCarSchedule, type CarScheduleItem } from "../../maintenance-master/maintenanceMasterApi";
import { every, partName, SOURCE_WORD } from "../../maintenance-master/schedules/scheduleWords";
import { Btn, Card, Chip, CouldNotLoad, Empty, InfoTip, PIcon, areaWorld } from "../../parts-database/kit/pdbKit";

/** The same answer as Service schedules, in this card's words. */
export function everyLine(s: Pick<CarScheduleItem, "interval_km" | "interval_months" | "hard_km" | "hard_months" | "hard_use" | "interval_km_max" | "interval_months_max" | "hard_km_max" | "hard_months_max">): string {
  const normal = every(s.interval_km, s.interval_months, s.interval_km_max, s.interval_months_max);
  const hard = every(s.hard_km, s.hard_months, s.hard_km_max, s.hard_months_max);
  if (!normal) return hard ? `Hard use only: every ${hard}` : "As needed";
  return s.hard_use === "sooner" ? `Every ${normal} · hard use: ${hard}` : `Every ${normal}`;
}

export function ScheduleSourcesCard({ token, vehicleCatalogId, onOpen }: { token: string; vehicleCatalogId: string; onOpen: () => void }) {
  const [items, setItems] = useState<CarScheduleItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    setItems(null);
    setFailed(false);
    void fetchCarSchedule(token, vehicleCatalogId)
      .then((r) => {
        if (alive) setItems(r.items);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [token, vehicleCatalogId, attempt]);

  const openSchedules = (
    <Btn icon="event_repeat" onClick={onOpen} data-testid="schedule-open" className="w-full md:w-auto">
      Open in Service schedules
    </Btn>
  );

  if (failed) return <CouldNotLoad onRetry={() => setAttempt((n) => n + 1)} />;
  if (!items) {
    return (
      <Card className="flex flex-col gap-3" testId="car-schedule-sources">
        <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-3" data-testid="schedule-loading">
          <div className="pdb-skel h-8 w-56 rounded-full" />
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="pdb-skel h-[64px] rounded-[16px]" />
          ))}
        </div>
      </Card>
    );
  }
  if (!items.length) return <Empty title="No service schedule yet." action={openSchedules} />;

  const fromNote = items.filter((i) => i.source_type === "maker_manual").length;

  return (
    <Card className="flex flex-col gap-4" testId="car-schedule-sources">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="pdb-head text-[22px] font-bold md:text-[26px]">Service schedule</h2>
          {fromNote ? (
            <Chip tone="ok" testId="schedule-from-note">{fromNote} from the car maker</Chip>
          ) : (
            <Chip tone="slate" testId="schedule-defaults-only">Roam numbers only</Chip>
          )}
          <InfoTip
            label="About the service schedule"
            text={
              fromNote
                ? `${fromNote} of ${items.length} numbers come from the car maker's own book. The rest are Roam's.`
                : "No car maker's book covers this version yet, so every number is Roam's."
            }
          />
        </div>
        {openSchedules}
      </div>
      <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
        {items.map((s) => {
          const name = partName(s.component_name);
          const icon = areaWorld(name).icon;
          return (
            <li key={s.component_id} className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:gap-4" data-testid="schedule-row">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
                  <PIcon name={icon} className="text-[20px]" />
                </span>
                <div className="flex min-w-0 flex-col md:flex-row md:items-baseline md:gap-3">
                  <p className="pdb-head text-[17px] font-bold text-[var(--pdb-text)]">{name}</p>
                  <p className="text-[14px] text-[var(--pdb-muted)] md:text-[15px]">{everyLine(s)}</p>
                </div>
              </div>
              <span className="flex flex-col items-start gap-1 pl-14 md:items-end md:pl-0" >
                <Chip tone={s.source_type === "maker_manual" ? "ok" : "slate"}>
                  {SOURCE_WORD[s.source_type] ?? "Roam"}{s.printed_page != null ? ` · page ${s.printed_page}` : ""}
                </Chip>
                {s.manual_title ? <span className="max-w-[260px] truncate text-[12px] text-[var(--pdb-muted)]">{s.manual_title}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
