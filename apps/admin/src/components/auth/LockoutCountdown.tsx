import { useEffect, useRef, useState } from 'react';
import { VaultGate } from '../vault/VaultGate';
import { vault } from '../vault/vaultControl';

/** Too many wrong passwords: the door's ring and the clock count down together, then the form comes back. */
export function LockoutCountdown({ retryAfterSec, onExpired }: { retryAfterSec: number; onExpired: () => void }) {
  const [secondsLeft, setSecondsLeft] = useState(retryAfterSec);
  const expired = useRef(onExpired);
  expired.current = onExpired;

  useEffect(() => {
    // Counted from the clock on the wall, so it stays right when the tab was asleep.
    const until = Date.now() + retryAfterSec * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSecondsLeft(left);
      vault.lockout(left / retryAfterSec);
      if (left === 0) {
        clearInterval(timer);
        expired.current();
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [retryAfterSec]);

  const about = Math.max(1, Math.ceil(retryAfterSec / 60));
  return (
    <VaultGate mood="lockout">
      <div className="dv-mid">
        {/* Read out once; the clock itself would be read out every second. */}
        <span className="dv-sr" role="alert">Too many tries. Try again in about {about} {about === 1 ? 'minute' : 'minutes'}.</span>
        <h1>Locked</h1>
        <p aria-hidden>Too many tries. Try again in</p>
        <div className="dv-clock" aria-hidden data-testid="lockout-clock">
          {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:{String(secondsLeft % 60).padStart(2, '0')}
        </div>
      </div>
    </VaultGate>
  );
}
