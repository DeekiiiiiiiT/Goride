/**
 * "Delete my account" — one flow for Roam Fleet, Roam Driver and Roam Plug (Apple 5.1.1(v)).
 * docs/account-deletion-plan.md §4. The server does the deleting (identity /account/delete);
 * this screen only explains, asks for the word DELETE, and calls it.
 *
 * Phone: a full-screen page with the buttons stuck to the bottom. Tablet/desktop: a centred dialog.
 */
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, ArrowLeft, Check, CircleAlert, Loader2, Lock, Minus, X } from "lucide-react";

import { cn } from "./utils";

export const ACCOUNT_DELETED_FLAG = "roam-account-deleted";
const CONFIRM_WORD = "DELETE";

export type DeleteAccountCheck = {
  canDelete: boolean;
  /** last_partner_owner: the only owner of a Roam Plug Partners business. last_plug_owner: the only owner of Roam Plug Admin. car_at_shop: a mechanic still has their car. */
  blocker: "owns_company" | "last_partner_owner" | "last_plug_owner" | "car_at_shop" | null;
  company: { id: string; name: string; otherPeople: number } | null;
  /** The order their car is at a shop for. */
  order?: { id: string; shop: string } | null;
  /** They told Roam something went wrong with an order, and it's still open. */
  complaint?: { shop: string; count: number } | null;
  usesApple: boolean;
};

export type DeleteAccountDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** e.g. https://<project>.supabase.co/functions/v1 */
  functionsBaseUrl: string;
  /** The project's public (anon) key, sent as `apikey`. */
  apiKey: string;
  getAccessToken: () => Promise<string | null>;
  /** Called after the account is gone: sign out and go to the sign-in screen. */
  onDeleted: () => void | Promise<void>;
  /** Extra lines under "What goes" for this app. */
  extraGoes?: string[];
  /** Roam Plug: they say they have their car back from the mechanic, then it looks again. */
  onCarBack?: (order: string) => Promise<void>;
  /** Fleet: open Team → hand over ownership. */
  onHandOver?: () => void;
  contactHref: string;
  /** Driver on iPhone: get a one-time Apple code so the server can cancel Apple's link. */
  confirmWithApple?: () => Promise<{ code: string; clientId: string } | null>;
  /** Roam Fleet's new look (gradient buttons, soft rounded pop-up); Roam Driver's Cockpit look (one screen, ck-* styles). */
  look?: "roam-fleet" | "roam-driver";
  /** Roam Driver: "Name · Fleet" shown on the confirm screen. */
  who?: string;
};

/** Said before they delete: what they told Roam closes too. */
const complaintLine = (c: DeleteAccountCheck | null) => !c?.complaint ? null : [c.complaint.count > 1 ? `Your ${c.complaint.count} complaints: Roam stops looking at them` : `Your complaint about ${c.complaint.shop}: Roam stops looking at it`];
const handOver = (c: DeleteAccountCheck | null) => c?.blocker === "car_at_shop" ? "Your car is at a shop" : c?.blocker === "last_plug_owner" ? "Add another owner first" : c?.blocker === "last_partner_owner" ? "Hand over your business first" : "Hand over your company first";

type Step = "checking" | "check_failed" | "info" | "blocked" | "confirm";

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> | null,
  ) {
    super(message);
  }
}

async function call(
  props: Pick<DeleteAccountDialogProps, "functionsBaseUrl" | "apiKey" | "getAccessToken">,
  path: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const token = await props.getAccessToken();
  if (!token) throw new HttpError(401, "Please sign in again.", null);
  const res = await fetch(`${props.functionsBaseUrl.replace(/\/$/, "")}/identity${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: props.apiKey,
      ...(init.headers || {}),
    },
  });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const message = typeof body?.message === "string" ? body.message : "Something went wrong. Try again.";
    throw new HttpError(res.status, message, body);
  }
  return body || {};
}

/** Remember for the sign-in screen that the account was just deleted. */
export function markAccountDeleted(): void {
  try {
    sessionStorage.setItem(ACCOUNT_DELETED_FLAG, "1");
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(ACCOUNT_DELETED_FLAG));
}

export function DeleteAccountDialog(props: DeleteAccountDialogProps) {
  const { open, onOpenChange } = props;
  const [step, setStep] = React.useState<Step>("checking");
  const [check, setCheck] = React.useState<DeleteAccountCheck | null>(null);
  const [word, setWord] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [apple, setApple] = React.useState<{ code: string; clientId: string } | null>(null);
  const inFlight = React.useRef(false);
  const propsRef = React.useRef(props);
  propsRef.current = props;

  const runCheck = React.useCallback(async () => {
    setStep("checking");
    setError(null);
    try {
      const data = (await call(propsRef.current, "/account/deletion-check")) as unknown as DeleteAccountCheck;
      setCheck(data);
      setStep(data.canDelete ? "info" : "blocked");
    } catch (e) {
      setError(e instanceof HttpError && e.status === 401 ? e.message : "We couldn't check your account. Try again.");
      setStep("check_failed");
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setWord("");
    setApple(null);
    setDeleting(false);
    void runCheck();
  }, [open, runCheck]);

  const fleet = props.look === "roam-fleet";
  const btn = fleet ? fleetBtn : plainBtn;
  const needsApple = Boolean(check?.usesApple && props.confirmWithApple);
  const wordOk = word.trim().toUpperCase() === CONFIRM_WORD;
  const canPressDelete = wordOk && !deleting && (!needsApple || Boolean(apple));

  const finish = async () => {
    markAccountDeleted();
    onOpenChange(false);
    await propsRef.current.onDeleted();
  };

  const doDelete = async () => {
    // A ref, not state: two fast taps arrive before React re-renders the disabled button.
    if (!canPressDelete || inFlight.current) return;
    inFlight.current = true;
    setDeleting(true);
    setError(null);
    try {
      await call(propsRef.current, "/account/delete", {
        method: "POST",
        body: JSON.stringify({
          confirm: CONFIRM_WORD,
          appleAuthorizationCode: apple?.code,
          appleClientId: apple?.clientId,
        }),
      });
      await finish();
    } catch (e) {
      // A retry after the first try already worked: the server says the account is gone (410).
      // A plain 401 only means signed out, and is shown as an error, never as "deleted".
      if (e instanceof HttpError && e.status === 410) {
        await finish();
        return;
      }
      if (e instanceof HttpError && e.status === 409) {
        const company = (e.body?.company as DeleteAccountCheck["company"]) ?? null;
        const blocker = e.body?.code === "last_partner_owner" || e.body?.code === "last_plug_owner" || e.body?.code === "car_at_shop" ? e.body.code : "owns_company";
        setCheck((c) => ({ canDelete: false, blocker, company, order: (e.body?.order as DeleteAccountCheck["order"]) ?? null, usesApple: c?.usesApple ?? false }));
        setStep("blocked");
      } else {
        setError("Your account wasn't deleted. Try again.");
      }
      setDeleting(false);
    } finally {
      inFlight.current = false;
    }
  };

  const askApple = async () => {
    setError(null);
    try {
      const got = await propsRef.current.confirmWithApple?.();
      if (got) setApple(got);
    } catch {
      setError("Apple didn't confirm. Try again.");
    }
  };

  const carBack = async (order: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      await propsRef.current.onCarBack?.(order);
      await runCheck();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Something went wrong. Try again.");
    } finally {
      inFlight.current = false;
    }
  };

  const close = () => {
    if (!deleting) onOpenChange(false);
  };

  if (props.look === "roam-driver") {
    return (
      <DriverLook
        {...{ open, onOpenChange, close, step, check, word, setWord, deleting, error, needsApple, apple, wordOk, canPressDelete, runCheck, doDelete, askApple }}
        extraGoes={props.extraGoes}
        who={props.who}
        contactHref={props.contactHref}
      />
    );
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn("fixed inset-0 z-[100] bg-black/50", fleet && "bg-[#0b1026]/40 backdrop-blur-sm")}
        />
        <DialogPrimitive.Content
          data-testid="delete-account-dialog"
          onEscapeKeyDown={(e) => deleting && e.preventDefault()}
          onPointerDownOutside={(e) => deleting && e.preventDefault()}
          className={cn(
            "fixed z-[101] flex flex-col bg-white text-slate-900 shadow-xl outline-none dark:bg-slate-900 dark:text-slate-100",
            "inset-0 h-[100dvh] w-full",
            "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[90vh] sm:w-[calc(100%-2rem)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-slate-200 dark:sm:border-slate-700",
            fleet &&
              "text-[#0b1026] dark:text-slate-100 sm:max-w-[512px] sm:rounded-[28px] sm:border-[#eef0f6] sm:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)]",
          )}
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div
            className={cn(
              "flex min-h-14 items-center gap-2 border-b border-slate-200 px-2 dark:border-slate-700",
              fleet && "min-h-16 border-[#e9ecf5] px-3 dark:border-slate-700",
            )}
          >
            {step === "confirm" ? (
              <button
                type="button"
                onClick={() => !deleting && setStep("info")}
                disabled={deleting}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
                aria-label="Back"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : (
              <span className="w-11" />
            )}
            <DialogPrimitive.Title
              className={cn("flex-1 text-center text-base font-semibold", fleet && "text-[20px] font-bold tracking-[-0.01em]")}
            >
              {step === "blocked" ? handOver(check) : step === "confirm" ? "Confirm" : "Delete your account?"}
            </DialogPrimitive.Title>
            <button
              type="button"
              onClick={close}
              disabled={deleting}
              className="inline-flex h-12 w-12 items-center justify-center rounded-full hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className={cn("flex-1 overflow-y-auto px-5 py-6", fleet && "text-[15px] text-[#475569] dark:text-slate-300")}>
            {step === "checking" ? (
              <div className="flex flex-col items-center gap-3 py-12 text-sm text-slate-600 dark:text-slate-300" role="status">
                <Loader2 className={cn("h-6 w-6 animate-spin", fleet && "text-[#4f46e5]")} />
                Checking your account…
              </div>
            ) : null}

            {step === "check_failed" ? (
              <div className="flex flex-col items-center gap-3 py-12 text-center text-sm" role="alert">
                {fleet ? (
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#fef3c7]">
                    <AlertTriangle className="h-6 w-6 text-[#d97706]" />
                  </span>
                ) : (
                  <AlertTriangle className="h-6 w-6 text-amber-500" />
                )}
                <p className={cn(fleet && "text-[15px] text-[#0b1026] dark:text-slate-100")}>{error}</p>
              </div>
            ) : null}

            {step === "info" ? (
              <div className={cn("space-y-5 text-sm leading-6", fleet && "text-[15px]")}>
                <DialogPrimitive.Description className="text-slate-600 dark:text-slate-300">
                  This deletes your Roam account in every Roam app. It can't be undone. You can sign up again later
                  with the same email or phone, as a new account.
                </DialogPrimitive.Description>
                <section>
                  <h3 className={cn("mb-2 font-semibold", fleet && "font-bold text-[#0b1026] dark:text-slate-100")}>What goes</h3>
                  <ul className="space-y-1.5">
                    {[
                      "Your sign-in",
                      "Your name, phone, email and photo",
                      "Your saved settings and notifications",
                      ...(props.extraGoes || []),
                      ...(complaintLine(check) || []),
                    ].map((line) => (
                      <li key={line} className="flex gap-2">
                        <Minus className="mt-1 h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                        {line}
                      </li>
                    ))}
                  </ul>
                </section>
                <section>
                  <h3 className={cn("mb-2 font-semibold", fleet && "font-bold text-[#0b1026] dark:text-slate-100")}>What stays</h3>
                  <p className="flex gap-2 text-slate-600 dark:text-slate-300">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                    Trips, pay, fuel, tolls and money records a company must keep by law stay with that company. Your
                    name stays on them only where the company needs it. You can't see them any more.
                  </p>
                </section>
              </div>
            ) : null}

            {step === "blocked" && check?.blocker === "car_at_shop" ? (
              <DialogPrimitive.Description className="text-sm leading-6" role="alert">
                Your car is at <strong>{check.order?.shop || "a shop"}</strong>. {props.onCarBack ? "Tell us when you have it back" : "Open Roam Plug and say you have it back"}, then delete your account. Nothing has been changed.
                {error ? <span className="mt-3 block text-rose-600">{error}</span> : null}
              </DialogPrimitive.Description>
            ) : step === "blocked" && check?.blocker === "last_plug_owner" ? (
              <DialogPrimitive.Description className="text-sm leading-6" role="alert">
                You&apos;re the only owner of <strong>Roam Plug Admin</strong>. Make someone else an owner first. Nothing has been changed.
              </DialogPrimitive.Description>
            ) : step === "blocked" && check?.blocker === "last_partner_owner" ? (
              <div className={cn("space-y-4 text-sm leading-6", fleet && "text-[15px]")} role="alert">
                <DialogPrimitive.Description>
                  You&apos;re the only owner of <strong>{check.company?.name || "a business"}</strong>.
                </DialogPrimitive.Description>
                <p className="text-slate-600 dark:text-slate-300">
                  Make someone else an owner first, or close the business in Roam Plug Partners. Nothing has been changed.
                </p>
              </div>
            ) : step === "blocked" ? (
              <div className={cn("space-y-4 text-sm leading-6", fleet && "text-[15px]")} role="alert">
                <DialogPrimitive.Description>
                  You own <strong>{check?.company?.name || "a company"}</strong>. It has{" "}
                  {check?.company?.otherPeople === 1 ? "1 other person" : `${check?.company?.otherPeople ?? 0} other people`}.
                </DialogPrimitive.Description>
                <p className="text-slate-600 dark:text-slate-300">
                  Before you delete your account, hand the company to another staff member, or contact us to close it.
                  Nothing has been changed.
                </p>
              </div>
            ) : null}

            {step === "confirm" ? (
              <div className={cn("space-y-5 text-sm leading-6", fleet && "text-[15px]")}>
                <DialogPrimitive.Description className="text-slate-600 dark:text-slate-300">
                  Type DELETE to confirm. Your account is deleted straight away.
                </DialogPrimitive.Description>
                <label className="block">
                  <span className={cn("mb-1.5 block font-medium", fleet && "text-[14px] font-semibold text-[#0b1026] dark:text-slate-100")}>Type DELETE</span>
                  <input
                    value={word}
                    onChange={(e) => setWord(e.target.value)}
                    disabled={deleting}
                    autoFocus
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className={cn(
                      "h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base tracking-widest outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/30 dark:border-slate-600 dark:bg-slate-800",
                      fleet &&
                        "h-[52px] rounded-[14px] border-[1.5px] border-[#d7dbe8] text-[#0b1026] focus:border-[#4f46e5] dark:border-slate-600 dark:text-slate-100 dark:disabled:bg-slate-800 focus:ring-[3px] focus:ring-[#4f46e5]/20 disabled:bg-[#f1f5f9] disabled:text-[#64748b] sm:h-12",
                    )}
                    data-testid="delete-account-word"
                  />
                </label>
                {needsApple ? (
                  <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                    <p className="mb-2">You signed in with Apple. Confirm with Apple so we can also remove Roam from your Apple ID.</p>
                    <button
                      type="button"
                      onClick={askApple}
                      disabled={deleting || Boolean(apple)}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-black px-4 font-medium text-white disabled:opacity-60"
                    >
                      {apple ? <Check className="h-4 w-4" /> : null}
                      {apple ? "Confirmed with Apple" : "Confirm with Apple"}
                    </button>
                  </div>
                ) : null}
                {error ? (
                  <p
                    className={cn(
                      "rounded-lg bg-rose-50 px-3 py-2 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
                      fleet && "rounded-[12px] bg-[#ffe4e6] text-[14px] text-[#be123c] dark:bg-rose-950 dark:text-rose-300",
                    )}
                    role="alert"
                  >
                    {error}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div
            className={cn(
              "flex flex-col-reverse gap-2 border-t border-slate-200 px-5 pt-3 sm:flex-row sm:justify-end dark:border-slate-700",
              fleet && "gap-3 border-[#e9ecf5] sm:pb-5 dark:border-slate-700",
            )}
            style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
          >
            {step === "checking" ? (
              <button type="button" onClick={close} className={btn.secondary}>
                Cancel
              </button>
            ) : null}
            {step === "check_failed" ? (
              <>
                <button type="button" onClick={close} className={btn.secondary}>
                  Close
                </button>
                <button type="button" onClick={() => void runCheck()} className={btn.primary}>
                  Try again
                </button>
              </>
            ) : null}
            {step === "info" ? (
              <>
                <button type="button" onClick={() => setStep("confirm")} className={btn.dangerOutline}>
                  Continue
                </button>
                <button type="button" onClick={close} className={btn.primary}>
                  Keep my account
                </button>
              </>
            ) : null}
            {step === "blocked" ? (
              <>
                <button type="button" onClick={close} className={btn.secondary}>
                  Close
                </button>
                <a href={props.contactHref} className={btn.secondary}>
                  Contact us
                </a>
                {props.onCarBack && check?.blocker === "car_at_shop" && check.order ? (
                  <button type="button" onClick={() => void carBack(check.order!.id)} className={btn.primary}>
                    I have my car back
                  </button>
                ) : null}
                {props.onHandOver && check?.blocker === "owns_company" ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      props.onHandOver?.();
                    }}
                    className={btn.primary}
                  >
                    Hand over ownership
                  </button>
                ) : null}
              </>
            ) : null}
            {step === "confirm" ? (
              <button
                type="button"
                onClick={() => void doDelete()}
                disabled={!canPressDelete}
                className={btn.danger}
                data-testid="delete-account-confirm"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {deleting ? "Deleting…" : "Delete my account"}
              </button>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Roam Driver (Cockpit, Stitch P2 delete_your_account_system_reset_confirm): one screen — what goes, what
 * stays, type DELETE, then delete. Same checks and server calls as the other looks; the ck-* classes come
 * from the Driver app's cockpit.css.
 */
function DriverLook(p: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  close: () => void;
  step: Step;
  check: DeleteAccountCheck | null;
  word: string;
  setWord: (w: string) => void;
  deleting: boolean;
  error: string | null;
  needsApple: boolean;
  apple: { code: string; clientId: string } | null;
  wordOk: boolean;
  canPressDelete: boolean;
  runCheck: () => Promise<void>;
  doDelete: () => Promise<void>;
  askApple: () => Promise<void>;
  extraGoes?: string[];
  who?: string;
  contactHref: string;
}) {
  const { step, deleting } = p;
  const goes = ["Sign-in", "Name, phone, email, photo", "Settings and alerts", ...(p.extraGoes || []), ...(complaintLine(p.check) || [])];
  const stays = ["Trips", "Pay", "Fuel", "Tolls"];
  const initials = (p.who || "")
    .split("·")[0]
    .trim()
    .split(/\s+/)
    .map((n) => n[0] || "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <DialogPrimitive.Root open={p.open} onOpenChange={(o) => (o ? p.onOpenChange(true) : p.close())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm" />
        <DialogPrimitive.Content
          data-testid="delete-account-dialog"
          onEscapeKeyDown={(e) => deleting && e.preventDefault()}
          onPointerDownOutside={(e) => deleting && e.preventDefault()}
          className="ck-canvas fixed inset-0 z-[101] flex h-[100dvh] w-full flex-col outline-none sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[90vh] sm:w-[calc(100%-2rem)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border sm:border-[var(--ck-glass-border)]"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="flex justify-end px-3 pt-3">
            <button
              type="button"
              onClick={p.close}
              disabled={deleting}
              className="inline-flex h-12 w-12 items-center justify-center rounded-full ck-text disabled:opacity-40"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 pb-4">
            <div className="flex flex-col items-center gap-3 text-center">
              <span className="inline-flex h-16 w-16 items-center justify-center rounded-full border border-[var(--ck-danger-border)] text-[var(--ck-danger)]">
                <AlertTriangle className="h-7 w-7" aria-hidden />
              </span>
              <DialogPrimitive.Title className="ck-head text-[28px] font-bold leading-tight ck-text">
                {step === "blocked" ? handOver(p.check) : "Delete your account?"}
              </DialogPrimitive.Title>
              {step === "info" ? (
                <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--ck-danger-border)] px-3 text-[14px] font-medium text-[var(--ck-danger)]">
                  <CircleAlert className="h-4 w-4" aria-hidden /> Can&apos;t be undone
                </span>
              ) : null}
            </div>

            {step === "checking" ? (
              <div className="flex flex-col items-center gap-3 py-10 text-[15px] ck-muted" role="status">
                <Loader2 className="h-6 w-6 animate-spin ck-accent" />
                Checking your account…
              </div>
            ) : null}

            {step === "check_failed" ? (
              <p className="mt-6 rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-center text-[15px] text-[var(--ck-danger)]" role="alert">
                {p.error}
              </p>
            ) : null}

            {step === "blocked" ? (
              <div className="mt-6 space-y-3 text-[15px] ck-text" role="alert">
                <DialogPrimitive.Description>
                  {p.check?.blocker === "car_at_shop" ? (
                    <>Your car is at <strong>{p.check.order?.shop || "a shop"}</strong>. Open Roam Plug and say you have it back. Nothing has been changed.</>
                  ) : p.check?.blocker === "last_plug_owner" ? (
                    <>You&apos;re the only owner of <strong>Roam Plug Admin</strong>. Make someone else an owner first. Nothing has been changed.</>
                  ) : p.check?.blocker === "last_partner_owner" ? (
                    <>
                      You&apos;re the only owner of <strong>{p.check.company?.name || "a business"}</strong>. Make someone else an
                      owner first, or close the business in Roam Plug Partners. Nothing has been changed.
                    </>
                  ) : (
                    <>
                      You own <strong>{p.check?.company?.name || "a company"}</strong>. Hand it to another staff member, or
                      contact us to close it. Nothing has been changed.
                    </>
                  )}
                </DialogPrimitive.Description>
              </div>
            ) : null}

            {step === "info" || step === "confirm" ? (
              <div className="mt-6 space-y-5">
                <DialogPrimitive.Description className="text-center text-[15px] ck-muted">
                  This deletes your Roam account in every Roam app.
                </DialogPrimitive.Description>
                <div className="grid grid-cols-2 gap-3">
                  <section className="rounded-2xl border border-[var(--ck-raised-border)] p-4">
                    <h3 className="mb-2 text-[15px] font-semibold text-[var(--ck-danger)]">Goes</h3>
                    <ul className="space-y-2 text-[14px] ck-text">
                      {goes.map((line) => (
                        <li key={line} className="flex gap-2">
                          <Minus className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ck-danger)]" aria-hidden />
                          {line}
                        </li>
                      ))}
                    </ul>
                  </section>
                  <section className="rounded-2xl border border-[var(--ck-raised-border)] p-4">
                    <h3 className="mb-2 text-[15px] font-semibold ck-accent">Stays with your fleet</h3>
                    <ul className="space-y-2 text-[14px] ck-text">
                      {stays.map((line) => (
                        <li key={line} className="flex gap-2">
                          <Lock className="mt-0.5 h-4 w-4 shrink-0 ck-accent" aria-hidden />
                          {line}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[13px] ck-muted">Kept by law. You won&apos;t see them.</p>
                  </section>
                </div>
                {p.who ? (
                  <div className="flex min-h-14 items-center gap-3 rounded-2xl border border-[var(--ck-raised-border)] px-4">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ck-mint)] text-[14px] font-bold ck-accent">
                      {initials}
                    </span>
                    <span className="min-w-0 truncate text-[16px] ck-text">{p.who}</span>
                  </div>
                ) : null}
                <label className="block">
                  <span className="mb-2 block text-[15px] ck-muted">Type DELETE to confirm</span>
                  <input
                    value={p.word}
                    onChange={(e) => p.setWord(e.target.value)}
                    disabled={deleting}
                    placeholder="DELETE"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-14 w-full rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 text-[17px] tracking-widest ck-text outline-none placeholder:text-[var(--ck-helper)] focus:border-[var(--ck-danger-border)]"
                    data-testid="delete-account-word"
                  />
                </label>
                {p.needsApple ? (
                  <div className="space-y-3 rounded-2xl border border-[var(--ck-raised-border)] p-4 text-[15px] ck-text">
                    <p>You signed in with Apple. Confirm with Apple so Roam is removed from your Apple ID too.</p>
                    <button
                      type="button"
                      onClick={() => void p.askApple()}
                      disabled={deleting || Boolean(p.apple)}
                      className="ck-btn ck-btn-secondary w-full gap-2"
                    >
                      {p.apple ? <Check className="h-4 w-4" /> : null}
                      {p.apple ? "Confirmed with Apple" : "Confirm with Apple"}
                    </button>
                  </div>
                ) : null}
                {p.error ? (
                  <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
                    {p.error}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div
            className="flex flex-col gap-3 border-t border-[var(--ck-glass-border)] px-5 pt-3"
            style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
          >
            {step === "checking" ? (
              <button type="button" onClick={p.close} className="ck-btn ck-btn-secondary w-full">
                Cancel
              </button>
            ) : null}
            {step === "check_failed" ? (
              <>
                <button type="button" onClick={p.close} className="ck-btn ck-btn-secondary w-full">
                  Close
                </button>
                <button type="button" onClick={() => void p.runCheck()} className="ck-btn ck-btn-primary w-full">
                  Try again
                </button>
              </>
            ) : null}
            {step === "blocked" ? (
              <>
                <a href={p.contactHref} className="ck-btn ck-btn-secondary w-full">
                  Contact us
                </a>
                <button type="button" onClick={p.close} className="ck-btn ck-btn-primary w-full">
                  Close
                </button>
              </>
            ) : null}
            {step === "info" || step === "confirm" ? (
              <>
                <button type="button" onClick={p.close} disabled={deleting} className="ck-btn ck-btn-secondary w-full">
                  Keep my account
                </button>
                <button
                  type="button"
                  onClick={() => void p.doDelete()}
                  disabled={!p.canPressDelete}
                  className="ck-btn ck-btn-danger w-full gap-2"
                  data-testid="delete-account-confirm"
                >
                  {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {deleting ? "Deleting…" : "Delete my account"}
                </button>
                {!p.wordOk ? <p className="text-center text-[14px] ck-muted">Enter DELETE.</p> : null}
              </>
            ) : null}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const baseBtn =
  "inline-flex h-12 min-w-[44px] items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold transition-colors disabled:cursor-not-allowed";
const primaryBtn = cn(baseBtn, "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200");
const secondaryBtn = cn(
  baseBtn,
  "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800",
);
const dangerOutlineBtn = cn(
  baseBtn,
  "border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950",
);
const dangerBtn = cn(baseBtn, "bg-rose-600 text-white hover:bg-rose-700 disabled:bg-rose-300 dark:disabled:bg-rose-900");
const plainBtn = { primary: primaryBtn, secondary: secondaryBtn, dangerOutline: dangerOutlineBtn, danger: dangerBtn };

/** Roam Fleet look: 52px on phones, 48px from sm up, 14px corners, Roam dusk gradient primary. */
const fleetBase =
  "inline-flex h-[52px] min-w-[44px] items-center justify-center gap-2 rounded-[14px] px-5 text-[15px] font-semibold transition disabled:cursor-not-allowed sm:h-12";
const fleetBtn = {
  primary: cn(
    fleetBase,
    "bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:brightness-110",
  ),
  secondary: cn(
    fleetBase,
    "border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800",
  ),
  dangerOutline: cn(
    fleetBase,
    "border-[1.5px] border-[#f43f5e] bg-white text-[#e11d48] hover:bg-[#fff1f2] dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950",
  ),
  danger: cn(fleetBase, "bg-[#e11d48] text-white hover:bg-[#be123c] disabled:bg-[#fda4af]"),
};

/** Banner on the sign-in screen right after a deletion. Mount once at the app root. */
export function AccountDeletedNotice({ className, look }: { className?: string; look?: "roam-fleet" }) {
  const fleet = look === "roam-fleet";
  const [show, setShow] = React.useState(false);
  React.useEffect(() => {
    const pick = () => {
      try {
        if (sessionStorage.getItem(ACCOUNT_DELETED_FLAG) === "1") {
          sessionStorage.removeItem(ACCOUNT_DELETED_FLAG);
          setShow(true);
        }
      } catch {
        setShow(true);
      }
    };
    pick();
    window.addEventListener(ACCOUNT_DELETED_FLAG, pick);
    return () => window.removeEventListener(ACCOUNT_DELETED_FLAG, pick);
  }, []);
  React.useEffect(() => {
    if (!show) return;
    const t = window.setTimeout(() => setShow(false), 10_000);
    return () => window.clearTimeout(t);
  }, [show]);
  if (!show) return null;
  return (
    <div
      role="status"
      data-testid="account-deleted-notice"
      className={cn(
        "fixed inset-x-3 z-[200] mx-auto flex max-w-md items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg",
        fleet &&
          "max-w-[440px] rounded-[20px] border border-[#d1fae5] bg-white text-[15px] font-semibold text-[#0b1026] shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)]",
        className,
      )}
      style={{ top: "calc(env(safe-area-inset-top, 0px) + 0.75rem)" }}
    >
      {fleet ? (
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#d1fae5]" aria-hidden>
          <Check className="h-5 w-5 text-[#059669]" />
        </span>
      ) : (
        <Check className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden />
      )}
      <span className="flex-1">Your account is deleted.</span>
      <button
        type="button"
        onClick={() => setShow(false)}
        className={cn("inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10", fleet && "hover:bg-[#f1f5f9]")}
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
