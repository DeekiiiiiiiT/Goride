import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { PORTAL_THEME_EVENT, readPortalThemePreference } from '../../hooks/usePortalTheme';
import { prefersStill, vault } from './vaultControl';
import './vault.css';

/**
 * Is there a real graphics card? Without one the browser draws 3D on the processor and freezes the page for seconds.
 * It doesn't always admit that when asked for a fast one, so the card's name is checked too.
 */
function hasGraphicsCard() {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

const VaultRehearsal = lazy(() => import('./VaultRehearsal'));

/**
 * The door behind the sign-in screens and over Dominion while it opens.
 * A drawn, still door shows straight away. The 3D replaces it when it has loaded, or never: the form doesn't care.
 */
export function VaultStage() {
  const phase = useSyncExternalStore(vault.subscribe, vault.phase);
  if (phase === 'off') return null;
  if (phase === 'quiet') return <div className="dv dv-quiet" aria-hidden><span className="dv-spin" /></div>;
  if (phase === 'after') return <div className="dv dv-flash dv-after" aria-hidden />;
  return <Door opening={phase === 'opening'} />;
}

function Door({ opening }: { opening: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  const [rehearse, setRehearse] = useState(false);

  // Signing out starts in the light and settles on the closed door, with or without the 3D.
  useEffect(() => {
    if (vault.isClosing() && !prefersStill()) flash.current?.animate?.([{ opacity: 0.9 }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
  }, []);

  // The form sits on glass over the 3D, and on plain colour over the still door.
  useEffect(() => {
    if (live) document.documentElement.dataset.vault3d = '';
    return () => { delete document.documentElement.dataset.vault3d; };
  }, [live]);

  useEffect(() => {
    let gone = false;
    let tidy = () => {};
    const load = async () => {
      if (!hasGraphicsCard()) return;
      const { createVault } = await import('./vaultScene');
      if (gone || !canvas.current) return;
      const scene = createVault(canvas.current, { still: prefersStill(), onLost: () => { vault.detach(); setLive(false); } });
      const light = () => scene.setLight(!readPortalThemePreference());
      const size = () => scene.resize();
      const move = (e: PointerEvent) => {
        if (e.pointerType === 'mouse') scene.pointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      };
      light();
      window.addEventListener(PORTAL_THEME_EVENT, light);
      window.addEventListener('resize', size);
      window.addEventListener('pointermove', move);
      const paint = flash.current;
      vault.attach(scene, {
        play: (ms) => paint?.animate(
          [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1, offset: 0.84 }, { opacity: 0.9 }],
          { duration: ms, easing: 'ease-out', fill: 'forwards' },
        ),
        stop: () => paint?.getAnimations?.().forEach((a) => a.cancel()),
      });
      setLive(true);
      if (!scene.isStill()) setTimeout(() => !gone && setRehearse(true), 500);
      tidy = () => {
        window.removeEventListener(PORTAL_THEME_EVENT, light);
        window.removeEventListener('resize', size);
        window.removeEventListener('pointermove', move);
        vault.detach();
        scene.dispose();
      };
    };
    // No 3D on this device, or its file didn't load: the drawn door stays.
    load().catch(() => {});
    return () => { gone = true; tidy(); };
  }, []);

  return (
    <div className={`dv dv-stage${live ? ' is-live' : ''}${opening ? ' is-opening' : ''}`} aria-hidden data-testid="vault-stage">
      {rehearse && !opening ? <Suspense fallback={null}><VaultRehearsal onDone={() => setRehearse(false)} /></Suspense> : null}
      <div className="dv-still" />
      <canvas ref={canvas} />
      <div ref={flash} className="dv-flash" />
    </div>
  );
}
