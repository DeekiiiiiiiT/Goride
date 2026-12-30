import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useLocation, useNavigate } from 'react-router-dom';
import { isMine, readQueue } from '../offline';
import { checkForUpdate, saidLater, sayLater, startUpdate, type UpdateOffer } from './appUpdate';
import { sheetDue } from './homeStore';
import { Btn, Icon, Sheet, Tick, useSheet } from './parts';

const ASK_AGAIN_MS = 60 * 60 * 1000;
/** Home asks a new driver to add their vehicle first. Not waited for longer than this. */
const HOME_FIRST_MS = 10_000;
const TITLE = 'A new version is ready';

/**
 * Installed app only: asks to update when the store has a newer version. It shows on Home, with nothing else open and
 * with a signal, so it never lands on a fill, a paper or a trip. A version that's too old is stopped at the door as well.
 */
export function AppUpdateGate() {
  const [offer, setOffer] = useState<UpdateOffer | null>(null); const [later, setLater] = useState(saidLater); const [signal, setSignal] = useState(() => navigator.onLine);
  const { pathname, search, state } = useLocation(); const navigate = useNavigate(); const sheet = useSheet<string>(); const askedAt = useRef(0); const update = useUpdate();

  const ask = useCallback(async () => {
    if (Date.now() - askedAt.current < ASK_AGAIN_MS) return;
    askedAt.current = Date.now();
    const next = await checkForUpdate();
    // Couldn't ask, or updated meanwhile: try again on the next return to the app.
    if (!next) askedAt.current = 0;
    setOffer(next); setLater(saidLater());
  }, []);
  useEffect(() => {
    const on = () => setSignal(navigator.onLine);
    window.addEventListener('online', on); window.addEventListener('offline', on);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', on); };
  }, []);
  useEffect(() => {
    if (!signal || !Capacitor.isNativePlatform()) return undefined;
    void ask();
    const on = () => { if (document.visibilityState === 'visible') void ask(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [ask, signal]);

  const home = pathname === '/home', may = Boolean(offer) && signal;
  const must = useClear(may && offer!.must && (home || pathname === '/welcome'));
  const wanted = may && !offer!.must && home && !later, open = wanted && sheet.open === 'update';
  // The panel is a step in the phone's history like every sheet, so Back closes it. However it's closed, that's Later.
  const clear = useClear(wanted && !sheet.open, true), show = useRef(sheet.show); show.current = sheet.show;
  useEffect(() => { if (clear) show.current('update'); }, [clear]);
  // Taken away without being closed (no signal): its step in the history goes too, so Back isn't spent on nothing.
  const left = home && !wanted && sheet.open === 'update';
  useEffect(() => { if (left) navigate({ pathname, search }, { replace: true, state: { ...(state as object | null), sheet: undefined } }); }, [left, navigate, pathname, search, state]);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && wanted && !sheet.open) { sayLater(); setLater(true); }
    was.current = open;
  }, [open, wanted, sheet.open]);

  if (must) return <MustUpdate update={update} />;
  if (!open) return null;
  return (
    <Sheet title={TITLE} art={<NewStop />} col onClose={() => { if (!update.busy) sheet.close(); }} foot={<>{update.button}<Btn kind="second" onClick={() => { if (!update.busy) sheet.close(); }}>Later</Btn></>}>
      {offer!.whatsNew.length ? <ul className="rp-get news" aria-label="What's new">{offer!.whatsNew.map((line) => <li key={line}><Tick /><b className="rp-name">{line}</b></li>)}</ul> : null}
    </Sheet>
  );
}

/** True once any open sheet is closed, and from then on for as long as it's wanted. `homeFirst`: Home's own first question goes before it. */
function useClear(wanted: boolean, homeFirst = false): boolean {
  const [clear, setClear] = useState(false);
  useEffect(() => {
    if (!wanted) { setClear(false); return undefined; }
    const since = Date.now();
    const look = () => { if (!document.querySelector('[role="dialog"]') && !(homeFirst && sheetDue() && Date.now() - since < HOME_FIRST_MS)) { setClear(true); clearInterval(t); } };
    const t = setInterval(look, 500); look();
    return () => clearInterval(t);
  }, [wanted, homeFirst]);
  return wanted && clear;
}

function useUpdate() {
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false);
  const press = async () => { setBusy(true); setFailed(false); await startUpdate().catch(() => setFailed(true)); setBusy(false); };
  return { busy, button: <>{failed ? <p role="alert">Couldn't open the store. Try again.</p> : null}<Btn busy={busy} onClick={() => { void press(); }}>Update</Btn></> };
}

/** The line runs on to a new stop: the app itself. It draws itself once. */
const NewStop = () => (
  <svg className="rp-art update" viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
    <path d="M-60 146H70C96 146 104 90 130 90H420" stroke="var(--app-border)" strokeWidth="12" strokeLinecap="round" />
    <path className="way" pathLength={1} d="M-60 146H70C96 146 104 90 130 90H180" stroke="#1456f0" strokeWidth="12" strokeLinecap="round" />
    <g fill="#fff" stroke="#1456f0" strokeWidth="5"><circle cx="16" cy="146" r="9" /><circle cx="62" cy="146" r="9" /></g>
    <g fill="var(--app-surface)" stroke="var(--app-border)" strokeWidth="5"><circle cx="298" cy="90" r="9" /><circle cx="344" cy="90" r="9" /></g>
    <g className="here"><rect x="130" y="40" width="100" height="100" rx="28" fill="#fff8f2" stroke="#1456f0" strokeWidth="6" /><image href={`${import.meta.env.BASE_URL}icons/icon-192.png`} x="137" y="47" width="86" height="86" style={{ clipPath: 'inset(0 round 22px)' }} /></g>
  </svg>
);

function MustUpdate({ update }: { update: ReturnType<typeof useUpdate> }) {
  const page = useRef<HTMLDivElement>(null); const kept = readQueue().filter(isMine).length;
  useEffect(() => page.current?.focus(), []);
  return (
    <div ref={page} role="dialog" aria-modal="true" aria-labelledby="must-update" tabIndex={-1} className="rp-must" onKeyDown={(e) => {
      // One button on this screen: Tab stays on it, never on the page behind.
      if (e.key === 'Tab') { e.preventDefault(); page.current?.querySelector('button')?.focus(); }
    }}>
      <main><NewStop /><h1 id="must-update">Update to keep going</h1>{kept ? <p className="rp-kept"><Icon name="check" />{kept === 1 ? '1 saved item stays on this phone' : `${kept} saved items stay on this phone`}</p> : null}</main>
      <footer className="rp-foot col">{update.button}</footer>
    </div>
  );
}
