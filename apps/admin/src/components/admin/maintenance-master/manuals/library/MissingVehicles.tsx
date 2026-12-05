/**
 * Vehicles a book describes that the catalogue is missing (the manual is the law): the banner and the preview before
 * anything is added. Used by the numbers page; the specs page has its own copy with the per-card notes.
 */
import { useState } from "react";
import { toast } from "sonner";
import { addMissingVehicle, type MissingVehicleProposal } from "../manualsApi";
import { GlassDialog } from "./checkUi";
import { BTN_GLASS, BTN_MAIN, GLASS_SOFT, HEAD, IconBlob, LIcon, SOFT } from "./libraryUi";

/** The new vehicle in plain words, in the order a person reads a car. */
export function vehicleFacts(gap: MissingVehicleProposal): Array<[string, string]> {
  const v = gap.preview;
  const text = (x: unknown) => (x == null || x === "" ? "" : String(x));
  const litres = Number(v.engine_displacement_l);
  const size = text(v.engine_displacement_l) && Number.isFinite(litres) ? `${litres.toFixed(1)} L` : text(v.engine_displacement_cc) ? `${text(v.engine_displacement_cc)} cc` : "";
  const what = gap.kind === "drivetrain" ? "drive" : gap.kind === "turbo" ? "turbo" : "engine";
  const rows: Array<[string, string]> = [
    ["Vehicle", [text(v.make), text(v.model)].filter(Boolean).join(" ")],
    ["Built", gap.built],
    ["Engine", [text(v.engine_code), text(v.engine_type), size].filter(Boolean).join(" · ")],
    ["Drive", text(v.drivetrain)],
    ["Gearbox", text(v.transmission)],
    ["Body", [text(v.body_type), text(v.doors) ? `${text(v.doors)} doors` : ""].filter(Boolean).join(" · ")],
    ["Model code", text(v.chassis_code) || text(v.generation_code)],
    ["Fuel", text(v.fuel_type)],
    ["From the book", gap.spec_ids.length
      ? `${gap.spec_ids.length} item${gap.spec_ids.length === 1 ? "" : "s"} for this ${what}`
      : `Named on the book's cover; its values arrive as the book is read`],
  ];
  return rows.filter(([, val]) => val);
}

export function MissingVehiclesBanner({
  token,
  manualId,
  gaps,
  canEdit,
  pageLabel,
  onAdded,
}: {
  token: string;
  manualId: string;
  gaps: MissingVehicleProposal[];
  canEdit: boolean;
  pageLabel: (pdf: number) => string;
  onAdded: () => Promise<void> | void;
}) {
  const [adding, setAdding] = useState<MissingVehicleProposal | null>(null);
  const [busy, setBusy] = useState(false);
  if (!gaps.length) return null;

  const add = async (gap: MissingVehicleProposal) => {
    setBusy(true);
    try {
      const res = await addMissingVehicle(token, manualId, gap.key);
      setAdding(null);
      if (res.failures?.length) toast.error(`${res.message ?? "Added."} ${res.failures.length} value(s) could not be written: ${res.failures[0]}`);
      else toast.success(res.message ?? "Vehicle added to the catalogue.");
      await onAdded();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "The vehicle could not be added.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className={`${GLASS_SOFT} space-y-3 border-l-4 border-[#a855f7] p-5`} data-testid="mm-missing-vehicles">
        <p className={`${HEAD} flex items-center gap-3 text-[18px] font-bold`}>
          <IconBlob icon="directions_car" from="#a855f7" to="#6d4aff" />
          This book describes {gaps.length} vehicle{gaps.length === 1 ? "" : "s"} your catalogue is missing
        </p>
        <p className={`text-[14px] ${SOFT}`}>
          The manual is the law: it prints figures or a service schedule for a version your catalogue does not have yet. Add
          it, and the book applies to it.
        </p>
        <ul className="space-y-2">
          {gaps.map((g) => (
            <li key={g.key} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f3e8ff] px-4 py-3 text-[14px] text-[#6b21a8]">
              <span>
                <b>{g.title}</b>, built {g.built} ·{" "}
                {g.spec_ids.length
                  ? <>{g.spec_ids.length} item{g.spec_ids.length === 1 ? "" : "s"} on page{g.pages.length === 1 ? "" : "s"} {g.pages.map(pageLabel).join(", ")}</>
                  : <>named on the book&apos;s cover; its values arrive as the book is read</>}
              </span>
              {canEdit ? (
                <button type="button" className={BTN_MAIN} disabled={busy} onClick={() => setAdding(g)} data-testid="mm-add-missing-vehicle">
                  <LIcon name="add_circle" className="text-[18px]" />
                  Add this vehicle to the catalogue
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      {adding ? (
        <GlassDialog
          badge="approve"
          title="Add this vehicle to the catalogue?"
          line={<>Roam built it from the book. Check it, then add it; the book applies to it.</>}
          width={620}
          onClose={() => setAdding(null)}
          footer={
            <>
              <button type="button" className={BTN_GLASS} onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button type="button" className={BTN_MAIN} disabled={busy || !adding.platform_id} onClick={() => void add(adding)} data-testid="mm-add-vehicle-confirm">
                <LIcon name="add_circle" className="text-[18px]" />
                Add to the catalogue
              </button>
            </>
          }
        >
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-left text-[14px]">
            {vehicleFacts(adding).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className={SOFT}>{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          <p className={`mt-4 rounded-2xl bg-[#f6f2ff] px-4 py-3 text-left text-[13px] ${SOFT}`}>
            The book only proves this vehicle was built in {adding.built}. Trim, sizes and capacities are not copied from
            other versions. You can change anything later in the catalogue.
          </p>
        </GlassDialog>
      ) : null}
    </>
  );
}
