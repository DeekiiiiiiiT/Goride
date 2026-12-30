import { useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend, plugSendForm } from '../api';
import { errText, NO_SIGNAL } from './account';
import { NeedsAccount } from './Me';
import { changed } from './mine';
import { Btn, Failed, Icon, Screen, Sheet, Tile, toast, useBack, useSheet, Waiting } from './parts';
import { paperFile, PickBtn } from './photo';
import { useVehicle } from './Vehicle';

/** The maker's ID label on the car, asked for while adding it or later (docs/plans/plug-vehicle-verify.md §5). */
export const LABEL = { icon: 'id-label', tint: 'slate' } as const;
export type Why = 'later' | 'not_found';
type Got = { answer: 'matched' | 'waiting'; id?: string };

const Ring = ({ x, y, r }: { x: number; y: number; r: number }) => <><circle cx={x} cy={y} r={r * 1.45} stroke="#1456f0" strokeOpacity=".25" strokeWidth={r / 4} /><circle cx={x} cy={y} r={r} stroke="#1456f0" strokeWidth={r / 4} /></>;
/** The driver's door open, and the plate on the body beside it. We drive on the left, so it's on the car's right side. */
const OpenDoor = () => (
  <svg viewBox="24 34 290 156" fill="none" aria-hidden="true"><g transform="translate(338 0) scale(-1 1)">
    <ellipse cx="164" cy="177" rx="134" ry="7" fill="#0c1630" fillOpacity=".14" />
    <path d="M40 148V112C40 102 48 94 58 92L95 86L128 54C134 48 142 46 152 46H220C234 46 244 52 252 62L274 92L286 98C294 102 298 110 298 120V148C298 154 294 158 288 158H50C44 158 40 154 40 148Z" fill="#dc2626" />
    <path d="M194 57H218C226 57 233 60 238 67L255 91H194Z" fill="#dbeafe" stroke="#0c1630" strokeWidth="5" strokeLinejoin="round" />
    <path d="M112 90L132 57H178V146H112Z" fill="#0c1630" /><path d="M150 78C150 73 154 70 158 70H165C170 70 173 73 173 78V130H148Z" fill="#2a3857" /><path d="M121 93L134 101" stroke="#8b99b5" strokeWidth="4" strokeLinecap="round" />
    <rect x="176" y="54" width="13" height="96" fill="#991b1b" /><path d="M112 90L66 102V154L112 146Z" fill="#ef4444" stroke="#991b1b" strokeWidth="2" strokeLinejoin="round" /><path d="M112 90L132 58L92 66L66 102Z" fill="#dbeafe" stroke="#991b1b" strokeWidth="2.5" strokeLinejoin="round" /><rect x="76" y="114" width="13" height="5" rx="2.5" fill="#7f1d1d" />
    {[92, 246].map((x) => <g key={x}><circle cx={x} cy="156" r="22" fill="#0c1630" /><circle cx={x} cy="156" r="11" fill="#dbeafe" /><circle cx={x} cy="156" r="4" fill="#46536e" /></g>)}
    <path d="M40 112H47C50 112 52 114 52 117V123C52 126 50 128 47 128H40Z" fill="#fde68a" /><path d="M298 108H292C289 108 287 110 287 113V119C287 122 289 124 292 124H298Z" fill="#fecaca" />
    <rect x="177.5" y="104" width="10" height="17" rx="1.5" fill="#eef2f8" /><path d="M179.5 109H185.500M179.5 112.500H185.500M179.5 116H184" stroke="#46536e" strokeWidth="1.3" /><Ring x={182.5} y={112.5} r={16} />
  </g></svg>
);
const Door = ({ far }: { far?: boolean }) => (
  <svg viewBox="4 12 88 66" fill="none" aria-hidden="true"><g transform={far ? 'translate(96 0) scale(-1 1)' : undefined}>
    <ellipse cx="48" cy="68" rx="36" ry="4" fill="#0c1630" fillOpacity=".14" /><path d="M10 48C10 42 14 38 21 37L31 26C34 23 38 21 43 21H64C69 21 73 24 75 28L82 37C85 38 87 41 87 45V56C87 58 85 60 83 60H13C11 60 10 59 10 57Z" fill="#dc2626" />
    <path d="M54 25H63C66 25 68 26.5 70 29L75 37H54Z" fill="#dbeafe" /><path d="M31 37L39 26H49V57H31Z" fill="#0c1630" /><rect x="49" y="24" width="4" height="34" fill="#991b1b" /><path d="M31 37L18 42V60L31 57Z" fill="#ef4444" stroke="#991b1b" strokeWidth="1.3" strokeLinejoin="round" /><path d="M31 37L39 26L27 29L18 42Z" fill="#dbeafe" stroke="#991b1b" strokeWidth="1.3" strokeLinejoin="round" />
    {[25, 72].map((x) => <g key={x}><circle cx={x} cy="60" r="8" fill="#0c1630" /><circle cx={x} cy="60" r="3.5" fill="#dbeafe" /></g>)}<Ring x={51} y={45} r={6.5} />
  </g></svg>
);
const Bonnet = () => (
  <svg viewBox="4 6 88 72" fill="none" aria-hidden="true">
    <ellipse cx="48" cy="70" rx="36" ry="4" fill="#0c1630" fillOpacity=".14" /><rect x="16" y="54" width="11" height="15" rx="3" fill="#0c1630" /><rect x="69" y="54" width="11" height="15" rx="3" fill="#0c1630" />
    <path d="M23 36L29 13C29.5 11 31 10 33 10H63C65 10 66.5 11 67 13L73 36Z" fill="#ef4444" stroke="#991b1b" strokeWidth="1.5" strokeLinejoin="round" /><path d="M21 34H75V48H21Z" fill="#2a3857" /><rect x="35" y="41" width="26" height="7" rx="2" fill="#8b99b5" /><path d="M28 42L33 20" stroke="#dbe3ee" strokeWidth="2" strokeLinecap="round" />
    <rect x="14" y="45" width="68" height="19" rx="5" fill="#dc2626" /><rect x="34" y="52" width="28" height="7" rx="3" fill="#0c1630" /><rect x="18" y="49" width="11" height="6" rx="2" fill="#fde68a" /><rect x="67" y="49" width="11" height="6" rx="2" fill="#fde68a" /><Ring x={48} y={35} r={6.5} />
  </svg>
);

/** "Finish setting up your car", at the foot of the vehicle's card. */
export const LabelRow = () => {
  const navigate = useNavigate();
  return <button type="button" className="rp-labelrow" onClick={() => navigate('/garage/label')}><Tile look={LABEL} /><b className="rp-name">Finish setting up your car</b><i aria-hidden="true"><Icon name="photo_camera" /></i></button>;
};

type Open = 'where' | 'other' | 'unread';
/** The one screen for the label. `adding` is a step on the way to the odometer; without it, it's opened from the vehicle. */
export function LabelStep({ adding, title, under, back, right, form, used, onUse, onGot, onWhy, onLost }: {
  adding?: boolean; title: string; under?: ReactNode; back: string | (() => void); right?: ReactNode; /** What goes with the photo. */ form: (f: FormData) => void; /** Scanned already. */ used?: boolean; onUse?: () => void;
  /** `sheet`: a sheet is still open over this page. */ onGot: (got: Got, sheet: boolean) => void; onWhy: (why: Why, sheet: boolean) => Promise<void> | void; onLost: (err: unknown) => boolean;
}) {
  const auth = useAuth(); const sheet = useSheet<Open>(); const [busy, setBusy] = useState(false); const [saving, setSaving] = useState<Why | ''>(''); const [error, setError] = useState(''); const tries = useRef(0); const running = useRef<AbortController | null>(null);
  const scan = async (file: File) => {
    if (sheet.open) sheet.close();
    setError('');
    if (!navigator.onLine || auth.cutOff === 'offline') { setError('You need signal to read the label'); return; }
    setBusy(true); const stop = new AbortController(); running.current = stop;
    try {
      const sent = new FormData(); form(sent); let ready: File;
      try { ready = await paperFile(file); } catch { throw new Error("We couldn't open that file. Take a photo instead"); }
      if (ready.size > 8 * 1024 * 1024) throw new Error('That photo is too big');
      sent.append('file', ready);
      const got = await plugSendForm<Got>('/vehicle-label/read', sent, stop.signal);
      if (!stop.signal.aborted) onGot(got, false);
    } catch (err) {
      if (stop.signal.aborted) return;
      const code = (err as { body?: { code?: string } }).body?.code;
      if (code === 'other_car') sheet.show('other');
      else if (code === 'unreadable') { tries.current += 1; if (tries.current >= 2) sheet.show('unread'); else setError("We couldn't read it. Get closer, in good light"); }
      else if (!onLost(err)) setError(errText(err) === NO_SIGNAL ? 'You need signal to read the label' : errText(err));
    } finally { if (running.current === stop) { running.current = null; setBusy(false); } }
  };
  const why = async (w: Why) => { if (saving) return; setSaving(w); setError(''); try { await onWhy(w, Boolean(sheet.open)); } catch (err) { if (sheet.open) sheet.close(); setError(errText(err)); } finally { setSaving(''); } };
  const leave = typeof back === 'string' ? back : () => { running.current?.abort(); back(); };
  const camera = (words: string) => <PickBtn icon="photo_camera" label={words} camera onFile={(file) => { void scan(file); }}>{words}</PickBtn>;
  const cant = <Btn kind="second" busy={saving === 'not_found'} onClick={() => { void why('not_found'); }}>I can't find it</Btn>, later = <Btn kind="second" busy={saving === 'later'} onClick={() => { void why('later'); }}>Do it later</Btn>;
  return (
    <Screen name={adding ? 'add-vehicle-label' : 'vehicle-label'} title={title} back={leave} right={right} under={under} col
      foot={busy ? <Btn busy>Reading it…</Btn> : <>{camera('Take a photo')}{adding ? <div className="rp-grid2">{later}{cant}</div> : cant}</>}>
      <div className={`rp-frame rp-doorframe ${busy ? 'busy' : ''}`}><OpenDoor /></div>
      <div className="rp-labelwords"><h2>Scan the ID label on your car</h2><p>It's a small plate inside the driver's door</p><p className="rp-sub"><Icon name="lock" />We delete the photo once your car is set up</p></div>
      <div role="status" className="sr-only">{busy ? 'Reading it…' : ''}</div>
      {error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}
      {busy ? null : <div className="rp-stack">{used && onUse ? <Btn kind="second wide" icon="check" onClick={onUse}>Use the one I scanned</Btn> : null}<Btn kind="second wide" icon="search" onClick={() => { setError(''); sheet.show('where'); }}>Where else to look</Btn></div>}
      {sheet.open === 'where' ? (
        <Sheet title="Where to look" onClose={sheet.close} col foot={<>{camera('Take a photo')}{cant}</>}>
          <ul className="rp-where">{([["Driver's door", <Door key="d" far />], ["Passenger's door", <Door key="p" />], ['Under the bonnet', <Bonnet key="b" />]] as const).map(([words, art]) => <li key={words} className="rp-card"><span>{art}</span><b>{words}</b></li>)}</ul>
        </Sheet>
      ) : sheet.open ? (
        <Sheet title={sheet.open === 'other' ? 'This label is from another car' : "We couldn't read it"} onClose={sheet.close} col art={<div className="rp-oops"><span><Tile look={LABEL} size="s64" /><i aria-hidden="true">!</i></span></div>}
          foot={<>{camera('Try again')}<Btn kind="second" busy={saving === 'later'} onClick={() => { void why('later'); }}>Do it later</Btn></>}>
          <p className="rp-oopsword">{sheet.open === 'other' ? "It doesn't match your papers" : 'Wipe it clean and get closer'}</p>
        </Sheet>
      ) : null}
    </Screen>
  );
}

/** Opened from Home, the Vehicle page, a part or an alert. The papers are never scanned again. */
export function LabelScreen() {
  const navigate = useNavigate(); const toBack = useBack('/garage'); const got = useVehicle(); const v = got.data?.vehicle || null; const done = useRef(false);
  /** Back to where they came from, past any sheet that's open. */
  const out = (sheet: boolean) => { const by = sheet ? 2 : 1; if (Number(window.history.state?.idx) >= by) navigate(-by); else navigate('/garage', { replace: true }); };
  if (got.out) return <Screen name="vehicle-label" title="ID label" back="/garage"><NeedsAccount at="/garage/label" title="Sign in to see your vehicle" icon="directions_car" /></Screen>;
  if (!v && !got.data) return <Screen name="vehicle-label" title="ID label" back="/garage" ready={got.failed}>{got.failed ? <Failed title="Couldn't load your vehicle" again={got.again} /> : <Waiting rows={2} label="Loading your vehicle" tall={160} />}</Screen>;
  if (!v || (!v.finish && !done.current)) return <Navigate to="/garage" replace />;
  return <LabelStep title="ID label" back={toBack} form={(f) => f.append('vehicleId', v.id)}
    onGot={(answer, sheet) => { done.current = true; changed(); out(sheet); toast(answer.answer === 'matched' ? 'Your car is set up' : "Got it. We'll tell you when your car is ready"); }}
    onWhy={async (why, sheet) => { if (why === 'not_found') { await plugSend('/vehicle-label/later', 'POST', { vehicleId: v.id, why }); changed(); } out(sheet); toast('You can add it any time'); }} onLost={() => false} />;
}
