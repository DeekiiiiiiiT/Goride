import React, { useEffect, useRef, useState } from 'react';
import { useFormContext, Controller } from 'react-hook-form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { AlertTriangle, FileText, Loader2, MapPin, Sparkles } from 'lucide-react';
import { AddDriverFileUpload } from './AddDriverFileUpload';
import { COUNTRY_CODES, type AddDriverFormValues } from './addDriverForm';
import { getPlaceDetails, searchAddress, type AddressResult } from '../../utils/locationService';
import { cn } from '../ui/utils';

export const HOME_SEARCH_DEBOUNCE_MS = 300;

type FieldName = keyof AddDriverFormValues;

/** Label, 48px box and its red message (Stitch add_driver_step_2_details). */
export function AddDriverField({
  name,
  label,
  required,
  type = 'text',
  placeholder,
  hint,
  icon: Icon,
  className,
  inputClassName,
}: {
  name: FieldName;
  label: string;
  required?: boolean;
  type?: 'text' | 'email' | 'date' | 'tel';
  placeholder?: string;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  className?: string;
  inputClassName?: string;
}) {
  const { register, clearErrors, formState } = useFormContext<AddDriverFormValues>();
  const id = `add-driver-${name}`;
  const message = formState.errors[name]?.message as string | undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="rfdb-label">
        {label}
        {required ? ' (required)' : ''}
      </label>
      <div className="relative">
        {Icon ? (
          <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--rfd-muted)]" />
        ) : null}
        <input
          id={id}
          type={type}
          placeholder={placeholder}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${id}-error` : undefined}
          className={cn('rfdb-input', Icon && 'rfdb-with-icon', type === 'date' && 'tabular-nums', inputClassName)}
          {...register(name, { onChange: () => clearErrors(name) })}
        />
      </div>
      {message ? (
        <p id={`${id}-error`} className="rfdb-error">
          {message}
        </p>
      ) : hint ? (
        <p className="rfdb-hint">{hint}</p>
      ) : null}
    </div>
  );
}

/** A Radix select laid out like the other fields. */
export function AddDriverSelectField({
  name,
  label,
  required,
  placeholder,
  options,
  className,
}: {
  name: FieldName;
  label: string;
  required?: boolean;
  placeholder: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  className?: string;
}) {
  const { control, clearErrors, formState } = useFormContext<AddDriverFormValues>();
  const id = `add-driver-${name}`;
  const message = formState.errors[name]?.message as string | undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="rfdb-label">
        {label}
        {required ? ' (required)' : ''}
      </label>
      <Controller
        name={name}
        control={control}
        render={({ field }) => (
          <Select
            value={String(field.value ?? '')}
            onValueChange={(v) => {
              field.onChange(v);
              clearErrors(name);
            }}
          >
            <SelectTrigger
              id={id}
              className="rfdb-input"
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? `${id}-error` : undefined}
            >
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      {message ? (
        <p id={`${id}-error`} className="rfdb-error">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Shown when the name or licence number matches a driver already in the fleet. */
export function AddDriverMatchWarning({ name }: { name?: string }) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10"
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">This driver may already be here</p>
        <p className="mt-1 text-sm leading-relaxed text-amber-800 dark:text-amber-300">
          A driver named <span className="font-semibold">{name}</span> already exists. Saving will update that
          profile instead of making a second one.
        </p>
      </div>
    </div>
  );
}

const SEX_OPTIONS = [
  { value: 'F', label: 'Female' },
  { value: 'M', label: 'Male' },
] as const;

const PROOF_OPTIONS = [
  { value: 'electric', label: 'Light bill' },
  { value: 'water', label: 'Water bill' },
] as const;

type Props = {
  step: 2 | 3;
  proofFile: File | null;
  onProofFile: (f: File) => void;
  isScanning: boolean;
  onScanAddress: () => void;
  matchedDriver: { name?: string } | null;
};

export function AddDriverDetailsStep({
  step,
  proofFile,
  onProofFile,
  isScanning,
  onScanAddress,
  matchedDriver,
}: Props) {
  const { register, control, watch, setValue, clearErrors, formState } = useFormContext<AddDriverFormValues>();
  const address = watch('address');
  const homeAddress = watch('homeAddress');
  const [homeQuery, setHomeQuery] = useState('');
  const [homeHits, setHomeHits] = useState<AddressResult[]>([]);
  const [savingHome, setSavingHome] = useState(false);
  const prefilledHome = useRef(false);
  // B-17: debounce the home search and ignore answers that arrive out of order.
  const homeSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const homeSearchSeq = useRef(0);

  useEffect(
    () => () => {
      if (homeSearchTimer.current) clearTimeout(homeSearchTimer.current);
    },
    [],
  );

  const runHomeSearch = (query: string) => {
    if (homeSearchTimer.current) clearTimeout(homeSearchTimer.current);
    const seq = ++homeSearchSeq.current;
    if (query.trim().length < 3) {
      setHomeHits([]);
      return;
    }
    homeSearchTimer.current = setTimeout(() => {
      void searchAddress(query)
        .then((hits) => {
          if (seq === homeSearchSeq.current) setHomeHits(hits);
        })
        .catch(() => {
          if (seq === homeSearchSeq.current) setHomeHits([]);
        });
    }, HOME_SEARCH_DEBOUNCE_MS);
  };

  useEffect(() => {
    if (prefilledHome.current || homeAddress) return;
    if (address) {
      setHomeQuery(address);
      prefilledHome.current = true;
    }
  }, [address, homeAddress]);

  if (step === 3) {
    const homeError = formState.errors.homeAddress?.message as string | undefined;
    return (
      <div className="space-y-6 animate-in fade-in duration-200">
        <h3 className="rfdb-section">Proof of address</h3>

        <AddDriverSelectField
          name="proofType"
          label="Document type"
          required
          placeholder="Pick the kind of bill"
          options={PROOF_OPTIONS}
        />

        <div className="space-y-3">
          <AddDriverFileUpload
            label="Bill"
            showLabel={false}
            file={proofFile}
            onFileSelect={(f) => {
              onProofFile(f);
              clearErrors('proofType');
            }}
            icon={FileText}
            prompt="Upload the bill"
            layout="inline"
            addedText={proofFile ? `${proofFile.name} added` : undefined}
          />
          {proofFile && !address ? (
            <button
              type="button"
              onClick={onScanAddress}
              disabled={isScanning}
              className="rfd-btn rfd-btn-secondary rfd-btn-sm w-full"
            >
              {isScanning ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 text-[var(--rfd-primary)]" aria-hidden="true" />
              )}
              {isScanning ? 'Reading the bill…' : 'Fill in the address from the bill'}
            </button>
          ) : null}
        </div>

        <AddDriverField
          name="address"
          label="Address on the bill"
          required
          placeholder="Street, town, parish"
          hint="The street on the bill. This is not the driver's home until you pick one below."
        />

        <div>
          <label htmlFor="add-driver-home-search" className="rfdb-label">
            Home address (required)
          </label>
          <div className="relative">
            <MapPin
              className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--rfd-muted)]"
              aria-hidden="true"
            />
            <input
              id="add-driver-home-search"
              className="rfdb-input rfdb-with-icon"
              value={homeQuery}
              disabled={savingHome}
              placeholder="Search a home address"
              autoComplete="off"
              aria-invalid={homeError ? true : undefined}
              aria-describedby="add-driver-home-help"
              onChange={(e) => {
                const next = e.target.value;
                setHomeQuery(next);
                clearErrors('homeAddress');
                runHomeSearch(next);
              }}
            />
          </div>
          {homeHits.length > 0 && (
            <ul className="mt-2 overflow-hidden rounded-2xl border border-[var(--rfd-line)] bg-[var(--rfd-card)]">
              {homeHits.slice(0, 5).map((hit) => (
                <li key={hit.place_id || hit.display_name} className="border-b border-[var(--rfd-line-soft)] last:border-b-0">
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]"
                    onClick={() => {
                      if (!hit.place_id) return;
                      // Drop any search still in flight so it can't reopen the list.
                      if (homeSearchTimer.current) clearTimeout(homeSearchTimer.current);
                      homeSearchSeq.current += 1;
                      setSavingHome(true);
                      void getPlaceDetails(hit.place_id)
                        .then((details) => {
                          if (!details) return;
                          const picked = details.address || hit.display_name;
                          setValue('homeAddress', picked, { shouldDirty: true });
                          setValue('homeLat', details.lat, { shouldDirty: true });
                          setValue('homeLng', details.lon, { shouldDirty: true });
                          clearErrors('homeAddress');
                          setHomeQuery(picked);
                          setHomeHits([]);
                        })
                        .finally(() => setSavingHome(false));
                    }}
                  >
                    <MapPin className="h-4 w-4 shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
                    <span className="min-w-0">{hit.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {homeError ? (
            <p className="rfdb-error">{homeError}</p>
          ) : null}
          <p id="add-driver-home-help" className="rfdb-hint">
            {homeAddress
              ? `Home: ${homeAddress}`
              : 'Used for commute. Until this is set, those kilometres stay unexplained.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {matchedDriver ? <AddDriverMatchWarning name={matchedDriver.name} /> : null}

      <section className="space-y-4">
        <h3 className="rfdb-section">Personal information</h3>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <AddDriverField name="firstName" label="First name" required />
          <AddDriverField name="middleName" label="Middle name 1" required />
          <AddDriverField name="middleName2" label="Middle name 2" />
          <AddDriverField name="lastName" label="Last name" required />
          <AddDriverField name="dob" label="Date of birth" required type="date" />
          <AddDriverSelectField name="sex" label="Sex" required placeholder="Pick one" options={SEX_OPTIONS} />

          <div>
            <label htmlFor="add-driver-phoneNumber" className="rfdb-label">
              Phone
            </label>
            <div className="flex gap-3">
              <Controller
                name="countryCode"
                control={control}
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="rfdb-input !w-[112px] shrink-0" aria-label="Country code">
                      <SelectValue placeholder="Code" />
                    </SelectTrigger>
                    <SelectContent>
                      {COUNTRY_CODES.map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <input
                id="add-driver-phoneNumber"
                type="tel"
                className="rfdb-input min-w-0 flex-1"
                placeholder="555 0123"
                {...register('phoneNumber')}
              />
            </div>
          </div>

          <AddDriverField
            name="email"
            label="Email"
            required
            type="email"
            placeholder="driver@example.com"
            hint="No password is set here. To give app access, use Invite driver."
          />
          <AddDriverField name="nationality" label="Nationality" required placeholder="e.g. Jamaican" />
        </div>
      </section>

      <hr className="border-[var(--rfd-line)]" />

      <section className="space-y-4">
        <h3 className="rfdb-section">Licence details</h3>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <AddDriverField name="licenseNumber" label="Licence number" required placeholder="123456789" />
          <AddDriverField name="licenseClass" label="Class" required placeholder="e.g. C" />
          <AddDriverField
            name="licenseToDrive"
            label="Licence to drive"
            required
            placeholder="e.g. Motor car, motorcycle"
          />
          <AddDriverField name="controlNumber" label="Control number" required />
          <AddDriverField name="collectorate" label="Collectorate" required placeholder="e.g. Spanish Town" />
          <AddDriverField name="licenseExpiry" label="Expiry date" required type="date" />
          <AddDriverField name="originalIssueDate" label="Issue date" type="date" />
        </div>
      </section>
    </div>
  );
}
