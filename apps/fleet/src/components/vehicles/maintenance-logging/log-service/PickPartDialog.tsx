/**
 * "Pick a part" — Stitch service-items-fleet screen 2. Parts that fit this car come from the car's
 * catalogue (the server re-checks the pick); "fits by size" parts and "Type it in instead" only fill
 * brand and part number. No part numbers are shown (plan 6a).
 */
import React, { useEffect, useState } from "react";

import { api } from "../../../../services/api";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "../../../ui/responsive-dialog";
import type { CompatiblePartsResponse } from "../../../../types/partSourcing";
import type { LineItemDraft } from "../../../../types/maintenance";
import { ListSkeleton } from "../../../ui/LoadingSkeletons";
import { RoamLooksItUpLine } from "./unknownParts";

export type PickedPart = Pick<LineItemDraft, "partId" | "brand" | "partNumber" | "partLabel" | "partFit">;

type Choice = {
  key: string;
  title: string;
  verified: boolean;
  picked: PickedPart;
};

const COPY = {
  title: "Pick a part",
  subtitle: (part: string, car: string) => `${part} for your ${car}`,
  fitsYourCar: "Fits your car",
  fitsBySize: "Fits by size",
  verified: "Verified",
  checkBeforeBuying: "Check before buying",
  typeItIn: "Type it in instead",
  brand: "Brand",
  partNumber: "Part number (optional)",
  cancel: "Cancel",
  use: "Use this part",
  loadFail: "Couldn't load parts for this car.",
  tryAgain: "Try again",
  none: "No parts are listed for this car yet. Type it in instead.",
} as const;

function titleOf(brand: string | null | undefined, name: string | null | undefined): string {
  return [brand?.trim(), name?.trim()].filter(Boolean).join(" · ") || "Part";
}

export function choicesFromResponse(res: CompatiblePartsResponse | null): { car: Choice[]; size: Choice[] } {
  if (!res) return { car: [], size: [] };
  const car: Choice[] = (res.items ?? []).map((it) => {
    const brand = it.part.manufacturer ?? null;
    const title = titleOf(brand, it.part.name);
    return {
      key: `car:${it.part.id}`,
      title,
      verified: it.confirmedFit === true,
      picked: {
        partId: it.part.id,
        brand,
        partNumber: it.part.oem_part_number ?? null,
        partLabel: title,
        partFit: "car",
      },
    };
  });
  const size: Choice[] = (res.universal ?? []).flatMap((sec) =>
    sec.items.map((u) => {
      const title = titleOf(u.manufacturer, u.name);
      return {
        key: `size:${u.id}`,
        title,
        verified: false,
        picked: {
          partId: null,
          brand: u.manufacturer ?? null,
          partNumber: u.partNumber ?? null,
          partLabel: title,
          partFit: "size" as const,
        },
      };
    }),
  );
  return { car, size };
}

export function PickPartDialog({
  open,
  onClose,
  vehicleId,
  vehicleLabel,
  partTypeId,
  partTypeName,
  current,
  onUse,
  gapsEnabled,
}: {
  /** LS-18: "Roam will look this part up…" under the typed-in form (Stitch F3). */
  gapsEnabled?: boolean;
  open: boolean;
  onClose: () => void;
  vehicleId: string;
  vehicleLabel: string;
  partTypeId: string | null;
  partTypeName: string;
  current: PickedPart | null;
  onUse: (picked: PickedPart) => void;
}) {
  const [res, setRes] = useState<CompatiblePartsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [brand, setBrand] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    setSelected(current?.partId ? `car:${current.partId}` : null);
    // Reopen on the typed-in form only when a part was typed in before.
    setTyping(Boolean(current?.partLabel && !current.partId && !current.partFit));
    setBrand(current?.brand ?? "");
    setPartNumber(current?.partNumber ?? "");
  }, [open, current]);

  useEffect(() => {
    if (!open || !partTypeId) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    api
      .getCompatibleParts(vehicleId, partTypeId)
      .then((r) => !cancelled && setRes(r))
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, vehicleId, partTypeId, attempt]);

  const { car, size } = choicesFromResponse(res);
  const all = [...car, ...size];
  const chosen = all.find((c) => c.key === selected) ?? null;
  const canUse = typing ? brand.trim().length > 0 : Boolean(chosen);

  const row = (c: Choice) => {
    const on = !typing && selected === c.key;
    return (
      <button
        key={c.key}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => {
          setTyping(false);
          setSelected(c.key);
        }}
        className={`w-full min-h-[56px] text-left rounded-[16px] p-4 flex items-center justify-between gap-3 transition-colors ${
          on ? "border-2 border-[#4f46e5] bg-[#f5f6fe] dark:bg-indigo-950/30" : "border-[1.5px] border-[#e2e8f0] bg-white hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900"
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <span
            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
              on ? "border-[#4f46e5]" : "border-[#cbd5e1]"
            }`}
          >
            {on ? <span className="w-2.5 h-2.5 rounded-full bg-[#4f46e5]" /> : null}
          </span>
          <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{c.title}</span>
        </span>
        <span
          className={`text-[13px] font-semibold px-2.5 py-0.5 rounded-full flex items-center gap-1.5 shrink-0 ${
            c.verified ? "bg-[#d1fae5] text-[#047857]" : "bg-[#fef3c7] text-[#b45309]"
          }`}
        >
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
          {c.verified ? COPY.verified : COPY.checkBeforeBuying}
        </span>
      </button>
    );
  };

  const heading = (t: string) => (
    <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100 mt-2">{t}</p>
  );

  return (
    <ResponsiveDialog open={open} onOpenChange={(o) => !o && onClose()}>
      <ResponsiveDialogContent className="sm:max-w-[560px] p-7 max-md:p-5 gap-4 rmt rounded-[28px] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,env(safe-area-inset-bottom,0px))]" data-testid="pick-part-dialog">
        <ResponsiveDialogHeader>
          <span aria-hidden className="mb-1 inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
            <span className="material-symbols-outlined text-[24px]">build</span>
          </span>
          <ResponsiveDialogTitle className="!text-[22px] !font-bold">{COPY.title}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{COPY.subtitle(partTypeName, vehicleLabel)}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex flex-col gap-2 max-h-[55vh] overflow-y-auto" role="radiogroup">
          {loading ? (
            <ListSkeleton rows={3} itemClassName="h-16 rounded-xl" />
          ) : failed ? (
            <div className="rounded-[16px] bg-[#fff1f2] p-3 flex items-center justify-between gap-2">
              <span className="text-sm text-on-surface">{COPY.loadFail}</span>
              <button
                type="button"
                onClick={() => setAttempt((a) => a + 1)}
                className="min-h-[44px] rounded-[12px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-sm font-semibold"
              >
                {COPY.tryAgain}
              </button>
            </div>
          ) : (
            <>
              {car.length ? (
                <>
                  {heading(COPY.fitsYourCar)}
                  {car.map(row)}
                </>
              ) : null}
              {size.length ? (
                <>
                  {heading(COPY.fitsBySize)}
                  {size.map(row)}
                </>
              ) : null}
              {!all.length ? <p className="text-sm text-on-surface-variant py-2">{COPY.none}</p> : null}
            </>
          )}

          <button
            type="button"
            aria-pressed={typing}
            onClick={() => {
              setTyping((t) => !t);
              setSelected(null);
            }}
            className={`mt-1 w-full min-h-[48px] rounded-[14px] text-[15px] font-semibold flex items-center justify-center gap-2 transition-colors max-md:min-h-[52px] ${
              typing ? "border-2 border-[#4f46e5] bg-[#f5f6fe] text-[#0b1026]" : "border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">edit_note</span>
            {COPY.typeItIn}
          </button>
          {typing ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid="pick-part-type-in">
              <label className="flex flex-col gap-1">
                <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{COPY.brand}</span>
                <input
                  autoFocus
                  className="h-12 px-3 rounded-[14px] bg-white text-[15px] text-[#0b1026] dark:bg-slate-900 dark:text-slate-100"
                  value={brand}
                  maxLength={80}
                  onChange={(e) => setBrand(e.target.value)}
                />
              </label>
              {/* Slice C (LC-04): with the parts gaps switch on, no part number is asked; an old saved one is kept. */}
              {!gapsEnabled ? (
                <label className="flex flex-col gap-1">
                  <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{COPY.partNumber}</span>
                  <input
                    className="h-12 px-3 rounded-[14px] bg-white text-[15px] text-[#0b1026] dark:bg-slate-900 dark:text-slate-100"
                    value={partNumber}
                    maxLength={60}
                    onChange={(e) => setPartNumber(e.target.value)}
                  />
                </label>
              ) : null}
              {gapsEnabled ? <RoamLooksItUpLine className="sm:col-span-2" /> : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="h-12 px-5 rounded-[14px] text-[15px] font-semibold max-md:h-[52px] max-md:flex-1 border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
            {COPY.cancel}
          </button>
          <button
            type="button"
            disabled={!canUse}
            onClick={() => {
              if (typing) {
                onUse({
                  partId: null,
                  brand: brand.trim(),
                  partNumber: partNumber.trim() || null,
                  partLabel: brand.trim(),
                  partFit: null,
                });
              } else if (chosen) {
                onUse(chosen.picked);
              }
            }}
            className="h-12 px-5 rounded-[14px] text-[15px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 max-md:h-[52px] max-md:flex-1 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-12px_rgba(79,70,229,0.7)]"
          >
            {COPY.use}
            <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          </button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
