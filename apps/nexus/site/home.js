import { calm, stage } from './menu.js';
const sections = [...document.querySelectorAll('main section')], hint = Object.assign(document.createElement('div'), { id: 'hint' }); hint.ariaHidden = 'true'; document.body.append(hint);
const top = (i) => sections[i].offsetTop, go = (i, how = calm ? 'instant' : 'smooth') => scrollTo({ top: top(i) + (i && i < 8 ? innerHeight * 0.25 : 0), behavior: how });
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.go))));
/** The page's place as a view number: a section counts as itself while it is held still. */
const view = () => { const y = scrollY, h = innerHeight; let i = 0; while (i < 8 && y >= top(i + 1)) i++; const hold = sections[i].offsetHeight - h, past = y - top(i) - hold; return i >= 8 ? 8 : i + Math.max(0, past) / h; };
const knot = await stage();
if (knot) {
  const { STRANDS } = await import('./strands.js'), words = sections.map((s) => s.firstElementChild);
  // Words that have faded out can't be clicked, but the keyboard still reaches them and moves the page (below). Words taller than the screen fade once their end has been seen.
  const fade = () => words.forEach((w) => { const q = w.getBoundingClientRect(), y = (q.top > 0 ? q.top : Math.min(0, q.bottom - innerHeight)) / innerHeight, o = y < 0 ? Math.max(0, 1 + y * (innerWidth > innerHeight * 1.05 ? 8 : 4.5)) : Math.max(0, Math.min(1, 1.9 - y * 2.2)); w.style.opacity = o; w.classList.toggle('gone', o < 0.05); });
  const follow = () => { knot.go(view()); fade(); }; addEventListener('scroll', follow, { passive: true }); addEventListener('resize', follow); follow(); await knot.show();
  addEventListener('focusin', (e) => requestAnimationFrame(() => { follow(); const i = sections.findIndex((s) => s.contains(e.target)); if (i >= 0 && (Math.abs(view() - i) > 0.3 || words[i].style.opacity < 0.9) && e.target.matches(':focus-visible')) go(i, 'instant'); }));
  addEventListener('pointermove', (e) => { const i = knot.hovered(); hint.style.opacity = i < 0 ? 0 : 1; if (i >= 0) { hint.textContent = STRANDS[i].name; hint.style.transform = `translate(${Math.min(e.clientX + 18, innerWidth - 190)}px, ${e.clientY + 18}px)`; } }, { passive: true });
  addEventListener('click', (e) => { if (e.target.closest('a,button,summary,details,header,footer') || view() > 0.2) return; const i = knot.hovered() >= 0 ? knot.hovered() : knot.under(e.clientX, e.clientY); if (i >= 0) go(i + 1); });
}
