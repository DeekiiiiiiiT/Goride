/**
 * What travels on the strands. Metres; the front faces +z and everything stands on y = 0.
 * The car, taxi and bus come from the Roam Plug website; the rest are made here. No people in any of them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { car, bus, wheel } from '/plug/vehicles.js';

const std = (color, roughness = 0.5, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
const paint = (color) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.15, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });
const M = { black: std('#101216', 0.55), rubber: std('#0b0c0f', 0.9), steel: std('#b9c0cc', 0.28, 1), grey: std('#5a616c', 0.5, 0.4), glass: new THREE.MeshPhysicalMaterial({ color: '#0a0f16', roughness: 0.05, clearcoat: 1, envMapIntensity: 1.6, side: 2 }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#f4f8ff').multiplyScalar(2.6), toneMapped: false }), red: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2432').multiplyScalar(1.5), toneMapped: false }), amber: std('#ff9a1f', 0.35, 0, { emissive: '#ff8a00', emissiveIntensity: 0.6 }) };

class Build {
  constructor() { this.g = new THREE.Group(); }
  add(geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); this.g.add(m); return m; }
  box(w, h, d, m, x, y, z, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz); }
  soft(w, h, d, r, m, x, y, z, rx = 0, ry = 0, rz = 0) { return this.add(new RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z, rx, ry, rz); }
  /** A tube through points. */
  pipe(points, r, m, n = 20) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), n, r, 8), m); }
  rod(a, b, r, m) { return this.add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b)), 1, r, 10), m); }
  /** A side outline, given as [z, y] points, cut out and given width. */
  side(points, w, m, bevel = 0.05, x = 0) { const s = new THREE.Shape(); points.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y))); const e = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 }); e.translate(0, 0, -w / 2 + bevel); e.rotateY(Math.PI / 2); return this.add(e, m, x); }
  pane(points, m, x) { const s = new THREE.Shape(); points.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y))); return this.add(new THREE.ShapeGeometry(s).rotateY(Math.PI / 2), m, x); }
  wheels(r, w, spokes, zs, x) { for (const z of zs) for (const k of [-1, 1]) { const q = wheel(r, w, spokes); q.position.set(k * x, r, z); if (k < 0) q.rotation.y = Math.PI; this.g.add(q); } }
}
/** Words or a picture painted on something. */
function painted(w, h, draw, more = {}) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, ...more }); }
const word = (text, bg, fg, w = 512, h = 160, size = 110) => painted(w, h, (x) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = `700 ${size}px Grotesk, Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + size * 0.06); });
const arch = (z, r, y) => Array.from({ length: 11 }, (_, i) => { const a = (Math.PI * i) / 10; return [z - Math.cos(a) * r, y + Math.sin(a) * r]; });

/** A panel van: short bonnet, raked screen, sliding door, solid sides. */
export function deliveryVan(color = '#f3f5f8', stripe = '#4f5bff') {
  const b = new Build(), W = 1.96, body = paint(color), R = 0.35, F = 1.72, K = -1.62, y0 = 0.36;
  b.side([[-2.72, 2.2], [-2.78, 2.05], [-2.8, 0.55], [-2.72, y0], ...arch(K, R + 0.09, y0), ...arch(F, R + 0.09, y0), [2.6, y0], [2.72, 0.52], [2.7, 0.92], [2.52, 1.12], [1.95, 1.27], [1.18, 2.08], [0.9, 2.24], [0.4, 2.3], [-2.5, 2.3]], W, body, 0.09);
  b.box(W - 0.3, 0.36, 5, M.black, 0, 0.5, 0);
  for (const k of [-1, 1]) { const x = k * (W / 2 + 0.004), out = (n) => x + k * n;
    b.pane([[1.86, 1.24], [1.24, 1.9], [0.72, 1.9], [0.72, 1.24]], M.glass, x); b.box(0.012, 1.5, 0.02, M.black, out(0), 1.2, 0.62); b.box(0.012, 0.8, 0.02, M.black, out(0), 0.88, 1.28);
    b.box(0.012, 1.62, 0.018, M.black, out(0), 1.25, -0.62); b.box(0.012, 0.03, 1.9, M.black, out(0), 1.42, -1.6); b.box(0.03, 0.05, 0.2, M.black, out(0.012), 1.12, 0.78); b.box(0.03, 0.05, 0.2, M.black, out(0.012), 1.12, 0.46);
    b.box(0.01, 0.2, 5.1, std(stripe, 0.35), out(0.002), 0.78, -0.12); b.box(0.02, 0.1, 5.2, M.black, out(0.004), 0.5, 0);
    b.soft(0.16, 0.26, 0.09, 0.03, M.black, k * (W / 2 + 0.17), 1.36, 1.5); b.box(0.14, 0.03, 0.04, M.black, k * (W / 2 + 0.06), 1.28, 1.5);
    b.soft(0.34, 0.2, 0.12, 0.05, M.black, k * 0.72, 0.9, 2.66); b.soft(0.24, 0.1, 0.05, 0.02, M.lamp, k * 0.72, 0.92, 2.72); b.box(0.1, 0.42, 0.04, M.red, k * 0.86, 1.18, -2.83); }
  const screen = b.add(new THREE.PlaneGeometry(W - 0.26, 1.06), M.glass, 0, 1.69, 1.62, -0.76); screen.position.addScaledVector(new THREE.Vector3(0, Math.sin(0.76), Math.cos(0.76)), 0.085);
  b.box(1.0, 0.18, 0.04, M.black, 0, 0.88, 2.8); b.soft(W - 0.08, 0.22, 0.2, 0.06, M.black, 0, 0.5, 2.72); b.soft(W - 0.1, 0.2, 0.16, 0.05, M.black, 0, 0.48, -2.82); b.box(0.02, 1.7, 0.02, M.black, 0, 1.3, -2.885);
  for (const k of [-1, 1]) b.add(new THREE.PlaneGeometry(0.66, 0.5), M.glass, k * 0.44, 1.78, -2.892, 0, Math.PI); for (const [z, r] of [[2.835, 0], [-2.912, Math.PI]]) b.add(new THREE.PlaneGeometry(0.46, 0.13), std('#e8ebef'), 0, 0.52, z, 0, r);
  b.wheels(R, 0.23, 5, [K, F], W / 2 - 0.12); return b.g;
}

/** A box truck: a cab over the wheels, a separate load box on a frame, twin back wheels, roll-up door. */
export function boxTruck(color = '#2f6bff') {
  const b = new Build(), W = 2.3, cab = paint(color), R = 0.46, F = 2.85, K = -2.1, load = std('#eef1f5', 0.45);
  b.side([[1.9, 2.5], [1.9, 0.6], ...arch(F, R + 0.1, 0.6), [3.9, 0.6], [3.98, 0.8], [3.96, 1.45], [3.62, 2.42], [3.4, 2.56], [2.1, 2.58]], W - 0.1, cab, 0.08);
  b.side([[1.9, 2.6], [3.1, 2.6], [2.5, 3.1], [1.9, 3.24]], W - 0.4, cab, 0.06);
  b.box(W, 2.65, 5.55, load, 0, 2.12, -1.1); for (const y of [0.82, 3.42]) b.box(W + 0.06, 0.09, 5.6, M.steel, 0, y, -1.1); for (const z of [-3.88, 1.68]) for (const k of [-1, 1]) b.box(0.08, 2.65, 0.08, M.steel, k * (W / 2), 2.12, z);
  for (const k of [-1, 1]) { for (let z = -3.4; z < 1.6; z += 0.5) b.box(0.012, 2.5, 0.02, std('#cfd5dd', 0.5), k * (W / 2 + 0.004), 2.12, z); b.box(0.014, 0.42, 5.4, std(color, 0.4), k * (W / 2 + 0.008), 1.3, -1.1);
    b.pane([[3.72, 1.58], [3.44, 2.34], [2.45, 2.34], [2.45, 1.58]], M.glass, k * (W / 2 - 0.045)); b.box(0.014, 1.8, 0.02, M.black, k * (W / 2 - 0.044), 1.55, 2.36); b.box(0.03, 0.05, 0.2, M.black, k * (W / 2 - 0.03), 1.44, 2.52);
    b.soft(0.14, 0.52, 0.1, 0.03, M.black, k * (W / 2 + 0.16), 1.98, 3.72); b.box(0.2, 0.03, 0.03, M.black, k * (W / 2 + 0.05), 2.22, 3.7); b.soft(0.36, 0.2, 0.08, 0.03, M.black, k * 0.8, 0.98, 4.02); b.soft(0.26, 0.11, 0.05, 0.02, M.lamp, k * 0.8, 0.98, 4.06);
    b.box(0.05, 0.5, 1.6, M.grey, k * (W / 2 - 0.06), 0.58, 0.35); b.box(0.14, 0.24, 0.06, M.red, k * 0.95, 0.72, -3.92); b.add(new THREE.CylinderGeometry(0.24, 0.24, 0.9, 20).rotateX(Math.PI / 2), M.steel, k * 0.86, 0.6, 1.3); }
  b.box(0.8, 0.22, 7.2, M.black, 0, 0.68, -0.2); const s = b.add(new THREE.PlaneGeometry(W - 0.36, 0.94), M.glass, 0, 1.96, 3.86, -0.33); s.position.z += 0.045;
  b.box(1.3, 0.3, 0.05, M.black, 0, 1.24, 4.06); for (let i = 0; i < 3; i++) b.box(1.2, 0.025, 0.02, M.steel, 0, 1.15 + i * 0.09, 4.09); b.soft(W, 0.32, 0.24, 0.06, M.grey, 0, 0.62, 3.98);
  for (let i = 0; i < 9; i++) b.box(W - 0.24, 0.24, 0.03, std(i % 2 ? '#dfe4ea' : '#e8ecf1', 0.5), 0, 1.06 + i * 0.265, -3.89); b.box(W, 0.12, 0.2, M.black, 0, 0.48, -3.9); b.box(0.5, 0.05, 0.06, M.steel, 0, 1.1, -3.93);
  b.wheels(R, 0.3, 8, [K, F], W / 2 - 0.2); b.wheels(R, 0.26, 8, [K], W / 2 - 0.52); return b.g;
}

/** A delivery scooter with its box on the back. */
export function scooter(color = '#ffc41f') {
  const b = new Build(), body = paint(color), R = 0.235, F = 0.64, K = -0.62;
  for (const z of [F, K]) { const w = wheel(R, 0.11, 5); w.position.set(0, R, z); b.g.add(w); const w2 = wheel(R, 0.11, 5); w2.position.set(0, R, z); w2.rotation.y = Math.PI; b.g.add(w2); }
  const fender = (z, r, from, to) => b.add(new THREE.CylinderGeometry(r, r, 0.15, 20, 1, true, from, to).rotateZ(Math.PI / 2), Object.assign(body, { side: 2 }), 0, R, z); fender(F, 0.275, 0.3, 2.3); fender(K, 0.275, 0.2, 2.4);
  for (const k of [-1, 1]) { b.rod([k * 0.085, R, F], [k * 0.06, 0.78, F - 0.2], 0.018, M.steel); b.rod([k * 0.1, R, K], [k * 0.13, 0.52, K + 0.12], 0.022, M.black); }
  b.side([[0.33, 0.27], [0.4, 0.27], [0.5, 0.5], [0.47, 0.8], [0.4, 0.98], [0.33, 0.98], [0.4, 0.78], [0.42, 0.5]], 0.44, body, 0.018);
  b.soft(0.36, 0.08, 0.56, 0.03, body, 0, 0.27, 0.12); b.box(0.3, 0.012, 0.46, M.rubber, 0, 0.316, 0.12);
  b.side([[-0.1, 0.25], [-0.13, 0.62], [-0.22, 0.7], [-0.86, 0.72], [-0.98, 0.66], [-0.9, 0.52], [-0.62, 0.47], [-0.36, 0.42], [-0.28, 0.25]], 0.34, body, 0.05); b.side([[-0.12, 0.69], [-0.16, 0.78], [-0.4, 0.8], [-0.62, 0.79], [-0.64, 0.7]], 0.3, M.black, 0.035);
  b.soft(0.24, 0.17, 0.17, 0.05, body, 0, 1.03, 0.4); b.add(new THREE.CylinderGeometry(0.072, 0.072, 0.03, 24).rotateX(Math.PI / 2), M.steel, 0, 1.03, 0.485); b.add(new THREE.CircleGeometry(0.06, 24), M.lamp, 0, 1.03, 0.503); b.soft(0.16, 0.02, 0.1, 0.01, M.glass, 0, 1.118, 0.38, 0.35);
  b.pipe([[-0.36, 1.07, 0.27], [-0.2, 1.1, 0.33], [0, 1.08, 0.37], [0.2, 1.1, 0.33], [0.36, 1.07, 0.27]], 0.015, M.steel); for (const k of [-1, 1]) { b.rod([k * 0.25, 1.09, 0.31], [k * 0.38, 1.066, 0.262], 0.024, M.rubber); b.rod([k * 0.2, 1.11, 0.33], [k * 0.27, 1.29, 0.33], 0.008, M.steel); b.soft(0.12, 0.075, 0.025, 0.012, M.black, k * 0.29, 1.31, 0.33); b.rod([k * 0.22, 1.1, 0.35], [k * 0.36, 1.085, 0.31], 0.006, M.steel); b.soft(0.05, 0.04, 0.03, 0.01, M.amber, k * 0.19, 0.84, 0.475); }
  b.pipe([[0.14, 0.24, -0.25], [0.2, 0.22, -0.45], [0.21, 0.27, -0.7]], 0.028, M.steel); b.add(new THREE.CapsuleGeometry(0.052, 0.3, 6, 14).rotateX(Math.PI / 2 - 0.16), M.black, 0.215, 0.29, -0.82); b.box(0.16, 0.06, 0.03, M.red, 0, 0.64, -0.985); b.add(new THREE.PlaneGeometry(0.17, 0.11), std('#e8ebef'), 0, 0.5, -0.99, 0.2, Math.PI);
  for (const k of [-1, 1]) b.rod([k * 0.12, 0.7, -0.7], [k * 0.12, 0.82, -0.8], 0.012, M.black); b.box(0.36, 0.02, 0.44, M.black, 0, 0.825, -0.84);
  b.soft(0.5, 0.42, 0.48, 0.045, std('#191c22', 0.6), 0, 1.05, -0.85); b.soft(0.52, 0.09, 0.5, 0.035, std(color, 0.4), 0, 1.265, -0.85); b.box(0.09, 0.07, 0.02, M.steel, 0, 1.2, -1.095); const l = word('RUSH', '#191c22', color); for (const k of [-1, 1]) b.add(new THREE.PlaneGeometry(0.4, 0.125), l, k * 0.2515, 1.04, -0.85, 0, (k * Math.PI) / 2); b.add(new THREE.PlaneGeometry(0.4, 0.125), l, 0, 1.02, -1.0915, 0, Math.PI);
  return b.g;
}

/** Brown paper takeaway bag: creased sides, rolled top, twisted handles, a sticker and the order slip. */
export function foodBag() {
  const b = new Build(), kraft = painted(256, 256, (x) => { x.fillStyle = '#c58f57'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 2600; i++) { x.fillStyle = Math.random() > 0.5 ? 'rgba(255,225,180,.10)' : 'rgba(80,45,15,.10)'; x.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 7, 1); } }, { roughness: 0.92, side: 2 });
  const W = 0.34, D = 0.22, H = 0.46, P = [], U = []; const lv = [[0, 1, 1, 0], [0.02, 1.01, 1.01, 0], [0.3, 1.0, 0.98, 0.012], [0.4, 0.985, 0.8, 0.03], [H, 0.97, 0.5, 0.045]];
  const ring = ([y, w, d, pinch]) => { const x = (W / 2) * w, z = (D / 2) * d; return [[x, y, z], [x - pinch, y, 0], [x, y, -z], [0, y, -z * 0.98], [-x, y, -z], [-x + pinch, y, 0], [-x, y, z], [0, y, z * 1.03], [x, y, z]]; };
  for (let j = 0; j < lv.length - 1; j++) { const A = ring(lv[j]), B = ring(lv[j + 1]); for (let i = 0; i < 8; i++) for (const [q, u, v] of [[A[i], i, j], [A[i + 1], i + 1, j], [B[i + 1], i + 1, j + 1], [A[i], i, j], [B[i + 1], i + 1, j + 1], [B[i], i, j + 1]]) { P.push(...q); U.push(u / 4, v / 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.computeVertexNormals(); b.add(g, kraft);
  b.box(W, 0.004, D, kraft, 0, 0.002, 0); b.soft(W * 0.98, 0.07, 0.125, 0.012, kraft, 0, H + 0.02, 0); b.box(W * 0.98, 0.005, 0.13, std('#8f6236', 0.9), 0, H - 0.012, 0);
  const rope = std('#a8733d', 0.95); for (const z of [0.066, -0.066]) b.pipe([[-0.075, H - 0.01, z], [-0.075, H + 0.1, z], [-0.045, H + 0.155, z * 0.9], [0.045, H + 0.155, z * 0.9], [0.075, H + 0.1, z], [0.075, H - 0.01, z]], 0.008, rope, 26);
  const sticker = painted(256, 256, (x) => { x.clearRect(0, 0, 256, 256); x.fillStyle = '#ff5a1f'; x.beginPath(); x.arc(128, 128, 122, 0, 7); x.fill(); x.strokeStyle = x.fillStyle = '#fff6e8'; x.lineCap = 'round'; x.lineWidth = 13; x.beginPath(); x.moveTo(98, 122); x.lineTo(98, 200); x.stroke(); for (const k of [-20, 0, 20]) { x.lineWidth = 9; x.beginPath(); x.moveTo(98 + k, 58); x.lineTo(98 + k, 100); x.stroke(); } x.lineWidth = 9; x.beginPath(); x.arc(98, 100, 20, 0, Math.PI); x.stroke(); x.beginPath(); x.ellipse(160, 88, 19, 32, 0, 0, 7); x.fill(); x.lineWidth = 13; x.beginPath(); x.moveTo(160, 110); x.lineTo(160, 200); x.stroke(); }, { transparent: true, roughness: 0.4 });
  for (const k of [1, -1]) b.add(new THREE.PlaneGeometry(0.17, 0.17), sticker, 0, 0.19, k * 0.1175, 0, k > 0 ? 0 : Math.PI);
  b.add(new THREE.PlaneGeometry(0.075, 0.13), painted(96, 160, (x) => { x.fillStyle = '#fbfbf8'; x.fillRect(0, 0, 96, 160); x.fillStyle = '#3a3d44'; for (let i = 0; i < 9; i++) x.fillRect(10, 14 + i * 14, i % 3 ? 50 : 74, 4); for (let i = 0; i < 20; i++) x.fillRect(10 + i * 3.8, 140, i % 3 ? 1.5 : 3, 14); }), 0.105, H - 0.045, 0.0875, -0.3); return b.g;
}

/** A shopping bag with the groceries showing. */
export function groceryBag() {
  const b = new Build(), cloth = std('#f6efe0', 0.9, 0, { side: 2 }), W = 0.38, D = 0.24, H = 0.34; for (const [w, d, x, z] of [[W, 0.012, 0, D / 2], [W, 0.012, 0, -D / 2], [0.012, D, W / 2, 0], [0.012, D, -W / 2, 0]]) b.soft(w, H, d, 0.005, cloth, x, H / 2, z); b.box(W, 0.01, D, cloth, 0, 0.006, 0); b.box(W - 0.03, 0.01, D - 0.03, std('#b9ab90', 1), 0, H - 0.07, 0);
  const band = std('#ff5a1f', 0.8); for (const z of [D / 2 + 0.007, -D / 2 - 0.007]) { b.box(W, 0.035, 0.004, band, 0, H - 0.03, z); for (const x of [-0.09, 0.09]) b.box(0.028, H - 0.05, 0.004, band, x, H / 2 - 0.02, z); b.pipe([[-0.09, H - 0.02, z], [-0.085, H + 0.1, z * 1.05], [0, H + 0.15, z * 1.1], [0.085, H + 0.1, z * 1.05], [0.09, H - 0.02, z]], 0.011, band, 22); }
  const crust = std('#c98436', 0.75), cut = std('#8d5117', 0.8), loaf = b.add(new THREE.CapsuleGeometry(0.036, 0.36, 8, 16), crust, -0.12, H + 0.09, 0.02, 0.1, 0, 0.24); for (let i = 0; i < 5; i++) for (const k of [1, -1]) { const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.045, 4, 8), cut); c.position.set(0, -0.02 + i * 0.045, k * 0.0335); c.rotation.z = 0.9 * k; loaf.add(c); }
  b.box(0.085, 0.24, 0.085, std('#eef3fa', 0.4), 0.115, H + 0.02, -0.035); b.box(0.087, 0.09, 0.087, std('#2f7bea', 0.4), 0.115, H + 0.03, -0.035); b.side([[-0.0425, 0], [0, 0.05], [0.0425, 0]], 0.085, std('#eef3fa', 0.4), 0, 0).position.set(0.115, H + 0.14, -0.035); b.box(0.085, 0.022, 0.006, std('#dfe7f1', 0.4), 0.115, H + 0.2, -0.035);
  const leaf = std('#3f9b3a', 0.7, 0, { side: 2 }), pale = std('#a9cf6b', 0.7); for (let i = 0; i < 9; i++) { const a = i * 0.7, r = 0.03 + (i % 3) * 0.012; const l = b.add(new THREE.SphereGeometry(0.052, 10, 8, 0, Math.PI), i % 3 ? leaf : pale, 0.0 + Math.cos(a) * r, H + 0.035 + (i % 4) * 0.022, 0.045 + Math.sin(a) * r, -0.5, a, 0); l.scale.set(1, 1.35, 0.5); }
  for (const [x, z] of [[0.03, -0.06], [-0.04, -0.065]]) { b.add(new THREE.SphereGeometry(0.043, 20, 14), std('#ff8c1a', 0.55), x, H - 0.005, z); b.add(new THREE.CylinderGeometry(0.004, 0.006, 0.012, 6), std('#46631f'), x, H + 0.038, z); } b.add(new THREE.SphereGeometry(0.044, 20, 14).scale(1, 0.9, 1), std('#d9231f', 0.25), 0.12, H - 0.005, 0.065); return b.g;
}

/** The direction arrow from a navigation screen, as a solid thing. */
export function arrow(color = '#25e6a2') {
  const s = (k) => { const h = new THREE.Shape(); h.moveTo(0, 1 * k); h.lineTo(0.72 * k, -0.8 * k); h.lineTo(0, -0.42 * k); h.lineTo(-0.72 * k, -0.8 * k); h.closePath(); return h; }, b = new Build();
  b.add(new THREE.ExtrudeGeometry(s(1), { depth: 0.16, bevelEnabled: true, bevelSize: 0.13, bevelThickness: 0.08, bevelSegments: 5 }).rotateX(-Math.PI / 2).rotateY(Math.PI), std('#f5fffb', 0.25, 0, { emissive: '#bfffe6', emissiveIntensity: 0.25 }), 0, 0.12, 0);
  b.add(new THREE.ExtrudeGeometry(s(0.94), { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 }).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.75, roughness: 0.3 }), 0, 0.36, 0); return b.g;
}

/** One thing a driver logs, as a solid tile you could hold: a trip, fuel, a toll or pay. */
export function tile(kind) {
  const b = new Build(), art = painted(256, 256, (x) => { x.fillStyle = '#0fbf87'; x.fillRect(0, 0, 256, 256); x.strokeStyle = x.fillStyle = '#ffffff'; x.lineWidth = 17; x.lineCap = x.lineJoin = 'round'; const go = (...p) => { x.beginPath(); p.forEach(([a, c], i) => (i ? x.lineTo(a, c) : x.moveTo(a, c))); x.stroke(); };
    if (kind === 'trip') { x.beginPath(); x.arc(72, 186, 17, 0, 7); x.stroke(); x.beginPath(); x.moveTo(92, 186); x.lineTo(160, 186); x.arc(160, 156, 30, Math.PI / 2, -Math.PI / 2, true); x.lineTo(98, 126); x.arc(98, 98, 28, Math.PI / 2, -Math.PI / 2); x.lineTo(162, 70); x.stroke(); x.beginPath(); x.arc(184, 70, 20, 0, 7); x.fill(); }
    if (kind === 'fuel') { x.strokeRect(66, 58, 80, 142); x.fillRect(84, 78, 44, 34); go([48, 202], [164, 202]); go([148, 128], [172, 128], [172, 172], [190, 184], [206, 168], [206, 104], [178, 76]); }
    if (kind === 'toll') { x.fillRect(52, 92, 40, 112); go([44, 206], [112, 206]); go([96, 116], [212, 78]); x.lineWidth = 9; x.strokeStyle = '#0fbf87'; for (const q of [128, 158, 188]) go([q, 97 - (q - 128) * 0.33], [q + 8, 112 - (q - 120) * 0.33]); }
    if (kind === 'pay') { x.font = '700 118px Grotesk, Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('J$', 128, 136); } }, { roughness: 0.35 });
  art.emissiveMap = art.map; art.emissive = new THREE.Color('#ffffff'); art.emissiveIntensity = 0.3; b.soft(1, 1, 0.16, 0.07, std('#0fbf87', 0.35), 0, 0, 0); for (const k of [0, 1]) b.add(new THREE.PlaneGeometry(0.84, 0.84), art, 0, 0, k ? -0.0815 : 0.0815, 0, k * Math.PI); return b.g;
}

/** A map pin: one smooth drop with a hole of white. */
export function pin(color = '#ff3b4e', dot = '#ffffff') {
  const pts = [[0, 0], [0.05, 0.1], [0.2, 0.5], [0.42, 0.95], [0.56, 1.3], [0.6, 1.58], [0.55, 1.86], [0.4, 2.08], [0.2, 2.18], [0, 2.2]], b = new Build(), c = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  b.add(new THREE.LatheGeometry(c.getPoints(40), 40), paint(color)); for (const k of [0, 1]) b.add(new THREE.SphereGeometry(0.29, 24, 14).scale(1, 1, 0.35), std(dot, 0.3), 0, 1.58, k ? -0.52 : 0.52); return b.g;
}
export { car, bus };

/** Bake a model down to one shape per material, then draw as many as needed in one go. */
export class Crowd {
  constructor(model, count) {
    model.updateMatrixWorld(true); const by = new Map();
    const take = (geometry, material, matrix) => { let g = geometry.index ? geometry.toNonIndexed() : geometry.clone(); const n = g.attributes.position.count; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2)); g.clearGroups(); g.applyMatrix4(matrix); if (!by.has(material)) by.set(material, []); by.get(material).push(g); };
    model.traverse((m) => { if (!m.isMesh) return; if (!Array.isArray(m.material)) { take(m.geometry, m.material, m.matrixWorld); return; }
      const flat = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; for (const { start, count: n, materialIndex } of m.geometry.groups) { const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const a = flat.attributes[k]; g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, (start + n) * a.itemSize), a.itemSize)); } take(g, m.material[materialIndex], m.matrixWorld); } });
    this.group = new THREE.Group(); this.meshes = [...by].map(([m, l]) => { const q = new THREE.InstancedMesh(mergeGeometries(l), m, count); q.castShadow = !m.transparent; q.frustumCulled = false; this.group.add(q); return q; }); this.count = count;
  }
  set(i, matrix) { for (const m of this.meshes) m.setMatrixAt(i, matrix); }
  done() { for (const m of this.meshes) m.instanceMatrix.needsUpdate = true; }
}
