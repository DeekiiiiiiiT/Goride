// Two short lists that are nearly always empty: cars in use that their manual doesn't have, and makers that didn't update.
import { useQuery } from "@tanstack/react-query";
import { Btn, Empty, PIcon } from "../parts-database/kit/pdbKit";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { yearWords } from "../platforms/platformsApi";
import { CarDot, CarRow } from "../platforms/platformsKit";
import { QUALITY_KEY, dayWords, fetchInUse, fetchLateMakers, lineOf, retryMaker } from "./qualityApi";
import { ListTop, Waiting, useChange } from "./qualityKit";
import type { QualityPlace } from "./qualityUrl";

type Props = { owner: boolean; up: (patch: Partial<QualityPlace>) => void };

export function CarsInUse({ up }: Props) {
  const query = useQuery({ queryKey: [...QUALITY_KEY, "in-use"], queryFn: fetchInUse, staleTime: 0 });
  return (
    <>
      <ListTop title="Cars not in their manual" tip="The maker's manual doesn't have these cars, but something still uses them, so they stay." onBack={() => up({ view: "" })} />
      <Waiting query={query}>
        {query.data?.length ? (
          <ul className="pdb-glass grid gap-1 rounded-[24px] p-2 md:p-4 lg:gap-x-6 lg:[&:has(>:nth-child(2))]:grid-cols-2" data-testid="quality-in-use">
            {query.data.map((c) => (
              <li key={c.id}><CarRow make={c.make} title={[c.make, c.model, c.chassis_code].filter(Boolean).join(" ")} line={lineOf([c.catalog_trim, yearWords(c.production_start_year, c.production_end_year)])} onClick={() => goDominionPage("motor-vehicles", { v: "car", make: c.make, model: c.model, car: c.id })} /></li>
            ))}
          </ul>
        ) : <Empty title="Every car in use is in its manual." action={<Btn onClick={() => up({ view: "" })}>Back to Data quality</Btn>} />}
      </Waiting>
    </>
  );
}

export function LateMakers({ owner, up }: Props) {
  const query = useQuery({ queryKey: [...QUALITY_KEY, "makers"], queryFn: fetchLateMakers, staleTime: 0 });
  const change = useChange();
  const name = (key: string) => key.replace(/(^|[\s-])\S/g, (x) => x.toUpperCase());
  return (
    <>
      <ListTop title="Makers not updated" tip="Roam tried a few times to bring these makers' cars in line with their manuals. It keeps trying." onBack={() => up({ view: "" })} />
      <Waiting query={query}>
        {change.error ? <p role="alert" className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{change.error}</p> : null}
        {query.data?.length ? (
          <ul className="pdb-glass flex flex-col gap-1 rounded-[24px] p-2 md:p-4" data-testid="quality-late">
            {query.data.map((m) => (
              <li key={m.make_key} className="flex min-h-[72px] items-center gap-3 px-2">
                <CarDot make={m.make_key} />
                <span className="min-w-0 flex-1">
                  <span className="pdb-head block text-[16px] font-bold">{name(m.make_key)}</span>
                  <span className="block text-[13px] text-[var(--pdb-muted)]">{m.last_done_at ? `Last updated ${dayWords(m.last_done_at)}` : "Not updated yet"}</span>
                </span>
                {owner ? <Btn icon="refresh" busy={change.busy === m.make_key} disabled={Boolean(change.busy)} onClick={() => void change.run(m.make_key, async () => { await retryMaker(m.make_key); return { said: `${name(m.make_key)} is first in line` }; })}>Try again</Btn> : null}
              </li>
            ))}
          </ul>
        ) : <Empty title="Every maker is up to date." action={<Btn onClick={() => up({ view: "" })}>Back to Data quality</Btn>} />}
      </Waiting>
    </>
  );
}
