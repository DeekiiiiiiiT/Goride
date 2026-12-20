// Stitch: phone screen 17 (Raw tables); plan P5. Read-only, real columns only. Owner and staff.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchAdvancedTables } from "../partsDatabaseApi";
import { Btn, Card, CouldNotLoad, GroupTitle, LoadingTiles, PIcon, Pill } from "../kit/pdbKit";

const STEP = 50;
type Which = "parts" | "brands" | "listings";

function cell(v: unknown) {
  return v == null || v === "" ? "—" : String(v);
}

export function RawTables({ onBack, onOpenVehicle }: { onBack: () => void; onOpenVehicle: (id: string) => void }) {
  const [offset, setOffset] = useState(0);
  const [which, setWhich] = useState<Which>("parts");
  const q = useQuery({ queryKey: ["advanced-tables", offset], queryFn: () => fetchAdvancedTables(offset) });
  const d = q.data;
  const count = d?.[which]?.count ?? 0;
  const rows = (d?.[which]?.rows ?? []) as Array<Record<string, unknown>>;
  const cols: Array<[string, string]> = which === "parts"
    ? [["id", "Part id"], ["category_id", "Category id"], ["name", "Name"], ["oem_part_number", "Number"]]
    : which === "brands"
    ? [["interchange_group_id", "Same-part group"], ["id", "Part id"], ["manufacturer", "Brand"], ["oem_part_number", "Number"]]
    : [["id", "Car match id"], ["vehicle_catalog_id", "Car version id"], ["interchange_group_id", "Same-part group"], ["position", "Place"]];

  return (
    <div className="flex flex-col gap-5" data-testid="raw-tables">
      <div><Btn icon="arrow_back" onClick={onBack}>All parts</Btn></div>
      <div className="flex flex-col gap-1">
        <h2 className="pdb-head text-[24px] font-bold">Raw tables</h2>
        <p className="text-[14px] text-[var(--pdb-muted)]">Read only. What the database holds, as it is.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Pill on={which === "parts"} onClick={() => setWhich("parts")}>Parts · {d?.parts?.count ?? 0}</Pill>
        <Pill on={which === "brands"} onClick={() => setWhich("brands")}>Same-part brands · {d?.brands?.count ?? 0}</Pill>
        <Pill on={which === "listings"} onClick={() => setWhich("listings")}>Car matches · {d?.listings?.count ?? 0}</Pill>
      </div>
      {q.isLoading ? <LoadingTiles count={3} /> : null}
      {q.isError ? <CouldNotLoad onRetry={() => { void q.refetch(); }} /> : null}
      {d ? (
        <Card className="flex flex-col gap-3">
          <GroupTitle>{which === "parts" ? "Parts" : which === "brands" ? "Same-part brands" : "Car matches"} · {count}</GroupTitle>
          {!rows.length ? <p className="text-[14px] text-[var(--pdb-muted)]">No rows on this page.</p> : null}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="text-[12px] font-semibold text-[var(--pdb-muted)]">
                  {cols.map(([, l]) => <th key={l} className="px-3 py-2">{l}</th>)}
                  {which === "listings" ? <th className="px-3 py-2" /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.id)} className="border-t border-[var(--pdb-border)]">
                    {cols.map(([k]) => <td key={k} className="pdb-num max-w-[220px] truncate px-3 py-2" title={cell(r[k])}>{cell(r[k])}</td>)}
                    {which === "listings" ? (
                      <td className="px-3 py-1 text-right"><Btn onClick={() => onOpenVehicle(String(r.vehicle_catalog_id ?? ""))}>Open this car</Btn></td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-2 md:hidden">
            {rows.map((r) => (
              <div key={String(r.id)} className="flex flex-col gap-1 rounded-[16px] border border-[var(--pdb-border)] px-4 py-3">
                {cols.map(([k, l]) => (
                  <p key={k} className="text-[13px]"><span className="text-[var(--pdb-muted)]">{l}: </span><span className="pdb-num break-all">{cell(r[k])}</span></p>
                ))}
                {which === "listings" ? <Btn className="mt-1" onClick={() => onOpenVehicle(String(r.vehicle_catalog_id ?? ""))}>Open this car</Btn> : null}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{count ? `${offset + 1}–${Math.min(offset + STEP, count)} of ${count}` : "0"}</span>
            <div className="flex gap-2">
              <Btn icon="chevron_left" disabled={offset === 0} onClick={() => setOffset((v) => Math.max(0, v - STEP))}>Previous</Btn>
              <Btn disabled={offset + STEP >= count} onClick={() => setOffset((v) => v + STEP)}>Next<PIcon name="chevron_right" className="text-[18px]" /></Btn>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
