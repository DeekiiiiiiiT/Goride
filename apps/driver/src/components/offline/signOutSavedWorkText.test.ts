import { describe, expect, it } from 'vitest';
import { savedWorkTotal, signOutSheetText } from './signOutSavedWorkText';

describe('sign-out sheet words (plan 4.10)', () => {
  it('matches the Stitch screen with signal', () => {
    const t = signOutSheetText({ waiting: 2, needsLook: 1 }, true);
    expect(t.title).toBe('Sign out?');
    expect(t.body).toBe(
      '3 items are saved on this phone. They stay on this phone and will send the next time you sign in. If you have signal, you can send them first.',
    );
    expect(t.sendFirst).toBe('Send them first');
    expect(t.footer).toBe('Signing out will not delete them.');
  });

  it('one item reads naturally', () => {
    const t = signOutSheetText({ waiting: 1, needsLook: 0 }, true);
    expect(t.body).toBe(
      '1 item is saved on this phone. It stays on this phone and will send the next time you sign in. If you have signal, you can send it first.',
    );
    expect(t.sendFirst).toBe('Send it first');
    expect(t.footer).toBe('Signing out will not delete it.');
  });

  it('with no signal it does not talk about sending first', () => {
    expect(signOutSheetText({ waiting: 2, needsLook: 0 }, false).body).toBe(
      '2 items are saved on this phone. They stay on this phone and will send the next time you sign in.',
    );
  });

  it('never offers to remove anything', () => {
    const all = Object.values(signOutSheetText({ waiting: 4, needsLook: 2 }, true)).join(' ').toLowerCase();
    expect(all).not.toMatch(/remove|discard|clear/);
    expect(all.replace('will not delete', '')).not.toMatch(/delete/);
    expect(savedWorkTotal({ waiting: 4, needsLook: 2 })).toBe(6);
  });
});
