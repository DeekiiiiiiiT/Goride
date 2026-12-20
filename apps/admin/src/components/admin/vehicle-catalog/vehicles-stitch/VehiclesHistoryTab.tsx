/**
 * Car page → Changes. Stitch: vehicles desktop 21 (car_page_changes), phone 22.
 * Plain sentences from platform_revision (field names in plain words, never raw columns or JSON).
 * Undo is left out until there is a revert behind it (no dead buttons).
 */
import type { CatalogRevisionRow } from "../vehiclesCatalogApi";
import { revisionPlainSentence } from "./vehiclesRevisionSentence";
import { Card, CouldNotLoad, Empty } from "../../parts-database/kit/pdbKit";

type Props = {
  revisions: CatalogRevisionRow[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
};

function day(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function VehiclesHistoryTab({ revisions, loading, error, onRetry }: Props) {
  if (loading) {
    return (
      <Card testId="changes-loading">
        <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="pdb-skel h-4 w-28 rounded-full" />
              <div className="pdb-skel h-6 w-3/4 rounded-full" />
            </div>
          ))}
        </div>
      </Card>
    );
  }
  if (error) return <CouldNotLoad onRetry={onRetry} />;
  if (!revisions.length) return <Empty title="No changes yet." />;
  return (
    <Card className="flex flex-col gap-5" testId="changes-tab">
      <h2 className="pdb-head text-[22px] font-bold">Changes</h2>
      <ol className="relative flex flex-col gap-6 border-l-2 border-[var(--pdb-border)] pl-6">
        {revisions.map((rev) => (
          <li key={rev.id} className="relative" data-testid="change-row">
            <span className="absolute -left-[33px] top-1 h-4 w-4 rounded-full border-2 border-[var(--pdb-solid)] bg-[var(--pdb-primary)]" />
            <p className="text-[13px] font-semibold text-[var(--pdb-muted)]">{day(rev.createdAt)}</p>
            <p className="mt-1 text-[16px] text-[var(--pdb-text)]">{revisionPlainSentence(rev)}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}
