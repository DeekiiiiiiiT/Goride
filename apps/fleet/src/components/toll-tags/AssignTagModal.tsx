import React, { useState, useEffect } from 'react';
import { AlertTriangle, Check, ChevronDown, Link as LinkIcon, Loader2 } from "lucide-react";
import { Vehicle, TollTag } from "../../types/vehicle";
import { api } from "../../services/api";
import { toast } from "sonner";
import { useIsMobile } from "../ui/use-mobile";
import { cn } from "../ui/utils";
import { btn, IconCircle, inputCls, labelCls, PlateBox, tagLast4, TollPopup } from "./tollLook";

interface AssignTagModalProps {
  isOpen: boolean;
  onClose: () => void;
  tag: TollTag;
  onAssign: () => void;
}

const carName = (v: Vehicle) => [v.make, v.model, v.year].filter(Boolean).join(' ');

export function AssignTagModal({ isOpen, onClose, tag, onAssign }: AssignTagModalProps) {
  const phone = useIsMobile();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedVehicleId('');
      setPickerOpen(false);
      loadVehicles();
    }
  }, [isOpen]);

  const loadVehicles = async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const allVehicles = await api.getVehicles();
      const activeVehicles = allVehicles.filter((v: Vehicle) => v.status === 'Active');
      setVehicles(activeVehicles);
    } catch (error) {
      console.error("Failed to load vehicles", error);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAssign = async () => {
    if (!selectedVehicleId) return;

    setIsSaving(true);
    try {
      await api.assignTollTag(tag.id, selectedVehicleId);
      onAssign();
      onClose();
    } catch (error) {
      console.error("Failed to assign tag", error);
      toast.error(error instanceof Error ? error.message : "Failed to assign tag");
    } finally {
      setIsSaving(false);
    }
  };

  const chosen = vehicles.find((v) => v.id === selectedVehicleId);

  const carList = isLoading ? (
    <p className="flex items-center gap-2 px-1 py-4 text-[15px] text-[#475569]" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      Loading cars…
    </p>
  ) : loadFailed ? (
    <div className="space-y-3 py-2">
      <p className="text-[15px] text-[#be123c]">Couldn&apos;t load your cars.</p>
      <button type="button" className={btn.secondary} onClick={() => void loadVehicles()}>Try again</button>
    </div>
  ) : vehicles.length === 0 ? (
    <p className="px-1 py-4 text-[15px] text-[#475569]">No active cars yet. Add a car in Vehicles first.</p>
  ) : (
    <ul role="listbox" aria-label="Cars" className="divide-y divide-[#e9ecf5] dark:divide-slate-800">
      {vehicles.map((v) => {
        const selected = v.id === selectedVehicleId;
        return (
          <li key={v.id}>
            <button
              type="button"
              role="option"
              aria-selected={selected}
              className={cn(
                'flex min-h-[60px] w-full items-center gap-3 rounded-xl px-1 text-left hover:bg-[#f5f6fe] dark:hover:bg-slate-800',
                selected && 'bg-[#eef2ff] dark:bg-indigo-950/40',
              )}
              onClick={() => { setSelectedVehicleId(v.id); setPickerOpen(false); }}
            >
              <PlateBox plate={v.licensePlate} />
              <span className="min-w-0 flex-1 truncate text-[15px] text-[#0b1026] dark:text-slate-100">{carName(v)}</span>
              {v.tollTagId ? (
                <span className="shrink-0 rounded-full bg-[#f5f6fe] px-2.5 py-0.5 text-[13px] font-medium text-[#475569] dark:bg-slate-800 dark:text-slate-300">Has a tag</span>
              ) : null}
              {selected ? <Check className="h-4 w-4 shrink-0 text-[#4f46e5]" aria-hidden /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <TollPopup
        open={isOpen}
        onOpenChange={(open) => { if (!open && !isSaving) onClose(); }}
        title="Assign toll tag"
        description={`Assign tag ending ${tagLast4(tag.tagNumber)} (${tag.provider}) to a car.`}
        icon={<IconCircle tone="sky"><LinkIcon className="h-5 w-5" /></IconCircle>}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={onClose} disabled={isSaving}>Cancel</button>
            <button type="button" className={btn.primary} onClick={() => void handleAssign()} disabled={!selectedVehicleId || isSaving}>
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {isSaving ? 'Assigning…' : 'Assign tag'}
            </button>
          </>
        }
      >
        <p className={labelCls} id="assign-car-label">Car</p>
        <button
          type="button"
          aria-labelledby="assign-car-label"
          aria-expanded={pickerOpen}
          className={cn(inputCls, 'flex items-center gap-3 text-left')}
          onClick={() => setPickerOpen((o) => !o)}
        >
          {chosen ? (
            <>
              <PlateBox plate={chosen.licensePlate} />
              <span className="min-w-0 flex-1 truncate">
                {carName(chosen)}
                {chosen.tollTagId ? ' · Has a tag' : ''}
              </span>
            </>
          ) : (
            <span className="flex-1 text-[#64748b]">Choose a car</span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden />
        </button>

        {!phone && pickerOpen ? (
          <div className="mt-2 max-h-[300px] overflow-y-auto rounded-2xl border border-[#eef0f6] bg-white p-2 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.35)] dark:border-slate-700 dark:bg-slate-900">
            {carList}
          </div>
        ) : null}

        {chosen?.tollTagId ? (
          <div role="status" className="mt-4 flex gap-3 rounded-2xl bg-[#fef3c7] px-4 py-3 dark:bg-amber-950/40">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#d97706]" aria-hidden />
            <div>
              <p className="text-[14px] text-[#0b1026] dark:text-slate-100">
                This car already has a tag ending {tagLast4(chosen.tollTagId)}. Assigning this tag replaces it.
              </p>
              <p className="mt-1 text-[13px] text-[#475569] dark:text-slate-300">You can still assign this tag; the old tag comes off this car.</p>
            </div>
          </div>
        ) : null}
      </TollPopup>

      {phone ? (
        <TollPopup open={pickerOpen} onOpenChange={setPickerOpen} title="Choose a car">
          {carList}
        </TollPopup>
      ) : null}
    </>
  );
}
