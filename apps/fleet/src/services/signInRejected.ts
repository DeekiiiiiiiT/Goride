/** Fired when the server answers 401 "sign-in required"; AuthContext then re-checks the sign-in. */
export const SIGN_IN_REJECTED_EVENT = 'fleet-sign-in-rejected';

export function noteSignInRejected(response: Response): void {
  if (response.status !== 401 || typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SIGN_IN_REJECTED_EVENT));
}
