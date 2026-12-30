/**
 * The things on the strands, built in Blender (apps/nexus/models). Each file is one object whose parts are named
 * `object|material`, with one small picture of soft shadow. Colours are chosen here, so one van can be any colour.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { painted, word } from './travellers.js';

const files = {}, NAMES = ['van', 'truck', 'car', 'bus', 'scooter', 'foodbag', 'groceries'];
/** Fetch everything once, before the scene is made. */
export async function load(names = NAMES, unpack = '/three/examples/jsm/libs/draco/gltf/') {
  const d = new DRACOLoader().setDecoderPath(unpack), g = new GLTFLoader().setDRACOLoader(d);
  await Promise.all(names.map(async (n) => { files[n] = (await g.loadAsync(new URL(`models/${n}.glb`, import.meta.url).href)).scene; })); d.dispose();
}

const flat = (color, roughness, metalness = 0, more = {}) => [THREE.MeshStandardMaterial, { color, roughness, metalness, ...more }];
const LOOK = {
  paint: [THREE.MeshPhysicalMaterial, { color: '#f3f5f8', metalness: 0.12, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.05 }], accent: flat('#4f5bff', 0.35), load: flat('#eef1f5', 0.42),
  glass: [THREE.MeshPhysicalMaterial, { color: '#0a1018', roughness: 0.04, metalness: 0, clearcoat: 1, envMapIntensity: 1.7 }], black: flat('#15171c', 0.55), rubber: flat('#0d0e11', 0.88), steel: flat('#c3cad5', 0.26, 1), grey: flat('#6a717d', 0.45, 0.5), plate: flat('#eef0f3', 0.5),
  lamp: flat('#ffffff', 0.2, 0, { emissive: '#eaf2ff', emissiveIntensity: 1.7 }), red: flat('#c40f1c', 0.25, 0, { emissive: '#ff1626', emissiveIntensity: 0.3 }), amber: flat('#ff9412', 0.3, 0, { emissive: '#ff7a00', emissiveIntensity: 0.45 }), case: flat('#1b1e25', 0.6),
  kraft: flat('#c08a52', 0.93), fold: flat('#a97643', 0.93), rope: flat('#a06c38', 0.95), slip: flat('#fbfbf7', 0.7), cloth: flat('#f4ecdc', 0.92), inside: flat('#c9bda4', 1), band: flat('#ff5a1f', 0.8), crust: flat('#cb8638', 0.7), milk: flat('#f3f6fb', 0.4), blue: flat('#2f7bea', 0.4), red2: flat('#e0322c', 0.4),
  leaf: flat('#3c9437', 0.65, 0, { side: 2 }), leaf2: flat('#5fae3f', 0.65, 0, { side: 2 }), pale: flat('#b9d978', 0.65, 0, { side: 2 }), orange: flat('#ff8c1a', 0.5), tomato: flat('#d9231f', 0.22),
};
/** Seats and warm light behind a bus window, drawn in the glass. */
const lit = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { float up = smoothstep(1.35, 2.5, vL.y), sx = fract(vL.z * 1.18), side = step(1.1, abs(vL.x)), low = step(vL.y, 1.4);
      float seat = side * (1. - low) * step(vL.y, 1.9 - .08 * smoothstep(.3, 0., abs(sx - .45))) * step(.2, sx) * step(sx, .72);
      vec3 warm = vec3(1., .76, .46) * (.10 + .34 * up) + vec3(1., .92, .78) * .5 * step(2.42, vL.y) * step(vL.y, 2.48) * side;
      totalEmissiveRadiance += mix(warm, vec3(.02, .05, .12), seat) * mix(.35, .85, side); }`); };

/** One object, in the colours asked for: make('van', { paint: '#fff', accent: '#00f' }). `far` is the light copy, sharing the same paint. */
export function make(name, colours = {}, far = false, made = {}) {
  const g = files[name].getObjectByName(name + (far ? '-far' : '')).clone(true);
  g.traverse((m) => { if (!m.isMesh) return; const k = m.material.name.split('|')[1].split('.')[0], shade = m.material.map; if (shade) { shade.colorSpace = THREE.NoColorSpace; shade.anisotropy = 4; }
    m.material = made[k] ??= (() => { const [Kind, p] = LOOK[k], x = new Kind({ ...p, map: shade, aoMap: shade, aoMapIntensity: 0.6 }); if (colours[k]) x.color.set(colours[k]); if (name === 'bus' && k === 'glass') x.onBeforeCompile = lit; return x; })(); });
  return g;
}

const plane = (w, h, m, x, y, z, ry = 0) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(x, y, z); q.rotation.y = ry; return q; };
const sticker = () => painted(256, 256, (x) => { x.clearRect(0, 0, 256, 256); x.fillStyle = '#ff5a1f'; x.beginPath(); x.arc(128, 128, 122, 0, 7); x.fill(); x.strokeStyle = x.fillStyle = '#fff6e8'; x.lineCap = 'round'; x.lineWidth = 13; x.beginPath(); x.moveTo(98, 122); x.lineTo(98, 200); x.stroke(); for (const k of [-20, 0, 20]) { x.lineWidth = 9; x.beginPath(); x.moveTo(98 + k, 58); x.lineTo(98 + k, 100); x.stroke(); } x.lineWidth = 9; x.beginPath(); x.arc(98, 100, 20, 0, Math.PI); x.stroke(); x.beginPath(); x.ellipse(160, 88, 19, 32, 0, 0, 7); x.fill(); x.lineWidth = 13; x.beginPath(); x.moveTo(160, 110); x.lineTo(160, 200); x.stroke(); }, { transparent: true, roughness: 0.4 });
const glow = (m) => { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = m.map; m.emissiveIntensity = 0.7; return m; };
/** What is written on them. */
const DRESS = {
  scooter: (g) => { const l = word('RUSH', '#1b1e25', '#ffc41f'); for (const k of [-1, 1]) g.add(plane(0.38, 0.12, l, k * 0.2525, 1.05, -0.87, (k * Math.PI) / 2)); g.add(plane(0.38, 0.12, l, 0, 1.05, -1.1125, Math.PI)); },
  foodbag: (g) => { const s = sticker(); for (const k of [1, -1]) g.add(plane(0.18, 0.18, s, 0, 0.155, k * 0.1145, k > 0 ? 0 : Math.PI)); const q = plane(0.07, 0.128, painted(96, 160, (x) => { x.fillStyle = '#fbfbf8'; x.fillRect(0, 0, 96, 160); x.fillStyle = '#3a3d44'; for (let i = 0; i < 9; i++) x.fillRect(10, 14 + i * 14, i % 3 ? 50 : 74, 4); for (let i = 0; i < 20; i++) x.fillRect(10 + i * 3.8, 140, i % 3 ? 1.5 : 3, 14); }), 0.105, 0.429, 0.0618); q.rotation.x = -0.05; g.add(q); },
  bus: (g) => { g.add(plane(1.7, 0.25, glow(word('ROAM PLUG', '#07090f', '#ffb02e', 1024, 150, 104)), 0, 2.79, 5.80)); },
  taxi: (g) => { const s = glow(word('TAXI', '#ffe27a', '#17130a', 256, 80, 58)), dark = new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.5 }), b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.17, 0.2), [dark, dark, dark, dark, s, s]); b.position.set(0, 1.585, -0.12); g.add(b); },
};
/** The near copy, dressed, and the far one: every part in one mesh with its colour painted on, so a whole street of them is one draw. */
export function traveller(name, colours = {}, extra = null) {
  const made = {}, near = make(name, colours, false, made), l = []; DRESS[name]?.(near); if (extra) DRESS[extra](near);
  const far = make(name, colours, true, made); far.updateMatrixWorld(true); let shade = null;
  far.traverse((m) => { if (!m.isMesh) return; const g = m.geometry.clone().applyMatrix4(m.matrixWorld), n = g.attributes.position.count, c = m.material.color, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); for (const k of ['position', 'normal', 'uv']) { const q = g.attributes[k]; if (q.isInterleavedBufferAttribute || !(q.array instanceof Float32Array)) { const f = new Float32Array(q.count * q.itemSize); for (let i = 0; i < q.count; i++) for (let j = 0; j < q.itemSize; j++) f[i * q.itemSize + j] = q.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, q.itemSize)); } } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); shade ??= m.material.map; l.push(g); });
  if (extra === 'taxi') { const g = new THREE.BoxGeometry(0.62, 0.17, 0.2).translate(0, 1.585, -0.12), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([1, 0.75, 0.2], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.attributes.uv.array.fill(0); l.push(g); }
  return { near, far: new THREE.Mesh(mergeGeometries(l), new THREE.MeshStandardMaterial({ vertexColors: true, map: shade, roughness: 0.42 })), long: new THREE.Box3().setFromObject(near).getSize(new THREE.Vector3()).length() };
}
