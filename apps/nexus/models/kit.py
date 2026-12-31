"""Tools for building objects in Blender by script. Metres, y up, front faces +z: the same as three.js.

A body is the space inside three outlines (side, front, top) with rounded edges. Because the shape is a formula,
the shine on it is exact however few triangles it has. Windows, door gaps and lamps are then cut INTO it, and soft
shadow is worked out by Blender and saved in one small picture per object.
"""
import bpy, bmesh, math, os
import numpy as np

SHAPES = []   # formulas, so the final pass can ask any of them for its exact shine

# ---------- outlines
def poly(pts, n=5):
    """Points (a, b) or (a, b, radius): a corner with a radius is rounded."""
    out, m = [], len(pts)
    for i, p in enumerate(pts):
        q = np.array(p[:2], float); r = p[2] if len(p) > 2 else 0
        if not r: out.append(q); continue
        a, b = np.array(pts[i - 1][:2], float) - q, np.array(pts[(i + 1) % m][:2], float) - q
        la, lb = np.linalg.norm(a), np.linalg.norm(b); a /= la; b /= lb
        half = math.acos(np.clip(a @ b, -1, 1)) / 2; t = min(r / math.tan(half), la * .49, lb * .49)
        A, B = q + a * t, q + b * t
        for k in range(n + 1):
            s = k / n; out.append((1 - s) ** 2 * A + 2 * s * (1 - s) * q + s * s * B)
    return np.array(out)

def mirror(half, n=5): return poly(half + [(-p[0], *p[1:]) for p in reversed(half) if abs(p[0]) > 1e-6], n)
def rect(a0, b0, a1, b1, r=0, n=4): return poly([(a0, b0, r), (a1, b0, r), (a1, b1, r), (a0, b1, r)], n)

def dist(P, O):
    """Signed distance from points to an outline: minus inside."""
    A, B = O, np.roll(O, -1, 0); E = B - A; L = np.maximum((E ** 2).sum(1), 1e-12); out = np.empty(len(P))
    for s in range(0, len(P), 60000):
        p = P[s:s + 60000, None, :]; w = p - A; t = np.clip((w * E).sum(2) / L, 0, 1)
        d = np.sqrt(((w - E * t[..., None]) ** 2).sum(2).min(1)); y = p[..., 1]
        up = (A[:, 1] <= y) != (B[:, 1] <= y); xx = A[:, 0] + (y - A[:, 1]) / np.where(E[:, 1] == 0, 1e-12, E[:, 1]) * E[:, 0]
        out[s:s + 60000] = np.where((up & (p[..., 0] < xx)).sum(1) % 2 == 1, -d, d)
    return out

# ---------- formulas (points Nx3 -> distance)
def within(r, *ds):
    """Inside all of them, with the shared edges rounded by r."""
    q = np.stack(ds) + r
    return np.minimum(q.max(0), 0) + np.sqrt((np.maximum(q, 0) ** 2).sum(0)) - r
def body(side, front, top, r=.06): return lambda p: within(r, dist(p[:, [2, 1]], side), dist(p[:, [0, 1]], front), dist(p[:, [0, 2]], top))
def blend(k, *fs):
    def f(p):
        a = fs[0](p)
        for g in fs[1:]:
            b = g(p); h = np.clip(.5 + .5 * (b - a) / k, 0, 1); a = b * (1 - h) + a * h - k * h * (1 - h)
        return a
    return f
def ball(c, r): c, r = np.array(c), np.array(r, float) * np.ones(3); return lambda p: (np.linalg.norm((p - c) / r, axis=1) - 1) * r.min()
def tube(a, b, ra, rb=None):
    a, b = np.array(a, float), np.array(b, float); rb = ra if rb is None else rb
    def f(p):
        t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1); return np.linalg.norm(p - a - t[:, None] * (b - a), axis=1) - (ra + (rb - ra) * t)
    return f
def slab(c, s, r): c, s = np.array(c), np.array(s) / 2; return lambda p: within(r, *(np.abs(p - c) - s).T)
def grad(f, p, e=2e-3):
    g = np.stack([f(p + e * np.eye(3)[i]) - f(p - e * np.eye(3)[i]) for i in range(3)], 1); return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
def onto(f, p, level=0, n=4):
    for _ in range(n): p = p - (f(p) - level)[:, None] * grad(f, p)
    return p

# ---------- meshes
def mat(name): return bpy.data.materials.get(name) or bpy.data.materials.new(name)
def obj(V, F, m, name='part'):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(map(int, f)) for f in F]); me.materials.append(mat(m)); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); fix(o); return o
def fix(o):
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(o.data); b.free()
def apply(o, kind, **k):
    m = o.modifiers.new('m', kind)
    for a, v in k.items(): setattr(m, a, v)
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); o.modifiers.clear(); old = o.data; o.data = me; bpy.data.meshes.remove(old); return o
def coords(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def move(o, V): o.data.vertices.foreach_set('co', V.ravel()); o.data.update()
def tag(o, k):
    a = o.data.attributes.get('src') or o.data.attributes.new('src', 'INT', 'FACE'); a.data.foreach_set('value', np.full(len(o.data.polygons), k, np.int32)); return o

def solid(f, lo, hi, step, tris, m='paint', even=True):
    """Turn a formula into a mesh of about `tris` triangles whose points sit exactly on it."""
    ax = [np.arange(l - step * 1.5, h + step * 2.5, step) for l, h in zip(lo, hi)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1); S = G.shape[:3]; D = f(G.reshape(-1, 3)).reshape(S); I = D < 0
    cnt = np.zeros([s - 1 for s in S], int); tot = np.zeros((*cnt.shape, 3)); edges = []
    for a in range(3):
        lo_, hi_ = [slice(None)] * 3, [slice(None)] * 3; lo_[a], hi_[a] = slice(0, -1), slice(1, None); lo_, hi_ = tuple(lo_), tuple(hi_); x = I[lo_] != I[hi_]; idx = np.argwhere(x); d0, d1 = D[lo_][x], D[hi_][x]; t = d0 / (d0 - d1); pt = G[lo_][x]; pt[:, a] += t * step; edges.append((a, idx, I[lo_][x], pt))
    for a, idx, _, pt in edges:
        o = [i for i in range(3) if i != a]
        for i in (0, 1):
            for j in (0, 1):
                c = idx.copy(); c[:, o[0]] -= i; c[:, o[1]] -= j; ok = ((c >= 0) & (c < cnt.shape)).all(1); np.add.at(cnt, tuple(c[ok].T), 1); np.add.at(tot, tuple(c[ok].T), pt[ok])
    act = cnt > 0; ids = np.full(cnt.shape, -1); ids[act] = np.arange(act.sum()); V = tot[act] / cnt[act][:, None]; F = []
    for a, idx, ins, _ in edges:
        o = [i for i in range(3) if i != a]; q = []
        for i, j in ((0, 0), (1, 0), (1, 1), (0, 1)): c = idx.copy(); c[:, o[0]] -= i; c[:, o[1]] -= j; q.append(ids[tuple(c.T)])
        F.append(np.stack(q, 1))
    F = np.concatenate(F); bad = (F < 0).any(1)
    if bad.any(): print('CUT FAILED: a shape touches the edge of its box', m, lo, hi); F = F[~bad]
    o = obj(onto(f, V, n=2), F, m); n = len(o.data.polygons) * 2
    if n > tris: apply(o, 'DECIMATE', ratio=tris / n, use_symmetry=even, symmetry_axis='X')
    move(o, onto(f, coords(o))); fix(o); SHAPES.append(f); return tag(o, len(SHAPES))

def prism(axis, O, lo, hi, m='black', inner=None):
    """An outline pushed through along x (z, y), y (x, z) or z (x, y). With `inner` it is a thin frame."""
    def at(q, d): return {'x': (d, q[1], q[0]), 'y': (q[0], d, q[1]), 'z': (q[0], q[1], d)}[axis]
    n = len(O); V = [at(q, d) for d in (lo, hi) for q in O]; F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    if inner is None: F += [tuple(range(n)), tuple(range(n, 2 * n))]
    else:
        V += [at(q, d) for d in (lo, hi) for q in inner]; k = 2 * n; F += [(k + i, k + (i + 1) % n, k + n + (i + 1) % n, k + n + i) for i in range(n)]
        for z in (0, n): F += [(z + i, z + (i + 1) % n, k + z + (i + 1) % n, k + z + i) for i in range(n)]
    return obj(V, F, m)
def offset(O, d, closed=True):
    P = np.array(O, float); a, b = P - np.roll(P, 1, 0), np.roll(P, -1, 0) - P
    if not closed: a[0] = b[0]; b[-1] = a[-1]
    na, nb = (np.stack([-v[:, 1], v[:, 0]], 1) / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9) for v in (a, b)); n = na + nb; n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); return P + n * d / np.maximum((n * nb).sum(1, keepdims=True), .5)
def gap(axis, O, lo, hi, w=.022, closed=True, m='black'):
    """A door or panel gap that follows a line."""
    if closed: return prism(axis, offset(O, w / 2), lo, hi, m, offset(O, -w / 2))
    return prism(axis, np.concatenate([offset(O, w / 2, False), offset(O, -w / 2, False)[::-1]]), lo, hi, m)
def both(axis_fn, *a, lo, hi, **k): return [axis_fn('x', *a, lo=lo, hi=hi, **k), axis_fn('x', *a, lo=-hi, hi=-lo, **k)]
def join(l):
    l = [o for o in l if o]; bpy.ops.object.select_all(action='DESELECT')
    for o in l: o.select_set(True)
    bpy.context.view_layer.objects.active = l[0]
    if len(l) > 1: bpy.ops.object.join()
    return l[0]
def bulk(o):
    b = bmesh.new(); b.from_mesh(o.data); v = abs(b.calc_volume()); e = sum(1 for x in b.edges if len(x.link_faces) != 2); b.free(); return v, e
def share(o, c):
    """Give both the same list of materials, so a cut keeps its colours."""
    names = list(dict.fromkeys(x.name for q in (o, c) for x in q.data.materials))
    for q in (o, c):
        old = [names.index(x.name) for x in q.data.materials]; ix = np.empty(len(q.data.polygons), np.int32); q.data.polygons.foreach_get('material_index', ix); q.data.materials.clear()
        for n in names: q.data.materials.append(mat(n))
        q.data.polygons.foreach_set('material_index', np.array(old, np.int32)[np.minimum(ix, len(old) - 1)]); q.data.update()
def minus(o, c, own=False, most=.5):
    """Cut c out of o. A cut that eats the body or tears it is thrown away and done again another way."""
    share(o, c); v0, e0 = bulk(o); keep = o.data.copy(); tries = []
    for n, (solver, nudge) in enumerate((('MANIFOLD', 0), ('MANIFOLD', 3e-4), ('EXACT', 3e-4), ('EXACT', -5e-4))):
        if n: o.data = keep.copy(); c.location = (nudge, nudge * .7, nudge * 1.3); bpy.context.view_layer.update()
        apply(o, 'BOOLEAN', operation='DIFFERENCE', solver=solver, object=c, **({'material_mode': 'TRANSFER', 'use_self': own} if solver == 'EXACT' else {})); v, e = bulk(o); tries.append((round(v / v0, 3), e))
        if v < v0 * 1.001 and v > v0 * (1 - most) and e <= e0 + 6: break
    else: print('CUT FAILED', o.name, tries)
    if len(tries) > 1: print('cut again', tries)
    bpy.data.objects.remove(c); return o

class Shell:
    """A body that things are cut into."""
    def __init__(s, f, lo, hi, step, tris, m='paint'): s.f = f; s.o = solid(f, lo, hi, step, tris, m); s.k = len(SHAPES); s.base = s.o.data.copy(); s.levels = [0]
    def cut(s, parts, floor, depth=.016):
        """Sink these shapes into the body; the bottom of the cut follows the body and is made of `floor`."""
        me = s.base.copy(); c = bpy.data.objects.new('c', me); bpy.context.scene.collection.objects.link(c); me.materials.clear(); me.materials.append(mat(floor)); V = coords(c); move(c, onto(s.f, V - depth * grad(s.f, V), -depth)); minus(s.o, minus(join(parts), c, True, 1), True); s.levels.append(-depth); return s
    def hole(s, parts): minus(s.o, join(parts), True); return s
    def below(s, y, m):
        me = s.o.data
        if mat(m).name not in [x.name for x in me.materials]: me.materials.append(mat(m))
        k = [x.name for x in me.materials].index(m); b = bmesh.new(); b.from_mesh(me); bmesh.ops.bisect_plane(b, geom=[*b.verts, *b.edges, *b.faces], plane_co=(0, y, 0), plane_no=(0, 1, 0))
        for q in b.faces:
            if q.calc_center_median().y < y and me.materials[q.material_index].name in ('paint', 'load'): q.material_index = k
        b.to_mesh(me); b.free(); return s

def rbox(c, s, m, r=.02, seg=2, rx=0, ry=0, rz=0):
    from mathutils import Euler, Vector
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1); bmesh.ops.scale(b, vec=s, verts=b.verts)
    if r: bmesh.ops.bevel(b, geom=b.edges[:], offset=min(r, min(s) * .49), segments=seg, affect='EDGES', profile=.5)
    R = Euler((rx, ry, rz)).to_matrix(); me = bpy.data.meshes.new('b')
    for v in b.verts: v.co = R @ v.co + Vector(c)
    b.to_mesh(me); b.free(); me.materials.append(mat(m)); o = bpy.data.objects.new('b', me); bpy.context.scene.collection.objects.link(o); return o
def pair(fn, c, *a, **k): return [fn((x, c[1], c[2]), *a, **k) for x in (c[0], -c[0])]
def lathe(pts, m, n=28, c=(0, 0, 0), axis='x', flip=1):
    """Spin (radius, along) points round an axis."""
    V, F, k = [], [], len(pts)
    for i in range(n):
        a = 2 * math.pi * i / n; s, t = math.sin(a), math.cos(a)
        for r, d in pts: V.append({'x': (d * flip, r * s, r * t), 'y': (r * s, d, r * t), 'z': (r * s, r * t, d * flip)}[axis])
    for i in range(n):
        for j in range(k - 1): F.append((i * k + j, i * k + j + 1, (i + 1) % n * k + j + 1, (i + 1) % n * k + j))
    o = obj(np.array(V) + c, F, m); b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(o.data); b.free(); return o
def pipe(pts, r, m, n=8, steps=6, closed=False):
    """A tube through points."""
    P = np.array(pts, float); C = []
    for i in range(len(P) - 1):
        a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for k in range(steps): t = k / steps; C.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    C = np.array(C + [P[-1]]); V, F = [], []; u = None
    for i, c in enumerate(C):
        t = C[min(i + 1, len(C) - 1)] - C[max(i - 1, 0)]; t /= np.linalg.norm(t); u = np.cross(t, [0, 1, 0] if abs(t[1]) < .9 else [1, 0, 0]) if u is None else u - (u @ t) * t; u /= np.linalg.norm(u); w = np.cross(t, u)
        for k in range(n): a = 2 * math.pi * k / n; V.append(c + r * (math.cos(a) * u + math.sin(a) * w))
    for i in range(len(C) - 1):
        for k in range(n): F.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    F += [tuple(range(n)), tuple(range(len(V) - n, len(V)))]; return obj(V, F, m)

def wheel(r, w, x, z, spokes=5, style='alloy', y=None):
    """Tyre with a rounded shoulder, a dished rim with a polished lip, tapered spokes, bolts and a brake disc behind."""
    k, y, out = (1 if x > 0 else -1), y or r, []; c = (x, y, z); rr = r * .69
    out.append(lathe([(rr * .97, -w * .5), (r * .9, -w * .5), (r * .97, -w * .42), (r, -w * .28), (r, w * .28), (r * .97, w * .42), (r * .9, w * .5), (rr * 1.03, w * .5), (rr, w * .44)], 'rubber', 32, c, flip=k))
    out.append(lathe([(rr * 1.03, w * .46), (rr * .97, w * .5), (rr * .9, w * .42), (rr * .86, w * .02)], 'steel', 32, c, flip=k)); out.append(lathe([(0, w * .02), (rr * .87, w * .02)], 'black', 24, c, flip=k)); out.append(lathe([(0, w * .07), (rr * .55, w * .07), (rr * .55, w * .03)], 'grey', 20, c, flip=k))
    for i in range(spokes):
        a = 2 * math.pi * i / spokes; ca, sa = math.cos(a), math.sin(a); q = []
        for rad, hw, d0, d1 in ((rr * .12, .13, .22, .36), (rr * .5, .105, .2, .37), (rr * .93, .15, .26, .42)):
            for t, d in ((-hw, d0), (-hw * .55, d1), (hw * .55, d1), (hw, d0)): q.append((x + k * d * w, y + rad * sa + t * rr * ca, z + rad * ca - t * rr * sa))
        out.append(obj(q, [(j * 4 + i2, j * 4 + i2 + 1, j * 4 + i2 + 5, j * 4 + i2 + 4) for j in (0, 1) for i2 in (0, 1, 2)], 'steel'))
    out.append(lathe([(0, w * .42), (rr * .13, w * .41), (rr * .2, w * .34), (rr * .22, w * .2)], 'steel', 14, c, flip=k)); return out

# ---------- finish: exact shine, one picture of soft shadow, one tidy object
def finish(name, parts, px=512, reach=.7, floor=True, samples=96, dark=.22, far=1500):
    o = join(parts); o.name = name; bpy.ops.object.material_slot_remove_unused(); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.dissolve_degenerate(threshold=1e-5); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT'); me = o.data
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38)); L = len(me.loops); N = np.empty(L * 3); me.corner_normals.foreach_get('vector', N); N = N.reshape(-1, 3); vi = np.empty(L, int); me.loops.foreach_get('vertex_index', vi); P = coords(o)[vi]
    fn = np.repeat(np.array([p.normal[:] for p in me.polygons]), 3, 0); a = me.attributes.get('src')
    if a:
        src = np.empty(len(me.polygons), np.int32); a.data.foreach_get('value', src); src = np.repeat(src, 3)
        for k in np.unique(src):
            if not k: continue
            f = SHAPES[k - 1]; q = np.where(src == k)[0]; d = f(P[q]); g = grad(f, P[q]); ok = (np.abs(d) < .03) & ((g * fn[q]).sum(1) > .5); N[q[ok]] = g[ok]
        me.attributes.remove(a)
    me.normals_split_custom_set(N.tolist())
    for u in list(me.uv_layers): me.uv_layers.remove(u)
    me.uv_layers.new(name='uv'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.003, area_weight=.2); bpy.ops.object.mode_set(mode='OBJECT')
    im = bpy.data.images.new(name + '-shade', px, px); im.colorspace_settings.name = 'Non-Color'
    for i, m in enumerate(me.materials):
        q = m.copy(); q.name = name + '|' + m.name.split('.')[0]; q.use_nodes = True; t = q.node_tree.nodes; n = t.new('ShaderNodeTexImage'); n.image = im; t.active = n; q.node_tree.links.new(n.outputs[0], t['Principled BSDF'].inputs['Base Color']); me.materials[i] = q
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = samples; s.world.light_settings.distance = reach; s.render.bake.margin = 6; fl = None
    if floor: fl = obj([(-9, 0, -9), (9, 0, -9), (9, 0, 9), (-9, 0, 9)], [(0, 1, 2, 3)], 'floor')
    hid = [x for x in s.objects if x not in (o, fl)]
    for x in hid: x.hide_render = True
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='AO')
    for x in hid: x.hide_render = False
    if fl: bpy.data.objects.remove(fl)
    v = np.empty(px * px * 4, np.float32); im.pixels.foreach_get(v); v = v.reshape(-1, 4); v[:, :3] = dark + (1 - dark) * np.clip(v[:, :3] * 1.12, 0, 1) ** .9; v[:, 3] = 1; im.pixels.foreach_set(v.ravel()); im.update(); im.pack(); light = o.copy(); light.data = me.copy(); light.name = name + '-far'; s.collection.objects.link(light); apply(light, 'DECIMATE', ratio=min(1, far / len(me.polygons))); light.data.normals_split_custom_set_from_vertices([v.normal[:] for v in light.data.vertices]); print('BUILT', name, len(me.polygons), 'triangles', len(me.materials), 'materials'); return o

def start():
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.world = bpy.data.worlds.new('w'); s.cycles.device = 'CPU' if hasattr(s, 'cycles') else 'CPU'
def save(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=False, export_image_format='WEBP', export_image_quality=80, export_animations=False, export_tangents=False, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=13, export_draco_normal_quantization=9, export_draco_texcoord_quantization=11); print('SAVED', path, os.path.getsize(path) // 1024, 'KB')

def reach_z(f, x, y, front=True):
    """How far forward (or back) the body goes at this spot, so lamps and plates sit on it and never float."""
    z = np.linspace(7, -7, 7001) if front else np.linspace(-7, 7, 7001); i = np.argmax(f(np.stack([np.full(7001, x), np.full(7001, y), z], 1)) < 0); return float(z[i])
def reach_x(f, z, y):
    x = np.linspace(2, 0, 2001); i = np.argmax(f(np.stack([x, np.full(2001, y), np.full(2001, z)], 1)) < 0); return float(x[i])
def lens(f, O, m, front=True, sink=.004, thick=.02, size=.03):
    """A lamp glass that follows the body: the outline (x, y) swept through the skin."""
    s = 1 if front else -1; lo, hi = O.min(0), O.max(0); zs = [reach_z(f, x, y, front) for x in np.linspace(lo[0], hi[0], 5) for y in (lo[1], hi[1])]; a, b = min(zs) - .12, max(zs) + .12
    g = lambda p: within(.006, f(p) + sink, -(f(p) + sink + thick), dist(p[:, [0, 1]], O), s * (0 - p[:, 2]) + 0); return solid(g, (lo[0], lo[1], a), (hi[0], hi[1], b), size, 160, m, False)
