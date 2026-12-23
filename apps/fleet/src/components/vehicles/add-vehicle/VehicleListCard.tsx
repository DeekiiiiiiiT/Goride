/**
 * Vehicles page card, ported from Stitch F16 `vehicles_list_with_pictures`:
 * 4:3 picture frame (or outline + status wording), maker logo, name · plate, subtitle,
 * colour chip and Active / Inactive chip. Whole card opens the vehicle.
 */
import React from "react";
import { Camera, Clock, Info, Pause, Trash2 } from "lucide-react";
import { pictureStateLabel, vehiclePictureSrc } from "@roam/roam-shared";
import type { Vehicle } from "../../../types/vehicle";
import { MakerLogo } from "../find-parts/everyday/EverydayShared";
import { CarOutline } from "./AddVehicleUi";
import { COLOR_SWATCH, colorLabel, isVehicleColor } from "./vehicleColors";
import { cn } from "../../ui/utils";
import { useIsMobile } from "../../ui/use-mobile";

function stateLine(status: string): { text: string; Icon: typeof Camera } | null {
  if (status === "queued" || status === "generating") return { text: "Picture coming", Icon: Camera };
  if (status === "limited") return { text: pictureStateLabel("limited"), Icon: Clock };
  if (status === "paused") return { text: pictureStateLabel("paused"), Icon: Pause };
  if (status === "failed") return { text: pictureStateLabel("failed"), Icon: Info };
  return null;
}

export function vehicleCardSubtitle(v: Pick<Vehicle, "year" | "bodyType" | "vehicle_catalog_generation_hint">) {
  return [v.year, v.vehicle_catalog_generation_hint, v.bodyType].filter((x) => x && String(x).trim()).join(" ");
}

function StatusPill({ active, status }: { active: boolean; status?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold max-md:py-0.5",
        active
          ? "bg-[#85f8c4]/30 text-[#069669] max-md:text-[#047857] dark:bg-[#064e3b] dark:text-[#34d399]"
          : "bg-[#e5eeff] text-[#47464c] dark:bg-[#2a2a2d] dark:text-[#a1a1aa]",
      )}
    >
      {status || "Inactive"}
    </span>
  );
}

export function VehicleListCard({
  vehicle,
  onOpen,
  badge,
  onDelete,
  trackerChip,
  driverRow,
  menu,
}: {
  vehicle: Vehicle;
  onOpen: (id: string) => void;
  /** Shows a delete button; the page asks to confirm in its own dialog. */
  onDelete?: (id: string) => void;
  /** Extra chip next to the status (e.g. "Waiting for Roam to check this car"). */
  badge?: React.ReactNode;
  /** Tracker chip next to the plate (Where is it now, Stitch Screen 5). */
  trackerChip?: React.ReactNode;
  /** Who drives it (avatar, name, custody line), Stitch Vehicles list. */
  driverRow?: React.ReactNode;
  /** The ⋯ actions button; replaces the bare delete button when given. */
  menu?: React.ReactNode;
}) {
  const picture = vehicle.picture;
  const status = picture?.status ?? "none";
  const src = status === "ready" && picture?.url ? vehiclePictureSrc(picture.url, "card") : null;
  const line = src ? null : stateLine(status);
  const colour = isVehicleColor(vehicle.colorStandard) ? vehicle.colorStandard : null;
  const active = vehicle.status === "Active";
  const subtitle = vehicleCardSubtitle(vehicle);

  // Phone: one slim row, so several cars show at once. Tap it to open the car; the rest is behind ⋯.
  if (useIsMobile()) {
    return (
      <article
        className="flex items-center rounded-[20px] border border-[#e9ecf5] bg-white pr-1 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] dark:border-[#3a3a3d] dark:bg-[#1c1c1e]"
        data-testid="vehicle-list-card"
      >
        <button
          type="button"
          onClick={() => onOpen(vehicle.id)}
          aria-label={`Open ${vehicle.make} ${vehicle.model} ${vehicle.licensePlate}`}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-[20px] py-3 pl-3 text-left"
        >
          <span className="flex h-14 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#eff4ff] dark:bg-[#111113]">
            {src ? (
              <img src={src.src} alt="" loading="lazy" className="h-full w-full bg-white object-contain p-1" />
            ) : (
              <span className="w-14 text-[#94a3b8]" aria-hidden><CarOutline /></span>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-[16px] font-bold text-[#0b1026] dark:text-[#fafafa]">{vehicle.make} {vehicle.model}</span>
              <span className="ml-auto shrink-0 rounded-lg bg-[#e5eeff] px-1.5 py-0.5 text-[13px] font-bold tabular-nums text-[#0b1c30] dark:bg-[#2a2a2d] dark:text-[#fafafa]">
                {vehicle.licensePlate}
              </span>
            </span>
            {driverRow ? <span className="mt-0.5 block truncate text-[13px] text-[#475569]">{driverRow}</span> : null}
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <StatusPill active={active} status={vehicle.status} />
              {badge}
              {trackerChip}
            </span>
          </span>
        </button>
        {menu}
      </article>
    );
  }

  return (
    <article
      className="group flex cursor-pointer flex-col rounded-3xl bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.04)] ring-1 ring-[#e9ecf5] transition-all hover:shadow-[0_8px_24px_-8px_rgba(79,70,229,0.25)] md:p-5 dark:bg-[#1c1c1e] dark:shadow-none dark:ring-[#3a3a3d]"
      onClick={() => onOpen(vehicle.id)}
      data-testid="vehicle-list-card"
    >
      <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[16px] bg-[#eff4ff] dark:bg-[#111113]">
        {src ? (
          <>
            <img
              src={src.src}
              srcSet={src.srcSet || undefined}
              sizes="(max-width: 768px) 100vw, 480px"
              alt={`${colour ? colorLabel(colour) + " " : ""}${vehicle.make} ${vehicle.model}`}
              loading="lazy"
              className="h-full w-full bg-white object-contain p-2 transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none"
            />
            <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[#069669] shadow-[0_1px_4px_rgba(0,0,0,0.08)] backdrop-blur-md dark:bg-[#1c1c1e]/90 dark:text-[#34d399]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#069669] dark:bg-[#34d399]" />
              Picture ready
            </span>
          </>
        ) : (
          <div className="flex flex-col items-center gap-4 px-4 text-[#94a3b8] dark:text-[#52525b]">
            <div className="w-32"><CarOutline /></div>
            {line ? (
              <span className="inline-flex max-w-[240px] items-center gap-1.5 rounded-full bg-white px-3 py-1 text-center text-[11px] font-medium leading-snug text-[#47464c] shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-[#2a2a2d] dark:text-[#a1a1aa]">
                <line.Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {line.text}
              </span>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex flex-col pt-4">
        <div className="mb-2.5 flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#eff4ff] shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:bg-[#2a2a2d]">
            <MakerLogo make={vehicle.make} size={22} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="inline-flex min-h-[44px] max-w-full min-w-0 items-center text-left text-[18px] font-semibold text-[#0b1c30] hover:underline focus-visible:underline dark:text-[#fafafa]"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(vehicle.id);
                }}
              >
                <span className="truncate">
                  {vehicle.make} {vehicle.model}
                </span>
              </button>
              <span className="text-[#c9c5cd]" aria-hidden>·</span>
              <span className="rounded bg-[#e5eeff] px-1.5 py-0.5 text-[13px] font-bold tabular-nums text-[#0b1c30] dark:bg-[#2a2a2d] dark:text-[#fafafa]">
                {vehicle.licensePlate}
              </span>
              {trackerChip}
            </div>
            {subtitle ? <span className="text-[13px] text-[#47464c] dark:text-[#a1a1aa]">{subtitle}</span> : null}
          </div>
        </div>
        {driverRow ? <div className="border-b border-[#eef0f6] pb-3 pt-1 dark:border-[#2a2a2d]">{driverRow}</div> : null}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          {colour ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e5eeff] px-2.5 py-1 text-[12px] font-medium text-[#0b1c30] dark:bg-[#2a2a2d] dark:text-[#fafafa]">
              <span
                className="h-2 w-2 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.2)]"
                style={{ background: COLOR_SWATCH[colour] }}
                aria-hidden
              />
              {colorLabel(colour)}
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-[#fffbeb] px-2.5 py-1 text-[12px] font-medium text-[#b45309] dark:bg-[#451a03] dark:text-[#fbbf24]">
              Colour not set
            </span>
          )}
          <div className="flex items-center gap-1.5">
            {!menu && onDelete ? (
              <button
                type="button"
                aria-label={`Delete ${vehicle.make} ${vehicle.model} ${vehicle.licensePlate}`}
                title="Delete vehicle"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#fecaca] bg-white text-[#b91c1c] transition-colors hover:bg-[#fef2f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#2a2a2d] dark:text-[#f87171] dark:hover:bg-[#450a0a]"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(vehicle.id);
                }}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
            {badge}
            <StatusPill active={active} status={vehicle.status} />
            {menu ? <span onClick={(e) => e.stopPropagation()}>{menu}</span> : null}
          </div>
        </div>
      </div>
    </article>
  );
}
