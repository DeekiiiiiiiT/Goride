// Gas-card programs › Add / Edit program (plan §5.8). Look: Stitch "Fuel control room" gas_card_program_sheet
// (desktop right side sheet) and gas_card_program_full_screen (phone, full screen with a back arrow).
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, X } from "lucide-react";
import { gasCardKeys, saveProgram, type GasCardProgram, type ProgramMode, type ProgramStatus } from "./gasCardsApi";

const SELF_SERVE_NOTE = "Self-serve programs are added by the company in Roam Fleet.";

/** "1,500.00", "J$1500" or "" → a number, null for empty, NaN when it isn't a fee. */
function parseFee(raw: string): number | null {
  const t = raw.replace(/j\$|,|\s/gi, "");
  if (!t) return null;
  return /^\d+(\.\d{0,2})?$/.test(t) ? Number(t) : Number.NaN;
}

export function ProgramSheet({
  program,
  others,
  online,
  onClose,
  onSaved,
}: {
  /** null = Add program. */
  program: GasCardProgram | null;
  /** The other programs' codes, to catch a duplicate before saving. */
  others: string[];
  online: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const client = useQueryClient();
  const editing = program != null;
  const [code, setCode] = useState(program?.code ?? "");
  const [name, setName] = useState(program?.name ?? "");
  const [mode, setMode] = useState<ProgramMode>(program?.mode ?? "roam_managed");
  const [fee, setFee] = useState(program?.card_fee != null ? program.card_fee.toFixed(2) : "");
  const [status, setStatus] = useState<ProgramStatus>(program?.status ?? "active");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, busy]);

  // A new program, or a Roam-managed one, can't become self-serve here: the company adds those in Roam Fleet.
  const selfServeLocked = program?.mode !== "self_serve";
  // Cards link to a program by its code: it can't change while companies use it.
  const codeLocked = editing && program.companies > 0;

  const feeValue = parseFee(fee);
  const problems = useMemo(() => {
    const p: Partial<Record<"code" | "name" | "fee" | "reason", string>> = {};
    if (!code) p.code = "Enter the JAA company code.";
    else if (others.includes(code)) p.code = "Another program already uses this code.";
    if (!name.trim()) p.name = "Enter a name.";
    if (Number.isNaN(feeValue)) p.fee = "Enter an amount like 1500 or 1500.00.";
    if (editing && !reason.trim()) p.reason = "Say why you are changing this program.";
    return p;
  }, [code, name, feeValue, reason, editing, others]);

  const changed =
    !editing ||
    code !== program.code ||
    name.trim() !== program.name ||
    mode !== program.mode ||
    status !== program.status ||
    (Number.isNaN(feeValue) ? true : feeValue !== program.card_fee);

  async function save() {
    setTried(true);
    if (Object.keys(problems).length || !changed || !online) return;
    setBusy(true);
    setError(null);
    try {
      await saveProgram({
        id: program?.id,
        code,
        name: name.trim(),
        mode,
        status,
        cardFee: feeValue as number | null,
        reason: reason.trim(),
      });
      await client.invalidateQueries({ queryKey: gasCardKeys.all });
      onSaved(editing ? "Program saved." : "Program added.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the program. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const show = (k: keyof typeof problems) => (tried ? problems[k] : undefined);
  const title = editing ? "Edit program" : "Add program";

  return (
    <>
      <div className="fd-overlay" aria-hidden onClick={busy ? undefined : onClose} />
      <section className="fd-sheet fd-sheet-full gc-sheet" role="dialog" aria-modal="true" aria-labelledby="gc-sheet-title">
        <header className="fd-sheet-head">
          <button type="button" className="fd-icon-btn md:hidden" aria-label="Back" onClick={onClose} disabled={busy}>
            <ArrowLeft size={20} />
          </button>
          <h2 id="gc-sheet-title" className="flex-1 text-2xl font-extrabold fd-heading max-md:text-center max-md:pr-12">
            {title}
          </h2>
          <button type="button" className="fd-icon-btn max-md:hidden" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </header>

        <form
          className="fd-sheet-body gc-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="gc-group">
            <label className="block">
              <span className="fd-label gc-label">Code</span>
              <input
                ref={first}
                className="mt-1"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 20))}
                inputMode="numeric"
                autoComplete="off"
                placeholder="JAA company code, e.g. 00002920"
                readOnly={codeLocked}
                aria-invalid={show("code") ? true : undefined}
                aria-describedby="gc-code-help"
              />
              <span id="gc-code-help" className={show("code") ? "gc-error" : "gc-help"}>
                {show("code") ?? (codeLocked ? "Companies use this code, so it can't change." : "Digits only, as JAA prints it.")}
              </span>
            </label>
            <label className="block">
              <span className="fd-label gc-label">Name</span>
              <input
                className="mt-1"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 80))}
                autoComplete="off"
                placeholder="e.g. JAA Fleet Card"
                aria-invalid={show("name") ? true : undefined}
              />
              {show("name") ? <span className="gc-error">{show("name")}</span> : null}
            </label>
          </div>

          <fieldset className="gc-group">
            <legend className="fd-label gc-label">Mode</legend>
            <div className="gc-modes" role="radiogroup" aria-label="Mode">
              {(["roam_managed", "self_serve"] as const).map((m) => {
                const locked = m === "self_serve" && selfServeLocked;
                return (
                  <label key={m} className="fd-choice gc-mode" data-on={mode === m || undefined} aria-disabled={locked || undefined}>
                    <span className="flex-1 font-semibold">{m === "roam_managed" ? "Roam managed" : "Self-serve"}</span>
                    <input type="radio" name="gc-mode" className="fd-radio" checked={mode === m} disabled={locked} onChange={() => setMode(m)} />
                  </label>
                );
              })}
            </div>
            <span className="gc-help">{selfServeLocked ? SELF_SERVE_NOTE : "Self-serve: the company uploads its own statement."}</span>
          </fieldset>

          <div className="gc-group">
            <label className="block">
              <span className="fd-label gc-label">Card fee to fleet (optional)</span>
              <span className="gc-money mt-1">
                <span aria-hidden>J$</span>
                <input
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  aria-invalid={show("fee") ? true : undefined}
                  aria-describedby="gc-fee-help"
                />
              </span>
              <span id="gc-fee-help" className={show("fee") ? "gc-error" : "gc-help"}>
                {show("fee") ?? "What Roam charges a fleet per card each month."}
              </span>
            </label>
            <div>
              <span className="fd-label gc-label" id="gc-status-label">
                Status
              </span>
              <div className="gc-segment mt-1" role="radiogroup" aria-labelledby="gc-status-label">
                {(["active", "paused"] as const).map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={status === s} className="gc-seg" data-v={s} onClick={() => setStatus(s)}>
                    {s === "active" ? "Active" : "Paused"}
                  </button>
                ))}
              </div>
              {status === "paused" ? <span className="gc-help">Paused: no new cards on it. Cards already on it keep working.</span> : null}
            </div>
          </div>

          <div className="gc-group">
            <label className="block">
              <span className="fd-label gc-label">{editing ? "Reason (required)" : "Reason (optional)"}</span>
              <textarea
                className="mt-1 gc-textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 500))}
                rows={3}
                placeholder={editing ? "Why are you changing this program?" : "Why add this program?"}
                aria-invalid={show("reason") ? true : undefined}
              />
              {show("reason") ? <span className="gc-error">{show("reason")}</span> : null}
            </label>
          </div>

          {!online ? (
            <p className="fd-note" data-tone="warning" role="status">
              You're offline. Saving works again when you're back online.
            </p>
          ) : null}
          {error ? (
            <p className="fd-note" data-tone="danger" role="alert">
              {error}
            </p>
          ) : null}
          {/* Lets Enter in a field save the form. */}
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>

        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary max-md:hidden" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => void save()} disabled={busy || !online || (editing && !changed)}>
            {busy ? "Saving…" : "Save program"}
          </button>
        </footer>
      </section>
    </>
  );
}
