/**
 * The Roam Nexus knot: six roads, one per product, tied into one thing.
 * view 0 tied · 1 to 6 one strand pulled forward · 7 two strands meeting · 8 tied again, as the logo.
 */
import * as THREE from 'three';
import { STRANDS, WIDTH, Ribbon, strandMaterial, clock, tied, loose, front, meet } from './strands.js';
import * as T from './travellers.js';
import { traveller } from './models.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), smooth = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
const FLEET = 0, DRIVER = 2;

/** A small bright room, so paint and glass have something to reflect. */
function room() {
  const s = new THREE.Scene(); s.background = new THREE.Color('#11151d'); const strip = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  strip(16, 5, 0, 14, -4, '#ffffff', 5); strip(4, 14, -15, 5, 4, '#cfe0ff', 3.2); strip(4, 12, 15, 4, 2, '#ffe2c2', 3.4); strip(14, 2, 0, 3, 16, '#ffffff', 2.2); strip(30, 30, 0, -14, 0, '#2a2f3a', 1); return s;
}

/** `path`: the views this page stops at, in order. `only`: the strands that carry their travellers here (their models must be loaded). */
export function makeKnot(canvas, { still = false, path = [0, 1, 2, 3, 4, 5, 6, 7, 8], only = [0, 1, 2, 3, 4, 5] } = {}) {
  const small = Math.min(innerWidth, innerHeight) < 600, renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, small ? 1.6 : 1.75); renderer.setPixelRatio(ratio); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.5, 90), pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(room(), 0.03).texture; scene.environment = env; scene.environmentIntensity = 0.62; pm.dispose();
  const key = new THREE.DirectionalLight('#fff4e6', 2.7); key.position.set(-9, 17, 9); key.castShadow = true; key.shadow.mapSize.setScalar(small ? 1024 : 2048); Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 2, far: 45 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; scene.add(key);
  const heart = new THREE.PointLight('#ffb061', 120, 16, 1.6); heart.position.set(0, -0.3, 0); scene.add(heart);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 1 } }, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float k;void main(){float d=length(u);float a=pow(max(0.,1.-d),2.4)*.55*k;gl_FragColor=vec4(vec3(1.,.62,.3)*a,a);}' })); halo.position.y = -1.1; scene.add(halo);

  const ribbons = STRANDS.map((s, i) => { const r = new Ribbon(i, small ? 200 : 300, strandMaterial(s)); r.coat = r.mesh.material.clearcoat; scene.add(r.mesh); return r; });

  // ---- who travels where: [model, how many, scale, side of the road, against the flow, speed, height]
  const S = 0.108, lane = WIDTH * 0.235, crews = [];
  const crew = (strand, model, count, { scale = S, x = lane, back = false, speed = 0.55, from = 0, y = 0, gap = 1 / count, act = null } = {}) => { const two = Boolean(model.near), c = new T.Crowd(two ? model.near : model, count), light = two ? new THREE.InstancedMesh(model.far.geometry, model.far.material, count) : null; if (light) { light.castShadow = true; light.frustumCulled = false; scene.add(light); } scene.add(c.group); crews.push({ strand, c, light, long: model.long, count, scale, x, back, speed, from, y, gap, act }); };
  if (only.includes(0)) { crew(0, traveller('car', { paint: '#e23b3b' }), 3, { from: 0.02 }); crew(0, traveller('van'), 3, { from: 0.12 }); crew(0, traveller('truck', { paint: '#2f6bff', accent: '#2f6bff' }), 3, { from: 0.225 }); }
  if (only.includes(0)) { crew(0, traveller('van', { paint: '#ffb21c', accent: '#17191f' }), 3, { back: true, x: -lane, from: 0.05, speed: 0.5 }); crew(0, traveller('car', { paint: '#dfe6f2' }), 3, { back: true, x: -lane, from: 0.17, speed: 0.5 }); crew(0, traveller('truck', { paint: '#d93a34', accent: '#d93a34' }), 3, { back: true, x: -lane, from: 0.28, speed: 0.5 }); }
  if (only.includes(1)) { crew(1, traveller('car', { paint: '#f4f1ff' }), 5, { from: 0.1, speed: 1.05, x: lane }); crew(1, traveller('car', { paint: '#7b3df0' }), 5, { back: true, x: -lane, from: 0.02, speed: 0.95 }); crew(1, T.pin('#b48aff'), 3, { scale: 0.2, x: WIDTH * 0.4, from: 0.2, speed: 0, act: 'bob' }); }
  if (only.includes(2)) { crew(2, T.arrow(), 9, { scale: 0.26, x: 0, from: 0.06, speed: 1.1, y: 0.04 }); }
  if (only.includes(3)) { crew(3, traveller('foodbag'), 11, { scale: 0.78, x: -0.24, from: 0.03, speed: 0.42 }); crew(3, traveller('groceries'), 11, { scale: 0.78, x: 0.22, from: 0.075, speed: 0.42 }); }
  if (only.includes(4)) { crew(4, traveller('scooter', { paint: '#ffc41f', accent: '#ffc41f' }), 13, { scale: 0.24, x: 0.1, from: 0.04, speed: 0.85 }); }
  if (only.includes(5)) { crew(5, traveller('car', { paint: '#ffb914' }, 'taxi'), 6, { x: lane, from: 0.08, speed: 0.6 }); crew(5, traveller('bus', { paint: '#f2f5fa', accent: '#2a6cff' }), 3, { scale: 0.092, back: true, x: -lane, from: 0.3, speed: 0.5 }); crew(5, T.pin('#ff3b4e'), 3, { scale: 0.2, x: 0, from: 0, gap: 1 / 3, speed: 0, act: 'bob' }); }
  // What a driver logs, falling from Driver into Fleet where the two cross: trips, fuel, tolls and pay.
  const DROPS = 4, drops = ['trip', 'fuel', 'toll', 'pay'].map((n) => { const c = new T.Crowd(T.tile(n), DROPS); scene.add(c.group); return c; }), spin = new THREE.Quaternion(), face = new THREE.Euler();

  // ---- where the camera stands for each view: [turn, height angle, distance, look y, look z, sideways, up]
  const wide = () => W / H > 1.05;
  const CAM = (v) => { const w = wide(), narrow = clamp((1.2 - W / H) / 0.75);
    if (v === 0) return w ? [0.5, 0.84, 35, -0.3, 0, 0.2, 0.01] : [0.5, 0.92, mix(42, 65, narrow), -0.3, 0, 0, 0.17];
    if (v === 8) return w ? [0, 1.55, 38, 0, 0, 0.2, 0] : [0, 1.55, mix(45, 73, narrow), 0, 0, 0, 0.17];
    if (v === 7) return w ? [0, 0.4, 11.6, 3.3, 6.4, 0.2, -0.06] : [0, 0.68, mix(14, 19, narrow), 3.3, 6.2, 0, 0.18];
    return w ? [-0.12, 0.5, 8.6, 4.4, 6.9, 0.08, 0.0] : [-0.12, 0.56, mix(11, 14.5, narrow), 3.5, 6.4, 0, 0.2]; };

  let W = 1, H = 1, want = 0, now = 0, time = 3, raf = 0, last = 0, idle = 0, gone = false, slow = [], warm = 24, cuts = 0, hover = -1, sx = 0, sy = 0, px = 0, py = 0, shaped = '';
  let turned = 0; const hot = STRANDS.map(() => 0), P = new THREE.Vector3(), Q = new THREE.Vector3(), mat = new THREE.Matrix4(), look = new THREE.Vector3();
  /** Weight of a whole view at this point of the scroll: rests on each view, then moves. */
  const END = path.length - 1, at = (v, k) => path.reduce((sum, stop, i) => { const d = Math.abs(v - i); return stop !== k || d >= 1 ? sum : sum + 1 - smooth(clamp((d - 0.16) / 0.68)); }, 0);

  function pose(dt) {
    const v = now, lo = Math.floor(v), f = smooth(clamp((v - lo - 0.16) / 0.68)), tie = at(v, 0) + at(v, 8), open = 1 - tie, logo = at(v, 8), both = at(v, 7), forward = STRANDS.map((_, i) => at(v, i + 1));
    const key1 = v.toFixed(4); if (key1 !== shaped) { shaped = key1;
      ribbons.forEach((r, i) => { const fw = forward[i], m = i === FLEET || i === DRIVER ? both : 0, u = r.mesh.material.userData; r.shape((a, o) => { tied(i, a, o); if (open > 0) o.lerp(loose(i, a, P), open); if (fw > 0) o.lerp(front(a, P), fw / Math.max(fw + m, 1) ); if (m > 0) o.lerp(meet(i === DRIVER ? 1 : -1, a, P), m); if (logo > 0) o.y *= 1; }); u.len.value = r.length; u.dim.value = open * (1 - Math.max(fw, m)) * 0.9; u.plain.value = logo; r.mesh.material.clearcoat = r.coat * Math.max(0.001, 1 - logo) /* never 0: that makes the graphics card build every strand again, a third of a second */; r.mesh.material.envMapIntensity = 1 - logo * 0.45; }); }
    ribbons.forEach((r, i) => { hot[i] += ((hover === i ? 1 : 0) - hot[i]) * Math.min(1, dt * 9); r.mesh.material.userData.hot.value = hot[i] * (1 - logo); });
    const falling = smooth(clamp(both * 3 - 2)); drops.forEach((c, n) => { c.group.visible = falling > 0.01; if (!c.group.visible) return; for (let i = 0; i < DROPS; i++) { const j = i * 4 + n, t = (time * 0.3 + (j * 0.618)) % 1, size = falling * 0.3 * smooth(clamp(t * 6)) * smooth(clamp((1 - t) * 7)), along = ((j * 0.37) % 1 - 0.5) * 1.5; spin.setFromEuler(face.set(0.15 * Math.sin(time * 1.3 + j), turned + 0.5 * Math.sin(time * 0.9 + j * 2), 0.18 * Math.sin(time + j))); mat.compose(P.set(meetX + along, mix(meetY[1] - 0.1, meetY[0] + 0.2, t * t), meetZ + 0.3 * Math.sin(j * 2.1)), spin, Q.setScalar(size)); c.set(i, mat); } c.done(); });
    halo.material.uniforms.k.value = tie * (1 - logo * 0.65); heart.intensity = 120 * tie * (1 - logo * 0.8); key.intensity = 2.7;
    const A = CAM(path[clamp(lo, 0, END)]), B = CAM(path[clamp(lo + 1, 0, END)]), c = A.map((a, i) => mix(a, B[i], f)), calm = 1 - logo;
    sx += (px - sx) * Math.min(1, dt * 3); sy += (py - sy) * Math.min(1, dt * 3); const turn = c[0] + (still ? 0 : Math.sin(time * 0.13) * 0.16 * at(v, 0)) + sx * 0.09 * calm, up = clamp(c[1] + sy * 0.05 * calm, 0.2, 1.565);
    turned = turn; look.set(0, c[3], c[4]); camera.position.set(Math.sin(turn) * Math.cos(up) * c[2], Math.sin(up) * c[2], Math.cos(turn) * Math.cos(up) * c[2]).add(look); camera.lookAt(look); camera.setViewOffset(W, H, -W * c[5], H * c[6], W, H);
    for (const w of crews) { const r = ribbons[w.strand], m = w.strand === FLEET || w.strand === DRIVER ? both : 0, show = (1 - logo) * mix(1, Math.max(forward[w.strand], m), open), k = smooth(clamp(show * 1.6 - 0.3)); w.c.group.visible = k > 0.01; if (w.light) w.light.visible = k > 0.01; if (k <= 0.01) continue; let near = 0, far = 0;
      for (let i = 0; i < w.count; i++) { const d = w.from + i * w.gap + ((w.back ? -1 : 1) * time * w.speed) / 34; const y = w.act === 'bob' ? 0.04 + 0.05 * (1 + Math.sin(time * 2.2 + i * 2)) : w.y; const size = w.scale * k * (1 + 0.4 * open); r.place(d, w.x, y, w.back, size, mat); if (!w.light) { w.c.set(i, mat); continue; }
        // big on screen: the full model. Small: the light copy.
        const px = (size * w.long * H * 1.64) / P.setFromMatrixPosition(mat).distanceTo(camera.position); if (px > 62) w.c.set(near++, mat); else w.light.setMatrixAt(far++, mat); }
      if (w.light) { w.c.done(near); w.light.count = far; w.light.visible = far > 0; w.light.instanceMatrix.needsUpdate = true; } else w.c.done(); }
    clock.value = time; canvas.parentElement.style.setProperty('--shade', open.toFixed(3));
  }
  // Where the two strands cross, measured once from the shapes themselves.
  let meetX = 0, meetZ = 0; const meetY = [0, 0]; { let best = 1e9; const n = 240; for (let i = 0; i < n; i++) { meet(-1, (i / n) * Math.PI * 2, P); if (P.z < 3) continue; for (let j = 0; j < n; j++) { meet(1, (j / n) * Math.PI * 2, Q); if (Q.z < 3) continue; const d = Math.hypot(P.x - Q.x, P.z - Q.z); if (d < best) { best = d; meetX = P.x; meetZ = P.z; meetY[0] = P.y; meetY[1] = Q.y; } } } }

  const draw = () => renderer.render(scene, camera);
  function frame(ts) {
    raf = 0; if (gone || document.hidden) return; const raw = last ? ts - last : 16, dt = Math.min(0.05, raw / 1000); last = ts; idle += dt; if (!still) time += dt; const before = now; now = still ? Math.round(want) : now + (want - now) * (1 - Math.exp(-dt * 7)); if (Math.abs(want - now) < 0.0005) now = want; if (now !== before) idle = 0;
    pose(dt); draw(); if (warm > 0) warm--; else slow.push(raw); if (slow.length === 45) { const mid = [...slow].sort((a, b) => a - b)[22]; slow = []; if (mid > 21 && cuts < 3) { cuts++; ratio *= 0.8; renderer.setPixelRatio(ratio); if (cuts === 2) { key.shadow.mapSize.setScalar(1024); key.shadow.map?.dispose(); key.shadow.map = null; } size(); warm = 10; } }
    if (idle < 25 && !(still && now === want && idle > 0.6)) raf = requestAnimationFrame(frame); else last = 0;
  }
  const wake = () => { idle = 0; if (!raf && !gone) { last = 0; warm = Math.max(warm, 3); raf = requestAnimationFrame(frame); } };
  function size() { W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight; renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); }
  const onSize = () => { size(); wake(); }, onSeen = () => { if (!document.hidden) wake(); };
  /** Which strand is under this point of the screen, or -1. */
  function under(x, y) { let best = 26, hit = -1; ribbons.forEach((r, i) => { for (let j = 0; j < r.n; j += 2) { P.copy(r.c[j]).project(camera); const d = Math.hypot((P.x * 0.5 + 0.5) * W - x, (0.5 - P.y * 0.5) * H - y); if (d < best - 2 || (d < best + 6 && hit >= 0 && hit !== i && d < 20 && P.z < Q.z)) { best = Math.min(best, d); hit = i; Q.copy(P); } } }); return hit; }
  const onMove = (e) => { if (e.pointerType === 'touch') return; px = (e.clientX / innerWidth) * 2 - 1; py = (e.clientY / innerHeight) * 2 - 1; hover = path[0] === 0 && now < 0.2 ? under(e.clientX, e.clientY) : -1; document.documentElement.style.cursor = hover >= 0 && !e.target.closest?.('a,button') ? 'pointer' : ''; wake(); };
  size(); addEventListener('resize', onSize); addEventListener('pointermove', onMove, { passive: true }); document.addEventListener('visibilitychange', onSeen);
  pose(0.016); const ready = renderer.compileAsync(scene, camera).then(() => { if (gone) return; const hid = [...crews.flatMap((w) => (w.light ? [w.light, w.c.group, ...w.c.meshes] : [w.c.group])), ...drops.map((c) => c.group)].filter((g) => !g.visible); hid.forEach((g) => { g.visible = true; if (g.isInstancedMesh && !g.count) g.count = 1; }); draw(); /* everything reaches the graphics card now, not half way down the page */ pose(0.016); draw(); wake(); });
  return { ready, go(v) { want = clamp(v, 0, END); wake(); }, under, hovered: () => hover,
    /** For checks: stand exactly at a view, some seconds later. */
    jump(v, s = 0) { want = now = v; time += s; pose(0.016); draw(); }, info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ratio, cuts, awake: Boolean(raf), view: now }),
    dispose() { gone = true; cancelAnimationFrame(raf); removeEventListener('resize', onSize); removeEventListener('pointermove', onMove); document.removeEventListener('visibilitychange', onSeen); scene.traverse((m) => { m.geometry?.dispose(); [m.material].flat().forEach((x) => { x?.map?.dispose(); x?.dispose?.(); }); }); env.dispose(); renderer.dispose(); } };
}
