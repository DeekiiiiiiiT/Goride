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

const V = (x, y, z) => new THREE.Vector3(x, y, z), C = (h) => new THREE.Color(h);
/** One colour for each stop, the same as Roam Plug's route lines (brighter, for the dark). */
export const LINES = ['#3b82ff', '#ff9d2e', '#22d3ee', '#ff4d5e', '#a78bfa', '#34d399', '#3b82ff'];
const AT = [0, 118, 232, 340, 446, 572, 700];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t);
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const NOISE = `float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}`;

export function mountRoad(canvas, { still = false, tooSlow = () => {}, icon = (n) => `/icons/places/${n}.svg`, logo = '/icons/icon-512.png' } = {}) {
  const small = Math.min(innerWidth, innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, small ? 1.6 : 1.75); renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.localClippingEnabled = true; renderer.info.autoReset = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(small ? 62 : 50, 1, 0.1, 2600);
  const time = { value: 0 }, day = { value: 0 }, haze = { value: C('#101c3a') }; scene.fog = new THREE.FogExp2(haze.value, 0.0042);
  let raf = 0, last = 0, awake = performance.now(), slow = [], cut = 0, gone = false, built = false;
  const dirty = []; const keep = (x) => { dirty.push(x); return x; };

  // ---- the road's path
  const path = new THREE.CatmullRomCurve3([V(0, 0, 60), V(0, 0, 0), V(12, 0, -80), V(-20, 0, -160), V(-14, 2, -240), V(26, 4, -320), V(26, 4, -400), V(-12, 4, -480), V(-28, 8, -560), V(-8, 14, -640), V(0, 18, -720), V(0, 20, -800), V(0, 21, -900)]);
  path.arcLengthDivisions = 1200; const LEN = path.getLength(), BACK = 60;
  const at = (s) => { const u = clamp((s + BACK) / LEN, 0, 0.9995), p = path.getPointAt(u), t = path.getTangentAt(u); return { p, t, r: V(-t.z, 0, t.x).normalize() }; };
  const roadX = (() => { const xs = []; for (let i = 0; i <= 480; i++) { const q = path.getPoint(i / 480); xs.push([q.z, q.x]); } return (z) => { let i = xs.findIndex((q) => q[0] <= z); if (i < 1) i = i === 0 ? 1 : xs.length - 1; const [a, b] = [xs[i - 1], xs[i]]; return mix(a[1], b[1], clamp((z - a[0]) / (b[0] - a[0] || 1))); }; })();
  /** Puts a thing beside the road: `side` metres to the right, facing along it (turn = radians). */
  const put = (o, s, side, y = 0, turn = 0) => { const f = at(s); o.position.copy(f.p).addScaledVector(f.r, side); o.position.y += y; o.rotation.y = Math.atan2(f.t.x, f.t.z) + turn; scene.add(o); return o; };

  // ---- light to reflect
  { const room = new THREE.Scene(); room.background = C('#0b1430'); const strip = (c, i, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: C(c).multiplyScalar(i), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    strip('#cfe0ff', 6, 0, 9, 0, 9, 3); strip('#3b82ff', 9, -9, 3, 2, 2, 9); strip('#ff9d2e', 8, 9, 2, -2, 2, 9); strip('#ffffff', 4, 0, 3, 9, 12, 1); strip('#a78bfa', 5, 0, 2, -9, 12, 1.4);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = keep(pm.fromScene(room, 0.03).texture); pm.dispose(); }
  const hemi = new THREE.HemisphereLight('#7d9bff', '#0a0f1c', 0.7), sun = new THREE.DirectionalLight('#a9c1ff', 1.1); sun.position.set(-40, 60, 20); scene.add(hemi, sun, sun.target);

  // ---- sky
  const sunDir = V(0.1, 0.055, -1).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 20), new THREE.ShaderMaterial({ side: 1, depthWrite: false, fog: false, uniforms: { day, time, sd: { value: sunDir } },
    vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform float day,time;uniform vec3 sd;${NOISE}
    void main(){vec3 n=normalize(d);float h=max(n.y,0.);
      vec3 night=mix(vec3(.030,.062,.17),vec3(.004,.008,.024),smoothstep(0.,.5,h));night+=vec3(.20,.085,.02)*exp(-h*13.);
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
    const base = ease(clamp(-z / 900)) * 6 * wild; return mix(base - 0.35 + ease(clamp((l - mix(150, 26, wild)) / 190)) * Math.pow(hill, 1.5) * 175, -16, ease(sea)); };
  { const g = new THREE.PlaneGeometry(900, 1000, small ? 110 : 170, small ? 120 : 190); g.rotateX(-Math.PI / 2); g.translate(0, 0, -400); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, land(p.getX(i), p.getZ(i))); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { day, haze }, vertexShader: 'varying vec3 w,n;varying float f;void main(){w=(modelMatrix*vec4(position,1.)).xyz;n=normal;vec4 m=viewMatrix*vec4(w,1.);f=length(m.xyz);gl_Position=projectionMatrix*m;}',
      fragmentShader: `varying vec3 w,n;varying float f;uniform float day;uniform vec3 haze;${NOISE}
      void main(){vec3 N=normalize(n);float l=clamp(dot(N,normalize(vec3(-.4,.7,.5))),0.,1.),e=clamp(dot(N,normalize(vec3(.1,.25,-1.))),0.,1.);
      vec3 k=mix(vec3(.010,.018,.042)+vec3(.03,.05,.10)*l,vec3(.035,.05,.085)+vec3(.75,.32,.16)*e*.6,day);
      float h=w.y/5.5,c=abs(fract(h)-.5)/max(fwidth(h),1e-4);k+=mix(vec3(.05,.20,.42),vec3(.5,.28,.16),day)*(1.-smoothstep(0.,1.4,c))*smoothstep(1.5,7.,w.y)*.65;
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
  scene.add(new THREE.Mesh(ribbon(at, -BACK + 1, LEN - BACK - 2, W, 2.2, 0.02), roadMat));

  // ---- the rest of the network: lines of light through the city, with stops
  const lineMat = (c) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time, day, c: { value: C(c) }, o: { value: rnd() } }, vertexShader: 'varying vec2 u;varying float d;void main(){u=uv;vec4 m=modelViewMatrix*vec4(position,1.);d=length(m.xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: 'varying vec2 u;varying float d;uniform float time,o,day;uniform vec3 c;void main(){float e=abs(u.x),r=pow(fract(u.y/70.-time*.22+o),18.);float a=(smoothstep(.34,.2,e)*.85+exp(-e*3.4)*.3)*(1.+r*5.)*exp(-d*.0042)*(1.-day*.6);gl_FragColor=vec4(c*a,a);}' });
  const nodes = []; const NET = [[LINES[1], [-190, -30], [-60, -48], [0, -52], [70, -20], [170, -60]], [LINES[2], [-150, 40], [-70, -10], [-34, -90], [-16, -150], [60, -190], [150, -170]], [LINES[4], [180, 30], [80, 6], [50, -60], [10, -96], [-70, -120], [-190, -110]], [LINES[5], [-120, -210], [-60, -170], [-10, -128], [40, -110], [90, -40], [100, 50]], [LINES[3], [-60, 60], [-30, 10], [22, -34], [60, -100], [50, -170], [90, -230]]];
  for (const [c, ...pts] of NET) { const k = new THREE.CatmullRomCurve3(pts.map(([x, z]) => V(x, 0.3, z)), false, 'catmullrom', 0.35), L = k.getLength(); const f = (s) => { const u = clamp(s / L, 0, 0.9999), p = k.getPointAt(u), t = k.getTangentAt(u); return { p, r: V(-t.z, 0, t.x).normalize() }; };
    const m = new THREE.Mesh(ribbon(f, 0, L, 2.1, 3), lineMat(c)); m.renderOrder = 2; scene.add(m); for (let s = 26; s < L - 10; s += 44) nodes.push([f(s).p, c]); }
  { const ring = new THREE.InstancedMesh(new THREE.RingGeometry(1.25, 2.1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ toneMapped: false }), nodes.length), dot = new THREE.InstancedMesh(new THREE.CircleGeometry(1.25, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#f4f8ff' }), nodes.length), m = new THREE.Matrix4();
    nodes.forEach(([p, c], i) => { m.makeTranslation(p.x, 0.42, p.z); ring.setMatrixAt(i, m); ring.setColorAt(i, C(c)); dot.setMatrixAt(i, m); }); scene.add(ring, dot); }

  // ---- city
  { const N = small ? 420 : 820, m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({ uniforms: { day, haze }, vertexShader: 'varying vec3 l,w,n;varying float r;void main(){vec4 q=instanceMatrix*vec4(position,1.);w=q.xyz;l=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz))*position;n=normal;r=fract(sin(dot(instanceMatrix[3].xz,vec2(12.98,78.2)))*43758.5);gl_Position=projectionMatrix*viewMatrix*q;}',
      fragmentShader: `varying vec3 l,w,n;varying float r;uniform float day;uniform vec3 haze;${NOISE}
      void main(){float d=length(w-cameraPosition);vec2 q=vec2((abs(n.x)>.5?l.z:l.x),l.y)/vec2(1.5,1.9);vec2 i=floor(q),f=fract(q);float on=step(.60,hash(i+r*91.)),pane=step(.2,f.x)*step(f.x,.8)*step(.28,f.y)*step(f.y,.74);
      vec3 k=vec3(.010,.017,.036)+vec3(.02,.035,.07)*max(n.x,0.)+vec3(.012,.02,.04)*max(n.z,0.);vec3 lit=mix(vec3(1.,.62,.28),vec3(.45,.68,1.),step(.72,hash(i.yx+r*13.)));
      if(abs(n.y)<.5)k+=lit*on*pane*(.25+.75*hash(i*1.7+r))*.85*(1.-smoothstep(120.,330.,d)*.7);k+=vec3(.9,.42,.14)*exp(-l.y*.33)*.10;k=mix(k,haze,1.-exp(-pow(d*.0027,1.7)));gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` }), N), o = new THREE.Object3D(); let i = 0, tries = 0;
    while (i < N && tries++ < 20000) { const z = 70 - rnd() * 330, x = (rnd() - 0.5) * 420, l = Math.abs(x - roadX(z)); if (l < 22 || (z < -205 && l < 62) || nodes.some(([p]) => Math.hypot(p.x - x, p.z - z) < 9)) continue; if (NET.some(([, ...pts]) => pts.some((a, k) => { const b = pts[k + 1]; if (!b) return false; const dx = b[0] - a[0], dz = b[1] - a[1], u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - a[0] - dx * u, z - a[1] - dz * u) < 10; }))) continue;
      const tall = 4 + Math.pow(rnd(), 3) * 27 * clamp((l - 18) / 70, 0.18) * clamp((280 + z) / 130, 0.2); o.position.set(x, 0, z); o.scale.set(5 + rnd() * 8, tall, 5 + rnd() * 8); o.updateMatrix(); m.setMatrixAt(i++, o.matrix); } m.count = i; m.frustumCulled = false; scene.add(m); }

  // ---- lamps, studs, bridge legs
  const grey = new THREE.MeshStandardMaterial({ color: '#3a4560', metalness: 0.8, roughness: 0.4 });
  { const S = []; for (let s = -42; s < LEN - BACK - 12; s += 28) for (const k of [-1, 1]) if (!(k > 0 ? [[128, 168], [355, 395], [455, 505], [585, 645]] : [[238, 325], [585, 600]]).some(([a, b]) => s + 14 > a && s + 14 < b)) S.push([s + 14, k]); const o = new THREE.Object3D(), post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.13, 8.6, 8).translate(0, 4.3, 0), grey, S.length), arm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.09, 0.16).translate(-1.2, 8.55, 0), grey, S.length), head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.06, 0.24).translate(-1.75, 8.47, 0), new THREE.MeshBasicMaterial({ color: C('#ffb566').multiplyScalar(3.2), toneMapped: false }), S.length);
    S.forEach(([s, k], i) => { const f = at(s); o.position.copy(f.p).addScaledVector(f.r, k * (W + 0.7)); o.rotation.set(0, Math.atan2(f.t.x, f.t.z) + (k > 0 ? Math.PI : 0), 0); o.updateMatrix(); for (const m of [post, arm, head]) m.setMatrixAt(i, o.matrix); }); scene.add(post, arm, head);
    const legs = []; for (let s = 545; s < LEN - BACK - 12; s += 24) legs.push(s); const leg = new THREE.InstancedMesh(new THREE.BoxGeometry(11, 60, 2.2).translate(0, -30.6, 0), new THREE.MeshStandardMaterial({ color: '#2b3450', roughness: 0.8 }), legs.length); legs.forEach((s, i) => { const f = at(s); o.position.copy(f.p); o.rotation.set(0, Math.atan2(f.t.x, f.t.z), 0); o.updateMatrix(); leg.setMatrixAt(i, o.matrix); }); scene.add(leg);
    const deck = new THREE.Mesh(ribbon(at, 470, LEN - BACK - 2, W + 0.4, 6, -0.5), new THREE.MeshStandardMaterial({ color: '#1b2338', side: 2 })); scene.add(deck);
    const st = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.07, 0.1), new THREE.MeshBasicMaterial({ color: C('#ffd08a').multiplyScalar(2), toneMapped: false }), 180); for (let i = 0; i < 180; i++) { const f = at(-50 + i * 4.5 + 1); o.position.copy(f.p); o.position.y += 0.07; o.rotation.set(0, Math.atan2(f.t.x, f.t.z), 0); o.updateMatrix(); st.setMatrixAt(i, o.matrix); } scene.add(st); }

  // ---- vehicles
  const loft = (keys, e, ring = 36, n = 64) => { const pick = (i, u) => { const x = u * (keys.length - 1), a = Math.min(keys.length - 2, Math.floor(x)), t = x - a, p = keys[Math.max(0, a - 1)][i], q = keys[a][i], r = keys[a + 1][i], s = keys[Math.min(keys.length - 1, a + 2)][i]; return 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t); };
    const pos = [], ix = [], sg = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e); for (let j = 0; j <= n; j++) { const u = j / n, z = pick(0, u), w = pick(1, u), lo = pick(2, u), hi = pick(3, u); for (let i = 0; i < ring; i++) { const a = i / ring * Math.PI * 2; pos.push(w * sg(Math.cos(a)), (lo + hi) / 2 + (hi - lo) / 2 * sg(Math.sin(a)), z); } }
    for (let j = 0; j < n; j++) for (let i = 0; i < ring; i++) { const a = j * ring + i, b = j * ring + (i + 1) % ring; ix.push(a, b, a + ring, b, b + ring, a + ring); } for (const [j, f] of [[0, 1], [n, 0]]) { const c = pos.length / 3, y = (pick(2, j / n) + pick(3, j / n)) / 2; pos.push(0, y, pick(0, j / n)); for (let i = 0; i < ring; i++) { const a = j * ring + i, b = j * ring + (i + 1) % ring; f ? ix.push(c, b, a) : ix.push(c, a, b); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  const G = { body: loft([[-2.25, 0.74, 0.42, 0.86], [-2.1, 0.88, 0.3, 0.98], [-1.4, 0.96, 0.22, 1.02], [-0.5, 0.95, 0.2, 0.97], [0.5, 0.94, 0.2, 0.93], [1.4, 0.94, 0.21, 0.86], [2.0, 0.85, 0.26, 0.72], [2.25, 0.66, 0.36, 0.58]], 3.4), cabin: loft([[-2.0, 0.5, 0.84, 0.98], [-1.45, 0.72, 0.8, 1.26], [-0.7, 0.77, 0.8, 1.46], [0.0, 0.77, 0.8, 1.45], [0.65, 0.73, 0.78, 1.2], [1.35, 0.6, 0.76, 0.9]], 2.6), bus: loft([[-5.6, 1.18, 0.5, 3.0], [-5.5, 1.26, 0.38, 3.12], [-3, 1.27, 0.36, 3.14], [3, 1.27, 0.36, 3.14], [5.3, 1.26, 0.38, 3.1], [5.62, 1.16, 0.55, 2.9]], 9, 40, 40), glass: loft([[-5.4, 1.27, 1.32, 2.6], [-3, 1.29, 1.32, 2.6], [3, 1.29, 1.32, 2.6], [5.5, 1.24, 1.32, 2.62]], 14, 40, 30), tyre: new THREE.TorusGeometry(0.265, 0.085, 12, 30).rotateY(Math.PI / 2), rim: new THREE.CylinderGeometry(0.24, 0.24, 0.16, 26).rotateZ(Math.PI / 2), hub: new THREE.TorusGeometry(0.19, 0.014, 8, 30).rotateY(Math.PI / 2), arch: new THREE.CylinderGeometry(0.4, 0.4, 0.08, 28).rotateZ(Math.PI / 2) };
  const paint = (c, clip) => new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.55, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.5, ...(clip ? { clippingPlanes: clip, side: 2 } : {}) });
  const dark = new THREE.MeshPhysicalMaterial({ color: '#05070d', metalness: 0.2, roughness: 0.08, clearcoat: 1, envMapIntensity: 1.6 }), rubber = new THREE.MeshStandardMaterial({ color: '#0a0c12', roughness: 0.85 }), steel = new THREE.MeshStandardMaterial({ color: '#8b98b5', metalness: 1, roughness: 0.28 });
  const glow = (c, k = 4) => new THREE.MeshBasicMaterial({ color: C(c).multiplyScalar(k), toneMapped: false });
  const wheels = (g, zs, x, size = 1, ring = '#dbe8ff') => zs.flatMap((z) => [-1, 1].map((k) => { const w = new THREE.Group(), a = new THREE.Mesh(G.arch, rubber); a.position.x = -k * 0.05; a.scale.setScalar(0.92); w.add(a, new THREE.Mesh(G.tyre, rubber), new THREE.Mesh(G.rim, steel)); const h = new THREE.Mesh(G.hub, glow(ring, 1.8)); h.position.x = k * 0.085; w.add(h); w.scale.set(1, size, size); w.position.set(k * x, 0.35 * size, z); w.userData.k = k; g.add(w); return w; }));
  const bar = (g, w, h, y, z, c, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), glow(c, k)); m.position.set(0, y, z); g.add(m); };
  const beam = (g, z, y, w = 1.6) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w * 2.6, 13).rotateX(-Math.PI / 2).translate(0, 0.06, z + 6.5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { day }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float day;void main(){float y=u.y,x=(u.x-.5)*2.;float a=exp(-x*x*(2.+8.*y))*y*y*.55*(1.-day*.7);gl_FragColor=vec4(vec3(.8,.9,1.)*a,a);}' })); g.add(m); };
  const car = (c, taxi, clip) => { const g = new THREE.Group(); const body = new THREE.Mesh(G.body, paint(c, clip)), cab = new THREE.Mesh(G.cabin, clip ? Object.assign(dark.clone(), { clippingPlanes: clip }) : dark); g.add(body, cab); g.userData.wheels = wheels(g, [-1.38, 1.36], 0.9); bar(g, 1.35, 0.035, 0.6, 2.17, '#e8f2ff', 5); bar(g, 1.6, 0.04, 0.83, -2.2, '#ff2c3f', 4); if (!clip) beam(g, 2.2, 0.5); if (taxi) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.26), new THREE.MeshBasicMaterial({ map: words('TAXI', 256, 72, '#ffd23f', '#1a1200', 54), toneMapped: false })); t.position.set(0, 1.55, -0.3); g.add(t); } return g; };
  function words(t, w, h, bg, fg, size) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = `800 ${size}px Outfit, Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, w / 2, h / 2 + size * 0.05); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; return keep(tx); }
  const bus = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(G.bus, paint('#1d5cff')));
    const win = document.createElement('canvas'); win.width = 512; win.height = 32; const x = win.getContext('2d'); x.fillStyle = '#ffdfae'; x.fillRect(0, 0, 512, 32); const gl = new THREE.MeshPhysicalMaterial({ color: '#0b1222', metalness: 0.3, roughness: 0.1, clearcoat: 1, emissive: '#ffb765', emissiveIntensity: 0.42 }); g.add(new THREE.Mesh(G.glass, gl));
    for (let z = -4.6; z < 5; z += 1.6) for (const k of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.3, 0.12), grey); p.position.set(k * 1.29, 1.96, z); g.add(p); }
    const s = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.4), new THREE.MeshBasicMaterial({ map: words('21  HALF WAY TREE', 640, 128, '#090d18', '#ffb347', 62), toneMapped: false })); s.position.set(0, 2.78, 5.66); g.add(s); const s2 = s.clone(); s2.position.set(-1.31, 2.82, 3); s2.rotation.y = -Math.PI / 2; s2.scale.setScalar(1.1); g.add(s2);
    for (const k of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 10.4), glow('#7fb0ff', 2.4)); st.position.set(k * 1.285, 0.98, 0); g.add(st); } bar(g, 1.9, 0.07, 0.86, 5.6, '#eaf3ff', 5); bar(g, 1.9, 0.07, 1.0, -5.6, '#ff2c3f', 4); wheels(g, [-3.5, 3.6], 1.16, 1.45); beam(g, 5.6, 0.6, 2.2); return g; };

  // ---- signs with Roam Plug's own pictures
  const box = (w, h, r, d, b = 0.06) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, -d / 2); };
  const picture = (name, bg, live = true) => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 256, 256); const t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const im = new Image(); im.onload = () => { x.globalAlpha = live ? 1 : 0.45; x.drawImage(im, 38, 38, 180, 180); t.needsUpdate = true; wake(); }; im.src = icon(name); return t; };
  const tileG = box(3, 3, 0.75, 0.3), white = new THREE.MeshPhysicalMaterial({ color: '#f4f8ff', roughness: 0.25, clearcoat: 1, emissive: '#bcd2ff', emissiveIntensity: 0.12 });
  const tile = (name, bg, c, live = true) => { const g = new THREE.Group(), f = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), new THREE.MeshBasicMaterial({ map: picture(name, bg, live), toneMapped: false })); f.position.z = 0.22; f.material.color.setScalar(live ? 0.92 : 0.5); const b = new THREE.Mesh(tileG, live ? white : grey), halo = new THREE.Mesh(box(3.16, 3.16, 0.8, 0.06, 0.05), glow(c, live ? 2.6 : 0.5)); halo.position.z = -0.12; g.add(b, f, halo); return g; };
  const pool = (c, r, k = 1) => new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: C(c) }, time, k: { value: k } }, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform vec3 c;uniform float time,k;void main(){float d=length(u),w=fract(time*.28);float a=exp(-d*d*6.)*.4+smoothstep(.035,.0,abs(d-.52))*.9+smoothstep(.05,.0,abs(d-w))*(1.-w)*.7;a*=smoothstep(1.,.85,d)*k;gl_FragColor=vec4(c*a,a);}' }));
  const floats = [];
  // Go: a stop, with a bus and a taxi pulling in
  const theBus = bus(), theTaxi = car('#ffc21a', true); scene.add(theBus, theTaxi);
  { const g = new THREE.Group(), roof = new THREE.Mesh(box(7, 2.6, 0.4, 0.14), paint('#e9f0ff')); roof.rotation.x = Math.PI / 2; roof.position.y = 3.1; g.add(roof); for (const x of [-3, 3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.1, 10), grey); p.position.set(x, 1.55, 0.9); g.add(p); } const back = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2, 0.05), new THREE.MeshPhysicalMaterial({ color: '#8fb6ff', transparent: true, opacity: 0.16, roughness: 0.05 })); back.position.set(0, 1.7, 1); g.add(back); const seat = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.12, 0.5), steel); seat.position.set(0, 0.6, 0.6); g.add(seat); const led = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.05, 0.05), glow('#ff9d2e', 4)); led.position.set(0, 3.0, -1.25); g.add(led);
    put(g, 150, 12.4, 0, Math.PI / 2 * -1); const s = tile('bus-stop', '#dbeafe', LINES[1]); s.scale.setScalar(0.62); put(s, 143.5, 11.2, 4.6, Math.PI); const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 10), grey); put(pole, 143.5, 11.2, 1.9); const pl = pool(LINES[1], 9); put(pl, 147, 5.6, 0.09); }
  // Nearby: places standing over the map on beams of light
  [['fuel-pump', '#fee2e2', 262, -14, 5.6, 1.35], ['fork-and-knife-with-plate', '#ffedd5', 274, -27, 8.6, 1.3], ['atm-sign', '#dcfce7', 284, -14, 10.4, 1.1], ['pill', '#dcfce7', 296, -33, 13.5, 1.3], ['toilet', '#cffafe', 300, 12.5, 6.4, 1], ['wrench', '#ffedd5', 309, -12.5, 6.4, 1], ['p-button', '#dbeafe', 318, 25, 12, 1.1]].forEach(([n, bg, s, x, y, k], i) => { const t = tile(n, bg, LINES[2]); t.scale.setScalar(k); put(t, s, x, y, Math.PI + clamp(x / 60, -0.35, 0.35)); floats.push([t, t.position.y, i]);
    const f = at(s), px = f.p.clone().addScaledVector(f.r, x), g = Math.max(land(px.x, px.z), -1) + 0.4, h = Math.max(1, t.position.y - g - 1.6 * k), b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 8, 1, true), new THREE.MeshBasicMaterial({ color: C(LINES[2]).multiplyScalar(2), transparent: true, opacity: 0.6, toneMapped: false })); b.position.set(px.x, g + h / 2, px.z); const pl = pool(LINES[2], 4.6, 0.9); pl.position.set(px.x, g + 0.25, px.z); scene.add(b, pl); });
  // Help: three posts by the road
  [['police-car', '#dbeafe', '#3b82ff', 366], ['ambulance', '#fee2e2', '#ff4d5e', 376], ['fire-engine', '#ffedd5', '#ff9d2e', 386]].forEach(([n, bg, c, s], i) => { const t = tile(n, bg, c), f = at(s), x = 11.6 + i * 0.6; t.scale.setScalar(1.45); put(t, s, x, 4.5, Math.PI - 0.32); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.6, 18), grey); put(p, s, x, 1.1); const pl = pool(c, 6.5, 1.1); put(pl, s, x - 1, 0.3); const l = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 8, 30).rotateX(Math.PI / 2), glow(c, 4)); put(l, s, x, 2.2); });
  // Vehicle: a service bay that sees through the car
  const bay = new THREE.Group(), sweep = new THREE.Plane(), sweep2 = new THREE.Plane(); put(bay, 478, 14, 0.35, Math.PI * 0.72);
  const show = car('#e6edff', false, [sweep]); show.scale.setScalar(1.55); show.position.y = 0.35; bay.add(show);
  const xray = new THREE.Group(); for (const g of [G.body, G.cabin]) { const w = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: C(LINES[4]).multiplyScalar(1.5), transparent: true, opacity: small ? 0.14 : 0.3, clippingPlanes: [sweep2], blending: THREE.AdditiveBlending, depthWrite: false })); xray.add(w); }
  { const m = glow('#ffd08a', 2.2); m.clippingPlanes = [sweep2]; const eng = new THREE.Mesh(box(0.9, 0.42, 0.08, 0.6), m); eng.material.wireframe = true; eng.position.set(0, 0.6, 1.4); const bat = new THREE.Mesh(box(1.4, 0.14, 0.05, 1.9), Object.assign(glow('#34d399', 1.6), { clippingPlanes: [sweep2], wireframe: true })); bat.position.set(0, 0.34, -0.1); const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 10).rotateX(Math.PI / 2), Object.assign(glow('#7fb0ff', 2), { clippingPlanes: [sweep2] })); shaft.position.set(0, 0.42, 0); xray.add(eng, bat, shaft); } xray.scale.setScalar(1.55); xray.position.y = 0.35; bay.add(xray);
  { const disc = new THREE.Mesh(new THREE.CylinderGeometry(5, 5.3, 0.4, 64), new THREE.MeshPhysicalMaterial({ color: '#141b30', metalness: 0.8, roughness: 0.22, clearcoat: 1 })); disc.position.y = 0.1; const r = new THREE.Mesh(new THREE.TorusGeometry(5.05, 0.05, 10, 90).rotateX(Math.PI / 2), glow(LINES[4], 4)); r.position.y = 0.32; bay.add(disc, r); }
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.07, 12, 80), glow(LINES[4], 5)); hoop.position.y = 1.2; const hoopIn = new THREE.Mesh(new THREE.CircleGeometry(2.85, 60), new THREE.MeshBasicMaterial({ color: LINES[4], transparent: true, opacity: 0.07, side: 2, depthWrite: false, blending: THREE.AdditiveBlending })); hoop.add(hoopIn); bay.add(hoop);
  // Partners: four bays, one open
  const stores = []; [['nut-and-bolt', '#e2e8f0', true], ['wrench', '#ffedd5', false], ['p-button', '#dbeafe', false], ['laptop', '#ede9fe', false]].forEach(([n, bg, open], i) => { const g = new THREE.Group(), shell = new THREE.Mesh(box(7.4, 5, 0.5, 5), new THREE.MeshPhysicalMaterial({ color: open ? '#22314f' : '#141c30', metalness: 0.5, roughness: 0.35, clearcoat: 0.6 })); shell.position.y = 2.5; g.add(shell);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.7), new THREE.ShaderMaterial({ uniforms: { o: { value: open ? 1 : 0 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 u;uniform float o;${NOISE}void main(){float sl=smoothstep(.0,.12,fract(u.y*16.))*.5+.5;vec3 shut=vec3(.03,.045,.08)*sl;vec2 q=u*vec2(9.,4.);float sh=step(.12,fract(q.y));vec2 i=floor(q*vec2(1.5,1.));float it=step(.16,fract(q.x*1.5))*step(fract(q.y),.32+.5*hash(i));vec3 col=mix(vec3(.9,.5,.2),vec3(.35,.55,.9),hash(i+3.));vec3 lit=vec3(1.,.66,.32)*(.55+.45*u.y)*1.1*(.45+.55*sh)-it*(1.-col)*.75;gl_FragColor=vec4(mix(shut,max(lit,.03),o),1.);\n#include <colorspace_fragment>\n}` })); front.position.set(0, 1.75, 2.58); g.add(front);
    const led = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.07, 0.07), glow(open ? LINES[5] : '#5b7099', open ? 4.5 : 0.8)); led.position.set(0, 3.42, 2.62); g.add(led); const t = tile(n, bg, open ? LINES[5] : '#5b7099', open); t.scale.setScalar(0.72); t.position.set(0, 5.9, 2.2); g.add(t); const pl = pool(open ? LINES[5] : '#4a6088', 5, open ? 1 : 0.3); pl.position.set(0, 0.12, 5.4); g.add(pl);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.5, 12), new THREE.MeshStandardMaterial({ color: '#171f33', roughness: 0.6 })); pad.position.set(0, -0.28, 1.2); g.add(pad); put(g, 600 + i * 9.6, 16.4, 0.15, Math.PI / 2); stores.push(g); });
  // Arrival: the road runs into a phone, at sunrise
  const gate = new THREE.Group(); { const b = new THREE.Mesh(box(17, 35, 2.6, 1.2, 0.25), new THREE.MeshPhysicalMaterial({ color: '#0b0f1a', metalness: 1, roughness: 0.2, clearcoat: 1 })); gate.add(b); const c = document.createElement('canvas'); c.width = 768; c.height = 1620; const x = c.getContext('2d'), t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const draw = (im) => { const g = x.createLinearGradient(0, 0, 0, 1620); g.addColorStop(0, '#0b1a44'); g.addColorStop(0.55, '#1456f0'); g.addColorStop(1, '#0a1230'); x.fillStyle = g; x.fillRect(0, 0, 768, 1620); x.lineCap = x.lineJoin = 'round'; [['#ff9d2e', [[-20, 980], [170, 980], [384, 1190], [384, 1660]]], ['#22d3ee', [[790, 900], [610, 900], [420, 1100], [420, 1660]]], ['#34d399', [[-20, 1180], [190, 1180], [348, 1330], [348, 1660]]], ['#a78bfa', [[790, 1120], [600, 1120], [456, 1260], [456, 1660]]]].forEach(([k, p]) => { x.strokeStyle = k; x.lineWidth = 24; x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); const [a, b] = p[1]; x.fillStyle = '#fff'; x.beginPath(); x.arc(a, b, 26, 0, 7); x.fill(); x.lineWidth = 11; x.stroke(); });
      if (im) { x.save(); x.beginPath(); x.roundRect(254, 330, 260, 260, 62); x.clip(); x.drawImage(im, 254, 330, 260, 260); x.restore(); } x.fillStyle = '#fff'; x.font = '800 104px Outfit, Arial'; x.textAlign = 'center'; x.fillText('Roam Plug', 384, 740); t.needsUpdate = true; wake(); };
    const im = new Image(); im.onload = () => draw(im); im.src = logo; draw(); document.fonts?.load('800 104px Outfit').then(() => draw(im.complete && im.naturalWidth ? im : null)).catch(() => {}); const s = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(box(15.8, 33.6, 2, 0.1, 0).parameters.shapes.getPoints(10)), 1), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); const u = s.geometry.attributes.uv, q = s.geometry.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, q.getX(i) / 15.8 + 0.5, q.getY(i) / 33.6 + 0.5); s.position.z = 0.9; gate.add(s); const rim = new THREE.Mesh(box(17.5, 35.5, 2.8, 0.2, 0.1), glow('#6ea2ff', 2.6)); rim.position.z = -0.7; gate.add(rim); }
  put(gate, 775, 0, 14.5, Math.PI);

  // ---- traffic: streaks of light both ways
  const TR = small ? 36 : 64, trail = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 7).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 u;varying vec3 c;varying float d;void main(){u=uv;c=instanceColor;vec4 m=viewMatrix*instanceMatrix*vec4(position,1.);d=length(m.xyz);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec2 u;varying vec3 c;varying float d;void main(){float x=abs(u.x-.5)*2.,a=pow(u.y,3.)*exp(-x*x*5.)*smoothstep(.0,.03,1.-u.y)*exp(-d*.006);gl_FragColor=vec4(c*a*2.6,a);}' }), TR * 2), cars = Array.from({ length: TR }, (_, i) => ({ s: rnd() * 560, v: 13 + rnd() * 9, way: i % 2 ? 1 : -1, x: (i % 4 < 2 ? 2 : 6) })); trail.frustumCulled = false;
  cars.forEach((c, i) => { for (const j of [0, 1]) trail.setColorAt(i * 2 + j, C(c.way > 0 ? '#ff2a3c' : '#dfeaff')); }); scene.add(trail);

  // ---- the drive
  /** where the camera stands (along, side, up) and what it looks at (along, side, up); side: which half of a wide page the scene leans to */
  const K = [
    { c: [-34, -8, 38], l: [62, 8, -4], d: 0, lean: 0.8 }, { c: [120, -1.6, 3.4], l: [148, 7.2, 2], d: 0.02, lean: 1 }, { c: [236, -1, 9.5], l: [286, -11, 7], d: 0.1, lean: -1 },
    { c: [347, 1.5, 3.4], l: [378, 11.4, 4.4], d: 0.2, lean: 1 }, { c: [466.5, 5, 3.9], l: [478, 14, 2.1], d: 0.28, lean: -1 }, { c: [576, -4, 5.6], l: [606, 15, 3.6], d: 0.62, lean: 1 }, { c: [702, 0, 8.2], l: [775, 0, 14.5], d: 1, lean: small ? 0 : 1 }];
  /** On a tall screen the view is narrow, so it stands further back or turns more. */
  const TALL = { 2: { c: [232, 2, 9.5], l: [280, -15, 6.5] }, 3: { c: [337, 0, 3.8], l: [376, 11.5, 4.2] } }, KT = K.map((k, i) => ({ ...k, ...TALL[i] }));
  let want = 0, now = 0, W0 = 0, H0 = 0; const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const night = C('#050a18'), dawn = C('#c26a52'), eye = V(0, 0, 0), look = V(0, 0, 0), a = V(0, 0, 0);
  const spot = (k, out) => { const f = at(k[0]); return out.copy(f.p).addScaledVector(f.r, k[1]).setY(f.p.y + k[2]); };
  const lerp3 = (p, q, t) => p.map((v, i) => mix(v, q[i], t));
  const composer = small ? null : new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })); let bloom = null; if (composer) { composer.addPass(new RenderPass(scene, camera));
    // A glint too bright to store turns into a black square once it's blurred, so the brightest is capped.
    composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D tDiffuse;void main(){vec3 c=texture2D(tDiffuse,u).rgb;gl_FragColor=vec4(min(max(c,0.),12.),1.);}' })); bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.42, 0.55, 0.92); composer.addPass(bloom); composer.addPass(new OutputPass()); }
  const o = new THREE.Object3D();
  function pose(dt) {
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 3); ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 3);
    const i = Math.min(5, Math.floor(now)), t = ease(clamp(now - i)), KK = W0 / H0 > 0.95 ? K : KT, p = KK[i], q = KK[i + 1];
    spot(lerp3(p.c, q.c, t), eye); spot(lerp3(p.l, q.l, t), look); const lift = Math.sin(t * Math.PI) * 1.6; eye.y += lift;
    camera.position.copy(eye); camera.lookAt(look); a.set(1, 0, 0).applyQuaternion(camera.quaternion); camera.position.addScaledVector(a, ptr.x * 0.9); camera.position.y += ptr.y * 0.5; camera.lookAt(look); camera.rotateZ((at(lerp3(p.c, q.c, t)[0] + 8).t.x - at(lerp3(p.c, q.c, t)[0]).t.x) * -0.22);
    const lean = mix(p.lean, q.lean, t), wide = W0 / H0 > 0.95; camera.setViewOffset(W0, H0, wide ? -lean * W0 * 0.19 : 0, wide ? 0 : -H0 * 0.19, W0, H0);
    day.value = mix(p.d, q.d, t); haze.value.copy(night).lerp(dawn, Math.pow(day.value, 1.3)); sun.color.set('#a9c1ff').lerp(C('#ffb27a'), day.value); sun.position.copy(look).add(day.value > 0.5 ? V(12, 24, -60) : V(-30, 50, 24)); sun.target.position.copy(look); sun.intensity = 1.1 + day.value * 1.6; hemi.intensity = 0.7 + day.value * 0.7;
    sky.position.set(camera.position.x, 0, camera.position.z); renderer.toneMappingExposure = 1.12;
    // the bus and taxi pull in as you reach the stop
    const come = ease(clamp((now - 0.35) / 0.65)), leave = ease(clamp((now - 1.15) / 0.8)); put(theBus, mix(218, 151, come) - leave * 46, 5.9, 0.02, Math.PI); put(theTaxi, mix(196, 138, come) - leave * 60, 2.6, 0.02, Math.PI + 0.02);
    // see-through sweep
    const g = clamp(now - 3.35, 0, 1.4), z = still ? 0.2 : Math.sin(time.value * 0.55) * 3.2; hoop.position.z = z; bay.updateMatrixWorld(); a.set(0, 0, 1).transformDirection(bay.matrixWorld); const c = V(0, 0, z).applyMatrix4(bay.matrixWorld); sweep.setFromNormalAndCoplanarPoint(a, c); sweep2.copy(sweep).negate(); show.userData.wheels.forEach((w) => { w.position.x = w.userData.k * (0.9 + ease(clamp(g)) * 0.05); }); show.rotation.y = xray.rotation.y = 0;
    floats.forEach(([m, y, k]) => { m.position.y = y + Math.sin(time.value * 0.9 + k * 1.7) * 0.22; });
    cars.forEach((r, k) => { r.s += r.way * r.v * dt; if (r.s > 560) r.s = -50; if (r.s < -50) r.s = 560; const f = at(r.s); for (const j of [0, 1]) { const x = (r.x + (j ? 0.62 : -0.62)) * r.way * -1; o.position.copy(f.p).addScaledVector(f.r, x); o.position.y += 0.35; o.rotation.set(0, Math.atan2(f.t.x, f.t.z) + (r.way > 0 ? Math.PI : 0) + 0, 0); const near = o.position.distanceTo(camera.position) < 7 || (r.s > 118 && r.s < 214 && now > 0.3 && now < 1.8); o.scale.setScalar(near ? 0.0001 : 1); o.updateMatrix(); trail.setMatrixAt(k * 2 + j, o.matrix); } }); trail.instanceMatrix.needsUpdate = true;
  }
  const draw = () => (renderer.info.reset(), composer && bloom.enabled ? composer.render() : renderer.render(scene, camera));
  // ---- it runs while you move, rests when you don't, and gives way on a slow machine

  function frame(t) { raf = 0; if (gone || document.hidden) return; const dt = Math.min(0.05, (t - last) / 1000 || 0.016), raw = t - last; last = t; now += (want - now) * (1 - Math.exp(-dt * 4.2)); time.value += dt; pose(dt); draw();
    slow.push(raw); const sum = slow.reduce((x, y) => x + y, 0); if (slow.length === 45 || (sum > 2000 && slow.length > 3)) { const avg = sum / slow.length; slow = []; if (avg > 90 && cut >= 2) { tooSlow(); return; } if (avg > 21 && cut < 4) { cut++; if (cut === 1 && bloom) bloom.enabled = false; else { ratio *= 0.8; renderer.setPixelRatio(ratio); size(); } } }
    if (t - awake < 20000 || Math.abs(want - now) > 0.002) raf = requestAnimationFrame(frame); }
  function wake() { if (gone || !built) return; awake = performance.now(); if (still) { requestAnimationFrame(() => { if (!gone && W0) { now = Math.round(want); pose(0); draw(); } }); return; } if (!raf) { slow = []; last = performance.now(); raf = requestAnimationFrame(frame); } }
  function size() { W0 = canvas.clientWidth || innerWidth; H0 = canvas.clientHeight || innerHeight; renderer.setSize(W0, H0, false); composer?.setPixelRatio(ratio); composer?.setSize(W0, H0); camera.aspect = W0 / H0; camera.updateProjectionMatrix(); }
  const onSize = () => { size(); wake(); }, onPtr = (e) => { if (e.pointerType === 'touch') return; ptr.tx = e.clientX / innerWidth * 2 - 1; ptr.ty = 1 - e.clientY / innerHeight * 2; wake(); }, onVis = () => { if (!document.hidden) wake(); };
  addEventListener('resize', onSize); addEventListener('pointermove', onPtr, { passive: true }); document.addEventListener('visibilitychange', onVis);
  built = true; size(); pose(0);
  const ready = renderer.compileAsync(scene, camera).then(() => { if (!gone) { pose(0); draw(); wake(); } });
  return { ready, set(p) { want = clamp(p, 0, 6); wake(); }, jump(p, s = 0) { want = now = clamp(p, 0, 6); time.value += s; pose(0.016); draw(); }, info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ratio, cut, awake: Boolean(raf) }),
    dispose() { gone = true; cancelAnimationFrame(raf); removeEventListener('resize', onSize); removeEventListener('pointermove', onPtr); document.removeEventListener('visibilitychange', onVis); scene.traverse((m) => { m.geometry?.dispose(); [m.material].flat().forEach((x) => x?.dispose?.()); }); dirty.forEach((x) => x.dispose()); composer?.dispose(); renderer.dispose(); } };
}
