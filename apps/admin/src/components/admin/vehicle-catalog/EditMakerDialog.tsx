/**
 * Edit maker (Stitch: edit_maker_dialog desktop / edit_maker_sheet phone). Kit Dialog = centred on desktop,
 * bottom sheet on phone. The logo is only uploaded when Save is pressed (inventory fault 16), never on file pick.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, Dialog, FIELD, PIcon } from "../parts-database/kit/pdbKit";
import { ErrorLine, MakerTile } from "./vehicles-stitch/vehKit";
import { patchCatalogMaker, uploadCatalogMakerLogo } from "./vehiclesCatalogApi";

const LOGO_TYPES = "image/png,image/jpeg,image/webp,image/svg+xml";

export function EditMakerDialog({
  make,
  country,
  logoPath,
  open,
  onOpenChange,
}: {
  make: string;
  country?: string | null;
  /** The logo on file now (shown until a new file is picked). */
  logoPath?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [countryValue, setCountryValue] = useState(country ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Start fresh each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setCountryValue(country ?? "");
    setFile(null);
    setError(null);
  }, [open, country]);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!open) return null;

  function pick(f: File | null | undefined) {
    if (!f) return;
    if (!LOGO_TYPES.split(",").includes(f.type)) {
      setError("Pick a PNG, JPG, WebP or SVG file.");
      return;
    }
    setError(null);
    setFile(f);
  }

  async function onSave() {
    let logoSaved = false;
    setSaving(true);
    setError(null);
    try {
      if (file) {
        await uploadCatalogMakerLogo(make, file);
        logoSaved = true;
      }
      const nextCountry = countryValue.trim();
      if (nextCountry !== (country ?? "").trim()) {
        await patchCatalogMaker(make, { country: nextCountry });
      }
      await qc.invalidateQueries({ queryKey: ["catalog-makers"] });
      toast.success("Saved");
      onOpenChange(false);
    } catch (e) {
      if (logoSaved) void qc.invalidateQueries({ queryKey: ["catalog-makers"] });
      const what = logoSaved ? "The new logo is saved, but the country wasn't." : "Nothing was changed.";
      setError(e instanceof Error && e.message ? `Couldn't save. ${e.message} ${what}` : `Couldn't save. ${what}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      title="Edit maker"
      onClose={() => onOpenChange(false)}
      busy={saving}
      testId="edit-maker-dialog"
      footer={
        <>
          <Btn onClick={() => onOpenChange(false)} disabled={saving} data-testid="edit-maker-cancel">
            Cancel
          </Btn>
          <Btn kind="primary" busy={saving} onClick={() => void onSave()} data-testid="edit-maker-save">
            Save
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          {preview ? (
            <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[20px] border border-[var(--pdb-border)] bg-[#ffffff]">
              <img src={preview} alt="New logo" className="h-[78%] w-[78%] object-contain" />
            </span>
          ) : (
            <MakerTile make={make} logoPath={logoPath} size={64} />
          )}
          <div
            data-testid="edit-maker-drop"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pick(e.dataTransfer.files?.[0]);
            }}
            className={`flex flex-1 flex-col gap-3 rounded-[16px] border-2 border-dashed px-4 py-3 md:flex-row md:items-center md:justify-between ${
              dragOver ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)]" : "border-[var(--pdb-border)] bg-[var(--pdb-raised)]"
            }`}
          >
            <span className="min-w-0 text-[13px] text-[var(--pdb-muted)]">
              {file ? (
                <span className="flex items-center gap-2 font-semibold text-[var(--pdb-text)]" data-testid="edit-maker-file-name">
                  <PIcon name="image" className="text-[18px]" />
                  <span className="truncate">{file.name}</span>
                </span>
              ) : (
                <>
                  <span className="hidden md:inline">Drop a logo here</span>
                  <span className="md:hidden">Add a logo</span> · PNG, JPG, WebP or SVG
                </>
              )}
            </span>
            <Btn onClick={() => inputRef.current?.click()} disabled={saving} data-testid="edit-maker-choose">
              {file ? "Choose another" : "Choose file"}
            </Btn>
            <input
              ref={inputRef}
              type="file"
              accept={LOGO_TYPES}
              className="hidden"
              data-testid="edit-maker-file"
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        <label className="flex flex-col gap-2">
          <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">Maker</span>
          <span className="flex min-h-[48px] items-center justify-between rounded-[16px] px-4 text-[15px] text-[var(--pdb-muted)]" data-testid="edit-maker-name">
            {make}
            <PIcon name="lock" className="text-[18px]" />
          </span>
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">
            Country <span className="font-normal">(optional)</span>
          </span>
          <input
            className={FIELD}
            value={countryValue}
            disabled={saving}
            data-testid="edit-maker-country"
            onChange={(e) => setCountryValue(e.target.value)}
          />
        </label>

        {error ? <ErrorLine>{error}</ErrorLine> : null}
      </div>
    </Dialog>
  );
}
