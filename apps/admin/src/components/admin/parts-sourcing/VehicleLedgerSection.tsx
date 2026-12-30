// Data quality → the cars themselves: how many a maker's manual backs, and cars that are in the catalogue twice.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, Card, CouldNotLoad, Dialog, GroupTitle, InfoTip } from "../parts-database/kit/pdbKit";
import { ManualBadge } from "../vehicle-catalog/ManualBadge";
import { joinCars, LEDGER_KEY, MANUAL_WORDS, notSameCar, unjoinCar, useDoubles, useSectionCounts, type CarDouble, type JoinedCar } from "../vehicle-catalog/manualLedger";
import "../parts-database/kit/pdb.css";

const nf = new Intl.NumberFormat("en-US");
const FIRST = 6;

function Tile({ label, value, tip }: { label: string; value: number | undefined; tip?: string }) {
  return (
    <div className="relative flex flex-col gap-1 rounded-[16px] bg-[var(--pdb-raised)] p-4" data-testid="ledger-tile">
      <span className="pdb-head pdb-num text-[24px] font-extrabold leading-7">{value == null ? "—" : nf.format(value)}</span>
      <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">{label}</span>
      {tip ? <span className="absolute right-1 top-1"><InfoTip label={label} text={tip} /></span> : null}
    </div>
  );
}

function years(car: JoinedCar) {
  return `${car.production_start_year ?? "?"}–${car.production_end_year ?? "now"}`;
}

export function VehicleLedgerSection({ owner }: { owner: boolean }) {
  const client = useQueryClient();
  const counts = useSectionCounts();
  const twice = useDoubles();
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<CarDouble | null>(null);
  const [busy, setBusy] = useState("");
  const c = counts.data;
  const doubles = twice.data?.doubles ?? [];
  const joined = twice.data?.joined ?? [];
  const shown = all ? doubles : doubles.slice(0, FIRST);

  async function run(id: string, work: () => Promise<unknown>, said: string) {
    setBusy(id);
    try {
      await work();
      toast.success(said);
      setAsking(null);
      await Promise.all([client.invalidateQueries({ queryKey: LEDGER_KEY }), client.invalidateQueries({ queryKey: ["parts-overview"] })]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Nothing was changed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="pdb flex flex-col gap-4 bg-transparent" data-testid="vehicle-ledger">
      <Card className="flex flex-col gap-4">
        <GroupTitle>Cars and their manuals</GroupTitle>
        {counts.isError ? <CouldNotLoad onRetry={() => void counts.refetch()} /> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Cars" value={c?.cars} />
            <Tile label={MANUAL_WORDS.verified} value={c?.verified} />
            <Tile label={MANUAL_WORDS.other_years} value={c?.otherYears} tip="Roam has a manual for this model, but not for these years. The car stays until one is added." />
            <Tile label={MANUAL_WORDS.none} value={c?.noManual} />
            <Tile label="Replaced and hidden" value={c?.hidden} tip="Spreadsheet cars a manual replaced. They are kept, and come back if that manual is taken away." />
            <Tile label="No frame code" value={c?.noFrameCode} tip="Without a frame code a car can't share parts with its sister cars. Its manual fills it in." />
          </div>
        )}
        {c?.forAPerson ? <p className="text-[14px] font-semibold text-[var(--pdb-warn)]">{c.forAPerson} {c.forAPerson === 1 ? "car is" : "cars are"} not in the manual but still in use, so Roam left {c.forAPerson === 1 ? "it" : "them"} alone.</p> : null}
        {c?.updateFailed ? <p className="text-[14px] font-semibold text-[var(--pdb-warn)]" role="status">{c.updateFailed} {c.updateFailed === 1 ? "maker" : "makers"} could not be updated. Roam keeps trying.</p>
          : c?.updating ? <p className="text-[14px] text-[var(--pdb-muted)]" role="status">Updating {c.updating} {c.updating === 1 ? "maker" : "makers"} from the manuals</p> : null}
      </Card>

      {twice.isError ? <CouldNotLoad onRetry={() => void twice.refetch()} /> : doubles.length || joined.length ? (
        <Card className="flex flex-col gap-4" testId="ledger-doubles">
          <GroupTitle right={<span className="pdb-num text-[14px] text-[var(--pdb-muted)]">{doubles.length}</span>}>Same car twice</GroupTitle>
          {doubles.length ? null : <p className="text-[14px] text-[var(--pdb-muted)]">No car is in twice.</p>}
          <ul className="flex flex-col gap-3">
            {shown.map((d) => (
              <li key={d.drop_id} data-testid="ledger-double" className="flex flex-col gap-3 rounded-[16px] border border-[var(--pdb-border)] p-4 md:flex-row md:items-center">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="pdb-head text-[16px] font-bold">{d.car}</p>
                  <p className="text-[13px] text-[var(--pdb-muted)]">{d.details}</p>
                  <Differs d={d} />
                  <ManualBadge carId={d.keep_id} />
                </div>
                {owner ? (
                  <div className="flex gap-2">
                    <Btn className="flex-1 md:flex-none" busy={busy === `not-${d.drop_id}`} disabled={Boolean(busy)} onClick={() => void run(`not-${d.drop_id}`, () => notSameCar(d.keep_id, d.drop_id), "Kept as two cars")}>Different</Btn>
                    <Btn kind="primary" className="flex-1 md:flex-none" disabled={Boolean(busy)} onClick={() => setAsking(d)}>Join</Btn>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {doubles.length > FIRST ? <Btn className="self-center" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${doubles.length}`}</Btn> : null}
          {joined.length ? (
            <div className="flex flex-col gap-2 border-t border-[var(--pdb-border)] pt-4" data-testid="ledger-joined">
              <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">Joined</p>
              {joined.map((car) => (
                <div key={car.id} className="flex min-h-[48px] flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1 text-[14px]">{[`${car.make} ${car.model}`, car.chassis_code, car.engine_code, years(car)].filter(Boolean).join(" · ")}</span>
                  {owner ? <Btn icon="undo" busy={busy === car.id} disabled={Boolean(busy)} onClick={() => void run(car.id, () => unjoinCar(car.id), "Two cars again")}>Undo</Btn> : null}
                </div>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {asking ? (
        <Dialog
          title={`Join these two ${asking.car}?`}
          onClose={() => { if (!busy) setAsking(null); }}
          footer={
            <>
              <Btn disabled={Boolean(busy)} onClick={() => setAsking(null)}>Cancel</Btn>
              <Btn kind="primary" busy={busy === asking.drop_id} onClick={() => void run(asking.drop_id, () => joinCars(asking.keep_id, asking.drop_id), "Joined into one car")}>Join</Btn>
            </>
          }
        >
          <div className="flex flex-col gap-2 text-[14px]">
            <p>One car stays. Everything on the other moves to it, and you can undo this.</p>
            <Differs d={asking} />
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

/** What the two records say differently: the one that stays first. */
function Differs({ d }: { d: CarDouble }) {
  const rows = Object.entries(d.differs ?? {});
  if (!rows.length) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]" data-testid="ledger-differs">
      {rows.map(([name, [keep, drop]]) => (
        <li key={name}><span className="text-[var(--pdb-muted)]">{name}:</span> <b>{keep ?? "blank"}</b> <span className="text-[var(--pdb-muted)]">not {drop ?? "blank"}</span></li>
      ))}
    </ul>
  );
}
