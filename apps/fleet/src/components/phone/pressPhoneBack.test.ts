// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressPhoneBack } from './pressPhoneBack';

const page = (html: string) => {
  document.body.innerHTML = html;
  const taps: string[] = [];
  document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => taps.push(b.id)));
  return taps;
};
const nav = (current: string) =>
  `<nav>${['home', 'trips'].map((id) => `<button id="nav-${id}" ${id === 'home' ? 'data-home=""' : ''} ${id === current ? 'aria-current="page"' : ''}></button>`).join('')}</nav>`;

describe('the phone Back button', () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('taps the screen Back arrow', () => {
    const taps = page(`<button id="back" aria-label="Back"></button>${nav('trips')}`);
    expect(pressPhoneBack()).toBe(true);
    expect(taps).toEqual(['back']);
  });

  it('goes to Home from another tab, and leaves the app from Home', () => {
    const taps = page(nav('trips'));
    expect(pressPhoneBack()).toBe(true);
    expect(taps).toEqual(['nav-home']);
    const none = page(nav('home'));
    expect(pressPhoneBack()).toBe(false);
    expect(none).toEqual([]);
  });

  it('closes the top sheet with Escape and leaves the screen behind alone', () => {
    const taps = page(`<button id="back" aria-label="Back"></button><div role="dialog" id="top" style="z-index:220"></div><div role="dialog" id="low" style="z-index:60"></div>`);
    const heard: string[] = [];
    document.querySelectorAll('[role=dialog]').forEach((d) => d.addEventListener('keydown', (e) => heard.push(`${d.id}:${(e as KeyboardEvent).key}`)));
    expect(pressPhoneBack()).toBe(true);
    expect(heard).toEqual(['top:Escape']);
    expect(taps).toEqual([]);
  });

  it('leaves the app from a screen that says so, and touches nothing behind it', () => {
    const taps = page(`<button id="back" aria-label="Back"></button><div role="dialog" data-back-leaves=""></div>${nav('trips')}`);
    expect(pressPhoneBack()).toBe(false);
    expect(taps).toEqual([]);
  });

  it('uses the Back arrow of a full-screen dialog', () => {
    const taps = page(`<button id="page" aria-label="Back"></button><div role="dialog"><button id="inside" aria-label="Back"></button></div>`);
    expect(pressPhoneBack()).toBe(true);
    expect(taps).toEqual(['inside']);
  });

  it('taps the Close button of a sheet that has no Back arrow, and not while it is off', () => {
    const taps = page(`<button id="page" aria-label="Back"></button><div role="dialog"><button id="x" aria-label="Close"></button></div>`);
    expect(pressPhoneBack()).toBe(true);
    expect(taps).toEqual(['x']);
    const saving = page(`<button id="page" aria-label="Back"></button><div role="dialog"><button id="x" aria-label="Close" disabled></button></div>`);
    expect(pressPhoneBack()).toBe(true);
    expect(saving).toEqual([]);
  });

  it('does nothing while the "Working…" cover is on top, but still closes a question above it', () => {
    const cover = '<div style="position:fixed;z-index:200" data-busy-cover=""></div>';
    const saving = page(`<button id="page" aria-label="Back"></button><div role="dialog" style="z-index:50"><button id="x" aria-label="Close"></button></div>${cover}${nav('trips')}`);
    expect(pressPhoneBack()).toBe(true);
    expect(saving).toEqual([]);
    const asked = page(`<button id="page" aria-label="Back"></button>${cover}<div role="dialog" style="z-index:250"><button id="x" aria-label="Close"></button></div>`);
    expect(pressPhoneBack()).toBe(true);
    expect(asked).toEqual(['x']);
  });

  it('ignores a sheet that is hidden or closing, and a Back arrow that is off', () => {
    const taps = page(`<div role="dialog" data-state="closed"></div><div role="dialog" hidden></div><button id="back" aria-label="Back" disabled></button>${nav('trips')}`);
    expect(pressPhoneBack()).toBe(true);
    expect(taps).toEqual(['nav-home']);
  });
});
