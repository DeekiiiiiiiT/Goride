/** A button that takes or picks a photo and sends it. Gives back the file's name on the server. */
import React, { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { sendRentalFile } from '../../services/rentalsService';

export function FileButton({ onFile, onPicked, kind = 'photo', pdf, camera, className, disabled, children, label }: {
  onFile?: (file: string, url: string, picked: File) => void; /** Gets the photo itself, and sends nothing. */ onPicked?: (f: File) => void; kind?: 'photo' | 'licence'; pdf?: boolean; /** Opens the camera straight away on a phone. */ camera?: boolean; className?: string; disabled?: boolean; children: React.ReactNode; label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    if (onPicked) return onPicked(f);
    setBusy(true);
    try {
      const out = await sendRentalFile(f, kind);
      onFile?.(out.file, out.fileUrl, f);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The photo did not send. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input ref={input} type="file" hidden tabIndex={-1} aria-hidden accept={pdf ? 'image/*,application/pdf' : 'image/*'} {...(camera ? { capture: 'environment' as const } : {})} onChange={(e) => void pick(e.target.files?.[0])} />
      <button type="button" aria-label={label} aria-busy={busy} disabled={disabled || busy} onClick={() => input.current?.click()} className={className}>{busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" /> : children}</button>
    </>
  );
}
