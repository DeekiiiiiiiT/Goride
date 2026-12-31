/**
 * What travels on the strands. Metres; the front faces +z and everything stands on y = 0.
 * The vehicles and bags are built in Blender (models.js); the simple signs are made here. No people in any of them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const std = (color, roughness = 0.5, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
const paint = (color) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.15, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 });

class Build {
  constructor() { this.g = new THREE.Group(); }
  add(geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); this.g.add(m); return m; }
  soft(w, h, d, r, m, x, y, z, rx = 0, ry = 0, rz = 0) { return this.add(new RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z, rx, ry, rz); }
}
/** Words or a picture painted on something. */
export function painted(w, h, draw, more = {}) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, ...more }); }
export const word = (text, bg, fg, w = 512, h = 160, size = 110) => painted(w, h, (x) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = `700 ${size}px Grotesk, Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + size * 0.06); });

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
  /** Draw only the first n. */
  done(n = this.count) { for (const m of this.meshes) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; } }
}
