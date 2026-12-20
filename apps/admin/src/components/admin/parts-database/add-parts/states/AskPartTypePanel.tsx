// Stitch: Add parts screen A10 (Ask for a part type). Opens as a dialog; the error shows if sending fails.
import { useState } from "react";
import { Btn, Dialog, FIELD, PIcon } from "../../kit/pdbKit";

export function AskPartTypePanel({ onSubmit }: { onSubmit: (p: { name: string; area?: string; exampleNumber?: string; reason: string }) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function close() {
    if (busy) return;
    setOpen(false);
    setError("");
  }

  async function send() {
    if (!name.trim() || !reason.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit({ name: name.trim(), area: area.trim() || undefined, reason: reason.trim() });
      setOpen(false);
      setName("");
      setArea("");
      setReason("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-[56px] w-full items-center gap-4 rounded-[16px] border border-dashed border-[var(--pdb-control)] bg-[var(--pdb-solid)] p-4 text-left hover:bg-[var(--pdb-raised)]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
          <PIcon name="add" className="text-[22px]" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-[15px] font-semibold text-[var(--pdb-text)]">Can&apos;t find the part type?</span>
          <span className="text-[14px] text-[var(--pdb-muted)]">Ask the owner to add it.</span>
        </span>
      </button>
      {open ? (
        <Dialog
          title="Ask for a part type"
          onClose={close}
          busy={busy}
          width={520}
          testId="ask-part-type"
          footer={<>
            <Btn onClick={close} disabled={busy}>Cancel</Btn>
            <Btn kind="primary" busy={busy} disabled={!name.trim() || !reason.trim()} onClick={() => { void send(); }}>Send request</Btn>
          </>}
        >
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Name of the type</span>
              <input className={FIELD} placeholder="e.g. Door check strap" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">Where on the car (optional)</span>
              <input className={FIELD} placeholder="e.g. Front doors" value={area} onChange={(e) => setArea(e.target.value)} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-semibold text-[var(--pdb-muted)]">A short note</span>
              <textarea className={`${FIELD} min-h-[96px] py-3`} placeholder="Why do you need it?" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            {error ? <p role="alert" className="text-[14px] text-[var(--pdb-danger)]">{error}</p> : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
