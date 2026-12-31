/** The two drop-down menus: one open at a time, closed by Escape or a click outside. They also work with scripts off. */
const drops = [...document.querySelectorAll('.drop')], shut = (but) => drops.forEach((d) => { if (d !== but) d.open = false; });
drops.forEach((d) => d.addEventListener('toggle', () => { if (d.open) shut(d); document.body.classList.toggle('menu-open', document.querySelector('.menu').open); }));
addEventListener('click', (e) => shut(e.target.closest('.drop')));
addEventListener('keydown', (e) => { const open = drops.find((d) => d.open); if (e.key === 'Escape' && open) { open.open = false; open.querySelector('summary').focus(); } });
let from = 0; addEventListener('scroll', () => { if (drops.some((d) => d.open) ? Math.abs(scrollY - from) > 60 : ((from = scrollY), false)) shut(); }, { passive: true });
addEventListener('pageshow', () => shut());
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Shows the moving knot over its still picture. Returns null when this device can't. */
export async function stage(options, models) {
  try {
    const canvas = document.querySelector('#stage canvas');
    await Promise.race([document.fonts.load('700 40px Grotesk'), new Promise((r) => setTimeout(r, 1500))]);
    const [{ makeKnot }] = await Promise.all([import('./knot.js'), import('./models.js').then((m) => m.load(models))]), knot = makeKnot(canvas, { still: calm, ...options });
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); document.documentElement.classList.remove('live'); });
    return Object.assign(knot, { show: async () => { await knot.ready; document.documentElement.classList.add('live'); window.nexus = Object.assign(knot, { ready: true }); } });
  } catch (err) { console.warn('The page works without the moving knot.', err); return null; }
}
