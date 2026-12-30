"""blender -b --factory-startup -P apps/nexus/models/build.py -- <out folder> [name ...]   One .glb per object."""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from kit import *

def arch_holes(zs, r, y, x0, x1, n=40): return [prism('x', np.array([(z + math.cos(a) * r, y + math.sin(a) * r) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]), k[0], k[1], 'black') for z in zs for k in ((x0, x1), (-x1, -x0))]

def van():
    R, F, K = .36, 1.78, -1.68
    side = poly([(-2.80, .40, .08), (-2.84, 1.0, .3), (-2.76, 2.44, .16), (-1.8, 2.52, 1), (.35, 2.52, .9), (1.02, 2.36, .4), (2.02, 1.38, .16), (2.60, 1.20, .3), (2.84, .92, .16), (2.88, .5, .1), (2.74, .32, .1)])
    front = mirror([(0, .30), (.92, .30, .08), (1.0, .60, .2), (1.01, 1.15, .5), (.97, 1.5, .5), (.87, 2.46, .16), (0, 2.56)]); top = mirror([(0, -2.86), (.93, -2.84, .1), (1.01, -2.3, .6), (1.02, 1.3, .8), (.97, 2.1, .5), (.80, 2.68, .3), (0, 2.90)], 7)
    base = body(side, front, top, .075)
    def f(p):  # wheel arches swell a little, and a crease runs along the side
        s = sum(np.exp(-((np.hypot(p[:, 2] - z, p[:, 1] - R) - R - .10) / .055) ** 2) for z in (F, K)); return base(p) - .017 * s * (np.abs(p[:, 0]) > .7) - .008 * np.exp(-((p[:, 1] - 1.2) / .05) ** 2) * (np.abs(p[:, 2]) < 2.6)
    zf, zb = (lambda x, y: reach_z(f, x, y)), (lambda x, y: reach_z(f, x, y, False))
    b = Shell(f, (-1.05, .28, -2.9), (1.05, 2.56, 2.92), .03, 4200); b.below(.52, 'black')
    b.hole(arch_holes((F, K), R + .075, R, .62, 1.3))
    b.cut([*both(prism, poly([(2.02, 1.42, .06), (1.36, 2.09, .07), (.74, 2.12, .07), (.74, 1.36, .06), (1.5, 1.34, .1)]), lo=.6, hi=1.3), prism('z', mirror([(0, 1.44), (.80, 1.42, .07), (.72, 2.34, .1), (0, 2.38)]), .7, 2.3), *[prism('z', rect(*sorted((k * .10, k * .74))[:1], 1.52, sorted((k * .10, k * .74))[1], 2.18, .07), -3.1, -2.5) for k in (1, -1)]], 'glass', .018)
    door, slide = poly([(.62, .60, .06), (.62, 2.26, .1), (1.26, 2.26, .2), (2.12, 1.34, .1), (2.20, .98, .1), (2.05, .92, .12), (1.44, .84, .1), (1.28, .60, .06)]), rect(-.98, .60, .54, 2.28, .08)
    b.cut([*both(gap, door, lo=.6, hi=1.3), *both(gap, slide, lo=.6, hi=1.3), *both(gap, poly([(-2.62, 1.40), (-.98, 1.40)]), lo=.7, hi=1.3, w=.035, closed=False), gap('z', poly([(0, .5), (0, 2.45)]), -3.1, -2.4, .024, False), *[gap('z', poly([(k * .88, .62), (k * .86, 2.3)]), -3.1, -2.4, .02, False) for k in (1, -1)], gap('y', poly([(-.80, 2.62), (-.74, 2.16), (.74, 2.16), (.80, 2.62)]), 1.02, 1.36, .018, False),
        prism('z', mirror([(0, .66), (.56, .66, .05), (.60, .90, .05), (0, .92)]), 2.4, 3.1), prism('z', rect(-.62, .40, .62, .54, .04), 2.4, 3.1), *[prism('z', poly([(k * .60, .90, .04), (k * .99, .96, .04), (k * .97, 1.20, .05), (k * .66, 1.09, .06)]), 2.0, 3.1) for k in (1, -1)]], 'black', .014)
    b.cut(both(prism, rect(-2.72, .74, -2.14, .94, .02), lo=.8, hi=1.3) + both(prism, rect(-1.18, .74, 1.28, .94, .02), lo=.8, hi=1.3), 'accent', .004)
    b.cut([prism('z', poly([(k * .82, 1.10, .03), (k * 1.04, 1.10), (k * 1.04, 1.86), (k * .84, 1.86, .03)]), -3.1, -2.6) for k in (1, -1)], 'red', .008)
    p = [b.o]
    for k in (1, -1):
        p += [lens(f, poly([(k * .64, .94, .03), (k * .78, .955, .03), (k * .78, 1.10, .03), (k * .67, 1.07, .03)]), 'lamp', sink=.006, size=.012), lens(f, poly([(k * .80, .96, .02), (k * .90, .975, .02), (k * .89, 1.13, .02), (k * .80, 1.105, .02)]), 'lamp', sink=.006, size=.012), lens(f, rect(*sorted((k * .70, k * .84))[:1], .445, sorted((k * .70, k * .84))[1], .50, .02), 'lamp', sink=-.004, size=.012)]
        p += [solid(slab((k * 1.17, 1.52, 1.60), (.17, .30, .13), .06), (k * 1.17 - .1, 1.35, 1.52), (k * 1.17 + .1, 1.7, 1.7), .02, 260, 'black', False), rbox((k * 1.17, 1.54, 1.53), (.13, .2, .012), 'steel', .004), rbox((k * 1.04, 1.42, 1.60), (.16, .04, .06), 'black', .015)]
        p += [rbox((k * 1.022, 1.24, z), (.035, .045, .2), 'black', .015) for z in (.76, .42)] + [rbox((k * .14, 1.24, -2.86), (.05, .2, .04), 'black', .015)] + [pipe([(k * .02 + x, 1.46 + .03 * i, reach_z(f, k * .02 + x, 1.46 + .03 * i) + .004) for i, x in enumerate((.10, .35, .62))], .011, 'black', 5, 1) if k > 0 else None]
        for z in (F, K): p += wheel(R, .235, k * .885, z, 5 if z > 0 else 5)
    p += [rbox((0, .50, -2.88), (1.86, .2, .16), 'black', .05), rbox((0, .47, zf(0, .47) + .004), (.5, .12, .02), 'plate', .004), rbox((0, .74, zb(0, .74) - .002), (.5, .12, .02), 'plate', .004), rbox((0, .48, 0), (1.5, .34, 5.2), 'black', 0), rbox((0, 2.38, zb(0, 2.38)), (.34, .04, .05), 'red', .012), rbox((0, .79, zf(0, .79) - .012), (1.08, .02, .02), 'steel', .006)]
    return finish('van', p, 1024)

from more import truck, car, bus, scooter, foodbag, groceries
MODELS = {f.__name__: f for f in (van, truck, car, bus, scooter, foodbag, groceries)}
if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]; out = a[0]; os.makedirs(out, exist_ok=True)
    for n in a[1:] or MODELS: start(); SHAPES.clear(); MODELS[n](); save(os.path.join(out, n + '.glb'))
