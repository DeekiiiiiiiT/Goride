import React, { useEffect, useMemo, useRef, useState } from "react";
import { FIELD, PIcon, SearchBox } from "../parts-database/kit/pdbKit";

interface VehicleModelComboboxProps {
  /** Models for the selected make (from reference data). */
  models: readonly string[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  id?: string;
}

/**
 * Searchable model picker for a chosen maker (kit look, no radix). If `value` is not in the list
 * (an older or imported row), it is still shown and selectable.
 * Escape closes only this list (the dialog skips Escape while focus is inside `data-esc-local`).
 */
export function VehicleModelCombobox({ models, value, onChange, disabled, id }: VehicleModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const modelSet = useMemo(() => new Set(models), [models]);

  const options = useMemo(() => {
    const v = value.trim();
    if (v && !modelSet.has(v)) {
      return [v, ...models];
    }
    return [...models];
  }, [value, modelSet, models]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((m) => m.toLowerCase().includes(q)) : options;
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const pick = (m: string) => {
    onChange(m);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={wrapRef}
      className="relative"
      data-esc-local={open ? "" : undefined}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        data-testid="edit-model-picker"
        onClick={() => setOpen((v) => !v)}
        className={`${FIELD} flex items-center justify-between gap-2 text-left`}
      >
        <span className={`truncate ${value ? "" : "text-[var(--pdb-faint)]"}`}>{value || "Pick a model"}</span>
        <PIcon name="expand_more" className="shrink-0 text-[20px] text-[var(--pdb-muted)]" />
      </button>
      {open ? (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-40 flex flex-col gap-2 rounded-[16px] border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-2 shadow-[var(--pdb-shadow)]">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search model…"
            label="Search model"
            autoFocus
            testId="edit-model-search"
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown.length > 0) {
                e.preventDefault();
                pick(shown[0]);
              }
            }}
          />
          <ul role="listbox" aria-label="Models" className="max-h-[min(50vh,280px)] overflow-y-auto overscroll-contain">
            {shown.length === 0 ? (
              <li className="px-3 py-3 text-[14px] text-[var(--pdb-muted)]">No matching model.</li>
            ) : (
              shown.map((m) => {
                const on = value === m;
                return (
                  <li key={m} role="option" aria-selected={on}>
                    <button
                      type="button"
                      onClick={() => pick(m)}
                      className={`flex min-h-[44px] w-full items-center gap-2 rounded-[12px] px-3 text-left text-[15px] transition ${
                        on ? "bg-[var(--pdb-tint)] font-semibold text-[var(--pdb-accent)]" : "text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
                      }`}
                    >
                      <PIcon name="check" className={`text-[18px] ${on ? "" : "opacity-0"}`} />
                      {m}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
