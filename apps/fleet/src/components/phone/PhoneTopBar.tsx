import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, Check, ChevronDown, CircleCheck, Info, WifiOff, X } from 'lucide-react';
import { BellContent, BellMenu, BellTrigger, useBellClose } from '../layout/BellMenu';
import { useAnnouncement } from '../layout/AnnouncementBanner';
import { MaintenanceBellList, useMaintenanceBell } from '../layout/FleetMaintenanceAlertsMenu';
import { ReconBellList, useCanSeeReconAlerts, useReconBell } from '../layout/ReconAlertsMenu';
import { useOffline } from '../providers/OfflineProvider';
import { MoneyPopup } from '../money/moneyLook';
import { cn } from '../ui/utils';
import { BackIcon, usePhoneShell, type PageAlert } from './PhoneFrame';

/** Phone and tablet top bar: Back when there is one, the screen's name, its small icons, the bell. */
export function PhoneTopBar({ title, onNavigate, children }: { title: string; onNavigate?: (page: string) => void; children?: React.ReactNode }) {
  const shell = usePhoneShell();
  const name = shell.title ?? title;
  const size = name.length > 15 ? 'clamp(14px, 4.4vw, 18px)' : 'clamp(16px, 4.7vw, 20px)';
  const fit = useFitName(name, size);
  return (
    <header className="z-40 shrink-0 border-b border-[#e9ecf5] bg-white pt-[var(--safe-t)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]" data-frame="top">
      <div className={cn('flex h-14 items-center pr-1', shell.onBack ? 'pl-1' : 'pl-4')}>
        {shell.onBack ? <BackIcon onClick={shell.onBack} /> : null}
        <h1 ref={fit} className="min-w-0 flex-1 truncate font-extrabold tracking-tight text-slate-900" style={{ fontSize: size }}>
          {shell.place && !(shell.onBack && shell.place.pages) ? <TitleButton name={name} place={shell.place} /> : name}
        </h1>
        <div ref={shell.slotRefs.search} className="flex shrink-0 items-center" />
        <div ref={shell.slotRefs.actions} className="flex shrink-0 items-center" />
        <div ref={shell.slotRefs.more} className="flex shrink-0 items-center" />
        <TheBell onNavigate={onNavigate} />
        {children}
      </div>
    </header>
  );
}

/** Makes the name a little smaller when the icons beside it leave too little room (down to 82%, then it is cut). */
function useFitName(name: string, size: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const h = ref.current;
    if (!h) return;
    // Exact widths: part of a pixel too wide is enough to cut the name.
    const text = document.createRange();
    const cut = () => [h, ...h.querySelectorAll<HTMLElement>('span')].some((e) => {
      text.selectNodeContents(e);
      return e.clientWidth > 0 && text.getBoundingClientRect().width > e.getBoundingClientRect().width + 0.05;
    });
    const fitIt = () => {
      h.style.fontSize = size;
      for (let share = 97; share >= 82 && cut(); share -= 3) h.style.fontSize = `calc(${size} * ${share / 100})`;
    };
    fitIt();
    const watch = new ResizeObserver(fitIt);
    watch.observe(h);
    return () => watch.disconnect();
  }, [name, size]);
  return ref;
}

/** The screen's name as a button: the pages beside this one, and what this page is for. */
function TitleButton({ name, place }: { name: string; place: NonNullable<ReturnType<typeof usePhoneShell>['place']> }) {
  const [open, setOpen] = useState(false);
  const { pages, help } = open ? place.read() : { pages: undefined, help: undefined };
  const Icon = place.pages ? ChevronDown : Info;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="flex h-12 max-w-full items-center gap-1 rounded-xl text-left">
        <span className="truncate">{name}</span>
        <Icon className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
      </button>
      <MoneyPopup open={open} onOpenChange={setOpen} title={name}>
        <div className="space-y-4" data-testid="title-sheet">
          {help && React.Children.count(help) ? <div className="space-y-2 rounded-2xl bg-indigo-50 p-4 text-[15px] leading-[22px] text-slate-700">{help}</div> : null}
          {pages ? (
            <nav aria-label="Pages" className="space-y-1">
              {pages.items.map((p) => {
                const on = p.id === pages.current;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-current={on ? 'page' : undefined}
                    onClick={() => {
                      setOpen(false);
                      if (!on) pages.onPick(p.id);
                    }}
                    className={cn('flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left text-[16px] font-semibold', on ? 'bg-indigo-50 text-indigo-700' : 'text-slate-800 hover:bg-slate-50')}
                  >
                    {p.label}
                    {on ? <Check className="h-5 w-5 shrink-0" aria-hidden /> : null}
                  </button>
                );
              })}
            </nav>
          ) : null}
        </div>
      </MoneyPopup>
    </>
  );
}

function TheBell({ onNavigate }: { onNavigate?: (page: string) => void }) {
  return useCanSeeReconAlerts() ? <WithRecon onNavigate={onNavigate} /> : <OneBell onNavigate={onNavigate} />;
}
function WithRecon({ onNavigate }: { onNavigate?: (page: string) => void }) {
  return <OneBell onNavigate={onNavigate} recon={useReconBell(onNavigate)} />;
}

/** The one alerts icon (rule 24): notices from Roam, this page's notices, week reconciliation and maintenance. */
function OneBell({ onNavigate, recon }: { onNavigate?: (page: string) => void; recon?: ReturnType<typeof useReconBell> }) {
  const maintenance = useMaintenanceBell((vehicleId) => vehicleId && onNavigate?.('maintenance'));
  const { announcement, dismiss } = useAnnouncement();
  const { alerts } = usePhoneShell();
  const { isOnline } = useOffline();
  const count = (recon?.count ?? 0) + maintenance.badgeCount + (announcement ? 1 : 0) + alerts.filter((a) => a.count !== false).length;
  const Icon = isOnline ? Bell : WifiOff;
  const nothing = !announcement && !alerts.length && !recon?.hasAny && !maintenance.hasAny;
  return (
    <>
      <BellMenu compact onOpenChange={maintenance.onOpenChange}>
        <BellTrigger>
          <button
            type="button"
            data-testid="alerts-bell"
            aria-label={['Alerts', count ? `${count} new` : null, isOnline ? null : 'no signal'].filter(Boolean).join(', ')}
            className="flex h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-full px-2 text-slate-800 hover:bg-slate-100"
          >
            <Icon className={cn('h-[22px] w-[22px] shrink-0', !isOnline && 'text-amber-600')} aria-hidden />
            {count ? (
              // Beside the bell, never on top of it.
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ba1a1a] px-1 text-[12px] font-bold text-white" aria-hidden>
                {count > 99 ? '99+' : count}
              </span>
            ) : null}
          </button>
        </BellTrigger>
        <BellContent title="Alerts" data-testid="alerts-list">
          <SheetHead />
          <div className="space-y-4 px-2">
            {!isOnline ? (
              <p className="flex items-center gap-3 rounded-2xl bg-amber-50 p-4 text-[15px] font-semibold text-amber-900">
                <WifiOff className="h-5 w-5 shrink-0" aria-hidden /> No signal. You see what was last loaded.
              </p>
            ) : null}
            {announcement ? (
              <Notice
                alert={{ id: 'announcement', title: announcement.message, tone: announcement.type === 'critical' ? 'danger' : announcement.type }}
                onDismiss={announcement.dismissible ? dismiss : undefined}
              />
            ) : null}
            {alerts.map((a) => <Notice key={a.id} alert={a} />)}
            {nothing && isOnline ? (
              <div className="flex flex-col items-center gap-3 py-6 text-[16px] font-semibold text-slate-800">
                <CircleCheck className="h-9 w-9 text-emerald-600" aria-hidden /> Nothing new
              </div>
            ) : null}
          </div>
          {recon ? <ReconBellList bell={recon} /> : null}
          <MaintenanceBellList bell={maintenance} />
        </BellContent>
      </BellMenu>
      <Announcer lines={[isOnline ? '' : 'No signal', announcement?.message ?? '', ...alerts.map((a) => a.title)]} />
    </>
  );
}

function SheetHead() {
  const close = useBellClose();
  return (
    <div className="flex items-center justify-between pl-3">
      <p className="text-[20px] font-extrabold tracking-tight text-slate-900">Alerts</p>
      <button type="button" aria-label="Close" onClick={close} className="flex h-12 w-12 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100">
        <X className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}

const LOOK = { info: 'bg-indigo-50 text-indigo-900', warning: 'bg-amber-50 text-amber-900', danger: 'bg-rose-50 text-rose-900' } as const;

function Notice({ alert, onDismiss }: { alert: PageAlert; onDismiss?: () => void }) {
  const close = useBellClose();
  const Icon = alert.tone === 'info' || !alert.tone ? Info : AlertTriangle;
  return (
    <div className={cn('rounded-2xl p-4', LOOK[alert.tone ?? 'info'])}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 text-[15px]">
          <p className="font-semibold">{alert.title}</p>
          {alert.body ? <div className="mt-1 text-[14px]">{alert.body}</div> : null}
        </div>
        {onDismiss ? (
          <button type="button" aria-label="Dismiss announcement" onClick={onDismiss} className="-mr-3 -mt-3 flex h-12 w-12 shrink-0 items-center justify-center">
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </div>
      {alert.onAction && alert.actionLabel ? (
        <button
          type="button"
          onClick={() => {
            close();
            alert.onAction?.();
          }}
          className="mt-3 min-h-12 w-full rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] font-semibold text-slate-900"
        >
          {alert.actionLabel}
        </button>
      ) : null}
    </div>
  );
}

/** Says a new alert or lost signal to screen readers, since nothing changes on the page. */
function Announcer({ lines }: { lines: string[] }) {
  const known = useRef<string[]>([]);
  const [said, setSaid] = useState('');
  const key = lines.filter(Boolean).join('\n');
  useEffect(() => {
    const now = key ? key.split('\n') : [];
    const fresh = now.filter((t) => !known.current.includes(t));
    known.current = now;
    if (fresh.length) setSaid(fresh.join('. '));
    else if (!now.length) setSaid('');
  }, [key]);
  return <p className="sr-only" role="status" aria-live="polite">{said}</p>;
}
