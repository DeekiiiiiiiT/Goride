import React, { useId, useMemo } from "react";
import { FIELD, InfoTip, PIcon } from "../parts-database/kit/pdbKit";
import { BookMark, type BookFieldMark } from "./BookFieldMark";

/** Sentinel for empty selection (must not appear in real catalog strings). */
export const ENGINE_FIELD_UNSET = "__roam_engine_unset__";

export function mergeEngineOptionList(current: string, standard: readonly string[]): string[] {
  const t = current.trim();
  if (!t) return [...standard];
  if (standard.includes(t)) return [...standard];
  return [t, ...standard];
}

/** Kit-styled choice (native select) for the catalogue's fixed lists: body, doors, gearbox, drive, fuel. */
export function EngineCatalogSelect({
  label,
  hint,
  value,
  onChange,
  options,
  placeholder,
  bookMark,
  testId,
}: {
  label: string;
  /** Optional help text, shown behind an (i) next to the label. */
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  placeholder: string;
  /** Set when the value came from a book's page (BU-ENG-20). */
  bookMark?: BookFieldMark | null;
  testId?: string;
}) {
  const id = useId();
  const items = useMemo(() => mergeEngineOptionList(value, options), [value, options]);
  const selectValue = value.trim() ? value.trim() : ENGINE_FIELD_UNSET;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-[44px] flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-[var(--pdb-text)]">
          {label}
        </label>
        {hint ? <InfoTip text={hint} label={`About ${label}`} /> : null}
        <BookMark mark={bookMark} />
      </div>
      <span className="relative block">
        <select
          id={id}
          data-testid={testId}
          value={selectValue}
          onChange={(e) => onChange(e.target.value === ENGINE_FIELD_UNSET ? "" : e.target.value)}
          className={`${FIELD} cursor-pointer appearance-none pr-12`}
        >
          <option value={ENGINE_FIELD_UNSET}>{placeholder}</option>
          {items.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        <PIcon name="expand_more" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-muted)]" />
      </span>
    </div>
  );
}
