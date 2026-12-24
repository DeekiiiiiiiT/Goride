import React, { useEffect, useRef, useState } from 'react';
import { Car, Loader2, ExternalLink } from 'lucide-react';
import { btn, IconCircle, SCard } from './settingsLook';
import { SettingsHead } from './SettingsHead';
import { cn } from '../ui/utils';
import { useAuth } from '../auth/AuthContext';
import { enableFleetOwnerDriver, fetchFleetOwnerStatus } from '../../services/fleetOwnerAuth';
import { supabase } from '../../utils/supabase/client';
import { toast } from 'sonner';

/** Whether this owner can already drive: null until the server has answered. */
export function useOwnerCanDrive() {
  const { session } = useAuth();
  const [canDrive, setCanDrive] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = session?.access_token;
    if (!token) {
      setChecking(false);
      return;
    }
    void fetchFleetOwnerStatus(token).then(s => {
      setCanDrive(s.canDrive);
      setChecking(false);
    });
  }, [session?.access_token]);

  return { canDrive, setCanDrive, checking };
}

/** `onDone`: there is nothing (more) to turn on. */
export function FleetEnableDriverCard({ onDone }: { onDone?: () => void }) {
  const { session, refreshSession } = useAuth();
  const { canDrive, setCanDrive, checking } = useOwnerCanDrive();
  const [loading, setLoading] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (canDrive) done.current?.();
  }, [canDrive]);

  if (checking || canDrive) return null;

  const handleEnable = async () => {
    const token = session?.access_token;
    if (!token) return;
    setLoading(true);
    try {
      const result = await enableFleetOwnerDriver(token);
      if (!result.success) throw new Error(result.error);
      await refreshSession();
      await supabase.auth.refreshSession();
      setCanDrive(true);
      toast.success('Driver access is on. Sign in to the Roam Driver app with this account.');
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not enable driver access.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SCard>
      <SettingsHead
        title="Drive with Roam Driver"
        icon={
          <IconCircle tone="indigo">
            <Car className="h-5 w-5" />
          </IconCircle>
        }
      >
        Fleet owners can also take trips in the driver app using the same email or phone — like Uber Fleet partners who drive.
      </SettingsHead>
      {/* Phone: gradient main button + full-width second button. Desktop: two quiet buttons side by side. */}
      <div className="flex flex-col gap-3 md:flex-row md:pl-[60px]">
        <button
          type="button"
          className={cn(btn.primary, 'md:hidden')}
          disabled={loading}
          onClick={() => void handleEnable()}
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Car className="h-4 w-4" aria-hidden />}
          {loading ? 'Turning on…' : 'Enable my driver account'}
        </button>
        <button
          type="button"
          className={cn(btn.secondary, 'hidden md:inline-flex')}
          disabled={loading}
          onClick={() => void handleEnable()}
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Car className="h-4 w-4" aria-hidden />}
          {loading ? 'Turning on…' : 'Enable my driver account'}
        </button>
        <a href="https://play.google.com/store/apps/details?id=co.roamenterprise.driver" target="_blank" rel="noopener noreferrer" className={btn.secondary}>
          <ExternalLink className="h-4 w-4" aria-hidden />
          Get the Roam Driver app
        </a>
      </div>
    </SCard>
  );
}
