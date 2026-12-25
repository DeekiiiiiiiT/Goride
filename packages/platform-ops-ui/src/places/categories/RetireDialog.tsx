import { useState } from "react";
import { Archive, ChevronRight, FolderTree, MapPin, Radio, Search, type LucideIcon } from "lucide-react";
import { Popup, ReasonField } from "../look/Popup";
import { registerHref, retireDialogShowsButton, retireTitle, type BlockedBy, type TaxonomyTable } from "./categoriesFormat";

export function RetireDialog({
  label,
  table,
  id,
  blocked,
  busy,
  error,
  onClose,
  onRetire,
}: {
  label: string;
  table: TaxonomyTable;
  id: string;
  blocked: BlockedBy;
  busy: boolean;
  error: string;
  onClose: () => void;
  onRetire: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const allowed = retireDialogShowsButton(blocked);
  const places = Number(blocked.places || 0);
  const under = Number(blocked.children || 0) + Number(blocked.facilities || 0) + Number(blocked.default_facilities || 0);
  return (
    <Popup
      title={retireTitle(label)}
      kind={table}
      busy={busy}
      onClose={onClose}
      footer={allowed ? (
        <>
          <button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="pm-btn pm-btn-stopmain" disabled={busy || reason.trim().length < 10} onClick={() => onRetire(reason.trim())}>
            <Archive size={18} aria-hidden="true" />{busy ? "Retiring…" : "Retire"}
          </button>
        </>
      ) : <button type="button" className="pm-btn pm-btn-main" onClick={onClose}>OK</button>}
    >
      {allowed ? (
        <>
          <p>Nothing uses it. Roam Plug stops showing it right away, and you can bring it back from Retired.</p>
          <ReasonField value={reason} onChange={setReason} />
        </>
      ) : (
        <>
          <p>You can’t retire this while it’s in use by:</p>
          <ul className="pm-uses">
            {places > 0 && <Use icon={MapPin} text="Places" count={places} href={table === "place_type" ? registerHref(id) : undefined} />}
            {blocked.plug_chip && <Use icon={Radio} text="A button in Roam Plug" />}
            {Number(blocked.search_as) > 0 && <Use icon={Search} text="Types found by searching it" count={Number(blocked.search_as)} />}
            {under > 0 && <Use icon={FolderTree} text="Items linked to it" count={under} />}
          </ul>
        </>
      )}
      {error && <p className="pm-error" role="alert">{error}</p>}
    </Popup>
  );
}

function Use({ icon: Icon, text, count, href }: { icon: LucideIcon; text: string; count?: number; href?: string }) {
  return (
    <li>
      <Icon size={20} aria-hidden="true" /><span>{text}</span>{count ? <strong>{count}</strong> : null}
      {href && <a className="pm-btn" href={href}>Open<ChevronRight size={18} aria-hidden="true" /></a>}
    </li>
  );
}
