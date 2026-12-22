import { useState } from 'react';
import { Info, AlertTriangle, AlertCircle } from 'lucide-react';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { useAlert } from '../frame/alertsStore';

interface Announcement {
  message: string;
  type: 'info' | 'warning' | 'critical';
  dismissible: boolean;
}

const LOOK = {
  info: { tone: 'info', icon: Info },
  warning: { tone: 'gold', icon: AlertTriangle },
  critical: { tone: 'danger', icon: AlertCircle },
} as const;

async function readAnnouncement(): Promise<{ announcement: Announcement | null }> {
  const res = await fetch(`${API_ENDPOINTS.admin}/platform-status`, { headers: supabaseAnonFunctionHeaders() });
  if (!res.ok) throw new Error('platform-status ' + res.status);
  const data = await res.json();
  return { announcement: data?.announcement ?? null };
}

/** The message from Roam, shown in the bell. */
export function useAnnouncementAlert() {
  // Driver offline L5 (G2-18): the last message received is kept 2 days; dismiss stays on this phone.
  const block = useSavedBlock<{ announcement: Announcement | null }>({
    screen: 'announcement',
    org: useSavedBlockOrg(),
    maxAgeMs: 2 * DAYS,
    fetcher: readAnnouncement,
  });
  const announcement = block.state === 'live' || block.state === 'saved' ? block.data?.announcement ?? null : null;
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('announcement_dismissed') === 'true');
  const look = announcement ? LOOK[announcement.type] ?? LOOK.info : LOOK.info;
  useAlert(
    'announcement',
    announcement && !dismissed
      ? {
          ...look,
          order: 0,
          title: announcement.message,
          testId: 'announcement-banner',
          onDismiss: announcement.dismissible
            ? () => {
                sessionStorage.setItem('announcement_dismissed', 'true');
                setDismissed(true);
              }
            : undefined,
        }
      : null,
  );
}
