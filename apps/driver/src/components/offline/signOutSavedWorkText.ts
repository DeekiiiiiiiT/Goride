/** Words for the sign-out sheet (plan 4.10, Stitch "sign out with items saved on this phone"). */
export interface SavedWorkCounts {
  waiting: number;
  needsLook: number;
}

export function savedWorkTotal(c: SavedWorkCounts): number {
  return c.waiting + c.needsLook;
}

export function signOutSheetText(c: SavedWorkCounts, online: boolean) {
  const n = savedWorkTotal(c);
  const one = n === 1;
  const body = [
    one ? '1 item is saved on this phone.' : `${n} items are saved on this phone.`,
    one
      ? 'It stays on this phone and will send the next time you sign in.'
      : 'They stay on this phone and will send the next time you sign in.',
    online ? (one ? 'If you have signal, you can send it first.' : 'If you have signal, you can send them first.') : null,
  ]
    .filter(Boolean)
    .join(' ');
  return {
    title: 'Sign out?',
    body,
    sendFirst: one ? 'Send it first' : 'Send them first',
    footer: one ? 'Signing out will not delete it.' : 'Signing out will not delete them.',
  };
}
