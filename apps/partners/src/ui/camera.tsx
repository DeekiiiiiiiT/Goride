import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, messageOf, newKey } from '../lib/api';
import { canScan, useOnline, usePhone } from '../lib/device';
import { useFind, useKept } from '../lib/offline';
import { loadReader, makeSightings, MAX_CODE, readerReady, spellings } from '../lib/scan';
import { useBusiness } from '../lib/session';
import type { Item } from '../lib/types';
import { Button, cx, Icon, PartTile, RoundButton, Spinner } from './kit';
import { isOnline } from '../lib/link';
import { isApp, openPhoneSettings } from '../lib/phone';

/** What happened to a part when the camera stays open for the next one. */
export type Said = { bad?: boolean; item: string; title: string; text?: string };

/** The camera is a step in the browser's history on top of the page or sheet, so Back closes only it. */
export function useCamera() {
  const loc = useLocation(); const nav = useNavigate(); const id = useRef(''); id.current ||= newKey();
  const on = (loc.state as { camera?: string } | null)?.camera === id.current;
  const mine = () => (window.history.state?.usr as { camera?: string } | null)?.camera === id.current;
  const show = useCallback(() => { if (!mine()) nav(window.location.pathname + window.location.search, { state: { ...(window.history.state?.usr ?? {}), camera: id.current } }); }, [nav]);
  const leaving = useRef(false); useEffect(() => { if (on) leaving.current = false; }, [on]);
  const hide = useCallback(() => { if (mine() && !leaving.current) { leaving.current = true; nav(-1); } }, [nav]);
  useEffect(() => hide, [hide]); // its box went away (the phone was turned): take the step out, or the next Back does nothing
  return { on, show, hide };
}
export function CameraButton({ onClick, className }: { onClick: () => void; className?: string }) {
  if (!canScan()) return null;
  return (
    <button type="button" aria-label="Scan with the camera" title="Scan with the camera" onClick={onClick} className={cx('grid h-12 w-12 place-items-center rounded-full', className)}>
      <span className="grid h-10 w-10 place-items-center rounded-full border border-primary/50 bg-primary/15 text-primary"><Icon name="photo_camera" size={22} /></span>
    </button>
  );
}

type Trouble = 'blocked' | 'no-camera' | 'no-reader';
type Result = { is: 'checking' } | { is: 'said'; said: Said } | { is: 'none'; code: string } | { is: 'failed'; code: string; message: string };
type Props = {
  /** Where "Type the code" puts the cursor. */ box: RefObject<HTMLInputElement | null>;
  onClose: () => void; /** Close to type instead, when that differs from closing. */ onType?: () => void;
  /** Just the code, nothing looked up. */ onCode?: (code: string) => void;
  /** The exact part. An answer keeps the camera open and is shown. */ shop?: string | null; onItem?: (i: Item) => Said | void | Promise<Said | void>; /** In place of what it says: the caller's own box. */ extra?: ReactNode; many?: boolean;
  /** Selling: this device's own list answers when there's no connection. */ offline?: boolean;
  onSearch?: (code: string) => void; onAdd?: (code: string) => void;
};
const LONG = 1280; // plenty for a barcode, light enough for an older phone

export function Camera({ box, onClose, onType, onCode, shop = null, onItem, extra, many, offline = false, onSearch, onAdd }: Props) {
  const phone = usePhone(); const online = useOnline(); const { path } = useBusiness(); const look = useFind(offline); const { ready: kept } = useKept();
  const video = useRef<HTMLVideoElement>(null); const typing = useRef(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null); const [live, setLive] = useState(false); const [asking, setAsking] = useState(false); const [reading, setReading] = useState(readerReady);
  const [result, setResult] = useState<Result | null>(null); const [slow, setSlow] = useState(false);
  const [light, setLight] = useState<boolean | null>(null); const track = useRef<MediaStreamTrack | null>(null);
  const [again, setAgain] = useState(0); const [awake, setAwake] = useState(!document.hidden);
  // A lookup needs the connection, or the list this device keeps; both need the reader, which is kept too once it was here.
  const cut = !online && !(reading && (onCode || (offline && kept)));
  const stopped = result?.is === 'none' || result?.is === 'failed' || cut;

  useEffect(() => { const on = () => setAwake(!document.hidden); document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on); }, []);

  // The picture: on while this is on screen, off the moment it isn't.
  useEffect(() => {
    if (!awake) return;
    let gone = false; let stream: MediaStream | null = null; setTrouble((t) => (t === 'no-reader' ? t : null)); setAsking(false);
    void navigator.permissions?.query({ name: 'camera' as PermissionName }).then((p) => { if (!gone && p.state === 'prompt') setAsking(true); }).catch(() => undefined); // not every browser can say
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }).then(async (s) => {
      if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; const t = s.getVideoTracks()[0]; track.current = t;
      t.addEventListener('ended', () => { if (!gone) { setLive(false); setTrouble('no-camera'); } });
      if ((t.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setLight(false);
      const v = video.current!; v.srcObject = s; await v.play(); if (!gone) setLive(true);
    }).catch((e: unknown) => {
      if (gone) return; stream?.getTracks().forEach((t) => t.stop());
      const name = (e as { name?: string } | null)?.name; setTrouble(name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked' : 'no-camera');
    }).finally(() => { if (!gone) setAsking(false); });
    return () => { gone = true; stream?.getTracks().forEach((t) => t.stop()); track.current = null; setLive(false); setLight(null); };
  }, [awake, again]);
  useEffect(() => {
    if (reading || (!online && !isApp && !navigator.serviceWorker?.controller)) return;
    let gone = false;
    loadReader().then(() => { if (!gone) { setReading(true); setTrouble((t) => (t === 'no-reader' ? null : t)); } }, () => { if (!gone && isOnline()) setTrouble((t) => t ?? 'no-reader'); });
    return () => { gone = true; };
  }, [reading, online, again]);

  // One answer at a time; one that comes after closing is dropped.
  const run = useRef(0); const seen = useRef(makeSightings()); const busy = useRef(false);
  useEffect(() => () => { run.current++; }, []);
  const find = async (code: string): Promise<Item | null> => {
    for (const q of spellings(code)) {
      const r = await look(q, shop);
      // A short code can match many parts by name, and the exact one isn't always among the first 8.
      if (r.exactId) return r.items.find((i) => i.id === r.exactId) ?? api<Item>(path(`/stock/${r.exactId}`));
    }
    return null;
  };
  const take = async (code: string) => {
    if (code.length > MAX_CODE) { setResult({ is: 'none', code }); return; }
    if (onCode) { navigator.vibrate?.(60); onCode(code); return; }
    const mine = ++run.current; busy.current = true; setResult({ is: 'checking' });
    try {
      const hit = await find(code); if (mine !== run.current) return;
      if (!hit) { setResult({ is: 'none', code }); return; }
      // Only an answer that takes time is waited for: one that closes the camera still buzzes.
      let said = onItem?.(hit); if (said instanceof Promise) { said = await said; if (mine !== run.current) return; }
      if (!said?.bad) navigator.vibrate?.(60);
      setResult(said ? { is: 'said', said } : null);
    } catch (e) { if (mine === run.current) setResult({ is: 'failed', code, message: messageOf(e) }); } finally { if (mine === run.current) busy.current = false; }
  };
  const takeNow = useRef(take); takeNow.current = take;

  const looking = live && reading && !stopped && !trouble;
  // Reading goes on behind a message, only to know what's still in view: one look must never count twice.
  const reads = live && reading && !trouble; const waiting = useRef(false); waiting.current = stopped;
  useEffect(() => {
    if (!reads) return;
    let gone = false; let timer = 0; let before = ''; const canvas = document.createElement('canvas'); const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    const see = async () => {
      const v = video.current;
      if (v?.videoWidth && v.clientWidth) {
        // Only what's on screen: the picture is cropped to fill its space.
        const fit = Math.max(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight); const w = v.clientWidth / fit; const h = v.clientHeight / fit; const small = Math.min(1, LONG / Math.max(w, h));
        canvas.width = Math.round(w * small); canvas.height = Math.round(h * small);
        pen.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
        const codes = await (await loadReader())(pen.getImageData(0, 0, canvas.width, canvas.height)).catch(() => [] as string[]);
        if (gone) return;
        const now = Date.now(); const first = codes[0] ?? '';
        // Read the same twice in a row: half a barcode can look like a shorter one.
        if (first && first === before && !busy.current && !waiting.current && seen.current.isNew(first, now)) void takeNow.current(first);
        for (const c of codes) seen.current.touch(c, now);
        before = first;
      }
      if (!gone) timer = window.setTimeout(() => void see(), 90);
    };
    void see();
    return () => { gone = true; clearTimeout(timer); };
  }, [reads]);
  useEffect(() => { setSlow(false); if (!looking || result?.is === 'checking') return; const id = setTimeout(() => setSlow(true), 10000); return () => clearTimeout(id); }, [looking, result]);

  const type = () => { typing.current = true; (onType ?? onClose)(); };
  const retry = () => { setTrouble(null); setAgain((n) => n + 1); };
  const scanAgain = () => setResult(null); // the code that didn't match counts again only once it has left the picture, so there's time to move
  const flash = () => { const on = !light; void track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).then(() => setLight(on)).catch(() => setLight(null)); };
  const typeButton = (look?: 'primary') => <Button look={look} icon="keyboard" onClick={type}>Type the code</Button>;
  const shorter = (c: string) => (c.length > 40 ? `${c.slice(0, 40)}…` : c);

  const panel: ReactNode = cut ? <Panel icon="wifi_off" title="You're offline" text="Scanning needs a connection.">{typeButton('primary')}</Panel>
    : trouble === 'blocked' ? <Panel icon="no_photography" bad title="The camera is blocked" text={isApp ? "Allow the camera in your phone's settings." : "Allow it in your phone's settings for this site."}>{isApp ? <Button look="primary" icon="settings" onClick={() => void openPhoneSettings('app')}>Open settings</Button> : null}{typeButton(isApp ? undefined : 'primary')}</Panel>
    : trouble ? <Panel icon={trouble === 'no-reader' ? 'cloud_off' : 'videocam_off'} bad title={trouble === 'no-reader' ? "The scanner didn't load" : "We couldn't start the camera"}><Button look="primary" icon="refresh" onClick={retry}>Try again</Button>{typeButton()}</Panel>
    : result?.is === 'none' ? (
      <Panel icon="barcode_scanner" ask title="No match" text={shorter(result.code)}>
        <Button look="primary" icon="qr_code_scanner" onClick={scanAgain}>Scan again</Button>
        {result.code.length > MAX_CODE || !onSearch ? typeButton() : <Button icon="search" onClick={() => onSearch(result.code)}>Search stock</Button>}
        {onAdd && result.code.length <= MAX_CODE ? <Button icon="add" onClick={() => onAdd(result.code)}>Add item</Button> : null}
      </Panel>)
    : result?.is === 'failed' ? <Panel icon="cloud_off" bad title="Couldn't check that code" text={result.message}><Button look="primary" icon="refresh" onClick={() => void take(result.code)}>Try again</Button>{typeButton()}</Panel>
    : many || result?.is === 'said' || slow ? (
      <div className="flex flex-col gap-3 p-4">
        {result?.is === 'said' ? (
          <div className={cx('flex items-center gap-3 rounded-card border bg-surface p-3', result.said.bad ? 'border-warning' : 'border-success')}>
            <PartTile name={result.said.item} /><span className="min-w-0 flex-1"><span className="block font-semibold">{result.said.title}</span>{result.said.text ? <span className="block text-[13px] text-muted">{result.said.text}</span> : null}</span>
            <Icon name={result.said.bad ? 'warning' : 'check_circle'} size={24} className={result.said.bad ? 'text-warning' : 'text-success'} />
          </div>) : extra}
        {slow ? typeButton() : null}{many ? <Button look="primary" onClick={onClose}>Done</Button> : null}
      </div>) : null;
  const hint = trouble || stopped ? '' : !live ? (asking ? 'Allow the camera to scan' : 'Starting the camera…') : !reading ? 'Starting the camera…' : result?.is === 'checking' ? 'Checking…' : slow ? 'Hold still, move closer, or type the code' : 'Point at the barcode';
  const edge = cx('absolute h-9 w-9', looking ? 'border-[#22d3ee] drop-shadow-[0_0_6px_#22d3ee]' : 'border-[#7d8ba3]');
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fade-in fixed inset-0 z-[60] bg-overlay backdrop-blur-[3px]" />
        <Dialog.Content aria-describedby={undefined} data-camera onInteractOutside={(e) => { if ((e.target as HTMLElement).closest?.('[data-toast]')) e.preventDefault(); }}
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} onCloseAutoFocus={(e) => { if (typing.current) { e.preventDefault(); box.current?.focus(); } }}
          className={cx('fixed z-[60] flex flex-col overflow-hidden bg-canvas focus:outline-none', phone ? 'fade-in inset-0' : 'dialog-in left-1/2 top-1/2 h-[min(820px,90dvh)] w-[calc(100vw-48px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-[20px] border border-line shadow-[var(--app-shadow-raised)]')}>
          <header className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 pb-3 pt-[max(12px,var(--safe-t))]">
            <Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close>
            <Dialog.Title className="min-w-0 flex-1 text-center !text-[18px]">Scan a barcode</Dialog.Title>
            {light === null ? <span className="w-12" /> : <RoundButton icon={light ? 'flashlight_off' : 'flashlight_on'} label={light ? 'Turn the light off' : 'Turn the light on'} aria-pressed={light} onClick={flash} />}
          </header>
          <div className="relative min-h-0 flex-1 overflow-hidden bg-[#02060f]">
            <video ref={video} muted playsInline aria-hidden="true" className={cx('absolute inset-0 h-full w-full object-cover transition-opacity', !live ? 'opacity-0' : looking ? 'opacity-100' : 'opacity-30')} />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6">
              <div aria-hidden="true" className="relative h-[180px] max-h-[50%] w-full max-w-[310px]">
                <span className={cx(edge, 'left-0 top-0 rounded-tl-2xl border-l-[3px] border-t-[3px]')} /><span className={cx(edge, 'right-0 top-0 rounded-tr-2xl border-r-[3px] border-t-[3px]')} />
                <span className={cx(edge, 'bottom-0 left-0 rounded-bl-2xl border-b-[3px] border-l-[3px]')} /><span className={cx(edge, 'bottom-0 right-0 rounded-br-2xl border-b-[3px] border-r-[3px]')} />
                {looking ? <span className="absolute inset-x-4 top-1/2 h-0.5 bg-[#22d3ee] shadow-[0_0_10px_#22d3ee]" /> : null}
              </div>
              <p role="status" className={cx('flex min-h-8 items-center gap-2 rounded-full px-4 text-center text-[14px] text-[#eaf2ff]', hint && 'bg-[#02060f]/70')}>{result?.is === 'checking' && hint ? <Spinner /> : null}{hint}</p>
            </div>
          </div>
          {panel ? <div aria-live="polite" className="pb-safe relative -mt-6 max-h-[70%] shrink-0 overflow-y-auto rounded-t-[24px] border-t border-line bg-canvas">{panel}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Panel({ icon, title, text, bad, ask, children }: { icon: string; title: string; text?: string; bad?: boolean; ask?: boolean; children: ReactNode }) {
  const c = `var(--app-${bad ? 'danger' : 'warning'})`;
  return (
    <div className="flex flex-col items-center gap-4 px-4 pb-4 pt-6 text-center">
      <span className="relative grid h-14 w-14 place-items-center rounded-full border-2" style={{ borderColor: c, color: c }}><Icon name={icon} size={28} />{ask ? <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-warning text-[12px] font-bold text-canvas">?</span> : null}</span>
      <div><h2>{title}</h2>{text ? <p className="mt-1 text-[14px] text-muted">{text}</p> : null}</div>
      <div className="flex w-full flex-col gap-3">{children}</div>
    </div>
  );
}
