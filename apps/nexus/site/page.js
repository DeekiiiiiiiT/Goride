/** A product's page: its strand behind the first view, a road that joins the app's pictures, then the strand it is tied to. */
import { calm, stage } from './menu.js';
const numbers = (v) => (v ?? '').split(' ').filter(Boolean).map(Number), data = document.body.dataset, stops = numbers(data.stops), clamp = (v) => Math.min(1, Math.max(0, v));

const words = [...document.querySelectorAll('.first > div, .tied > div')];
/** The top bar is clear over the first view. Words over the strands fade before they cross them, unless they are taller than the screen and have to be scrolled. */
const look = () => {
  const h = innerHeight, tall = (w) => w.offsetHeight + 90 > h, first = document.getElementById('stage') && !(words[0] && tall(words[0]));
  document.body.classList.toggle('at-top', scrollY < (first ? h * 0.3 : 8));
  words.forEach((w) => { const at = w.parentElement.getBoundingClientRect().top, top = w.getBoundingClientRect().top - 44, o = at >= 0 || tall(w) ? 1 : Math.min(clamp(1 + (at / h) * 3.2), clamp(top / Math.max(1, Math.min(90, top - at)))); w.style.opacity = o; w.classList.toggle('gone', o < 0.05); });
};
// The keyboard can still reach words that have faded: they come back into view.
addEventListener('focusin', (e) => requestAnimationFrame(() => { look(); const w = words.find((x) => x.style.opacity < 0.9 && x.contains(e.target)); if (w && e.target.matches(':focus-visible')) w.parentElement.scrollIntoView({ behavior: 'instant' }); }));
addEventListener('scroll', look, { passive: true }); addEventListener('resize', look); look();

const road = document.getElementById('road'), rider = document.getElementById('rider');
if (road) {
  const page = road.parentElement, NS = 'http://www.w3.org/2000/svg', line = (c) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', c); road.append(p); return p; }, layers = ['edge', 'tar', 'lane'].map(line), way = layers[2];
  let long = 0;
  /** From the top, under every picture, to the bottom. */
  const lay = () => {
    const W = page.clientWidth, H = page.clientHeight, at = page.getBoundingClientRect(), wide = innerWidth >= (document.body.matches('.phones, .soon') ? 600 : 900), boxes = [...page.querySelectorAll('figure, .bend')].map((f) => f.getBoundingClientRect());
    const pts = boxes.map((b) => [wide ? b.left - at.left + b.width / 2 : W - 44, b.top - at.top + b.height * 0.5]), last = [wide ? W / 2 : W - 44, H + 60], all = [[wide ? W * 0.62 : W - 44, -60], ...pts, last];
    road.setAttribute('viewBox', `0 0 ${W} ${H}`); let d = `M${all[0]}`; for (let i = 1; i < all.length; i++) { const [x0, y0] = all[i - 1], [x, y] = all[i], m = (y - y0) * 0.55; d += `C${x0} ${y0 + m} ${x} ${y - m} ${x} ${y}`; }
    layers.forEach((l) => l.setAttribute('d', d)); long = way.getTotalLength(); rider.hidden = false; drive();
  };
  const drive = () => {
    const y = innerHeight * 0.58 - page.getBoundingClientRect().top; let a = 0, b = long; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (way.getPointAtLength(m).y < y) a = m; else b = m; }
    const p = way.getPointAtLength(a), q = way.getPointAtLength(Math.min(long, a + 6)), o = a > long - 6 ? 0 : Math.atan2(q.y - p.y, q.x - p.x) - Math.PI / 2; rider.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) rotate(${o}rad)`;
  };
  lay(); new ResizeObserver(lay).observe(page); if (!calm) addEventListener('scroll', drive, { passive: true });
}

if (stops.length) {
  const knot = await stage({ path: stops, only: numbers(data.only) }, data.models.split(' ')), ties = [...document.querySelectorAll('.tied')];
  if (knot) { const follow = () => knot.go(ties.length > 1 ? ties.reduce((n, t) => n + clamp(1 - t.getBoundingClientRect().top / innerHeight), 0) : ties[0]?.getBoundingClientRect().top < innerHeight * 1.1 ? 1 : 0); addEventListener('scroll', follow, { passive: true }); follow(); await knot.show(); }
} else if (document.getElementById('stage')) { document.documentElement.classList.remove('live'); }

// The list of sections starts closed on a phone, so the words come first.
if (innerWidth < 1000) document.querySelector('.toc')?.removeAttribute('open');

// A link to one app's help opens it.
const named = () => { const d = document.getElementById(location.hash.slice(1)); if (d?.matches('details')) { d.open = true; d.scrollIntoView(); } }; addEventListener('hashchange', named); named();
