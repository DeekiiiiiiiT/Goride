/**
 * The "not added" notice on Add manuals (owner, 30 Nov): the 20-file limit is said once, in one short line, and an
 * eye button opens an in-app overlay listing which files were not taken and why. Never a long run-on sentence of
 * file names, never a browser pop-up.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { BTN_GLASS, HEAD, LIcon } from "../library/libraryUi";

export type NotAddedFile = { name: string; reason: string };

/** "NOAH_OM.pdf was not added: 20 files at most." → { name, reason }. A sentence of another shape is kept whole. */
export function notAddedFiles(skipped: string[]): NotAddedFile[] {
  return skipped.map((line) => {
    const m = line.match(/^(.*) was not added: (.*?)\.?$/);
    return m ? { name: m[1], reason: m[2] } : { name: line, reason: "" };
  });
}

/** One short line: the limit first when that is why, then how many. */
export function notAddedLine(skipped: string[]): string {
  const files = notAddedFiles(skipped);
  if (!files.length) return "";
  const n = files.length;
  const count = `${n} file${n === 1 ? " was" : "s were"} not added`;
  if (files.every((f) => f.reason === "20 files at most")) return `Only 20 files can be added at a time. ${count}.`;
  if (files.some((f) => f.reason === "20 files at most")) return `Only 20 files can be added at a time. ${count}, some for other reasons.`;
  return `${count}.`;
}

export function NotAddedNotice({ skipped }: { skipped: string[] }) {
  const [open, setOpen] = useState(false);
  const files = notAddedFiles(skipped);
  if (!files.length) return null;
  return (
    <>
      <div
        className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff1f2] px-4 py-2 text-[14px] text-[#be123c]"
        role="status"
        data-testid="mm-batch-not-added"
      >
        <span>{notAddedLine(skipped)}</span>
        <button
          type="button"
          className={`${BTN_GLASS} min-h-[44px]`}
          onClick={() => setOpen(true)}
          aria-label="See which files were not added"
          data-testid="mm-batch-not-added-see"
        >
          <LIcon name="visibility" className="text-[18px]" />
          See which
        </button>
      </div>
      {/* Drawn on the page itself: the Add manuals panel is blurred glass, which would trap a fixed overlay
          inside the (tall, scrolling) panel and push its card off-screen. */}
      {open && typeof document !== "undefined" ? createPortal(
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#1a1837]/40 p-6 backdrop-blur-sm [color-scheme:light]"
          role="dialog"
          aria-modal="true"
          aria-label="Files not added"
          data-testid="mm-batch-not-added-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="flex max-h-[80vh] w-full max-w-[560px] flex-col rounded-3xl bg-[#ffffff] p-6 shadow-[0_24px_48px_-12px_rgba(29,27,58,0.35)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className={`${HEAD} text-[22px] font-bold text-[#1d1b3a]`}>Files not added</h3>
                <p className="mt-1 text-[14px] text-[#484556]">{notAddedLine(skipped)} Add them in the next batch.</p>
              </div>
              <button
                type="button"
                className={`${BTN_GLASS} min-h-[44px] min-w-[44px] justify-center`}
                onClick={() => setOpen(false)}
                aria-label="Close"
              >
                <LIcon name="close" className="text-[20px]" />
              </button>
            </div>
            <ul className="mt-4 flex-1 divide-y divide-[#ece8f7] overflow-y-auto" data-testid="mm-batch-not-added-list">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-3 py-3">
                  <span className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-[#1d1b3a]">
                    <LIcon name="picture_as_pdf" className="shrink-0 text-[18px] text-[#be123c]" />
                    <span className="truncate">{f.name}</span>
                  </span>
                  {f.reason ? <span className="shrink-0 text-[13px] text-[#484556]">{f.reason}</span> : null}
                </li>
              ))}
            </ul>
            <div className="mt-4 flex justify-end">
              <button type="button" className={`${BTN_GLASS} min-h-[44px]`} onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
