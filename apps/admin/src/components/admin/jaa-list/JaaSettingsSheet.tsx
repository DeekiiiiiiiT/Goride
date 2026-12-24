// JAA settings (plan §17): the saved login, when to pull, and what to leave out. Owner only.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, EyeOff, X } from "lucide-react";
import { ListSkeleton, LoadError } from "../fuel-kit/FuelKit";
import { forgetLogin, getSettings, saveLogin, saveSettings, type JaaLogin, type JaaSettings } from "./jaaApi";
import { DAYS, fuelOfLabel, tidyWords } from "./jaaFormat";

const LOGIN: Record<JaaLogin, { word: string; b?: string }> = {
  none: { word: "Not saved" },
  unchecked: { word: "Saved, not tried yet", b: "new" },
  ok: { word: "Working", b: "added" },
  refused: { word: "JAA said no", b: "maybe" },
};

export function JaaSettingsSheet({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["jaa-settings"], queryFn: getSettings, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [busy, onClose]);
  return (
    <>
      <div className="fd-overlay" onClick={busy ? undefined : onClose} aria-hidden />
      <section className="fd-sheet" role="dialog" aria-modal="true" aria-labelledby="jl-set-title">
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <h2 id="jl-set-title" className="flex-1 text-2xl font-extrabold">
            JAA settings
          </h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </header>
        {q.data ? (
          <Form s={q.data} busy={busy} setBusy={setBusy} onClose={onClose} onSaved={onSaved} onLogin={() => void q.refetch()} />
        ) : (
          <div className="fd-sheet-body">{q.isError ? <LoadError what="JAA settings" onRetry={() => void q.refetch()} busy={q.isFetching} /> : <ListSkeleton label="Loading JAA settings" rows={3} />}</div>
        )}
      </section>
    </>
  );
}

type FormProps = { s: JaaSettings; busy: boolean; setBusy: (b: boolean) => void; onClose: () => void; onSaved: (message: string) => void; onLogin: () => void };

function Form({ s, busy, setBusy, onClose, onSaved, onLogin }: FormProps) {
  const [on, setOn] = useState(s.schedule_on);
  const [days, setDays] = useState(s.days);
  const [at, setAt] = useState(s.at_time);
  const [tell, setTell] = useState(s.tell_failed);
  const [fuels, setFuels] = useState(s.skip_fuels);
  const [parishes, setParishes] = useState(s.skip_parishes);
  const [companies, setCompanies] = useState(s.skip_companies);
  const [editing, setEditing] = useState(s.login_state === "none" || s.login_state === "refused");
  const [name, setName] = useState(s.username ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // One Save for the whole sheet, so a typed login can't be left behind.
  const typed = editing && (password !== "" || name.trim() !== (s.username ?? ""));
  const none = [
    { all: s.fuels, off: fuels, word: "fuel" },
    { all: s.parishes, off: parishes, word: "parish" },
    { all: s.companies, off: companies, word: "brand" },
  ].find((g) => g.all.length > 0 && g.off.length >= g.all.length);
  const problem = typed && (!name.trim() || !password) ? "Type both the JAA username and password." : on && !days.length ? "Pick at least one day." : !at ? "Pick a time." : none ? `Keep at least one ${none.word}.` : "";
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async () => {
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      if (typed) {
        await saveLogin(name.trim(), password);
        setPassword("");
        setEditing(false);
        onLogin();
      }
      await saveSettings({ schedule_on: on, days: days.length ? days : s.days, at_time: at, skip_fuels: fuels, skip_parishes: parishes, skip_companies: companies, tell_failed: tell });
      onSaved(typed ? "Login saved. Press Get prices to try it." : "Settings saved.");
      setBusy(false);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      setBusy(false);
    }
  };

  return (
    <form
      className="contents"
      autoComplete="off"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="fd-sheet-body space-y-6">
        <Login {...{ s, busy, setBusy, onSaved, onLogin, editing, setEditing, name, setName, password, setPassword }} />

        <fieldset className="space-y-3">
          <legend className="fd-label mb-2">When</legend>
          <Switch label="Get prices by itself" on={on} onChange={setOn} />
          {on ? (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Days">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button key={d} type="button" className="fd-chip" aria-pressed={days.includes(d)} onClick={() => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]))}>
                    {DAYS[d]}
                  </button>
                ))}
              </div>
              <label className="fd-selectrow">
                <span className="font-semibold">Time</span>
                <input type="time" className="jl-time" value={at} onChange={(e) => setAt(e.target.value)} />
              </label>
              {s.login_state === "none" || s.login_state === "refused" ? <p className="jl-note">This starts once a working JAA login is saved.</p> : null}
            </>
          ) : null}
          <Switch label="Tell me on Fuel home if it fails" on={tell} onChange={setTell} />
        </fieldset>

        {s.fuels.length ? (
          <fieldset className="space-y-3">
            <legend className="fd-label mb-2">What to bring in</legend>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Fuels">
              {s.fuels.map((f) => (
                <button key={f} type="button" className="fd-chip" aria-pressed={!fuels.includes(f)} onClick={() => setFuels((x) => flip(x, f))}>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: fuelOfLabel(f)?.colour ?? "#64748b" }} aria-hidden />
                  {fuelOfLabel(f)?.label ?? f}
                </button>
              ))}
            </div>
            <Pick title="Parishes" all={s.parishes} off={parishes} onFlip={(v) => setParishes((x) => flip(x, v))} />
            <Pick title="Brands" all={s.companies} off={companies} onFlip={(v) => setCompanies((x) => flip(x, v))} />
          </fieldset>
        ) : null}
      </div>
      <footer className="fd-sheet-foot flex-wrap">
        {error ? (
          <p className="fx-err w-full" role="alert">
            {error}
          </p>
        ) : null}
        <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="fd-btn fd-btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </footer>
    </form>
  );
}

type LoginProps = Omit<FormProps, "onClose"> & {
  editing: boolean;
  setEditing: (v: boolean) => void;
  name: string;
  setName: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
};
function Login({ s, busy, setBusy, onSaved, onLogin, editing, setEditing, name, setName, password, setPassword }: LoginProps) {
  const saved = s.login_state !== "none";
  const [show, setShow] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await forgetLogin();
      setRemoving(false);
      setName("");
      setPassword("");
      setEditing(true);
      onSaved("Login removed.");
      onLogin();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove the login. Nothing was changed.");
    }
    setBusy(false);
  };
  const state = LOGIN[s.login_state];
  return (
    <div className="space-y-3" role="group" aria-label="JAA login">
      <div className="flex items-center gap-3">
        <span className="fd-label flex-1">JAA login</span>
        <span className="fd-pill jl-badge" data-b={state.b}>
          {state.word}
        </span>
      </div>
      {editing ? (
        <>
          <label className="block">
            <span className="fd-label">Username</span>
            <input className="mt-1 w-full" value={name} maxLength={200} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setName(e.target.value)} />
          </label>
          <div>
            <label className="fd-label" htmlFor="jl-pass">
              Password
            </label>
            <div className="mt-1 flex gap-2">
              <input id="jl-pass" className="min-w-0 flex-1" type={show ? "text" : "password"} value={password} maxLength={200} autoComplete="new-password" spellCheck={false} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="fd-icon-btn" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((v) => !v)}>
                {show ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
          </div>
          <p className="text-sm fd-muted">Kept locked on Roam's server and only ever sent to JAA. Nobody can read it back.</p>
          {saved ? (
            <button
              type="button"
              className="fd-btn fd-btn-secondary w-full"
              disabled={busy}
              onClick={() => {
                setName(s.username ?? "");
                setPassword("");
                setShow(false);
                setEditing(false);
              }}
            >
              Keep the old one
            </button>
          ) : null}
        </>
      ) : (
        <>
          <p className="font-semibold break-words">{s.username}</p>
          {removing ? (
            <div className="space-y-2">
              <p className="jl-note">Remove the login? Prices then have to be uploaded by hand.</p>
              <div className="flex gap-2">
                <button type="button" className="fd-btn fd-btn-secondary flex-1" disabled={busy} onClick={() => setRemoving(false)}>
                  Keep it
                </button>
                <button
                  type="button"
                  className="fd-btn fd-btn-danger-solid flex-1"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  Remove login
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button type="button" className="fd-btn fd-btn-secondary flex-1" disabled={busy} onClick={() => setEditing(true)}>
                Change login
              </button>
              <button type="button" className="fd-btn fd-btn-danger flex-1" disabled={busy} onClick={() => setRemoving(true)}>
                Remove
              </button>
            </div>
          )}
        </>
      )}
      {error ? (
        <p className="fx-err" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="jl-switch" onClick={() => onChange(!on)}>
      <span className="flex-1">{label}</span>
      <i aria-hidden />
    </button>
  );
}

function Pick({ title, all, off, onFlip }: { title: string; all: string[]; off: string[]; onFlip: (v: string) => void }) {
  return (
    <details className="jl-names">
      <summary>
        <span className="flex-1">{title}</span>
        <span className="fd-muted">{off.length ? `${all.length - off.length} of ${all.length}` : "All"}</span>
      </summary>
      <ul className="pb-2">
        {all.map((v) => (
          <li key={v}>
            <label className="jl-pick">
              <input type="checkbox" checked={!off.includes(v)} onChange={() => onFlip(v)} />
              {tidyWords(v)}
            </label>
          </li>
        ))}
      </ul>
    </details>
  );
}
