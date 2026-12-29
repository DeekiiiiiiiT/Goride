// The words are already on the page. This adds the drive behind them.
const secs = [...document.querySelectorAll('main section')], says = secs.map((s) => s.querySelector('.say')), line = document.querySelector('.line');
const COL = ['#3b82ff', '#ff9d2e', '#22d3ee', '#ff4d5e', '#a78bfa', '#34d399', '#3b82ff'];
secs.forEach((s) => { const li = document.createElement('li'), a = document.createElement('a'), w = document.createElement('span'); a.href = `#${s.id}`; w.textContent = s.dataset.stop; a.append(w); li.append(a); line.append(li); });
const dots = [...line.querySelectorAll('a')]; let road = null;
/** 0 at the first stop, 1 at the second…: it holds at a stop, then drives on. */
function where() { const y = scrollY, h = innerHeight; for (let i = secs.length - 1; i >= 0; i--) { const top = secs[i].offsetTop; if (y >= top - 1) { if (i === secs.length - 1) return i; const hold = secs[i].offsetHeight - h; return i + Math.min(1, Math.max(0, (y - top - hold * 0.45) / (hold * 0.55 + h))); } } return 0; }
function move() { const p = where(), n = Math.round(p); says.forEach((s, i) => s.classList.toggle('off', Math.abs(p - i) > 0.42)); dots.forEach((d, i) => { d.classList.toggle('now', i === n); i === n ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current'); }); line.style.setProperty('--p', p / (secs.length - 1)); document.documentElement.style.setProperty('--c', COL[n]); road?.set(p); }
document.documentElement.classList.add('js'); addEventListener('scroll', move, { passive: true }); addEventListener('resize', move); move();
const canvas = document.querySelector('#road'); /** Without the drive the page is still whole: the plain night-to-sunrise background shows. */
const park = () => { canvas.classList.remove('on'); road = null; }; canvas.addEventListener('webglcontextlost', park);
import('./road.js').then(({ mountRoad }) => { road = mountRoad(canvas, { tooSlow: () => { const r = road; park(); r?.dispose(); window.__parked = true; }, still: matchMedia('(prefers-reduced-motion: reduce)').matches }); window.__road = road; road.set(where()); return road.ready; }).then(() => road && canvas.classList.add('on')).catch((e) => console.warn('No 3D here:', e.message));
