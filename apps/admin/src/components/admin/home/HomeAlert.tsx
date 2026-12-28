import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Pause, Shield } from 'lucide-react';
import { noticeText, openResearchSettings, openTrustedSources, useResearchNotices } from '../research-engine/ResearchNoticeBanners';
import { HomeSheet } from './HomeSheet';

/**
 * Open research notices. They never push the page down: a button beside the title on big screens, the bell in the
 * top bar on phones. The bell is only there when something needs you.
 */
export function HomeAlert() {
  const notices = useResearchNotices();
  const [open, setOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById('dv-top-slot')); }, []);

  if (notices.length === 0) return null;
  const [first] = notices;
  const stopped = noticeText(first).tone === 'amber';
  const Icon = stopped ? Pause : Shield;
  const label = notices.length > 1 ? `${notices.length} things need you` : stopped ? 'Research is paused' : 'Research needs a look';
  return (
    <>
      <button type="button" className="dv-btn dv-alert dv-desk" data-testid={`notice-${first.kind}`} onClick={() => setOpen(true)}><Icon size={17} aria-hidden />{label}</button>
      {slot ? createPortal(<button type="button" className="dv-ico dv-alert" aria-label={`Alerts: ${label}`} onClick={() => setOpen(true)}><Bell size={20} aria-hidden /></button>, slot) : null}
      <HomeSheet title="Needs you" open={open} onClose={() => setOpen(false)}>
        {notices.map((notice) => {
          const { text, target } = noticeText(notice);
          return (
            <div key={notice.id} className="dv-notice">
              <p>{text}</p>
              <button type="button" className="dv-btn" onClick={target === 'settings' ? openResearchSettings : openTrustedSources}>
                {target === 'settings' ? 'Open settings' : 'Open trusted sources'}
              </button>
            </div>
          );
        })}
      </HomeSheet>
    </>
  );
}
