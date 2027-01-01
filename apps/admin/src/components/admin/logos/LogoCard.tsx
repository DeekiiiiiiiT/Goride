import { useRef, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import { LogoTile } from "@roam/roam-shared";
import { Popup } from "@roam/platform-ops-ui";
import { leave, useUnsaved } from "../routes/leave";
import { groupOf, saveLogo, usesText, type Company } from "./logosApi";
import { squareLogo, type Squared } from "./squareLogo";
import { Initials } from "./Initials";
import { useFileDrop } from "./useFileDrop";

/** One company: see its logo big, change it, or take it away. */
export function LogoCard({ company, canWrite, onSaved, onClose }: { company: Company; canWrite: boolean; onSaved: () => Promise<unknown>; onClose: () => void }) {
  const [next, setNext] = useState<Squared | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useUnsaved(Boolean(next));

  const pick = async (file: File) => {
    setError("");
    try { setNext(await squareLogo(file)); } catch (err) { setError((err as Error).message); }
  };
  useFileDrop(canWrite && !busy && !asking ? (files) => void pick(files[0]) : null);
  const save = async (picture: string | null) => {
    setBusy(true);
    setError("");
    try {
      await saveLogo(company, picture);
      await onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const choose = <button type="button" className={`pm-btn${company.logo || next ? "" : " pm-btn-main"}`} disabled={busy} onClick={() => input.current?.click()}><Upload size={18} aria-hidden="true" />{next ? "Choose another" : company.logo ? "Change logo" : "Choose logo"}</button>;

  return (
    <Popup title={company.name} icon={groupOf(company.group).picture} colour={groupOf(company.group).colour} busy={busy} onClose={() => leave(onClose)} footer={!canWrite ? undefined
      : asking ? <><button type="button" className="pm-btn" disabled={busy} onClick={() => setAsking(false)}>Keep it</button><button type="button" className="pm-btn pm-btn-stopmain" disabled={busy} onClick={() => void save(null)}>{busy ? "Removing…" : "Remove logo"}</button></>
      : next ? <>{choose}<button type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={() => void save(next.picture)}>{busy ? "Saving…" : "Save logo"}</button></>
      : <>{company.logo ? <button type="button" className="pm-btn pm-btn-stop" onClick={() => setAsking(true)}><Trash2 size={18} aria-hidden="true" />Remove</button> : null}{choose}</>}>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="lg-file" aria-label="Logo file" tabIndex={-1} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void pick(file); }} />
      <div className="lg-big"><LogoTile src={next?.picture ?? company.logo} size={176}><Initials company={company} big /></LogoTile></div>
      <p className="lg-about">{[groupOf(company.group).one, usesText(company)].filter(Boolean).join(" · ")}</p>
      {asking ? <p>The apps will show {company.name} without a logo.</p> : null}
      {next?.small ? <p className="lg-note">Small picture, so it may look soft</p> : null}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
