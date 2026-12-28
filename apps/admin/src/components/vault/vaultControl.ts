/**
 * Decides what the vault door shows. The screens say what is happening ("checking", "refused"); this passes it on
 * to the 3D door once it has loaded. Nothing here signs anyone in, and nothing waits for it.
 *
 *   door     the sign-in door is on screen
 *   quiet    Dominion was already opened in this tab: a reload shows no door, just the page as soon as it is ready
 *   opening  signed in: the door opens over Dominion, which is already there and usable underneath
 *   after    the last of the light fades from Dominion
 *   off      nothing on screen; the 3D is thrown away
 */
import type { VaultLayout, VaultScene } from './vaultScene';

export type VaultPhase = 'door' | 'quiet' | 'opening' | 'after' | 'off';
export type VaultMood = 'locked' | 'half' | 'offline' | 'lockout' | 'resume';

const SEEN_KEY = 'dominion_vault_opened';
/** How long Dominion waits for the 3D before just showing the page (a saved session, first time in this tab). */
const WAIT_FOR_3D_MS = 700;

const seen = {
  get: () => { try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } },
  set: (on: boolean) => { try { if (on) sessionStorage.setItem(SEEN_KEY, '1'); else sessionStorage.removeItem(SEEN_KEY); } catch { /* storage blocked */ } },
};

export const prefersStill = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let phase: VaultPhase = seen.get() ? 'quiet' : 'door';
let mood: VaultMood = 'resume';
let busy = false;
let lockLeft = 1;
let place: VaultLayout | null = null;
let scene: VaultScene | null = null;
let closing = false;
/** A form was shown, so this is a real sign-in and gets the whole opening. */
let formShown = false;
let timers: number[] = [];
let endOpening: (() => void) | null = null;

const listeners = new Set<() => void>();
const setPhase = (next: VaultPhase) => {
  if (phase === next) return;
  phase = next;
  listeners.forEach((tell) => tell());
};

function showMood() {
  if (!scene) return;
  if (mood === 'lockout') scene.lockout(lockLeft);
  else if (mood === 'offline') scene.offline();
  else if (mood === 'half') scene.half();
  else scene.locked();
  if (busy || mood === 'resume') scene.busy();
}

/** The light at the end of the tunnel, painted by VaultStage. */
let playFlash: (ms: number) => void = () => {};
let stopFlash: () => void = () => {};

export const vault = {
  subscribe(tell: () => void) { listeners.add(tell); return () => { listeners.delete(tell); }; },
  phase: () => phase,
  /** Signing out: the door is about to close from the inside. */
  isClosing: () => closing,
  /** A sign-in is under way, not a saved session being picked up. */
  signingIn: () => formShown && phase === 'door',

  /** VaultStage hands over the 3D when it has loaded, and takes it back when it goes. */
  attach(next: VaultScene, flash: { play: (ms: number) => void; stop: () => void }) {
    scene = next;
    playFlash = flash.play;
    stopFlash = flash.stop;
    if (place) scene.layout(place, 0);
    showMood();
    if (closing) scene.close();
    closing = false;
    listeners.forEach((tell) => tell());
  },
  detach() { scene = null; playFlash = () => {}; stopFlash = () => {}; },

  /** A sign-in form is on screen. */
  door() {
    formShown = true;
    if (phase === 'door') return;
    endOpening?.();
    closing = phase !== 'quiet';
    seen.set(false);
    setPhase('door');
  },
  mood(next: VaultMood) {
    if (mood === next) return;
    mood = next;
    showMood();
  },
  busy(on: boolean) {
    if (busy === on) return;
    busy = on;
    if (on) scene?.busy(); else scene?.calm();
  },
  place(next: VaultLayout, first: boolean) { place = next; scene?.layout(next, first ? 0 : 0.6); },
  key() { scene?.key(); },
  focus(on: boolean) { if (mood !== 'offline' && mood !== 'lockout') scene?.focus(on); },
  refuse() { scene?.refuse(); },
  lockout(left: number) { lockLeft = left; if (mood === 'lockout') scene?.lockout(left); },

  /** Dominion is on screen underneath: open the door over it. Any tap or key ends it at once. */
  enter() {
    if (phase !== 'door') { if (phase === 'quiet') setPhase('off'); return; }
    const full = formShown;
    formShown = false;
    seen.set(true);
    if (prefersStill()) { setPhase('off'); return; }
    setPhase('opening');

    const end = () => {
      timers.forEach((t) => clearTimeout(t));
      timers = [];
      removeEventListener('pointerdown', end, true);
      removeEventListener('keydown', end, true);
      endOpening = null;
      stopFlash();
      busy = false;
      mood = 'locked';
      document.documentElement.dataset.vault = 'arrive';
      window.setTimeout(() => { delete document.documentElement.dataset.vault; }, 1200);
      setPhase('after');
      window.setTimeout(() => { if (phase === 'after') setPhase('off'); }, 420);
    };
    endOpening = end;
    const play = () => {
      const ms = scene?.open(!full) ?? 0;
      if (!ms) { end(); return; }
      playFlash(ms);
      timers.push(window.setTimeout(end, ms * 0.985));
    };
    addEventListener('pointerdown', end, true);
    addEventListener('keydown', end, true);
    if (scene) { play(); return; }
    const started = performance.now();
    const wait = () => {
      if (scene) play();
      else if (performance.now() - started > WAIT_FOR_3D_MS) end();
      else timers.push(window.setTimeout(wait, 40));
    };
    wait();
  },
};
