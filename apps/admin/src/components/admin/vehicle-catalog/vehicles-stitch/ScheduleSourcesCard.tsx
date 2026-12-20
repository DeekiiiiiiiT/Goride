/**
 * Car page → Service. Stitch: vehicles desktop 17 (car_page_service), phone 18.
 * The car's service schedule with where each item comes from: a maker's maintenance note (verified) or Roam's
 * default rule (unverified placeholder). Dominion only.
 */
import { useEffect, useState } from "react";
import { getScheduleSources, type ScheduleSource } from "../../maintenance-master/manuals/manualsApi";
import { Btn, Card, Chip, CouldNotLoad, Empty, InfoTip, PIcon, areaWorld } from "../../parts-database/kit/pdbKit";

function every(km: number | null | undefined, months: number | null | undefined): string {
  const k = km ? `${Number(km).toLocaleString("en-US")} km` : "";
  const m = months ? `${months} months` : "";
  const both = [k, m].filter(Boolean).join(" or ");
  return both ? `every ${both}` : "";
}

export function everyLine(s: Pick<ScheduleSource, "interval_km" | "interval_months" | "severe_interval_km" | "severe_interval_months">): string {
  const normal = every(s.interval_km, s.interval_months);
  const hard = every(s.severe_interval_km, s.severe_interval_months);
  // A maker's note that prints only a harder-driving figure: no scheduled change under normal driving.
  if (!normal && hard) return `No set change · harder driving: ${hard}`;
  if (!normal) return "As needed";
  const line = normal.charAt(0).toUpperCase() + normal.slice(1);
  return hard ? `${line} · harder driving: ${hard}` : line;
}

export function ScheduleSourcesCard({ token, vehicleCatalogId, onOpenManuals }: { token: string; vehicleCatalogId: string; onOpenManuals: () => void }) {
  const [items, setItems] = useState<ScheduleSource[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    setItems(null);
    setFailed(false);
    void getScheduleSources(token, vehicleCatalogId)
      .then((r) => {
        if (alive) setItems(r.items ?? []);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [token, vehicleCatalogId, attempt]);

  const openManuals = (
    <Btn icon="menu_book" onClick={onOpenManuals} data-testid="schedule-open-manuals" className="w-full md:w-auto">
      Open manuals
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
  if (!items.length) return <Empty title="No service schedule yet." action={openManuals} />;

  const fromNote = items.filter((i) => i.source === "maker_note").length;

  return (
    <Card className="flex flex-col gap-4" testId="car-schedule-sources">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="pdb-head text-[22px] font-bold md:text-[26px]">Service schedule</h2>
          {fromNote ? (
            <Chip tone="ok" testId="schedule-from-note">{fromNote} from the maker&apos;s note</Chip>
          ) : (
            <Chip tone="slate" testId="schedule-defaults-only">Roam defaults only</Chip>
          )}
          <InfoTip
            label="About the service schedule"
            text={
              fromNote
                ? `${fromNote} of ${items.length} service items come from the car maker's maintenance note; the rest are Roam's defaults until a note covers them.`
                : "No maker's maintenance note covers this version yet, so every item is Roam's default. Add a note in Manuals to verify it."
            }
          />
        </div>
        {openManuals}
      </div>
      <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
        {items.map((s) => {
          const name = s.rule_name || s.part_name;
          const icon = areaWorld(name ?? "").icon;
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
              <span className="flex flex-col items-start gap-1 pl-14 md:items-end md:pl-0" title={s.source === "maker_note" && s.manual_title ? s.manual_title : undefined}>
                {s.source === "maker_note" ? (
                  <>
                    <Chip tone="ok">
                      Maker&apos;s note{s.printed_page != null ? ` · page ${s.printed_page}` : ""}
                    </Chip>
                    {s.manual_title ? <span className="max-w-[260px] truncate text-[12px] text-[var(--pdb-muted)]">{s.manual_title}</span> : null}
                  </>
                ) : (
                  <Chip tone="warn">Roam default</Chip>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
