import { useEffect, useRef, useState } from "react";

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/**
 * Files dropped anywhere in the window. Always caught, even when `take` is null: otherwise the browser opens the picture
 * and leaves the page with its unsaved work. True while files are held over the window.
 */
export function useFileDrop(take: ((files: File[]) => void) | null): boolean {
  const [over, setOver] = useState(false);
  const now = useRef(take);
  now.current = take;
  useEffect(() => {
    const on = (event: DragEvent) => { if (hasFiles(event)) { event.preventDefault(); setOver(true); } };
    const off = (event: DragEvent) => { if (!event.relatedTarget) setOver(false); };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setOver(false);
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length) now.current?.(files);
    };
    window.addEventListener("dragover", on); window.addEventListener("dragleave", off); window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", on); window.removeEventListener("dragleave", off); window.removeEventListener("drop", drop); };
  }, []);
  return over && take !== null;
}
