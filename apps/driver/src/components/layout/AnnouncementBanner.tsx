import React, { useState, useEffect } from 'react';
import { Info, AlertTriangle, AlertCircle, X } from 'lucide-react';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { useSignalStatus } from '../../services/offline/signal';

interface Announcement {
  message: string;
  type: 'info' | 'warning' | 'critical';
  dismissible: boolean;
}

// COCKPIT light rail (Stitch home_announcement_light_rail): a thin tinted strip above the top bar.
const STYLE_MAP = {
  info: { tint: 'var(--ck-mint)', icon: Info },
  warning: { tint: 'var(--ck-gold)', icon: AlertTriangle },
  critical: { tint: 'var(--ck-danger)', icon: AlertCircle },
};

async function readAnnouncement(): Promise<{ announcement: Announcement | null }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/platform-status`, { headers: supabaseAnonFunctionHeaders() });
  if (!res.ok) throw new Error('platform-status ' + res.status);
  const data = await res.json();
  return { announcement: data?.announcement ?? null };
}

export function AnnouncementBanner({ preview }: { preview?: boolean }) {
  // Driver offline L5 (G2-18): the last message received is kept 2 days; dismiss stays on this phone.
  const block = useSavedBlock<{ announcement: Announcement | null }>({
    screen: 'announcement',
    org: useSavedBlockOrg(),
    maxAgeMs: 2 * DAYS,
    fetcher: readAnnouncement,
  });
  const announcement = block.state === 'live' || block.state === 'saved' ? block.data?.announcement ?? null : null;
  const offline = useSignalStatus() === 'offline';
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Check if already dismissed this session
    if (sessionStorage.getItem('announcement_dismissed') === 'true') {
      setDismissed(true);
    }
  }, []);

  if (!announcement || dismissed) return null;

  const style = STYLE_MAP[announcement.type];
  const IconComp = style.icon;

  const handleDismiss = () => {
    sessionStorage.setItem('announcement_dismissed', 'true');
    setDismissed(true);
  };

  return (
    <div
      className="relative border-b ck-text"
      style={{
        background: `color-mix(in srgb, ${style.tint} 16%, var(--ck-canvas))`,
        borderColor: `color-mix(in srgb, ${style.tint} 45%, transparent)`,
      }}
      role="status"
      aria-label={offline ? `Offline — ${announcement.message}` : announcement.message}
      data-testid="announcement-banner"
    >
      {preview && (
        <div className="absolute top-0 right-0 bg-black/20 px-2 py-0.5 text-[10px] rounded-bl font-medium">
          PREVIEW — Visible to all users
        </div>
      )}
      <div className="mx-auto flex min-h-12 max-w-lg items-center gap-3 py-1 pl-4 pr-1 sm:max-w-2xl">
        <IconComp className="h-[18px] w-[18px] shrink-0" style={{ color: style.tint }} aria-hidden />
        <p className="flex-1 py-2 text-[13px] font-medium">{announcement.message}</p>
        {announcement.dismissible && (
          <button
            onClick={handleDismiss}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/10"
            aria-label="Dismiss announcement"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
