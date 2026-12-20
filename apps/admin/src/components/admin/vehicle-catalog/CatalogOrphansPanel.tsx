import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { IconBtn, InfoTip, PIcon, RowBtn } from "../parts-database/kit/pdbKit";
import { Code, ErrorLine } from "./vehicles-stitch/vehKit";
import {
  listVehicleCatalogOrphans,
  type CatalogOrphanVehicle,
} from "../../../services/vehicleCatalogService";

/** Broken car links banner (Stitch: Import and tools). Hidden when there are none; a failed check says so. */
export function CatalogOrphansPanel() {
  const { session } = useAuth();
  const token = session?.access_token;
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<Array<{ catalogId: string; count: number }>>([]);
  const [total, setTotal] = useState(0);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await listVehicleCatalogOrphans(token) as { items?: CatalogOrphanVehicle[]; total?: number; links?: Array<{ catalogId?: string; count?: number }> };
      setTotal(Number(res.total ?? 0));
      setLinks((res.links ?? []).map((row) => ({ catalogId: String(row.catalogId ?? ""), count: Number(row.count ?? 0) })));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!token || !loaded) return null;

  if (failed) {
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="orphans-error">
        <ErrorLine>Couldn't check for broken car links.</ErrorLine>
        <RowBtn onClick={() => void load()} disabled={loading}>
          Try again
        </RowBtn>
      </div>
    );
  }

  if (total === 0) return null;

  return (
    <section
      data-testid="orphans-banner"
      className="flex flex-col gap-3 rounded-[24px] border border-[var(--pdb-danger-border)] bg-[var(--pdb-danger-bg)] p-4 md:px-6"
    >
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#be123c] text-[#ffffff]">
          <PIcon name="link_off" className="text-[22px]" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-3">
          <p className="pdb-head text-[17px] font-bold text-[var(--pdb-danger)]">
            {total.toLocaleString("en-GB")} broken car link{total === 1 ? "" : "s"}
          </p>
          <p className="text-[14px] text-[var(--pdb-danger)]">Fleet records point at cars that are gone.</p>
        </div>
        <span className="hidden md:inline-flex">
          <InfoTip text="Counts only. The customer and the vehicle stay in Roam Fleet admin, where the link can be repaired." />
        </span>
        <IconBtn icon={loading ? "progress_activity" : "refresh"} label="Check again" onClick={() => void load()} disabled={loading} />
      </div>
      {links.length ? (
        <div className="flex flex-col gap-2">
          <div>
            <RowBtn onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="orphans-details">
              {open ? "Hide details" : "Show details"}
            </RowBtn>
          </div>
          {open ? (
            <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto">
              {links.slice(0, 50).map((row) => (
                <li key={row.catalogId} className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--pdb-text)]">
                  {row.count} link{row.count === 1 ? "" : "s"} point at a car that's gone
                  <Code>{row.catalogId}</Code>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
