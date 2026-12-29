import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { alertsAllowed, canAlert, onBackHere, openAlertSettings, turnOnAlerts, type Allowed } from '../phoneAlerts';
import { errText } from './account';
import { Btn, Round, Tile, toast } from './parts';
import { keep, read } from './store';

const LATER = 'plug-alerts-later';
/** Turns on this phone's alerts. In Alert settings it's always there while they're off; elsewhere one tap puts it away for good, and it never shows to someone who said no. */
export function PhoneAlerts({ why = 'See alerts on this phone', settings, style }: { why?: string; settings?: boolean; style?: CSSProperties }) {
  const [allowed, setAllowed] = useState<Allowed | null>(null); const [busy, setBusy] = useState(false); const [later, setLater] = useState(() => read<boolean>(LATER) === true);
  const look = useCallback(async () => { try { setAllowed(await alertsAllowed()); } catch { setAllowed(null); } }, []);
  useEffect(() => { if (!canAlert()) return undefined; void look(); return onBackHere(() => { void look(); }); }, [look]);
  if (!allowed || allowed === 'yes' || (!settings && (later || allowed === 'no'))) return null;
  const putAway = () => { keep(LATER, true); setLater(true); };
  const turnOn = async () => {
    setBusy(true);
    try { const r = await turnOnAlerts(); if (r === 'blocked') putAway(); /* Android lets an app ask twice; here it asks once */ toast(r === 'on' ? 'Alerts are on' : r === 'blocked' ? 'Alerts stay off' : "Alerts don't work on this phone"); } catch (err) { toast(errText(err)); }
    await look(); setBusy(false);
  };
  return (
    <div className="rp-card rp-drive" style={style} role="group" aria-label="Alerts on this phone">
      <Tile look={{ icon: 'mobile-phone', tint: 'blue' }} /><span className="mid"><span className="rp-name">{allowed === 'no' ? 'Alerts are off for this app' : why}</span></span>
      {allowed === 'no' ? <Btn kind="second small" onClick={() => { void openAlertSettings().catch(() => toast("Open your phone's settings to turn them on")); }}>Phone settings</Btn> : <Btn kind="small" busy={busy} onClick={() => { void turnOn(); }}>Turn on</Btn>}
      {settings ? null : <Round icon="close" kind="soft" label="Not now" onClick={putAway} />}
    </div>
  );
}
