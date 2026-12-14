import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, FileText, FileUp, Upload } from 'lucide-react';
import { cn } from '../ui/utils';
import './look/driversLook.css';
import './look/B.css';

/** Small preview for a picked photo; PDFs and other files get none (a page icon is shown). */
export function useFilePreview(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !file.type.startsWith('image/') || typeof URL.createObjectURL !== 'function') {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

/**
 * Photo / file picker for the Add driver steps (Stitch add_driver_step_1_upload_the_licence and
 * add_driver_step_3_proof_of_address_and_home): a dashed area, Take photo and Upload file
 * buttons, then a line saying what was added.
 *
 * - `layout="stacked"` (licence): the dashed area opens the file picker; the two buttons sit under it.
 * - `layout="inline"` (bill): the two buttons sit inside the dashed area.
 */
export function AddDriverFileUpload({
  label,
  file,
  onFileSelect,
  accept = 'image/*,.pdf',
  icon: Icon = Upload,
  required = false,
  className,
  prompt,
  addedText,
  layout = 'stacked',
  showLabel = true,
}: {
  label: string;
  file: File | null;
  onFileSelect: (f: File) => void;
  accept?: string;
  icon?: React.ComponentType<{ className?: string }>;
  required?: boolean;
  className?: string;
  /** Text inside the dashed area. */
  prompt?: string;
  /** Line shown once a file is picked (defaults to "Added: <file name>"). */
  addedText?: string;
  layout?: 'stacked' | 'inline';
  showLabel?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const preview = useFilePreview(file);
  const labelId = React.useId();
  const what = label.toLowerCase();

  const openFiles = () => inputRef.current?.click();
  const openCamera = () => cameraInputRef.current?.click();

  const hiddenInputs = (
    <>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={accept}
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelect(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        className="hidden"
        accept="image/*"
        capture="environment"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelect(f);
          e.target.value = '';
        }}
      />
    </>
  );

  const buttons = (
    <div className="flex w-full flex-wrap justify-center gap-3 sm:w-auto sm:justify-start">
      <button
        type="button"
        className="rfd-btn rfd-btn-secondary rfd-btn-sm flex-1 sm:flex-none"
        onClick={(e) => {
          e.preventDefault();
          openCamera();
        }}
        aria-label={`Take photo of the ${what}`}
      >
        <Camera className="h-5 w-5" aria-hidden="true" />
        Take photo
      </button>
      <button
        type="button"
        className="rfd-btn rfd-btn-secondary rfd-btn-sm flex-1 sm:flex-none"
        onClick={(e) => {
          e.preventDefault();
          openFiles();
        }}
        aria-label={`Upload file for the ${what}`}
      >
        <FileUp className="h-5 w-5" aria-hidden="true" />
        Upload file
      </button>
    </div>
  );

  const added = file ? (
    <div className="flex items-center gap-3" aria-live="polite">
      {layout === 'stacked' ? (
        <span className="flex h-10 w-[60px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--rfd-line)] bg-[var(--rfd-panel)]">
          {preview ? (
            <img src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <FileText className="h-5 w-5 text-[var(--rfd-muted)]" aria-hidden="true" />
          )}
        </span>
      ) : null}
      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      <span className="min-w-0 truncate text-sm font-medium text-emerald-700 dark:text-emerald-300">
        {addedText ?? `Added: ${file.name}`}
      </span>
    </div>
  ) : null;

  return (
    <div className={cn('space-y-3', className)}>
      {showLabel ? (
        <p id={labelId} className="rfdb-label">
          {label}
          {required ? ' (required)' : ''}
        </p>
      ) : null}
      {hiddenInputs}
      {layout === 'stacked' ? (
        <>
          <button
            type="button"
            className="rfdb-drop"
            data-has-file={file ? 'true' : undefined}
            aria-label={file ? `Change ${what}` : prompt || `Add ${what}`}
            onClick={(e) => {
              e.preventDefault();
              openFiles();
            }}
          >
            {file && preview ? (
              <img src={preview} alt="" className="max-h-[148px] max-w-full rounded-2xl object-contain" />
            ) : (
              <>
                <span className="rfdb-drop-icon">
                  <Icon className="h-6 w-6" />
                </span>
                <span className="max-w-full truncate text-[15px]">
                  {file ? file.name : prompt || `Add the ${what}`}
                </span>
              </>
            )}
          </button>
          {buttons}
          {added}
        </>
      ) : (
        <>
          <div className="rfdb-drop" data-has-file={file ? 'true' : undefined} style={{ minHeight: 0 }}>
            <p className="flex items-center gap-2 text-[17px] font-semibold text-[var(--rfd-ink)]">
              <Icon className="h-5 w-5 text-[var(--rfd-primary)]" aria-hidden="true" />
              {prompt || label}
            </p>
            {buttons}
          </div>
          {added}
        </>
      )}
    </div>
  );
}
