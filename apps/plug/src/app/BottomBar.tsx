import { useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { useHasCar, setHasCar } from './car';
import { Icon } from './parts';

export type Tab = 'nearby' | 'go' | 'help' | 'vehicle' | 'me';
const TABS: [Tab, string, string, string][] = [['nearby', 'Nearby', 'location_on', '/nearby'], ['go', 'Go', 'route', '/go'], ['help', 'Help', 'support', '/sos'], ['vehicle', 'Vehicle', 'directions_car', '/garage'], ['me', 'Me', 'account_circle', '/me']];
/** Pages that are a tab of their own. */
export const TabPage = ({ tab, name, title, right, ready = true, foot, children }: { tab: Tab; name: string; title: string; right?: ReactNode; ready?: boolean; foot?: ReactNode; children: ReactNode }) => (
  <div className="rp-screen" data-plug-screen={name} data-filled={ready ? '1' : undefined}><header className="rp-top"><h1>{title}</h1>{right}</header><main className="rp-body">{children}</main>{foot ? <footer className="rp-foot over">{foot}</footer> : null}<BottomBar on={tab} /></div>
);
/** The Vehicle tab is there only once a vehicle has been added. */
export function BottomBar({ on }: { on: Tab | null }) {
  const navigate = useNavigate(); const has = useHasCar(); const { signedIn, joined, ready, cutOff } = useAuth();
  useEffect(() => {
    if (ready && !signedIn && !cutOff) setHasCar(false);
    if (signedIn && joined) void plugSend<{ vehicles?: unknown[] }>('/garage', 'GET').then((b) => setHasCar(Boolean(b.vehicles?.length))).catch(() => undefined);
  }, [signedIn, joined, ready, cutOff]);
  return <nav className="rp-tabs" aria-label="Main" data-way-out="tabs">{TABS.filter(([id]) => id !== 'vehicle' || has || on === 'vehicle').map(([id, label, icon, to]) => <button key={id} type="button" aria-current={on === id ? 'page' : undefined} onClick={() => navigate(to)}><Icon name={icon} fill={on === id} />{label}</button>)}</nav>;
}
