import { PlaceIcon } from "../look/PlaceIcon";
import { KIND_ICON } from "../look/placeIcons";
import { changeBy, changeWhen, type ChangeRow } from "./categoriesFormat";

export function TaxonomyHistory({ rows }: { rows: ChangeRow[] }) {
  if (!rows.length) {
    return (
      <div className="pm-panel pm-empty">
        <PlaceIcon name={KIND_ICON.category} size="hero" />
        <h3>No changes yet</h3>
        <p>Every add, edit and retire shows here.</p>
      </div>
    );
  }
  return (
    <section className="pm-panel" aria-label="History">
      <ul className="pm-list">
        {rows.map((row) => (
          <li key={row.id} className="pm-item">
            <PlaceIcon name={KIND_ICON[row.table_name] ?? null} size="small" />
            <div className="pm-itemtext"><strong>{row.item_label}</strong>{row.reason && <small>{row.reason}</small>}</div>
            <div className="pm-itemside"><span className="pm-chip pm-cap">{row.action}</span><small>{changeWhen(row.at)} · {changeBy(row.actor_id)}</small></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
