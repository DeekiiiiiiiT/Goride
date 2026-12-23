/**
 * "Update licence" pop-up (Stitch: update_licence_pop_up web + phone).
 * Saves the licence number, expiry and (optionally) a new front photo through the normal
 * driver save (api.saveDriver — the same path Profile uses for the home address).
 * The Drivers list works out "Can't take trips" from the expiry, so a future date clears it.
 * Desktop: centred dialog. Phone: bottom sheet (ResponsiveDialog).
 */
import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as Lucide from 'lucide-react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { api } from '../../services/api';
import { driverComplianceQueryKey } from '../../hooks/useDriverProfileQueries';
import './look/driversLook.css';

const { Calendar: CalendarIcon, AlertTriangle, IdCard, Loader2 } = Lucide;

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

function todayYmd(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type UpdateLicenceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverId: string;
  /** The driver record as loaded for this page (saved back with the new licence fields). */
  driver: any;
};

export function UpdateLicenceDialog({ open, onOpenChange, driverId, driver }: UpdateLicenceDialogProps) {
  const queryClient = useQueryClient();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [number, setNumber] = React.useState('');
  const [expiry, setExpiry] = React.useState('');
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  /** A stored photo link that no longer opens shows the placeholder, not a broken image. */
  const [failedPhoto, setFailedPhoto] = React.useState<string | null>(null);

  const currentPhoto = String(driver?.licenseFrontUrl || driver?.licenseUrl || '').trim() || null;

  React.useEffect(() => {
    if (!open) return;
    setNumber(String(driver?.licenseNumber || ''));
    setExpiry(driver?.licenseExpiry ? String(driver.licenseExpiry).slice(0, 10) : '');
    setPhoto(null);
    setPhotoPreview(null);
  }, [open, driver?.licenseNumber, driver?.licenseExpiry]);

  React.useEffect(() => {
    if (!photoPreview) return;
    return () => URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);

  const expiryPast = Boolean(expiry) && expiry < todayYmd();
  const changed =
    number.trim() !== String(driver?.licenseNumber || '').trim() ||
    expiry !== (driver?.licenseExpiry ? String(driver.licenseExpiry).slice(0, 10) : '') ||
    Boolean(photo);

  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png)$/.test(file.type)) {
      toast.error('Pick a JPG or PNG picture.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      toast.error('That picture is bigger than 5 MB.');
      return;
    }
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const save = async () => {
    if (saving || !changed || !number.trim() || !expiry) return;
    setSaving(true);
    try {
      let photoUrl: string | undefined;
      if (photo) {
        const res = await api.uploadFile(photo);
        photoUrl = res?.url;
        if (!photoUrl) throw new Error("Couldn't upload the picture. Try again.");
      }
      // Start from the stored driver record, never the Drivers-list row: that row carries values the
      // page works out (status from acceptance, tier, monthly earnings, car label) that must not be saved.
      const profiles = await queryClient.fetchQuery({
        queryKey: ['drivers'],
        queryFn: () => api.getDrivers(),
        staleTime: 60 * 1000,
      });
      const stored = (Array.isArray(profiles) ? profiles : []).find((p: any) => p?.id === driverId);
      if (!stored) throw new Error("Couldn't load this driver's record. Try again.");
      await api.saveDriver({
        ...stored,
        id: driverId,
        licenseNumber: number.trim(),
        licenseExpiry: expiry,
        ...(photoUrl ? { licenseFrontUrl: photoUrl, licenseUrl: photoUrl } : {}),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['drivers'] }),
        queryClient.invalidateQueries({ queryKey: ['driversRoster'] }),
        queryClient.invalidateQueries({ queryKey: driverComplianceQueryKey(driverId) }),
      ]);
      toast.success('Licence saved');
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || "Couldn't save the licence. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const shownPhoto = photoPreview || currentPhoto;

  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <ResponsiveDialogContent className="rfd rfd-dialog sm:max-w-[600px]" data-testid="update-licence-dialog">
        <ResponsiveDialogHeader className="px-4 md:px-0">
          <ResponsiveDialogTitle className="rfd-h2 !text-[22px] md:!text-[24px]">Update licence</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="!text-[15px] leading-6 text-[var(--rfd-body)]">
            Change the number, expiry or photo. The driver can take trips again as soon as a future expiry is saved.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <form
          className="space-y-5 px-4 pt-2 md:px-0"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="licence-number" className="block text-[14px] font-semibold text-[var(--rfd-ink)]">
              Licence number
            </label>
            <input
              id="licence-number"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              autoComplete="off"
              className="rfd-input h-12 px-4 tracking-wide"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="licence-expiry" className="block text-[14px] font-semibold text-[var(--rfd-ink)]">
              Expiry date
            </label>
            <div className="relative">
              <input
                id="licence-expiry"
                type="date"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                className="rfd-input rfd-date-own-icon h-12 pl-4 pr-12"
                aria-describedby={expiryPast ? 'licence-expiry-warning' : undefined}
                required
              />
              <CalendarIcon
                className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--rfd-muted)]"
                aria-hidden="true"
              />
            </div>
            {expiryPast ? (
              <p
                id="licence-expiry-warning"
                role="status"
                className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-[14px] font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
              >
                <AlertTriangle className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                This date is already past — the driver still can't take trips
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <span className="block text-[14px] font-semibold text-[var(--rfd-ink)]">Photo</span>
            <div className="flex items-center gap-4">
              <div className="flex h-[100px] w-[150px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--rfd-line)] bg-[var(--rfd-panel)]">
                {shownPhoto && failedPhoto !== shownPhoto ? (
                  <img
                    src={shownPhoto}
                    alt="Licence photo"
                    className="h-full w-full object-cover"
                    onError={() => setFailedPhoto(shownPhoto)}
                  />
                ) : (
                  <IdCard className="h-8 w-8 text-[var(--rfd-muted)]" aria-label="No licence photo yet" />
                )}
              </div>
              <div className="min-w-0 space-y-2">
                <button
                  type="button"
                  className="rfd-btn rfd-btn-secondary rfd-btn-sm"
                  onClick={() => fileRef.current?.click()}
                  disabled={saving}
                >
                  {shownPhoto ? 'Change photo' : 'Add photo'}
                </button>
                <p className="text-[13px] text-[var(--rfd-body)]">JPG or PNG, up to 5 MB.</p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    pickPhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
          </div>

          <div data-slot="responsive-dialog-footer" className="max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-white max-md:pt-3 max-md:mt-3 flex flex-col-reverse gap-3 border-t border-[var(--rfd-line)] pb-2 pt-5 md:flex-row md:items-center md:justify-between">
            <button
              type="button"
              className="rfd-btn rfd-btn-secondary w-full md:w-auto"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rfd-btn rfd-btn-primary w-full md:w-auto"
              disabled={saving || !changed || !number.trim() || !expiry}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {saving ? 'Saving…' : 'Save licence'}
            </button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
