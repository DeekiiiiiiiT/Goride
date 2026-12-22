import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ROAM_RECONNECTED_EVENT } from '../../utils/networkReconnect';
import { RideStatusAlerts } from './RideOfflineNote';

type Props = {
  show: boolean;
  rideKey?: string | null;
  ariaLabel: string;
  zIndex?: number;
  children: React.ReactNode;
};

/** Locks viewport and renders edge-to-edge trip UI above shell chrome. */
export function DriverTripFullscreenShell({
  show,
  rideKey,
  ariaLabel,
  zIndex = 150,
  children,
}: Props) {
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    if (!show) return;
    document.documentElement.classList.add('driver-active-trip');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.classList.remove('driver-active-trip');
      document.body.style.overflow = prevOverflow;
    };
  }, [show, rideKey]);

  useEffect(() => {
    if (!show) return;
    const handler = () => {
      setReconnecting(true);
      window.setTimeout(() => setReconnecting(false), 2500);
    };
    window.addEventListener(ROAM_RECONNECTED_EVENT, handler);
    return () => window.removeEventListener(ROAM_RECONNECTED_EVENT, handler);
  }, [show]);

  if (!show) return null;

  return createPortal(
    <div
      className="driver-trip-screen ck-canvas"
      style={{ zIndex }}
      role="region"
      aria-label={ariaLabel}
    >
      <RideStatusAlerts reconnecting={reconnecting} />
      {children}
    </div>,
    document.body,
  );
}
