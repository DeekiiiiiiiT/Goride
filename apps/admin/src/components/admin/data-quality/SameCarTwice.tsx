// Stitch "Dominion Data quality" 6–7: two records of one car. Join them, or say they are two cars.
import { useState } from "react";
import { Btn, Chip, Empty, PIcon } from "../parts-database/kit/pdbKit";
import { yearWords } from "../platforms/platformsApi";
import { Ask, CarDot, Switch } from "../platforms/platformsKit";
import { joinCars, notSameCar, unjoinCar, useDoubles, type CarDouble } from "../vehicle-catalog/manualLedger";
import { lineOf } from "./qualityApi";
import { ListTop, Waiting, useChange } from "./qualityKit";
import { readPlace, type Go, type QualityPlace } from "./qualityUrl";

export function SameCarTwice({ place, owner, go, up }: { place: QualityPlace; owner: boolean; go: Go; up: (patch: Partial<QualityPlace>) => void }) {
  const query = useDoubles();
  const change = useChange();
  const [apart, setApart] = useState<CarDouble | null>(null);
  const doubles = query.data?.doubles ?? [];
  const joined = query.data?.joined ?? [];
  const joining = owner ? doubles.find((d) => d.drop_id === place.open) : undefined;
  const undoJoin = async (id: string) => { await unjoinCar(id); return "Two cars again"; };
  const close = () => { change.clear(); up({ open: "" }); };
  const join = async (d: CarDouble) => {
    if (await change.run("join", async () => { await joinCars(d.keep_id, d.drop_id); return { said: "Joined into one car", undo: () => undoJoin(d.drop_id) }; }) && readPlace().open === d.drop_id) up({ open: "" }); // Back may have closed it while it was saving
  };
  const keepBoth = async (d: CarDouble) => {
    if (await change.run("apart", async () => { await notSameCar(d.keep_id, d.drop_id); return { said: "Kept as two cars" }; })) setApart(null);
  };
  return (
    <>
      <ListTop title="Same car twice" onBack={() => up({ view: "", joined: false, open: "" })} />
      <Waiting query={query}>
        <div className="flex">
          <Switch label="Which pairs" value={place.joined ? "joined" : "open"} onPick={(id) => go({ joined: id === "joined" }, "replace")} options={[{ id: "open", name: "To decide", count: doubles.length }, { id: "joined", name: "Joined", count: joined.length }]} />
        </div>
        {!joining && !apart && change.error ? <p role="alert" className="text-[14px] font-semibold text-[var(--pdb-danger)]">{change.error}</p> : null}
        {place.joined ? joined.length ? (
          <ul className="pdb-glass flex flex-col gap-1 rounded-[24px] p-2 md:p-4" data-testid="quality-joined">
            {joined.map((car) => (
              <li key={car.id} className="flex min-h-[72px] flex-wrap items-center gap-3 px-2 py-2">
                <CarDot make={car.make} />
                <span className="min-w-0 flex-1">
                  <span className="pdb-head block break-words text-[16px] font-bold leading-5">{[car.make, car.model, car.chassis_code].filter(Boolean).join(" ")}</span>
                  <span className="block text-[13px] text-[var(--pdb-muted)]">{lineOf([car.engine_code, yearWords(car.production_start_year, car.production_end_year)])}</span>
                </span>
                {owner ? <Btn icon="undo" busy={change.busy === car.id} disabled={Boolean(change.busy)} onClick={() => void change.run(car.id, async () => ({ said: await undoJoin(car.id) }))}>Undo</Btn> : null}
              </li>
            ))}
          </ul>
        ) : <Empty title="No cars joined yet." /> : doubles.length ? (
          <ul className="flex flex-col gap-3 md:gap-6" data-testid="quality-twice">
            {doubles.map((d) => (
              <li key={d.drop_id} data-testid="quality-double" className="pdb-glass flex flex-col gap-4 rounded-[20px] p-4 md:rounded-[24px] md:p-6">
                <div className="min-w-0">
                  <h2 className="pdb-head break-words text-[17px] font-bold leading-6">{d.car}</h2>
                  <p className="break-words text-[13px] text-[var(--pdb-muted)]">{d.details.replace("–now", " on")}</p>
                </div>
                <Compare d={d} />
                {owner ? (
                  <div className="mt-auto flex gap-3 md:justify-end max-md:[&>*]:flex-1">
                    <Btn disabled={Boolean(change.busy)} onClick={() => { change.clear(); setApart(d); }}>Different cars</Btn>
                    <Btn kind="primary" disabled={Boolean(change.busy)} onClick={() => { change.clear(); go({ open: d.drop_id }); }}>Join</Btn>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <Empty title="No car is in twice." action={<Btn onClick={() => up({ view: "" })}>Back to Data quality</Btn>} />}
      </Waiting>
      {joining ? (
        <Ask testId="quality-join" danger={false} title="Join these two into one?" yes="Join" no="Cancel" busy={change.busy === "join"} error={change.error} onYes={() => void join(joining)} onNo={close}
          top={<span className="flex items-center gap-2 text-[var(--pdb-accent)]" aria-hidden><CarDot make={joining.car.split(" ")[0]} size={48} /><PIcon name="arrow_back" size={24} /><CarDot make={joining.car.split(" ")[0]} size={48} /></span>}>
          <b className="text-[var(--pdb-text)]">{joining.car}</b>
          <span className="mt-2 flex flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4 text-left">
            {([["check_circle", Object.keys(joining.differs ?? {}).length ? "The one marked Stays is kept" : "One of them is kept"], ["arrow_back", "Parts and manuals on the other move to it"], ["undo", "You can undo this"]] as const).map(([icon, text]) => (
              <span key={icon} className="flex items-center gap-3"><PIcon name={icon} size={20} className="text-[var(--pdb-accent)]" />{text}</span>
            ))}
          </span>
        </Ask>
      ) : null}
      {apart ? (
        <Ask testId="quality-apart" danger={false} title="Keep both as two cars?" yes="Keep both" no="Cancel" busy={change.busy === "apart"} error={change.error} onYes={() => void keepBoth(apart)} onNo={() => { change.clear(); setApart(null); }}>
          <b className="text-[var(--pdb-text)]">{apart.car}</b>
          <span>This pair won't come up again.</span>
        </Ask>
      ) : null}
    </>
  );
}

/** The two records side by side: only what differs. */
function Compare({ d }: { d: CarDouble }) {
  const rows = Object.entries(d.differs ?? {});
  const side = (at: 0 | 1, verified: boolean) => (
    <div className={`flex min-w-0 flex-col gap-3 rounded-[16px] border border-[var(--pdb-border)] p-3 md:p-4 ${at === 0 ? "bg-[var(--pdb-raised)]" : "bg-[var(--pdb-solid)]"}`}>
      <span className="flex min-h-[28px] flex-wrap items-center gap-2">
        {at === 0 ? <Chip tone="ok">Stays</Chip> : <Chip>Joins it</Chip>}
        {verified ? <Chip tone="ok" icon="menu_book">Verified</Chip> : null}
      </span>
      <dl className="flex flex-col gap-2">
        {rows.map(([name, values]) => (
          <div key={name} className="rounded-[10px] bg-[var(--pdb-warn-bg)] px-3 py-2 md:flex md:min-h-[44px] md:items-center md:justify-between md:gap-3">
            <dt className="text-[13px] text-[var(--pdb-muted)]">{name}</dt>
            <dd className={`break-words text-[14px] font-semibold ${values[at] ? "" : "text-[var(--pdb-muted)]"}`}>{values[at] ?? "Blank"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  if (!rows.length) return <p className="flex min-h-[48px] items-center gap-2 rounded-[16px] bg-[var(--pdb-ok-bg)] px-4 text-[14px] font-semibold text-[var(--pdb-ok)]"><PIcon name="check_circle" fill size={20} />Everything is the same</p>;
  return <div className="relative grid grid-cols-2 gap-3 md:gap-6" data-testid="quality-differs"><span aria-hidden className="absolute left-1/2 top-1/2 z-[1] hidden h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[16px] font-bold md:flex">=</span>{side(0, d.keep_verified)}{side(1, d.drop_verified)}</div>;
}
