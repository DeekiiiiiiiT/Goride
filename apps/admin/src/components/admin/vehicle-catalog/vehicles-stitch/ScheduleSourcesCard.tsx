/**
 * The car's service schedule with where each item comes from: a maker's maintenance note (verified) or Roam's
 * default rule (unverified placeholder). Dominion only.
 */
import { useEffect, useState } from "react";
import { getScheduleSources, type ScheduleSource } from "../../maintenance-master/manuals/manualsApi";
import { D_CARD, D_MUTED, D_TXT, DIcon, DPill } from "../../parts-database/add-parts/catalog/dominionKit";

function every(km: number | null | undefined, months: number | null | undefined): string {
  const k = km ? `${Number(km).toLocaleString("en-US")} km` : "";
  const m = months ? `${months} months` : "";
  const both = [k, m].filter(Boolean).join(" or ");
  return both ? `every ${both}` : "";
}

function everyLine(s: ScheduleSource): string {
  const normal = every(s.interval_km, s.interval_months);
  const hard = every(s.severe_interval_km, s.severe_interval_months);
  // A maker's note that prints only a harder-driving figure: no scheduled change under normal driving.
  if (!normal && hard) return `No scheduled change · harder driving: ${hard}`;
  if (!normal) return "As needed";
  const line = normal.charAt(0).toUpperCase() + normal.slice(1);
  return hard ? `${line} · harder driving: ${hard}` : line;
}

export function ScheduleSourcesCard({ token, vehicleCatalogId }: { token: string; vehicleCatalogId: string }) {
  const [items, setItems] = useState<ScheduleSource[] | null>(null);
  const [failed, setFailed] = useState(false);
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
  }, [token, vehicleCatalogId]);
  if (!items) {
    return (
      <section className={`${D_CARD} p-6`} data-testid="car-schedule-sources">
        <h2 className={`text-[18px] font-semibold ${D_TXT}`}>Service schedule</h2>
        <p className={`mt-2 text-[14px] ${D_MUTED}`}>
          {failed ? "We couldn't load the service schedule. Refresh the page to try again." : "Loading the service schedule…"}
        </p>
      </section>
    );
  }
  const fromNote = items.filter((i) => i.source === "maker_note").length;

  return (
    <section className={`${D_CARD} p-6`} data-testid="car-schedule-sources">
      <h2 className={`flex flex-wrap items-center gap-2 text-[18px] font-semibold ${D_TXT}`}>
        Service schedule
        {fromNote ? <DPill tone="green" icon="verified">{fromNote} from a maker&apos;s note</DPill> : <DPill tone="grey" icon="help_outline">Roam defaults only</DPill>}
      </h2>
      <p className={`mb-4 text-[14px] ${D_MUTED}`}>
        {fromNote
          ? `${fromNote} of ${items.length} service items come from the car maker's maintenance note; the rest are Roam's defaults until a note covers them.`
          : "No maker's maintenance note covers this version yet, so every item is Roam's default. Add a note in Manuals to verify it."}
      </p>
      <ul className="flex flex-col divide-y divide-[#e6e7ee] dark:divide-[#1e293b]">
        {items.map((s) => (
          <li key={s.component_id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className={`text-[15px] font-medium ${D_TXT}`}>{s.rule_name || s.part_name}</p>
              <p className={`text-[13px] ${D_MUTED}`}>{everyLine(s)}</p>
            </div>
            {s.source === "maker_note" ? (
              <span className="flex items-center gap-1 text-[12px] font-semibold text-[#006e31] dark:text-[#4ade80]">
                <DIcon name="verified" className="text-[14px]" />
                From {s.manual_title}{s.printed_page != null ? `, page ${s.printed_page}` : ""}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[12px] font-semibold text-[#8a5a00] dark:text-[#fbbf24]">
                <DIcon name="help_outline" className="text-[14px]" />
                Roam default (unverified)
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
