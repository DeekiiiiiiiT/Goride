import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { PlaceIcon } from "./PlaceIcon";
import { KIND_ICON } from "./placeIcons";
import type { TaxonomyTable } from "../categories/categoriesFormat";

/** The section's one pop-up: a centred card (or a side panel for forms) on a wide screen, a bottom sheet on a phone. */
export function Popup({ title, band, kind, icon, picture: own, colour, side, full, width, busy = false, footer, onClose, children }: {
  title: string; /** Own header instead of picture + title (the place sheet). The close button stays. */ band?: ReactNode; kind?: TaxonomyTable; icon?: string; /** A ready picture, for sections with their own set. */ picture?: ReactNode; colour?: string; side?: boolean;
  /** Fills the whole screen on a phone (forms and steps), instead of a sheet. */
  full?: boolean; width?: number; busy?: boolean; footer?: ReactNode; onClose: () => void; children: ReactNode;
}) {
  const picture = icon || (kind ? KIND_ICON[kind] : null);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = busy ? () => {} : onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      const open = document.querySelectorAll(".pm-pop");
      if (open[open.length - 1] !== box.current) return;
      if (event.key === "Escape") close.current();
      if (event.key !== "Tab" || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select, textarea")];
      const first = all[0], last = all[all.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); back?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div className={`pm-popwrap${side ? " pm-popside" : ""}${full ? " pm-popfull" : ""}`}>
      <div className="pm-scrim pm-scrim-on" onClick={() => close.current()} />
      <div className="pm-pop" ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={width ? { maxWidth: width } : undefined}>
        {band ? <><button type="button" className="pm-iconbtn pm-sheetclose" aria-label="Close" disabled={busy} onClick={onClose}><X size={22} /></button>{band}</> : <header className="pm-pophead">
          {own ?? (picture ? <PlaceIcon name={picture} colour={colour} /> : null)}
          <h2>{title}</h2>
          <button type="button" className="pm-iconbtn" aria-label="Close" disabled={busy} onClick={onClose}><X size={22} /></button>
        </header>}
        <div className="pm-popbody">{children}</div>
        {footer ? <footer className="pm-actions">{footer}</footer> : null}
      </div>
    </div>
  );
}

export function ReasonField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const left = 10 - value.trim().length;
  return (
    <label className="pm-field">
      <span>Reason for this change *</span>
      <textarea rows={3} value={value} onChange={(event) => onChange(event.target.value)} />
      <small>{left > 0 ? `${left} more ${left === 1 ? "letter" : "letters"} needed. Kept in History.` : "Kept in History."}</small>
    </label>
  );
}
