// Refineries › Products and units (plan §5.6): every product with its unit; the owner edits name and unit.
import { useState } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import type { BoardProduct } from "./refineriesApi";
import { formatUnit, productColour } from "./refineryFormat";
import { ProductSheet } from "./RefinerySheets";

export function ProductsUnitsTable({ products, canWrite, onSaved }: { products: BoardProduct[]; canWrite: boolean; onSaved: (text: string) => void }) {
  const [editing, setEditing] = useState<BoardProduct | null>(null);
  const missing = products.filter((p) => !p.unit).length;
  return (
    <section className="fd-card fd-panel" aria-label="Products and units">
      <div className="rf-head">
        <h2>Products and units</h2>
        {missing ? <span className="text-sm font-semibold text-[var(--fd-warning)]">{missing} without a unit</span> : null}
      </div>
      <ul className="rf-list">
        {products.map((p) => {
          const body = (
            <>
              <span className="rf-dot" style={{ ["--rf-colour" as string]: productColour(p.code) }} aria-hidden />
              <span className="flex-1 min-w-0">
                {p.label} · <span className={p.unit ? "" : "text-[var(--fd-warning)]"}>{formatUnit(p.unit)}</span>
              </span>
            </>
          );
          return (
            <li key={p.code}>
              {canWrite ? (
                <button type="button" className="rf-row-btn" aria-label={`Edit ${p.label}`} onClick={() => setEditing(p)}>
                  {body}
                  <Pencil size={18} className="fd-muted max-md:hidden" aria-hidden />
                  <ChevronRight size={18} className="fd-muted md:hidden" aria-hidden />
                </button>
              ) : (
                <span className="flex flex-1 items-center gap-3 px-1.5">{body}</span>
              )}
            </li>
          );
        })}
      </ul>
      {editing ? (
        <ProductSheet
          product={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onSaved("Product saved.");
          }}
        />
      ) : null}
    </section>
  );
}
