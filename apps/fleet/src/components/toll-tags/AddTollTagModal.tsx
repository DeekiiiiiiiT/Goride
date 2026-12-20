import React, { useState, useEffect } from 'react';
import { Calendar } from "../ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { useIsMobile } from "../ui/use-mobile";
import { cn } from "../ui/utils";
import { TollProvider, TollTagStatus, TollTag } from "../../types/vehicle";
import { Loader2, Calendar as CalendarIcon, ChevronDown, Pencil, Tag } from "lucide-react";
import { btn, helpCls, IconCircle, inputCls, labelCls, TollPopup } from "./tollLook";

interface AddTollTagModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: { provider: TollProvider; tagNumber: string; status: TollTagStatus; dateAdded?: string }) => Promise<void>;
  initialData?: TollTag;
  /** New tag, filled in (e.g. a T-Tag tag a pull found on the account). */
  prefill?: { provider: TollProvider; tagNumber: string };
}

/** Big, finger-sized calendar (Stitch "Choose date"). */
const bigCalendar = {
  months: 'w-full',
  month: 'w-full space-y-4',
  caption: 'relative flex h-11 items-center justify-center',
  caption_label: 'text-[17px] font-bold text-[#0b1026] dark:text-slate-50',
  nav: 'absolute inset-x-0 top-0 flex h-11 items-center justify-between',
  nav_button_previous: 'static',
  nav_button_next: 'static',
  nav_button: 'inline-flex h-11 w-11 items-center justify-center rounded-full text-[#0b1026] hover:bg-[#f5f6fe] dark:text-slate-100',
  table: 'w-full border-collapse',
  head_row: 'flex w-full justify-between',
  head_cell: 'w-11 text-center text-[13px] font-semibold text-[#475569]',
  row: 'mt-1 flex w-full justify-between',
  cell: 'h-11 w-11 p-0 text-center',
  day: 'h-11 w-11 rounded-full p-0 text-[15px] font-normal text-[#0b1026] hover:bg-[#f5f6fe] dark:text-slate-100',
  day_selected: '!bg-gradient-to-r !from-[#4f46e5] !to-[#0ea5e9] !text-white',
  day_today: 'ring-2 ring-inset ring-[#4f46e5] text-[#4f46e5] font-semibold',
};

const fmtDate = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);

function SelectBox({ id, value, onChange, children }: { id: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <div className="relative">
      <select id={id} className={cn(inputCls, 'appearance-none pr-11')} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]" />
    </div>
  );
}

export function AddTollTagModal({ isOpen, onClose, onSave, initialData, prefill }: AddTollTagModalProps) {
  const phone = useIsMobile();
  const [provider, setProvider] = useState<TollProvider>('JRC');
  const [tagNumber, setTagNumber] = useState('');
  const [status, setStatus] = useState<TollTagStatus>('Active');
  const [dateAdded, setDateAdded] = useState<Date | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dateOpen, setDateOpen] = useState(false);
  const [draftDate, setDraftDate] = useState<Date | undefined>(undefined);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      if (initialData) {
        setProvider(initialData.provider);
        setTagNumber(initialData.tagNumber);
        setStatus(initialData.status);
        setDateAdded(initialData.dateAdded ? new Date(initialData.dateAdded) : undefined);
      } else {
        setProvider(prefill?.provider ?? 'JRC');
        setTagNumber(prefill?.tagNumber ?? '');
        setStatus('Active');
        setDateAdded(undefined);
      }
    }
  }, [isOpen, initialData, prefill]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!tagNumber.trim()) {
      setError("Enter the tag number");
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await onSave({
        provider,
        tagNumber,
        status,
        dateAdded: dateAdded ? dateAdded.toISOString() : undefined
      });
      // Form reset is handled by useEffect when reopened
      onClose();
    } catch (err) {
      console.error(err);
      setError("Couldn't save the tag. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const editing = Boolean(initialData);
  const dateButton = (
    <button
      type="button"
      className={cn(inputCls, 'flex items-center gap-3 text-left', !dateAdded && 'text-[#64748b]')}
      onClick={phone ? () => { setDraftDate(dateAdded); setDateOpen(true); } : undefined}
    >
      <CalendarIcon className="h-4 w-4 shrink-0 text-[#475569]" aria-hidden />
      {dateAdded ? fmtDate(dateAdded) : 'Choose a date'}
    </button>
  );

  return (
    <>
      <TollPopup
        open={isOpen}
        onOpenChange={(open) => { if (!open && !isSubmitting) onClose(); }}
        title={editing ? 'Edit toll tag' : 'Add toll tag'}
        description={editing ? 'Change this tag’s details.' : 'Add a tag to your inventory.'}
        icon={<IconCircle tone="indigo">{editing ? <Pencil className="h-5 w-5" /> : <Tag className="h-5 w-5" />}</IconCircle>}
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={onClose} disabled={isSubmitting}>Cancel</button>
            <button type="submit" form="toll-tag-form" className={btn.primary} disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {isSubmitting ? 'Saving…' : editing ? 'Save changes' : 'Add tag'}
            </button>
          </>
        }
      >
        <form id="toll-tag-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <p role="alert" className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[15px] text-[#be123c]">{error}</p>
          ) : null}

          <div>
            <label className={labelCls} htmlFor="toll-provider">Provider</label>
            <SelectBox id="toll-provider" value={provider} onChange={(v) => setProvider(v as TollProvider)}>
              <option value="JRC">JRC (Jamaica Infrastructure)</option>
              <option value="T-Tag">T-Tag (TransJam Highways)</option>
              <option value="Other">Other</option>
            </SelectBox>
          </div>

          <div>
            <label className={labelCls} htmlFor="tagNumber">Tag number</label>
            <input
              id="tagNumber"
              className={cn(inputCls, error && !tagNumber.trim() && 'border-[#e11d48]')}
              value={tagNumber}
              onChange={(e) => setTagNumber(e.target.value)}
              placeholder="Enter the tag number"
              autoComplete="off"
              aria-invalid={Boolean(error && !tagNumber.trim())}
            />
            <p className={helpCls}>Only the last 4 digits are shown after saving.</p>
          </div>

          <div>
            <p className={labelCls}>Date added (optional)</p>
            {phone ? (
              dateButton
            ) : (
              <Popover>
                <PopoverTrigger asChild>{dateButton}</PopoverTrigger>
                <PopoverContent className="w-[340px] rounded-[20px] p-4" align="start">
                  <Calendar mode="single" selected={dateAdded} onSelect={setDateAdded} initialFocus classNames={bigCalendar} />
                </PopoverContent>
              </Popover>
            )}
          </div>

          <div>
            <label className={labelCls} htmlFor="toll-status">Status</label>
            <SelectBox id="toll-status" value={status} onChange={(v) => setStatus(v as TollTagStatus)}>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
              <option value="Lost">Lost</option>
              <option value="Damaged">Damaged</option>
            </SelectBox>
          </div>
        </form>
      </TollPopup>

      {phone ? (
        <TollPopup
          open={dateOpen}
          onOpenChange={setDateOpen}
          title="Choose date"
          footer={
            <>
              <button type="button" className={btn.secondary} onClick={() => setDateOpen(false)}>Cancel</button>
              <button
                type="button"
                className={btn.primary}
                disabled={!draftDate}
                onClick={() => { setDateAdded(draftDate); setDateOpen(false); }}
              >
                Choose date
              </button>
            </>
          }
        >
          <Calendar mode="single" selected={draftDate} onSelect={setDraftDate} initialFocus classNames={bigCalendar} className="p-0" />
          {!draftDate ? <p className="mt-3 text-center text-[13px] text-[#64748b]">Pick a date first.</p> : null}
        </TollPopup>
      ) : null}
    </>
  );
}
