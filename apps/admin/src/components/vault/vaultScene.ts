/**
 * The vault door on Dominion's sign-in: real 3D, drawn on the page's own canvas.
 * It only draws. It never touches the form, the session or any request, so sign-in works the same without it.
 * Loaded in its own file by vaultControl.ts, only while the sign-in door is on screen.
 */
import * as T from 'three';

const TAU = Math.PI * 2;
/** A phone gets fewer edges and a simpler metal: it can't show more, and building them would freeze the form. */
const phone = innerWidth < 700;
const bevelSegments = phone ? 1 : 2;
const round = (n: number) => (phone ? Math.ceil(n / 2) : n);
type Ease = (t: number) => number;
const ease = {
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  in: (t: number) => t * t * t,
  back: (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2),
};

function circlePath(r: number) {
  const p = new T.Path();
  p.absarc(0, 0, r, 0, TAU, true);
  return p;
}
function annulus(rIn: number, rOut: number, depth: number, bevel = 0.05) {
  const s = new T.Shape();
  s.absarc(0, 0, rOut, 0, TAU, false);
  s.holes.push(circlePath(rIn));
  return new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments, curveSegments: round(120) });
}
function sector(rIn: number, rOut: number, a0: number, a1: number, depth: number, bevel = 0.04) {
  const s = new T.Shape();
  s.absarc(0, 0, rOut, a0, a1, false);
  s.absarc(0, 0, rIn, a1, a0, true);
  return new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments, curveSegments: round(24) });
}
function gear(rIn: number, rOut: number, rCut: number, teeth: number, depth: number) {
  const s = new T.Shape();
  const step = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    s.absarc(0, 0, rOut, a, a + step * 0.62, false);
    s.absarc(0, 0, rCut, a + step * 0.7, a + step * 0.92, false);
  }
  s.closePath();
  const hole = new T.Path();
  for (let i = 0; i <= 120; i++) { const a = (-i / 120) * TAU; if (i) hole.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn); else hole.moveTo(rIn, 0); }
  s.holes.push(hole);
  return new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.05, bevelSegments, curveSegments: round(10) });
}
function blade(n: number, R: number) {
  const step = TAU / n;
  const twist = 1.15;
  const at = (t: number, base: number): [number, number] => {
    const r = R * t;
    const a = base + twist * (1 - t) * (1 - t);
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const s = new T.Shape();
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const [x, y] = at(0.012 + (0.988 * i) / N, 0);
    if (i) s.lineTo(x, y); else s.moveTo(x, y);
  }
  s.absarc(0, 0, R, 0, step, false);
  for (let i = N; i >= 0; i--) s.lineTo(...at(0.012 + (0.988 * i) / N, step));
  return new T.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.06, bevelOffset: -0.045, bevelSegments, curveSegments: round(20) });
}

/** Lathe marks and the fan of light a turned metal disc shows. Drawn here, shared by every round part. */
function turnedMetal() {
  const S = 1024;
  const make = (paint: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    paint(c.getContext('2d')!);
    const t = new T.CanvasTexture(c);
    t.repeat.set(1 / 13.4, 1 / 13.4);
    t.offset.set(0.5, 0.5);
    t.anisotropy = 4;
    return t;
  };
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rings = make((g) => {
    g.fillStyle = '#b4b4b4';
    g.fillRect(0, 0, S, S);
    for (let r = 2; r < S * 0.72; r += 1) {
      const v = 165 + rnd() * 70;
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = 0.6 + rnd() * 1.1;
      g.beginPath();
      g.arc(S / 2, S / 2, r, 0, TAU);
      g.stroke();
    }
  });
  const sheen = make((g) => {
    const f = g.createConicGradient(0.6, S / 2, S / 2);
    [1, 0.5, 0.82, 0.46, 1, 0.55, 0.9, 0.48, 1].forEach((v, i, a) => f.addColorStop(i / (a.length - 1), `rgb(${v * 255},${v * 255},${v * 255})`));
    g.fillStyle = f;
    g.fillRect(0, 0, S, S);
  });
  sheen.colorSpace = T.SRGBColorSpace;
  return { rings, sheen };
}

const PALETTE = `
vec3 aurora(float t){
  t = fract(t);
  vec3 v=vec3(.40,.24,1.), m=vec3(1.,.20,.60), c=vec3(1.,.40,.20), g=vec3(1.,.74,.34);
  if(t<.3) return mix(v,m,t/.3);
  if(t<.55) return mix(m,c,(t-.3)/.25);
  if(t<.75) return mix(c,g,(t-.55)/.2);
  return mix(g,v,(t-.75)/.25);
}`;

export type VaultLayout = { hubPx: number; offY: number };
type Lamp = { slide: T.Group; lampM: T.MeshBasicMaterial; out: number };

export function createVault(canvas: HTMLCanvasElement, opts: { still?: boolean; onLost?: () => void } = {}) {
  let reduced = !!opts.still; // also switched on by itself when the device can't keep up
  // A computer with no working graphics card would draw this a few times a second and freeze the form: it refuses
  // here, and the drawn door stays.
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  // Only useful while writing shaders, and it makes a phone wait half a second for each answer.
  renderer.debug.checkShaderErrors = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(34, 1, 0.05, 120);

  // Soft boxes the metal reflects.
  const envScene = new T.Scene();
  const envMats: T.Material[] = [];
  const box = (color: string, k: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const m = new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side: T.DoubleSide });
    const b = new T.Mesh(new T.BoxGeometry(sx, sy, sz), m);
    b.position.set(x, y, z);
    envScene.add(b);
    envMats.push(m);
  };
  box('#0a0910', 1, 0, 0, 0, 40, 40, 40);
  box('#ffffff', 9, 0, 12, 6, 14, 0.4, 3);
  box('#cfd2ff', 5, -13, 3, 5, 0.4, 9, 3);
  box('#7c5cff', 9, -11, -7, 9, 0.4, 5, 4);
  box('#ff6a4a', 8, 12, -5, 8, 0.4, 7, 3);
  box('#ffd9a8', 5, 11, 8, 6, 0.4, 4, 3);
  box('#ffffff', 2.5, 0, -12, 10, 10, 0.4, 2);
  const pm = new T.PMREMGenerator(renderer);
  const env = pm.fromScene(envScene, 0.03).texture;
  scene.environment = env;

  // Measured on a mid-range phone: the fine relief on the metal and full sharpness in flight cost it four frames in five.
  const turned = turnedMetal();
  const onDisc = { map: turned.sheen, roughnessMap: turned.rings, ...(phone ? {} : { bumpMap: turned.rings, bumpScale: 0.07 }) };
  const steel = new T.MeshStandardMaterial({ color: '#4b4858', metalness: 1, roughness: 0.46, ...onDisc });
  const block = new T.MeshStandardMaterial({ color: '#4b4858', metalness: 1, roughness: 0.34 });
  const dark = new T.MeshStandardMaterial({ color: '#25232e', metalness: 1, roughness: 0.56, ...onDisc });
  const wallM = new T.MeshStandardMaterial({ color: '#2b2836', metalness: 0.9, roughness: 0.56 });
  const bladeM = new T.MeshStandardMaterial({ color: '#33303f', metalness: 1, roughness: 0.42, roughnessMap: turned.rings });
  const chrome = new T.MeshStandardMaterial({ color: '#c9c5da', metalness: 1, roughness: 0.16 });
  const key = new T.DirectionalLight('#ffffff', 1.4);
  key.position.set(-4, 9, 12);
  scene.add(key);
  const roam = new T.PointLight('#ff8a5c', 40, 30, 1.6);
  scene.add(roam);

  const add = (geo: T.BufferGeometry, mat: T.Material, z = 0, parent: T.Object3D = scene) => {
    const m = new T.Mesh(geo, mat);
    m.position.z = z;
    parent.add(m);
    return m;
  };

  // Wall
  for (let i = 0; i < 12; i++) add(sector(6.72, 26, (i * TAU) / 12 + 0.006, ((i + 1) * TAU) / 12 - 0.006, 0.3, 0.06), wallM, -0.5);
  // Frame
  add(annulus(5.42, 6.62, 0.5, 0.09), steel, -0.35);
  add(annulus(5.56, 5.66, 0.05, 0.02), dark, 0.22);
  add(annulus(6.36, 6.44, 0.05, 0.02), dark, 0.22);
  const heads = new T.InstancedMesh(new T.CylinderGeometry(0.13, 0.15, 0.12, 6).rotateX(Math.PI / 2), chrome, 32);
  const M = new T.Matrix4();
  let hi = 0;
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU + TAU / 80;
    const top = Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.62;
    if (top || hi >= 32) continue;
    M.makeRotationZ(a).setPosition(Math.cos(a) * 6.0, Math.sin(a) * 6.0, 0.28);
    heads.setMatrixAt(hi++, M);
  }
  heads.count = hi;
  scene.add(heads);

  // Name cut into the frame
  const word = document.createElement('canvas');
  word.width = word.height = 2048;
  const wordTex = new T.CanvasTexture(word);
  wordTex.colorSpace = T.SRGBColorSpace;
  wordTex.anisotropy = 8;
  const wordM = new T.MeshBasicMaterial({ map: wordTex, transparent: true, depthWrite: false, toneMapped: false });
  add(new T.PlaneGeometry(13.2, 13.2), wordM, 0.3);
  const drawWord = () => {
    const g = word.getContext('2d')!;
    g.clearRect(0, 0, 2048, 2048);
    g.save();
    g.translate(1024, 1024);
    g.font = '64px Michroma, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = light ? '#1b1826' : '#f7f3ff';
    const t = 'DOMINION';
    const R = (6.07 / 13.2) * 2048;
    const w = [...t].map((c) => g.measureText(c).width + 26);
    const total = w.reduce((a, b) => a + b, 0);
    let x = -total / 2;
    [...t].forEach((c, i) => {
      const a = (x + w[i] / 2) / R;
      g.save();
      g.rotate(a);
      g.fillText(c, 0, -R);
      g.restore();
      x += w[i];
    });
    g.restore();
    wordTex.needsUpdate = true;
  };

  // Door body: gear ring that carries the bolts
  const door = new T.Group();
  scene.add(door);
  add(gear(4.42, 5.22, 5.06, 48, 0.42), dark, -0.3, door);
  add(annulus(4.5, 4.62, 0.06, 0.03), steel, 0.16, door);
  const bolts: Lamp[] = [];
  const boltGeo = new T.CylinderGeometry(0.135, 0.135, 1.24, 20).rotateZ(-Math.PI / 2);
  const capGeo = new T.CylinderGeometry(0.19, 0.19, 0.16, 20).rotateZ(-Math.PI / 2);
  for (let i = 0; i < 12; i++) {
    const g = new T.Group();
    g.rotation.z = (i / 12) * TAU + TAU / 24;
    door.add(g);
    const housing = add(new T.BoxGeometry(0.52, 0.56, 0.34), block, 0.3, g);
    housing.position.x = 4.86;
    const slide = new T.Group();
    slide.position.z = 0.4;
    g.add(slide);
    const rod = add(boltGeo, chrome, 0, slide);
    rod.position.x = 4.99;
    const cap = add(capGeo, block, 0, slide);
    cap.position.x = 4.5;
    const lampM = new T.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const lamp = add(new T.BoxGeometry(0.05, 0.3, 0.03), lampM, 0.49, g);
    lamp.position.x = 4.98;
    bolts.push({ slide, lampM, out: 1 });
  }

  // Dial
  const dial = new T.Group();
  scene.add(dial);
  add(annulus(3.86, 4.3, 0.36, 0.06), steel, -0.24, dial);
  const TICKS = 120;
  const tickM = new T.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const ticks = new T.InstancedMesh(new T.BoxGeometry(1, 1, 0.02), tickM, TICKS);
  for (let i = 0; i < TICKS; i++) {
    const a = (i / TICKS) * TAU;
    const big = i % 10 === 0;
    const len = big ? 0.26 : 0.13;
    const r = 4.22 - len / 2;
    M.makeRotationZ(a).scale(new T.Vector3(len, big ? 0.035 : 0.018, 1)).setPosition(Math.cos(a) * r, Math.sin(a) * r, 0.2);
    ticks.setMatrixAt(i, M);
    ticks.setColorAt(i, new T.Color('#8d88a3'));
  }
  dial.add(ticks);
  // Inner lip
  add(annulus(3.66, 3.78, 0.3, 0.05), chrome, -0.16);

  // Blades
  const N = 9;
  const bladeGeo = blade(N, 4.15);
  const blades: T.Mesh[] = [];
  for (let i = 0; i < N; i++) {
    const pivot = new T.Group();
    pivot.rotation.z = (i / N) * TAU;
    scene.add(pivot);
    const m = add(bladeGeo, bladeM, -0.62 - i * 0.0004, pivot);
    blades.push(m);
  }

  // Light plane in front: soft glow round the seams. Light plane behind: leaks through the blades.
  const uni = {
    uT: { value: 0 }, uPow: { value: 0.75 }, uChase: { value: 0 }, uAlert: { value: 0 }, uCold: { value: 0 },
    uHot: { value: 0 }, uLight: { value: 0 }, uHub: { value: 1 },
  };
  const glowMat = (frag: string, blend: T.Blending) => new T.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, toneMapped: false, blending: blend,
    vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 p; uniform float uT,uPow,uChase,uAlert,uCold,uHot,uLight,uHub; ${PALETTE}
      vec3 tone(float a){ vec3 c=aurora(a/6.28318+uT*.035);
        c=mix(c,vec3(1.,.09,.16),uAlert); c=mix(c,vec3(.42,.45,.55),uCold); return mix(c,vec3(1.,.93,.82),uHot*.55); }
      ${frag}`,
  });
  const front = glowMat(`void main(){ float r=length(p), a=atan(p.y,p.x);
    vec3 c=tone(a);
    float ch=pow(.5+.5*cos(a+uT*5.),18.)+pow(.5+.5*cos(a+3.1416+uT*5.),18.);
    float k=uPow*(1.-uChase*.55)+ch*uChase*2.1;
    float seam=smoothstep(.05,.0,abs(r-5.33))*1.5+exp(-abs(r-5.33)*5.)*.55+exp(-abs(r-5.33)*1.25)*.16;
    float hub=(smoothstep(.028,.0,abs(r-3.82))*.9+exp(-abs(r-3.82)*7.)*.3)*uHub;
    float v=(seam+hub)*k;
    vec3 col=c*v*mix(1.25,1.,uLight)+vec3(1.)*smoothstep(.02,.0,abs(r-5.33))*k*.4*(1.-uCold);
    gl_FragColor=vec4(col, clamp(v,0.,1.)); }`, T.CustomBlending);
  front.blendEquation = T.AddEquation;
  front.blendSrc = T.OneFactor;
  front.blendDst = T.OneFactor;
  const frontPlane = add(new T.PlaneGeometry(26, 26), front, 0.62);
  frontPlane.renderOrder = 5;
  const back = glowMat(`void main(){ float r=length(p), a=atan(p.y,p.x);
    vec3 c=tone(a+r*.5); float b=(1.5-r*.2)*uPow*1.5*uHub; gl_FragColor=vec4(c*b+vec3(1.)*exp(-r*2.)*.6*uPow, uHub); }`, T.NormalBlending);
  const backPlane = add(new T.CircleGeometry(4.6, 48), back, -0.85);

  // Tunnel beyond the door
  const tunnel = new T.Group();
  tunnel.visible = false;
  scene.add(tunnel);
  const pipe = new T.Mesh(new T.CylinderGeometry(4.9, 4.9, 44, 48, 1, true).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: '#2a2736', metalness: 1, roughness: 0.4, side: T.BackSide }));
  pipe.position.z = -23;
  tunnel.add(pipe);
  // Plain metal: you fly past these, and phones can't draw the turned one full-screen in time.
  const gateA = new T.MeshStandardMaterial({ color: '#8d87a3', metalness: 1, roughness: 0.42 });
  const gateB = new T.MeshStandardMaterial({ color: '#4d485e', metalness: 1, roughness: 0.5 });
  const gates: T.Group[] = [];
  for (let i = 0; i < 9; i++) {
    const g = new T.Group();
    g.position.z = -4 - i * 4.4;
    tunnel.add(g);
    add(gear(3.7, 4.9, 4.7, 18 + i * 2, 0.5), i % 2 ? gateA : gateB, 0, g);
    const hue = new T.Color(['#6a3dff', '#c22bff', '#ff2f92', '#ff5a36', '#ff9a3c'][i % 5]).multiplyScalar(1.5);
    add(new T.TorusGeometry(3.66, 0.045, 8, 96), new T.MeshBasicMaterial({ color: hue, toneMapped: false }), 0.6, g);
    gates.push(g);
  }
  // Long lights down the walls, and one lamp that travels with you.
  ['#6a3dff', '#ff2f92', '#ff5a36', '#6a3dff', '#ff2f92', '#ff9a3c'].forEach((c, i) => {
    const a = (i / 6) * TAU + 0.4;
    const bar = add(new T.BoxGeometry(0.05, 0.13, 40), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(1.4), toneMapped: false }), -23, tunnel);
    bar.position.x = Math.cos(a) * 3.62; bar.position.y = Math.sin(a) * 3.62; bar.rotation.z = a;
  });
  const lamp = new T.PointLight('#ffb59a', 0, 26, 1.2);
  scene.add(lamp);
  const sunM = new T.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 p; uniform float uT; ${PALETTE} void main(){ float r=length(p)/5.; vec3 c=mix(mix(vec3(1.,.97,.92),vec3(1.,.42,.24),smoothstep(.05,.5,r)),mix(vec3(1.,.16,.52),vec3(.42,.22,1.),smoothstep(.6,1.,r)),smoothstep(.35,.75,r)); gl_FragColor=vec4(c*1.15,smoothstep(1.,.55,r)); }`,
  });
  add(new T.CircleGeometry(5, 48), sunM, -43, tunnel);

  // Dust in the light
  const dustN = 130;
  const dp = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) {
    dp[i * 3] = (Math.random() - 0.5) * 22;
    dp[i * 3 + 1] = (Math.random() - 0.5) * 14;
    dp[i * 3 + 2] = 1 + Math.random() * 8;
  }
  const dustG = new T.BufferGeometry();
  dustG.setAttribute('position', new T.BufferAttribute(dp, 3));
  const dustM = new T.PointsMaterial({ size: 0.035, color: '#ffd8c4', transparent: true, opacity: 0.5, depthWrite: false });
  const dust = new T.Points(dustG, dustM);
  scene.add(dust);

  // --- state
  let light = false;
  const s = { open: 0, dive: 0, doorTurn: 0, dialTurn: 0, power: 0.75, chase: 0, alert: 0, cold: 0, hot: 0, shake: 0, ppu: 80, offY: 0, drift: 1, dim: 1 };
  // One list of moves. Each starts from where the part is now, so any state can interrupt any other.
  type Move = { o: Record<string, number>; k: string; v: number; d: number; e: Ease; t: number; from: number | null; done?: boolean };
  let tweens: Move[] = [];
  const to = <O extends object>(target: O, k: keyof O & string, v: number, d: number, e: Ease = ease.out, delay = 0) => {
    const o = target as unknown as Record<string, number>;
    tweens = tweens.filter((t) => !(t.o === o && t.k === k));
    if (reduced || d === 0) { o[k] = v; return; }
    tweens.push({ o, k, v, d, e, t: -delay, from: null });
  };
  let quality = 1, downs = 0; // sharpness steps down by itself on a slow device
  let paces: number[] = [];
  let flight = 1; // less sharp on a phone while the door opens: everything is moving, and it stays smooth
  const fly = (v: number) => { if (flight !== v) { flight = v; resize(); } };
  let awake = 1, touched = performance.now(), gone = false;
  let W = 1, H = 1;
  let px = 0, py = 0, tx = 0, ty = 0, dialGoal = 0;
  let count: number | null = null;
  let settle = 0;

  function layout(f: VaultLayout, d = 0.7) {
    wake();
    to(s, 'ppu', f.hubPx / 3.82, d, ease.inOut);
    to(s, 'offY', f.offY, d, ease.inOut);
    if (reduced) draw(0);
  }
  function resize() {
    W = canvas.clientWidth || innerWidth;
    H = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, W < 700 ? 1.6 : 1.75) * quality * flight);
    renderer.setSize(W, H, false);
    cam.aspect = W / H;
    if (reduced) draw(0);
  }
  function setLight(v: boolean) {
    light = v;
    uni.uLight.value = v ? 1 : 0;
    steel.color.set(v ? '#f0eef7' : '#9a94b0');
    block.color.set(v ? '#d9d6e4' : '#5d5870');
    dark.color.set(v ? '#cbc7da' : '#4d485e');
    wallM.color.set(v ? '#e9e7f0' : '#2b2836');
    bladeM.color.set(v ? '#e4e1ee' : '#33303f');
    chrome.color.set(v ? '#ffffff' : '#c9c5da');
    for (const m of [steel, block, dark, wallM, bladeM]) m.metalness = v ? 0.25 : m === wallM ? 0.9 : 1;
    key.intensity = v ? 2.6 : 1.4;
    scene.environmentIntensity = v ? 1.5 : 1;
    front.blendDst = v ? T.OneMinusSrcAlphaFactor : T.OneFactor;
    dustM.opacity = v ? 0 : 0.5;
    scene.background = new T.Color(v ? '#d7d4e2' : '#07060b');
    drawWord();
    paintTicks();
    if (reduced) draw(0);
  }
  const cTick = new T.Color();
  function paintTicks() {
    for (let i = 0; i < TICKS; i++) {
      const big = i % 10 === 0;
      if (count !== null) cTick.set(i / TICKS < count ? '#ff3b4e' : light ? '#bdb8cc' : '#3b3748');
      else cTick.set(big ? (light ? '#1b1826' : '#ffffff') : light ? '#6d6784' : '#8d88a3');
      ticks.setColorAt((TICKS + 30 - i) % TICKS, cTick);
    }
    if (ticks.instanceColor) ticks.instanceColor.needsUpdate = true;
  }
  const setBolt = (i: number, out: number, d: number, delay = 0) => to(bolts[i], 'out', out, d, out ? ease.in : ease.back, delay);
  const calm = () => { to(s, 'alert', 0, 0.5); to(s, 'cold', 0, 0.6); to(s, 'chase', 0, 0.4); to(s, 'power', 0.75, 0.6); to(s, 'dim', 1, 0.6); to(s, 'drift', 1, 0.6); };
  const settleBolts = (n: 1 | 2, d = 0.28) => bolts.forEach((b, i) => setBolt(i, n === 1 ? 1 : i % 2 ? 1 : 0, d, i * 0.02));

  const raw = {
    layout, resize,
    locked() { fly(1); count = null; paintTicks(); calm(); to(s, 'open', 0, 0.5); to(s, 'dive', 0, 0.6); to(s, 'hot', 0, 0.4); to(s, 'doorTurn', 0, 0.6, ease.inOut); settleBolts(1); if (reduced) draw(0); },
    half() { fly(1); count = null; paintTicks(); calm(); to(s, 'open', 0, 0.4); to(s, 'dive', 0, 0.4); to(s, 'hot', 0, 0.3); settleBolts(2, 0.32); to(s, 'doorTurn', -TAU / 24, 0.7, ease.inOut, 0.25); if (reduced) draw(0); },
    key() { dialGoal -= (TAU / TICKS) * 3; to(s, 'dialTurn', dialGoal, 0.18); if (reduced) draw(0); },
    /** The check finished without a change of step. */
    calm() { to(s, 'chase', 0, 0.4); if (reduced) draw(0); },
    focus(on: boolean) { to(s, 'power', on ? 1 : 0.75, 0.3); },
    busy() { to(s, 'alert', 0, 0.2); to(s, 'chase', 1, 0.2); dialGoal -= TAU / 3; to(s, 'dialTurn', dialGoal, 1.6, ease.inOut); if (reduced) draw(0); },
    refuse() {
      to(s, 'chase', 0, 0.1); to(s, 'alert', 1, 0.08); to(s, 'power', 1.3, 0.08); s.shake = reduced ? 0 : 1; to(s, 'shake', 0, 0.55, ease.out);
      dialGoal = 0; to(s, 'dialTurn', 0, 0.8, ease.back);
      clearTimeout(settle); settle = window.setTimeout(() => { if (count === null) { to(s, 'alert', 0, 0.9); to(s, 'power', 0.75, 0.9); } }, 1500);
      if (reduced) draw(0);
    },
    lockout(p: number) { if (count !== null && p < count) { count = p; paintTicks(); if (!running) draw(0); return; } count = p; paintTicks(); to(s, 'chase', 0, 0.1); to(s, 'alert', 1, 0.2); to(s, 'power', 0.9, 0.2); to(s, 'dim', 0.55, 0.5); to(s, 'dialTurn', 0, 0.5); to(s, 'drift', 0, 0.2); settleBolts(1, 0.16); if (reduced) draw(0); },
    offline() { count = null; paintTicks(); to(s, 'chase', 0, 0.2); to(s, 'alert', 0, 0.2); to(s, 'cold', 1, 0.5); to(s, 'power', 0.28, 0.5); to(s, 'dim', 0.42, 0.6); to(s, 'drift', 0, 0.4); if (reduced) draw(0); },
    /** The whole opening. Home is already there underneath; this only plays on top. */
    open(fast: boolean) {
      if (phone && !reduced) fly(0.5);
      clearTimeout(settle); count = null;
      const k = fast ? 0.55 : 1;
      to(s, 'chase', 0, 0.2); to(s, 'alert', 0, 0.1); to(s, 'cold', 0, 0.1); to(s, 'dim', 1, 0.2);
      to(s, 'power', 1.5, 0.25 * k); to(s, 'hot', 1, 0.5 * k);
      bolts.forEach((b, i) => setBolt(i, 0, 0.26 * k, i * 0.022 * k));
      to(s, 'doorTurn', s.doorTurn - TAU / 6, 0.8 * k, ease.inOut, 0.2 * k);
      dialGoal += TAU / 2; to(s, 'dialTurn', dialGoal, 0.95 * k, ease.inOut, 0.05 * k);
      to(s, 'open', 1, 0.75 * k, ease.inOut, 0.5 * k);
      to(s, 'dive', 1, 1.15 * k, ease.inOut, 0.72 * k);
      return reduced ? 0 : 1870 * k;
    },
    /** Signing out: back up the tunnel, blades shut, bolts home. */
    close() {
      s.dive = reduced ? 0 : 0.86; s.open = reduced ? 0 : 1; s.hot = reduced ? 0 : 0.6; s.doorTurn = -TAU / 6; count = null; paintTicks();
      bolts.forEach((b) => { b.out = 0; });
      calm();
      to(s, 'dive', 0, 0.75, ease.out); to(s, 'open', 0, 0.5, ease.inOut, 0.3); to(s, 'hot', 0, 0.5, ease.out, 0.4);
      to(s, 'doorTurn', 0, 0.55, ease.inOut, 0.45); dialGoal = 0; to(s, 'dialTurn', 0, 0.7, ease.inOut, 0.3);
      bolts.forEach((b, i) => setBolt(i, 1, 0.16, 0.85 + i * 0.018));
      if (reduced) draw(0);
      return reduced ? 0 : 900;
    },
    stop() { running = false; }, start,
    pointer(x: number, y: number) { tx = x; ty = y; if (canvas.isConnected) wake(); },
    /** True when this device gets the still door (reduce motion, or too slow for the moving one). */
    isStill: () => reduced,
    info: () => ({ draws: renderer.info.render.calls, quality, running }),
    /** Hand everything back when the sign-in screen goes for good. */
    dispose() {
      gone = true; running = false;
      clearTimeout(settle);
      document.removeEventListener('visibilitychange', onHide);
      const mats = new Set<T.Material>(envMats);
      for (const root of [scene, envScene]) root.traverse((o) => {
          const part = o as T.Mesh;
          part.geometry?.dispose();
          if (part.material) mats.add(part.material as T.Material);
        });
      mats.forEach((m) => m.dispose());
      [turned.rings, turned.sheen, wordTex, env].forEach((t) => t.dispose());
      pm.dispose(); renderer.dispose();
      // Not forceContextLoss(): on a phone it freezes the page for a third of a second, just as Home appears.
      canvas.width = canvas.height = 1;
    },
  };
  /** Everything that changes the door also wakes it, if it had come to rest. */
  const awakeFirst = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A): R => { wake(); return f(...a); };
  const api = {
    ...raw,
    setLight: awakeFirst(setLight), locked: awakeFirst(raw.locked), half: awakeFirst(raw.half), key: awakeFirst(raw.key),
    focus: awakeFirst(raw.focus), busy: awakeFirst(raw.busy), calm: awakeFirst(raw.calm), refuse: awakeFirst(raw.refuse),
    offline: awakeFirst(raw.offline), open: awakeFirst(raw.open), close: awakeFirst(raw.close),
  };
  function start() { if (running || gone || reduced) return; running = true; last = performance.now(); requestAnimationFrame(loop); }
  function wake() { touched = performance.now(); if (!running && !reduced && !document.hidden && canvas.isConnected) start(); }

  let time = 0, idle = 0;
  function draw(dt: number) {
    time += dt * awake;
    idle += dt * 0.05 * s.drift * awake;
    uni.uT.value = time;
    uni.uPow.value = s.power * (0.93 + 0.07 * Math.sin(time * 1.3));
    uni.uChase.value = s.chase; uni.uAlert.value = s.alert; uni.uCold.value = s.cold; uni.uHot.value = s.hot;
    uni.uHub.value = 1 - Math.min(1, s.open * 3);
    backPlane.visible = s.open < 0.34;
    tunnel.visible = s.open > 0.001;
    const shake = s.shake * Math.sin(time * 62) * 0.02;
    door.rotation.z = s.doorTurn + shake;
    dial.rotation.z = s.dialTurn + shake * 1.6 + (count === null ? Math.sin(idle * 2) * 0.05 : 0);
    bolts.forEach((b) => {
      b.slide.position.x = -(1 - b.out) * 0.72;
      if (s.cold > 0.5) b.lampM.color.set('#565b6b');
      else if (s.alert > 0.4) b.lampM.color.set('#ff2b40').multiplyScalar(1.4);
      else if (b.out < 0.5) b.lampM.color.set('#fff3df').multiplyScalar(1.5);
      else b.lampM.color.set('#ff6d4d');
    });
    blades.forEach((m) => {
      const e = s.open;
      const a = Math.PI / N + 0.5 * (1 - e);
      m.position.x = Math.cos(a) * e * 4.6;
      m.position.y = Math.sin(a) * e * 4.6;
      m.rotation.z = e * 0.85;
    });
    gates.forEach((g, i) => { g.rotation.z = (i % 2 ? 1 : -1) * (time * 0.35 + s.dive * 1.8); });
    scene.environmentIntensity = (light ? 1.5 : 1) * s.dim;
    key.intensity = (light ? 2.6 : 1.4) * s.dim;
    roam.position.set(Math.cos(time * 0.4) * 6, Math.sin(time * 0.4) * 5, 3.2);
    roam.intensity = (light ? 12 : 46) * s.dim * (1 - s.cold);
    roam.color.setHSL(0.02 + 0.06 * Math.sin(time * 0.3), 1, 0.65);
    dust.rotation.z = time * 0.008;
    px += (tx - px) * Math.min(1, dt * 4); py += (ty - py) * Math.min(1, dt * 4);
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const dist = H / (2 * tan * s.ppu);
    const z = dist + (-40 - dist) * s.dive;
    const near = 1 - s.dive;
    cam.position.set(px * 1.1 * near, -py * 0.8 * near, z);
    lamp.position.set(0, 1.5, z - 3); lamp.intensity = s.dive > 0 ? 90 : 0;
    cam.up.set(Math.sin(s.dive * 0.5), Math.cos(s.dive * 0.5), 0);
    cam.lookAt(0, 0, s.dive > 0 ? Math.min(0, z - 6) : 0);
    cam.setViewOffset(W, H, 0, s.offY * near, W, H);
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  }
  let running = false, last = 0;
  function loop(now: number) {
    if (!running) return;
    const ms = now - last;
    last = now;
    // Nobody has touched it for 20 seconds: slow to a stop, then draw nothing until something happens.
    const resting = performance.now() - touched > 20000 && !tweens.length;
    awake = Math.max(0, Math.min(1, awake + (resting ? -ms : ms * 3) / 1500));
    advance(Math.min(0.05, ms / 1000));
    if (resting && awake === 0) { running = false; return; }
    // Judged only while the door just sits there, and by its usual frame: the page is busy while someone signs in,
    // and that must not cost them the opening.
    if (s.chase > 0 || s.open > 0) paces = [];
    else if (ms < 250) {
      paces.push(ms);
      if (paces.length === 45 || (paces.length > 11 && paces.reduce((a, b) => a + b, 0) > 1500)) {
        const usual = paces.sort((a, b) => a - b)[paces.length >> 1];
        paces = [];
        if (usual > 21 && downs < 3 && usual < 80) { downs++; quality *= 0.8; resize(); }
        else if (usual > 34) { tweens.forEach((t) => { t.o[t.k] = t.v; }); tweens = []; reduced = true; running = false; draw(0); return; }
      }
    }
    requestAnimationFrame(loop);
  }
  function advance(dt: number) {
    for (const t of tweens) {
      t.t += dt;
      if (t.t < 0) continue;
      if (t.from === null) t.from = t.o[t.k];
      const p = Math.min(1, t.t / t.d);
      t.o[t.k] = t.from + (t.v - t.from) * t.e(p);
      t.done = p >= 1;
    }
    tweens = tweens.filter((t) => !t.done);
    draw(dt);
  }
  resize();
  setLight(false);
  document.fonts?.load('64px Michroma').then(() => { drawWord(); if (reduced) draw(0); });
  if (reduced) draw(0); else start();
  const onHide = () => { if (document.hidden) running = false; else wake(); };
  document.addEventListener('visibilitychange', onHide);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (gone) return; gone = true; running = false; reduced = true; opts.onLost?.(); });
  // Get the tunnel ready while nothing is happening, so the first frame of the opening doesn't freeze.
  const warm = async () => {
    if (gone || reduced) return;
    tunnel.visible = true;
    const ready = renderer.compileAsync(scene, cam);
    tunnel.visible = false;
    await ready;
    if (gone || s.open > 0) return;
    const keep = { ...s };
    s.open = 0.5; s.dive = 0.6; draw(0);
    Object.assign(s, keep); draw(0); // drawn over in the same tick: never seen
  };
  setTimeout(() => warm().catch(() => {}), 350);
  return api;
}

export type VaultScene = ReturnType<typeof createVault>;
