/**
 * The Open Road: one road from the city at night to sunrise over the sea. Scrolling drives it.
 * mountRoad(canvas) -> { set(progress 0..6), dispose() }. Everything on the page works without it.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import * as KIT from './kit.js';
import * as SURF from './surfaces.js';
import { car, bus, van } from './vehicles.js';
import { buildCity } from './city.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), C = (h) => new THREE.Color(h);
/** One colour for each stop, the same as Roam Plug's route lines (brighter, for the dark). */
export const LINES = ['#3b82ff', '#ff9d2e', '#22d3ee', '#ff4d5e', '#a78bfa', '#34d399', '#3b82ff'];
const AT = [0, 118, 232, 340, 446, 572, 700];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const NOISE = `float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}`;

export function mountRoad(canvas, { still = false, end = null, tooSlow = () => {}, icon = (n) => `/icons/places/${n}.svg`, logo = '/icons/icon-512.png' } = {}) {
  const small = Math.min(innerWidth, innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, small ? 1.6 : 1.75); renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.localClippingEnabled = true; renderer.info.autoReset = false; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(small ? 62 : 50, 1, 0.1, 2600);
  const { time, day, haze, lamps } = SURF.shared; const mats = { wall: SURF.wallMaterial(), glass: SURF.glassMaterial(), sign: SURF.signMaterial() }; scene.fog = new THREE.FogExp2(haze.value, 0.0042);
  let raf = 0, last = 0, awake = performance.now(), slow = [], cut = 0, warm = 24, gone = false, built = false;
  const dirty = []; const keep = (x) => { dirty.push(x); return x; };

  // ---- the road's path
  const path = new THREE.CatmullRomCurve3([V(0, 0, 60), V(0, 0, 0), V(12, 0, -80), V(-20, 0, -160), V(-14, 2, -240), V(26, 4, -320), V(26, 4, -400), V(-12, 4, -480), V(-28, 7, -560), V(-8, 8, -640), V(0, 10, -720), V(0, 13, -800), V(0, 14, -900)]);
  path.arcLengthDivisions = 1200; const LEN = path.getLength(), BACK = 60, END = end ?? LEN - BACK; // `end`: where the road stops, for the page that isn't there
  const at = (s) => { const u = clamp((s + BACK) / LEN, 0, 0.9995), p = path.getPointAt(u), t = path.getTangentAt(u); return { p, t, r: V(-t.z, 0, t.x).normalize() }; };
  const roadX = (() => { const xs = []; for (let i = 0; i <= 480; i++) { const q = path.getPoint(i / 480); xs.push([q.z, q.x]); } return (z) => { let i = xs.findIndex((q) => q[0] <= z); if (i < 1) i = i === 0 ? 1 : xs.length - 1; const [a, b] = [xs[i - 1], xs[i]]; return mix(a[1], b[1], clamp((z - a[0]) / (b[0] - a[0] || 1))); }; })();
  const roadY = (() => { const q = []; for (let i = 0; i <= 240; i++) { const p = path.getPoint(i / 240); q.push([p.z, p.y]); } return (z) => { let i = q.findIndex((a) => a[0] <= z); if (i < 1) i = i === 0 ? 1 : q.length - 1; const [a, b] = [q[i - 1], q[i]]; return mix(a[1], b[1], clamp((z - a[0]) / (b[0] - a[0] || 1))); }; })();
  /** Puts a thing beside the road: `side` metres to the right, facing along it (turn = radians). */
  const put = (o, s, side, y = 0, turn = 0) => { const f = at(s); o.position.copy(f.p).addScaledVector(f.r, side); o.position.y += y; o.rotation.y = Math.atan2(f.t.x, f.t.z) + turn; scene.add(o); return o; };

  // ---- light to reflect
  { const room = new THREE.Scene(); room.background = C('#0b1430'); const strip = (c, i, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: C(c).multiplyScalar(i), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    strip('#cfe0ff', 6, 0, 9, 0, 9, 3); strip('#3b82ff', 9, -9, 3, 2, 2, 9); strip('#ff9d2e', 8, 9, 2, -2, 2, 9); strip('#ffffff', 4, 0, 3, 9, 12, 1); strip('#a78bfa', 5, 0, 2, -9, 12, 1.4);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = keep(pm.fromScene(room, 0.03).texture); pm.dispose(); }
  const hemi = new THREE.HemisphereLight('#8ea4e6', '#3a3230', 0.7), sun = new THREE.DirectionalLight('#a9c1ff', 1.1); const KEY = V(-34, 46, 40), rise = new THREE.DirectionalLight('#ff9a5c', 0); rise.position.set(10, 12, -100); sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 1536 : 4096); Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 110, bottom: -80, near: 1, far: 320 }); sun.shadow.normalBias = 0.12; sun.shadow.bias = -0.0004; scene.add(hemi, sun, sun.target, rise, rise.target); let shade = null;

  // ---- sky
  const sunDir = V(0.1, 0.055, -1).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 20), new THREE.ShaderMaterial({ side: 1, depthWrite: false, fog: false, uniforms: { day, time, sd: { value: sunDir } },
    vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform float day,time;uniform vec3 sd;${NOISE}
    void main(){vec3 n=normalize(d);float h=max(n.y,0.);
      vec3 night=mix(vec3(.17,.19,.38),vec3(.018,.04,.13),smoothstep(0.,.42,h));night+=vec3(.52,.22,.10)*exp(-h*11.)*(.35+.65*max(dot(normalize(vec3(n.x,0.,n.z)),vec3(0.,0.,-1.)),0.));
      vec3 dawn=mix(vec3(1.,.50,.20),vec3(.62,.23,.30),smoothstep(0.,.13,h));dawn=mix(dawn,vec3(.10,.15,.38),smoothstep(.07,.42,h));dawn=mix(dawn,vec3(.025,.05,.16),smoothstep(.35,.9,h));
      float c=max(dot(n,sd),0.);dawn+=vec3(1.,.55,.22)*pow(c,18.)*.5+vec3(1.,.7,.4)*pow(c,160.)*.9;
      vec2 cq=n.xz/(h+.12);float cl=noise(cq*2.4+time*.006)*noise(cq*6.+3.);dawn+=vec3(1.,.45,.28)*smoothstep(.28,.62,cl)*exp(-h*5.)*.45;
      vec3 k=mix(night,dawn,day);k+=vec3(2.6,1.7,.9)*smoothstep(.9991,.9995,c)*day;
      vec2 g=vec2(atan(n.x,n.z)*150.,n.y*190.);vec2 id=floor(g);float st=hash(id);k+=vec3(.75,.85,1.)*step(.986,st)*smoothstep(.32,.0,length(fract(g)-.5))*(1.-day)*smoothstep(.04,.3,h)*(.5+.5*sin(time*1.3+st*90.));
      gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` })); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  // ---- ground: a dark map with height lines, falling into the sea at the end
  const n2 = (x, y) => { const h = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); }; const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j); return mix(mix(h(i, j), h(i + 1, j), u), mix(h(i, j + 1), h(i + 1, j + 1), u), v); };
  const land = (x, z) => { const l = Math.abs(x - roadX(z)), wild = clamp((-z - 170) / 170), sea = clamp((-z - 505) / 90); const hill = (n2(x * 0.011 + 5, z * 0.011) * 0.65 + n2(x * 0.03, z * 0.03 + 9) * 0.26 + n2(x * 0.08, z * 0.08) * 0.09);
    const base = roadY(z); return mix(base - 0.35 + ease(clamp((l - mix(172, 44, wild)) / 190)) * Math.pow(hill, 1.5) * 175, -16, ease(sea)); };
  { const g = new THREE.PlaneGeometry(900, 1000, small ? 110 : 170, small ? 120 : 190); g.rotateX(-Math.PI / 2); g.translate(0, 0, -400); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, land(p.getX(i), p.getZ(i))); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { day, haze }, vertexShader: 'varying vec3 w,n;varying float f;void main(){w=(modelMatrix*vec4(position,1.)).xyz;n=normal;vec4 m=viewMatrix*vec4(w,1.);f=length(m.xyz);gl_Position=projectionMatrix*m;}',
      fragmentShader: `varying vec3 w,n;varying float f;uniform float day;uniform vec3 haze;${NOISE}
      void main(){vec3 N=normalize(n);float l=clamp(dot(N,normalize(vec3(-.4,.7,.5))),0.,1.),e=clamp(dot(N,normalize(vec3(.1,.25,-1.))),0.,1.);
      float bush=noise(w.xz*.33)*.5+noise(w.xz*1.1)*.3+noise(w.xz*3.7)*.2;vec3 k=mix(vec3(.016,.026,.036)+vec3(.05,.075,.10)*l,vec3(.03,.045,.05)+vec3(.62,.30,.16)*e*.6,day)*(.35+1.3*bush);
      float h=w.y/5.5,c=abs(fract(h)-.5)/max(fwidth(h),1e-4);k+=mix(vec3(.05,.20,.42),vec3(.5,.28,.16),day)*(1.-smoothstep(0.,1.4,c))*smoothstep(12.,26.,w.y)*.10;
      k=mix(k,haze,1.-exp(-pow(f*.0026,1.7)));gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` }))); }
  scene.add((() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(4000, 2600), new THREE.ShaderMaterial({ uniforms: { day, time, haze, sd: { value: sunDir } }, vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader: `varying vec3 w;uniform float day,time;uniform vec3 haze,sd;${NOISE}
    void main(){vec3 v=normalize(w-cameraPosition);float d=length(w-cameraPosition);vec2 q=w.xz*.16;float a=exp(-d*.0035);vec3 N=normalize(vec3((noise(q+time*.35)-.5)*.5*a+(noise(q*3.1-time*.5)-.5)*.3*a,1.,(noise(q.yx+7.-time*.3)-.5)*.5*a));
    vec3 r=reflect(v,N);float fr=.06+.94*pow(1.-max(dot(-v,N),0.),4.);vec3 s=mix(mix(vec3(.05,.08,.2),vec3(.01,.02,.06),r.y*2.),mix(vec3(1.,.48,.22),vec3(.16,.18,.42),smoothstep(0.,.35,r.y)),day);
    vec3 k=mix(vec3(.004,.014,.035),vec3(.02,.06,.12),day)+s*fr;k+=vec3(1.,.62,.3)*pow(max(dot(r,sd),0.),90.)*2.2*day;k=mix(k,haze,(1.-exp(-d*.0011))*.8);gl_FragColor=vec4(k,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` })); m.rotation.x = -Math.PI / 2; m.position.set(0, -5, -1700); return m; })());

  // ---- a ribbon laid along any path
  const ribbon = (get, s0, s1, half, step, lift = 0) => { const n = Math.ceil((s1 - s0) / step), pos = [], uv = [], ix = []; for (let i = 0; i <= n; i++) { const s = mix(s0, s1, i / n), f = get(s); for (const k of [-1, 1]) { pos.push(f.p.x + f.r.x * half * k, f.p.y + lift, f.p.z + f.r.z * half * k); uv.push(k, s); } if (i < n) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g; };
  const W = 8.5, roadMat = new THREE.ShaderMaterial({ side: 2, uniforms: { day, time, haze, cols: { value: LINES.map(C) }, ats: { value: AT }, W: { value: W } },
    vertexShader: 'varying vec2 u;varying vec3 w;void main(){u=uv;w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader: `varying vec2 u;varying vec3 w;uniform float day,time,W;uniform vec3 haze,cols[7];uniform float ats[7];${NOISE}
    float band(float x,float c,float h){float a=fwidth(x)*1.2;return smoothstep(h+a,h,abs(x-c));}
    void main(){float x=u.x*W,s=u.y,d=length(w-cameraPosition);vec3 v=normalize(w-cameraPosition);
      vec3 lc=cols[0];for(int i=1;i<7;i++)lc=mix(lc,cols[i],smoothstep(ats[i]-62.,ats[i]-38.,s));
      float g=noise(vec2(x*7.,s*7.))*.6+noise(vec2(x*31.,s*31.))*.4,wet=smoothstep(.42,.7,noise(vec2(x*.22,s*.07))),fr=pow(1.-max(-v.y,0.),5.);
      vec3 k=mix(vec3(.013,.017,.028),vec3(.05,.05,.07),day)*(.86+g*.28);
      float lp=mod(s,28.)-14.;vec3 lamp=mix(vec3(1.,.55,.2),vec3(1.,.7,.5),day)*exp(-(lp*lp*.011+pow(abs(x)-7.5,2.)*.05));k+=lamp*(.05+wet*.12)*(.8+g*.4)*(1.-day*.75);
      k+=mix(vec3(.05,.09,.22),vec3(1.,.42,.22),day)*fr*(.35+wet*.75);
      float e=abs(abs(x)-(W-.55));k+=lc*(smoothstep(.17,.09,e)*2.6+exp(-e*1.5)*.34+exp(-e*.42)*.07);
      float run=fract(s/46.-time*.32*sign(x));k+=lc*smoothstep(.17,.09,e)*pow(run,14.)*9.+lc*exp(-e*1.1)*pow(run,14.)*1.3;
      float dash=smoothstep(.02,.05,fract(s/9.))*smoothstep(.5,.47,fract(s/9.));k+=vec3(.75,.8,.9)*band(x,0.,.075)*dash*.9+vec3(.5,.55,.65)*(band(x,-4.,.05)+band(x,4.,.05))*dash*.45;
      k=mix(k,haze,1.-exp(-pow(d*.0026,1.8)));gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` });
  const roadMesh = new THREE.Mesh(ribbon(at, -BACK + 1, END - 2, W, 2.2, 0.02), roadMat); scene.add(roadMesh);

  // ---- the rest of the network: lines of light through the city, with stops
  const lineMat = (c) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time, day, c: { value: C(c) }, o: { value: rnd() } }, vertexShader: 'varying vec2 u;varying float d;void main(){u=uv;vec4 m=modelViewMatrix*vec4(position,1.);d=length(m.xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: 'varying vec2 u;varying float d;uniform float time,o,day;uniform vec3 c;void main(){float e=abs(u.x),r=pow(fract(u.y/70.-time*.22+o),18.);float a=(smoothstep(.36,.26,e)*.8+exp(-e*3.6)*.16)*(1.+r*5.)*exp(-d*.0042)*(1.-day*.6);gl_FragColor=vec4(c*a,a);}' });
  const streets = new THREE.Group(); scene.add(streets); const town = buildCity({ scene: streets, roadX, land, mats, small, colours: LINES, lineMat, ribbon }), nodes = town.stops;
  { const ring = new THREE.InstancedMesh(new THREE.RingGeometry(0.95, 1.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ toneMapped: false }), nodes.length), dot = new THREE.InstancedMesh(new THREE.CircleGeometry(0.95, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#f4f8ff' }), nodes.length), m = new THREE.Matrix4();
    nodes.forEach(([p, c], i) => { m.makeTranslation(p.x, 0.16, p.z); ring.setMatrixAt(i, m); ring.setColorAt(i, C(c)); dot.setMatrixAt(i, m); }); scene.add(ring, dot); }


  // ---- lamps, studs, bridge legs
  const grey = new THREE.MeshStandardMaterial({ color: '#3a4560', metalness: 0.8, roughness: 0.4 });
  { const S = []; for (let s = -42; s < END - 12; s += 28) for (const k of [-1, 1]) if (!(k > 0 ? [[128, 168], [355, 395], [455, 505], [585, 645]] : [[238, 325], [585, 600]]).some(([a, b]) => s + 14 > a && s + 14 < b)) S.push([s + 14, k]); const o = new THREE.Object3D(), post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.13, 8.6, 8).translate(0, 4.3, 0), grey, S.length), arm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.09, 0.16).translate(-1.2, 8.55, 0), grey, S.length), head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.06, 0.24).translate(-1.75, 8.47, 0), new THREE.MeshBasicMaterial({ color: C('#ffb566').multiplyScalar(3.2), toneMapped: false }), S.length);
    S.forEach(([s, k], i) => { const f = at(s); o.position.copy(f.p).addScaledVector(f.r, k * (W + 0.7)); o.rotation.set(0, Math.atan2(f.t.x, f.t.z) + (k > 0 ? Math.PI : 0), 0); o.updateMatrix(); for (const m of [post, arm, head]) m.setMatrixAt(i, o.matrix); }); scene.add(post, arm, head);
    const legs = []; for (let s = 545; s < END - 12; s += 24) legs.push(s); const leg = new THREE.InstancedMesh(new THREE.BoxGeometry(11, 60, 2.2).translate(0, -30.6, 0), new THREE.MeshStandardMaterial({ color: '#2b3450', roughness: 0.8 }), legs.length); legs.forEach((s, i) => { const f = at(s); o.position.copy(f.p); o.rotation.set(0, Math.atan2(f.t.x, f.t.z), 0); o.updateMatrix(); leg.setMatrixAt(i, o.matrix); }); scene.add(leg);
    const deck = new THREE.Mesh(ribbon(at, 470, END - 2, W + 0.4, 6, -0.5), new THREE.MeshStandardMaterial({ color: '#1b2338', side: 2 })); scene.add(deck);
    const st = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.07, 0.1), new THREE.MeshBasicMaterial({ color: C('#ffd08a').multiplyScalar(2), toneMapped: false }), 180); for (let i = 0; i < 180; i++) { if (i * 4.5 - 49 > END - 4) { o.scale.setScalar(0.0001); } const f = at(-50 + i * 4.5 + 1); o.position.copy(f.p); o.position.y += 0.07; o.rotation.set(0, Math.atan2(f.t.x, f.t.z), 0); o.updateMatrix(); st.setMatrixAt(i, o.matrix); } scene.add(st); }

  // ---- vehicles and small lights
  const steel = new THREE.MeshStandardMaterial({ color: '#8b98b5', metalness: 1, roughness: 0.28 }), glow = (c, k = 4) => new THREE.MeshBasicMaterial({ color: C(c).multiplyScalar(k), toneMapped: false });
  const paint = (c) => new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.4, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06 });
  const beam = (g, z, w) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.6, 13).rotateX(-Math.PI / 2).translate(0, 0.06, z + 6.5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { day }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float day;void main(){float y=1.-u.y,x=(u.x-.5)*2.;float a=exp(-x*x*(2.+8.*(1.-y)))*pow(1.-y,2.)*.0+exp(-x*x*(2.+8.*u.y))*u.y*u.y*.42*(1.-day*.7);gl_FragColor=vec4(vec3(.85,.92,1.)*a,a);}' })); g.add(m); };
  const contact = (g, w, l) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, 0.05, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;void main(){vec2 d=max(abs(u)-vec2(.5,.74),0.)/vec2(.5,.26);gl_FragColor=vec4(0.,0.,0.,.72*smoothstep(1.,0.,length(d)));}' })); g.add(m); };
  const raise = (b, w = 0) => { const g = new THREE.Group(), q = new THREE.Group(); for (const k of ['wall', 'glass', 'sign']) if (b[k]) { const m = new THREE.Mesh(b[k], mats[k]); m.castShadow = m.receiveShadow = k === 'wall'; q.add(m); } q.position.x = -w / 2; g.add(q); return g; };
  function words(t, w, h, bg, fg, size) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = `800 ${size}px Outfit, Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, w / 2, h / 2 + size * 0.05); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; return keep(tx); }

  // ---- signs with Roam Plug's own pictures
  const box = (w, h, r, d, b = 0.06) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, -d / 2); };
  const picture = (name, bg, live = true) => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 256, 256); const t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const im = new Image(); im.onload = () => { x.globalAlpha = live ? 1 : 0.45; x.drawImage(im, 38, 38, 180, 180); t.needsUpdate = true; wake(); }; im.src = icon(name); return t; };
  const tileG = box(3, 3, 0.75, 0.3), white = new THREE.MeshPhysicalMaterial({ color: '#f4f8ff', roughness: 0.25, clearcoat: 1, emissive: '#bcd2ff', emissiveIntensity: 0.12 });
  const tile = (name, bg, c, live = true) => { const g = new THREE.Group(), f = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), new THREE.MeshBasicMaterial({ map: picture(name, bg, live), toneMapped: false })); f.position.z = 0.22; f.material.color.setScalar(live ? 0.92 : 0.5); const b = new THREE.Mesh(tileG, live ? white : grey), halo = new THREE.Mesh(box(3.16, 3.16, 0.8, 0.06, 0.05), glow(c, live ? 2.6 : 0.5)); halo.position.z = -0.12; g.add(b, f, halo); return g; };
  const pool = (c, r, k = 1) => new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: C(c) }, time, k: { value: k } }, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform vec3 c;uniform float time,k;void main(){float d=length(u),w=fract(time*.28);float a=exp(-d*d*6.)*.4+smoothstep(.035,.0,abs(d-.52))*.9+smoothstep(.05,.0,abs(d-w))*(1.-w)*.7;a*=smoothstep(1.,.85,d)*k;gl_FragColor=vec4(c*a,a);}' }));
  const floats = [];
  // Go: a stop, with a bus and a taxi pulling in
  const theBus = bus(), theTaxi = car('#f2b90f', { taxi: true }); beam(theBus, 5.7, 2.2); beam(theTaxi, 2.2, 1.6); contact(theBus, 3.6, 12.6); contact(theTaxi, 2.5, 5.2); scene.add(theBus, theTaxi);
  { const g = new THREE.Group(), roof = new THREE.Mesh(box(7, 2.6, 0.4, 0.14), paint('#323c52')); roof.rotation.x = Math.PI / 2; roof.position.y = 3.1; g.add(roof); for (const x of [-3, 3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.1, 10), grey); p.position.set(x, 1.55, 0.9); g.add(p); } const back = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2, 0.05), new THREE.MeshPhysicalMaterial({ color: '#8fb6ff', transparent: true, opacity: 0.16, roughness: 0.05 })); back.position.set(0, 1.7, 1); g.add(back); const seat = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.12, 0.5), steel); seat.position.set(0, 0.6, 0.6); g.add(seat); const led = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.05, 0.05), glow('#ff9d2e', 4)); led.position.set(0, 3.0, -1.25); g.add(led);
    put(g, 150, 12.4, 0, Math.PI / 2 * -1); const s = tile('bus-stop', '#dbeafe', LINES[1]); s.scale.setScalar(0.62); put(s, 143.5, 11.2, 4.6, Math.PI); const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 10), grey); put(pole, 143.5, 11.2, 1.9); const pl = pool(LINES[1], 9); put(pl, 147, 5.6, 0.09); }
  // Nearby: places standing over the map on beams of light
  const spotAt = (name, bg, s, x, y, k, i) => { const t = tile(name, bg, LINES[2]); t.scale.setScalar(k); put(t, s, x, y, Math.PI + clamp(x / 60, -0.35, 0.35)); floats.push([t, t.position.y, i]); };
  { const st = raise(KIT.fuelStation(), 24); put(st, 268, -17.5, 0.05, -Math.PI / 2); spotAt('fuel-pump', '#fee2e2', 266, -19, 9.6, 1.0, 0);
    [['COOK SHOP', 'fork-and-knife-with-plate', '#ffedd5', 289], ['PHARMACY', 'pill', '#dcfce7', 299.5], ['MINI MART', 'atm-sign', '#dcfce7', 310]].forEach(([n, ic, bg, s], i) => { put(raise(KIT.unit(n, true, 20 + i), 9), s, -16.5, 0.2, -Math.PI / 2); spotAt(ic, bg, s, -17, 8.3, 0.8, i + 1); });
    [['MECHANIC', 'wrench', '#ffedd5', 296, true], ['PARKING', 'p-button', '#dbeafe', 307, true]].forEach(([n, ic, bg, s, o], i) => { put(raise(KIT.unit(n, o, 30 + i), 9), s, 16.5, 0.2, Math.PI / 2); spotAt(ic, bg, s, 17, 8.3, 0.8, i + 5); }); }
  // Help: three posts by the road
  { const police = car('#eef1f5', { police: true }), amb = van('ambulance'), fire = van('fire'), flash = []; [[police, 361, 11.6, 2.5, 5.2, '#3b82ff'], [amb, 371, 13, 3.2, 7.4, '#ff4d5e'], [fire, 385, 14.6, 3.6, 10, '#ff4d5e']].forEach(([v, s, x, w, l, c]) => { contact(v, w, l); put(v, s, x, 0.12, Math.PI - 0.42); }); const pad = new THREE.Mesh(ribbon((q) => { const f = at(q); return { p: f.p.clone().addScaledVector(f.r, 14.6), r: f.r }; }, 348, 398, 6, 4, 0.06), new THREE.MeshStandardMaterial({ color: '#3a3d45', roughness: 0.85 })); pad.geometry.computeVertexNormals(); pad.material.side = 2; pad.receiveShadow = true; scene.add(pad); }
  // Vehicle: a service bay that sees through the car
  const bay = new THREE.Group(), sweep = new THREE.Plane(), sweep2 = new THREE.Plane(); put(bay, 480, 19, 0.3, Math.PI * 0.84); { const shop = raise(KIT.workshop()); shop.position.set(-6.5, 0, 3.5); bay.add(shop); const in1 = new THREE.PointLight('#f2f5ff', 38, 18, 1.6); in1.position.set(2.6, 4.2, 4.2); bay.add(in1); }
  const show = car('#c9d3e6', { clip: [sweep] }), UP = 1.15; show.position.y = UP; bay.add(show);
  const xray = new THREE.Group(); for (const g of show.userData.shell.map((m) => m.geometry)) { const w = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: C(LINES[4]).multiplyScalar(1.5), transparent: true, opacity: small ? 0.14 : 0.3, clippingPlanes: [sweep2], blending: THREE.AdditiveBlending, depthWrite: false })); xray.add(w); }
  { const m = glow('#ffd08a', 2.2); m.clippingPlanes = [sweep2]; const eng = new THREE.Mesh(box(0.9, 0.42, 0.08, 0.6), m); eng.material.wireframe = true; eng.position.set(0, 0.6, 1.4); const bat = new THREE.Mesh(box(1.4, 0.14, 0.05, 1.9), Object.assign(glow('#34d399', 1.6), { clippingPlanes: [sweep2], wireframe: true })); bat.position.set(0, 0.34, -0.1); const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 10).rotateX(Math.PI / 2), Object.assign(glow('#7fb0ff', 2), { clippingPlanes: [sweep2] })); shaft.position.set(0, 0.42, 0); xray.add(eng, bat, shaft); } xray.position.y = UP; { const arm = new THREE.MeshStandardMaterial({ color: '#c0202e', roughness: 0.4, metalness: 0.3 }); for (const k of [-1, 1]) for (const e of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.16), arm); m.position.set(k * 1.95, UP + 0.12, e * 0.55); m.rotation.y = k * e * -0.4; bay.add(m); } } bay.add(xray);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.035, 12, 80), glow(LINES[4], 5)); hoop.position.y = UP + 0.75; const hoopIn = new THREE.Mesh(new THREE.CircleGeometry(1.48, 60), new THREE.MeshBasicMaterial({ color: LINES[4], transparent: true, opacity: 0.07, side: 2, depthWrite: false, blending: THREE.AdditiveBlending })); hoop.add(hoopIn); bay.add(hoop);
  // Partners: four bays, one open
  { const quay = new KIT.Kit(3); quay.box(-3, 46, -1.4, -0.5, -11, 7.6, '#6f747c'); quay.box(-3.2, 46.2, -1.0, -0.62, 7.6, 7.9, '#23272f'); for (let x = 0; x < 46; x += 7.5) for (const z of [-9, -1.5, 5.5]) quay.tube(x, z, -30, -1.4, 0.55, '#59606b', { cap: false }); for (let x = -2; x < 46; x += 6) quay.tube(x, 7.1, -0.5, 0.25, 0.16, '#e8b21a', { n: 10 }); const names = [['AUTO PARTS', 'nut-and-bolt', '#e2e8f0', true], ['MECHANIC', 'wrench', '#ffedd5', false], ['PARKING', 'p-button', '#dbeafe', false], ['LICENSING', 'laptop', '#ede9fe', false]]; const base = raise(quay.build()); put(base, 636, 17.2, 0.55, Math.PI / 2); names.forEach(([n, ic, bg, open], i) => { const g = raise(KIT.unit(n, open, 40 + i), 9); const t = tile(ic, bg, open ? LINES[5] : '#5b7099', open); t.scale.setScalar(0.62); t.position.set(0, 7.6, 0.4); g.add(t); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 8), grey); p.position.set(0, 6.3, 0.2); g.add(p); if (open) { const l = pool(LINES[5], 4.4, 0.8); l.position.set(0, 0.06, 3.2); g.add(l); } put(g, 603 + i * 10.4, 17.2, 0.55, Math.PI / 2); }); }
  // Arrival: the road runs into a phone, at sunrise
  const gate = new THREE.Group(); { const b = new THREE.Mesh(box(17, 35, 2.6, 1.2, 0.25), new THREE.MeshPhysicalMaterial({ color: '#0b0f1a', metalness: 1, roughness: 0.2, clearcoat: 1 })); gate.add(b); const c = document.createElement('canvas'); c.width = 768; c.height = 1620; const x = c.getContext('2d'), t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const draw = (im) => { const g = x.createLinearGradient(0, 0, 0, 1620); g.addColorStop(0, '#0b1a44'); g.addColorStop(0.55, '#1456f0'); g.addColorStop(1, '#0a1230'); x.fillStyle = g; x.fillRect(0, 0, 768, 1620); x.lineCap = x.lineJoin = 'round'; [['#ff9d2e', [[-20, 980], [170, 980], [384, 1190], [384, 1660]]], ['#22d3ee', [[790, 900], [610, 900], [420, 1100], [420, 1660]]], ['#34d399', [[-20, 1180], [190, 1180], [348, 1330], [348, 1660]]], ['#a78bfa', [[790, 1120], [600, 1120], [456, 1260], [456, 1660]]]].forEach(([k, p]) => { x.strokeStyle = k; x.lineWidth = 24; x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); const [a, b] = p[1]; x.fillStyle = '#fff'; x.beginPath(); x.arc(a, b, 26, 0, 7); x.fill(); x.lineWidth = 11; x.stroke(); });
      if (im) { x.save(); x.beginPath(); x.roundRect(254, 330, 260, 260, 62); x.clip(); x.drawImage(im, 254, 330, 260, 260); x.restore(); } x.fillStyle = '#fff'; x.font = '800 104px Outfit, Arial'; x.textAlign = 'center'; x.fillText('Roam Plug', 384, 740); t.needsUpdate = true; wake(); };
    const im = new Image(); im.onload = () => draw(im); im.src = logo; draw(); document.fonts?.load('800 104px Outfit').then(() => draw(im.complete && im.naturalWidth ? im : null)).catch(() => {}); const s = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(box(15.8, 33.6, 2, 0.1, 0).parameters.shapes.getPoints(10)), 1), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); const u = s.geometry.attributes.uv, q = s.geometry.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, q.getX(i) / 15.8 + 0.5, q.getY(i) / 33.6 + 0.5); s.position.z = 0.9; gate.add(s); const rim = new THREE.Mesh(box(17.5, 35.5, 2.8, 0.2, 0.1), glow('#6ea2ff', 2.6)); rim.position.z = -0.7; gate.add(rim); }
  put(gate, 775, 0, 14.5, Math.PI); gate.visible = end == null;

  // ---- traffic: streaks of light both ways
  const TR = small ? 36 : 64, trail = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 7).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 u;varying vec3 c;varying float d;void main(){u=uv;c=instanceColor;vec4 m=viewMatrix*instanceMatrix*vec4(position,1.);d=length(m.xyz);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec2 u;varying vec3 c;varying float d;void main(){float x=abs(u.x-.5)*2.,a=pow(u.y,3.)*exp(-x*x*5.)*smoothstep(.0,.03,1.-u.y)*exp(-d*.006);gl_FragColor=vec4(c*a*2.6,a);}' }), TR * 2), cars = Array.from({ length: TR }, (_, i) => ({ s: rnd() * 560, v: 13 + rnd() * 9, way: i % 2 ? 1 : -1, x: (i % 4 < 2 ? 2 : 6) })); trail.frustumCulled = false;
  cars.forEach((c, i) => { for (const j of [0, 1]) trail.setColorAt(i * 2 + j, C(c.way > 0 ? '#ff2a3c' : '#dfeaff')); }); scene.add(trail);

  // ---- the drive
  /** where the camera stands (along, side, up) and what it looks at (along, side, up); side: which half of a wide page the scene leans to */
  const K = [
    { c: [-30, -4, 21], l: [52, 7, 1], d: 0, lean: 0.9 }, { c: [120, -1.6, 3.4], l: [148, 7.2, 2], d: 0.02, lean: 1 }, { c: [234, 1.5, 6.4], l: [276, -12.5, 4.6], d: 0.1, lean: -1 },
    { c: [353.5, 5, 2.3], l: [370, 12.6, 1.8], d: 0.2, lean: 1 }, { c: [473.8, 12.6, 2.2], l: [480, 20.4, 2.0], d: 0.28, lean: -1 }, { c: [586, -5.5, 4.4], l: [608, 14.5, 3.4], d: 0.62, lean: 1 }, { c: [702, 0, 8.2], l: [775, 0, 14.5], d: 1, lean: small ? 0 : 1 }];
  /** On a tall screen the view is narrow, so it stands further back or turns more. */
  const TALL = { 2: { c: [228, 3, 7.4], l: [272, -17, 4.6] }, 3: { c: [338, 1, 3.4], l: [370, 12.6, 2.2] }, 4: { c: [473, 10.4, 2.3], l: [480, 18.8, 2] }, 5: { c: [580, -5.5, 5], l: [606, 15, 3.4] } }, KT = K.map((k, i) => ({ ...k, ...TALL[i] }));
  let want = 0, now = 0, W0 = 0, H0 = 0, aimed = null; const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const night = C('#1c2540'), dawn = C('#c26a52'), eye = V(0, 0, 0), look = V(0, 0, 0), a = V(0, 0, 0);
  const spot = (k, out) => { const f = at(k[0]); return out.copy(f.p).addScaledVector(f.r, k[1]).setY(f.p.y + k[2]); };
  const lerp3 = (p, q, t) => p.map((v, i) => mix(v, q[i], t));
  const composer = small ? null : new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })); let bloom = null; if (composer) { composer.addPass(new RenderPass(scene, camera));
    // A glint too bright to store turns into a black square once it's blurred, so the brightest is capped.
    composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D tDiffuse;void main(){vec3 c=texture2D(tDiffuse,u).rgb;gl_FragColor=vec4(min(max(c,0.),12.),1.);}' })); bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.42, 0.55, 0.92); composer.addPass(bloom); composer.addPass(new OutputPass()); }
  const o = new THREE.Object3D();
  function pose(dt) {
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 3); ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 3);
    const i = Math.min(5, Math.floor(now)), t = ease(clamp(now - i)), KK = W0 / H0 > 0.95 ? K : KT, p = aimed ?? KK[i], q = aimed ?? KK[i + 1];
    spot(lerp3(p.c, q.c, t), eye); spot(lerp3(p.l, q.l, t), look); const lift = Math.sin(t * Math.PI) * 1.6; eye.y += lift;
    camera.position.copy(eye); camera.lookAt(look); a.set(1, 0, 0).applyQuaternion(camera.quaternion); camera.position.addScaledVector(a, ptr.x * 0.9); camera.position.y += ptr.y * 0.5; camera.lookAt(look); camera.rotateZ((at(lerp3(p.c, q.c, t)[0] + 8).t.x - at(lerp3(p.c, q.c, t)[0]).t.x) * -0.22);
    const lean = mix(p.lean, q.lean, t), wide = W0 / H0 > 0.95; camera.setViewOffset(W0, H0, wide ? -lean * W0 * 0.19 : 0, wide ? 0 : -H0 * 0.19, W0, H0);
    day.value = mix(p.d, q.d, t); haze.value.copy(night).lerp(dawn, Math.pow(day.value, 1.3)); sun.color.set('#b9c8ff').lerp(C('#ffd0a6'), day.value); sun.intensity = 1.35 + day.value * 0.5; rise.intensity = day.value * 2.6; hemi.intensity = 1.0 + day.value * 0.5; lamps.value = 1 - day.value * 0.75; const step = Math.round(mix(p.l[0], q.l[0], t) / 30); if (step !== shade) { shade = step; const f = at(step * 30).p; sun.target.position.copy(f); sun.position.copy(f).addScaledVector(KEY, 2.4); sun.target.updateMatrixWorld(); renderer.shadowMap.needsUpdate = true; }
    sky.position.set(camera.position.x, 0, camera.position.z); renderer.toneMappingExposure = 1.12;
    streets.visible = now < 2.6;
    // the bus and taxi pull in as you reach the stop
    const come = ease(clamp((now - 0.35) / 0.65)), leave = ease(clamp((now - 1.15) / 0.8)); put(theBus, mix(218, 151, come) - leave * 46, 5.9, 0.02, Math.PI); put(theTaxi, mix(196, 138, come) - leave * 60, 2.6, 0.02, Math.PI + 0.02);
    // see-through sweep
    const g = clamp(now - 3.35, 0, 1.4), z = still ? 0.2 : Math.sin(time.value * 0.55) * 2.6; hoop.position.z = z; bay.updateMatrixWorld(); a.set(0, 0, 1).transformDirection(bay.matrixWorld); const c = V(0, 0, z).applyMatrix4(bay.matrixWorld); sweep.setFromNormalAndCoplanarPoint(a, c); sweep2.copy(sweep).negate(); show.rotation.y = xray.rotation.y = 0;
    floats.forEach(([m, y, k]) => { m.position.y = y + Math.sin(time.value * 0.9 + k * 1.7) * 0.22; });
    cars.forEach((r, k) => { r.s += r.way * r.v * dt; if (r.s > 560) r.s = -50; if (r.s < -50) r.s = 560; const f = at(r.s); for (const j of [0, 1]) { const x = (r.x + (j ? 0.62 : -0.62)) * r.way * -1; o.position.copy(f.p).addScaledVector(f.r, x); o.position.y += 0.35; o.rotation.set(0, Math.atan2(f.t.x, f.t.z) + (r.way > 0 ? Math.PI : 0) + 0, 0); const near = o.position.distanceTo(camera.position) < 7 || (r.s > 118 && r.s < 214 && now > 0.3 && now < 1.8); o.scale.setScalar(near ? 0.0001 : 1); o.updateMatrix(); trail.setMatrixAt(k * 2 + j, o.matrix); } }); trail.instanceMatrix.needsUpdate = true;
  }
  const draw = () => (renderer.info.reset(), composer && bloom.enabled ? composer.render() : renderer.render(scene, camera));
  // ---- it runs while you move, rests when you don't, and gives way on a slow machine

  function frame(t) { raf = 0; if (gone || document.hidden) return; const dt = Math.min(0.05, Math.max(0, (t - last) / 1000) || 0.016) /* a frame's own time can be a little before `last` */, raw = t - last; last = t; now += (want - now) * (1 - Math.exp(-dt * 4.2)); time.value += dt; pose(dt); draw();
    if (warm > 0) warm--; else slow.push(raw); const sum = slow.reduce((x, y) => x + y, 0); if (slow.length === 45 || (sum > 2000 && slow.length > 3)) { const avg = [...slow].sort((x, y) => x - y)[slow.length >> 1]; slow = []; if (avg > 90 && cut >= 2) { tooSlow(); return; } if (avg > 21 && cut < 4) { cut++; if (cut === 1 && bloom) bloom.enabled = false; else { ratio *= 0.8; renderer.setPixelRatio(ratio); size(); } } }
    if (t - awake < 20000 || Math.abs(want - now) > 0.002) raf = requestAnimationFrame(frame); }
  function wake() { if (gone || !built) return; awake = performance.now(); if (still) { requestAnimationFrame(() => { if (!gone && W0) { now = Math.round(want); pose(0); draw(); } }); return; } if (!raf) { slow = []; warm = Math.max(warm, 3); last = performance.now(); raf = requestAnimationFrame(frame); } }
  function size() { W0 = canvas.clientWidth || innerWidth; H0 = canvas.clientHeight || innerHeight; renderer.setSize(W0, H0, false); composer?.setPixelRatio(ratio); composer?.setSize(W0, H0); camera.aspect = W0 / H0; camera.updateProjectionMatrix(); }
  const onSize = () => { size(); wake(); }, onPtr = (e) => { if (e.pointerType === 'touch') return; ptr.tx = e.clientX / innerWidth * 2 - 1; ptr.ty = 1 - e.clientY / innerHeight * 2; wake(); }, onVis = () => { if (!document.hidden) wake(); };
  addEventListener('resize', onSize); addEventListener('pointermove', onPtr, { passive: true }); document.addEventListener('visibilitychange', onVis);
  built = true; size(); pose(0);
  const ready = renderer.compileAsync(scene, camera).then(() => { if (!gone) { pose(0); draw(); wake(); } });
  return { ready, /** For judging: does the place still read without its road? */ hideRoad() { roadMesh.visible = trail.visible = false; for (const m of streets.children) if (m.renderOrder === 2) m.visible = false; }, set(p) { want = clamp(p, 0, 6); wake(); }, /** For taking a picture: a camera of its own. `at` says how far along the drive the bus, the taxi and the city are. */ aim(o) { aimed = o; want = now = o.at; pose(0); gate.visible = !o.noPhone && end == null; draw(); },
    /** Where the road's two lines of light sit in the picture, so the page can run a light along them. */ edges(w = 8.5) { camera.updateMatrixWorld(); const near = Math.max(0, (aimed?.c[0] ?? 0) - 6), stop = Math.min(END - 2, near + 190), v = V(0, 0, 0); return [-1, 1].map((side) => { const pts = []; for (let s = near; s <= stop; s += s < near + 40 ? 1 : 4) { const f = at(s); v.copy(f.p).addScaledVector(f.r, side * w).setY(f.p.y + 0.12); const z = v.clone().applyMatrix4(camera.matrixWorldInverse).z; if (z > -1) continue; v.project(camera); const x = (v.x + 1) / 2 * W0, y = (1 - v.y) / 2 * H0; if (Math.abs(x) < W0 * 3 && Math.abs(y) < H0 * 3) pts.push(`${Math.round(x)} ${Math.round(y)}`); } return pts.length > 1 ? `M${pts.join('L')}` : ''; }); },
    jump(p, s = 0) { want = now = clamp(p, 0, 6); time.value += s; pose(0.016); draw(); }, info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ratio, cut, awake: Boolean(raf) }),
    dispose() { gone = true; cancelAnimationFrame(raf); removeEventListener('resize', onSize); removeEventListener('pointermove', onPtr); document.removeEventListener('visibilitychange', onVis); scene.traverse((m) => { m.geometry?.dispose(); [m.material].flat().forEach((x) => x?.dispose?.()); }); dirty.forEach((x) => x.dispose()); composer?.dispose(); renderer.dispose(); } };
}
