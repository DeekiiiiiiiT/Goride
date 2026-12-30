/**
 * The six strands and the shapes they take.
 * Tied: a true alternating weave. Every strand is one closed loop; at each crossing the one going in passes over,
 * then under, then over, so no strand can be lifted out without loosening the rest.
 */
import * as THREE from 'three';

export const STRANDS = [
  { id: 'fleet', name: 'Roam Fleet', color: '#e8ecf4' },
  { id: 'rides', name: 'Roam Rides', color: '#9a63ff' },
  { id: 'driver', name: 'Roam Driver', color: '#10c98d' },
  { id: 'rush', name: 'Roam Rush', color: '#ff6326' },
  { id: 'courier', name: 'Roam Rush Courier', color: '#ffc41f' },
  { id: 'plug', name: 'Roam Plug', color: '#2a6cff' },
];
export const WIDTH = 1.1, THICK = 0.11;
const TAU = Math.PI * 2, N = STRANDS.length;

/** WAVE is how high a strand rides, worked out so that wherever two overlap one is always well clear of the other. */
export const KNOT = { R: 5.8, A: 3.9, h: 0.64, turns: 1 }, WAVE = [-0.0007, -0.0367, 0.3083, 0.1251, 0.6741, 0.3021, -0.1904, -0.0805, 0.0026];
export function tied(i, a, out) {
  const s = KNOT.turns * a - (i * TAU) / N, r = KNOT.R + KNOT.A * Math.cos(s);
  return out.set(r * Math.cos(a), KNOT.h * WAVE.reduce((y, k, n) => y + k * Math.sin((n + 1) * s), 0), r * Math.sin(a));
}
/** Let go: the loops drift apart, one above the other, and the crossings open. */
export function loose(i, a, out) {
  const s = KNOT.turns * a - (i * TAU) / N, r = 8.2 + 3.4 * Math.cos(s), lift = (i - (N - 1) / 2) * 0.9;
  return out.set(r * Math.cos(a), lift * 1.1 - 3.8 + 0.9 * Math.sin(2 * a + 0.8), r * Math.sin(a) - 5);
}
/** Pulled forward: one long sweep across the front of the view. */
export function front(a, out) {
  const x = 10 * Math.cos(a), z = 6.2 * Math.sin(a), c = Math.cos(0.42), n = Math.sin(0.42);
  return out.set(x * c + z * n, 3.6 + 0.75 * Math.sin(2 * a + 0.5) - 0.9 * Math.cos(a), -x * n + z * c + 1.2);
}
/** Two strands meeting in front of you. side is 1 or -1. */
export function meet(side, a, out) {
  const x = 11 * Math.cos(a), z = 6.4 * Math.sin(a), g = side * 0.62, c = Math.cos(g), n = Math.sin(g);
  return out.set(x * c + z * n - side * 3.4, 3.4 + side * 0.85 + 0.25 * Math.sin(2 * a), -x * n + z * c + 1.6);
}

/** A ribbon that can be reshaped every frame: rounded edges, a top to drive on, and its own measured length. */
export class Ribbon {
  constructor(i, segments, material) {
    this.i = i; this.n = segments;
    const w = WIDTH / 2, t = THICK / 2, r = 0.05, P = [];
    const arc = (cx, cy, from) => { for (let k = 0; k <= 3; k++) { const q = from + (k / 3) * (Math.PI / 2); P.push([cx + Math.cos(q) * r, cy + Math.sin(q) * r, Math.cos(q), Math.sin(q)]); } };
    arc(w - r, -t + r, -Math.PI / 2); arc(w - r, t - r, 0); arc(-w + r, t - r, Math.PI / 2); arc(-w + r, -t + r, Math.PI); P.push([...P[0]]);
    this.profile = P;
    const rows = segments + 1, cols = P.length, g = new THREE.BufferGeometry();
    this.pos = new Float32Array(rows * cols * 3); this.nor = new Float32Array(rows * cols * 3); this.uv = new Float32Array(rows * cols * 2);
    const top = new Float32Array(rows * cols), index = [];
    for (let j = 0; j < rows; j++) for (let k = 0; k < cols; k++) { const v = j * cols + k; top[v] = P[k][3]; if (j < segments && k < cols - 1) index.push(v, v + 1, v + cols, v + 1, v + cols + 1, v + cols); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('top', new THREE.BufferAttribute(top, 1)); g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.c = Array.from({ length: segments + 3 }, () => new THREE.Vector3()); this.T = this.c.map(() => new THREE.Vector3()); this.U = this.c.map(() => new THREE.Vector3()); this.B = this.c.map(() => new THREE.Vector3());
    this.len = new Float32Array(rows); this.length = 1;
  }
  shape(at) {
    const { n, c, T, U, B, profile: P, pos, nor, uv, len } = this, cols = P.length;
    for (let j = 0; j < n; j++) at((j / n) * TAU, c[j]);
    len[0] = 0; for (let j = 1; j <= n; j++) len[j] = len[j - 1] + c[j % n].distanceTo(c[j - 1]);
    this.length = len[n];
    for (let j = 0; j < n; j++) { T[j].subVectors(c[(j + 1) % n], c[(j + n - 1) % n]).normalize(); U[j].set(0, 1, 0).addScaledVector(T[j], -T[j].y).normalize(); B[j].crossVectors(U[j], T[j]); }
    for (let j = 0; j <= n; j++) { const q = j % n, C = c[q], u = U[q], b = B[q]; for (let k = 0; k < cols; k++) { const [x, y, nx, ny] = P[k], v = (j * cols + k) * 3; pos[v] = C.x + b.x * x + u.x * y; pos[v + 1] = C.y + b.y * x + u.y * y; pos[v + 2] = C.z + b.z * x + u.z * y; nor[v] = b.x * nx + u.x * ny; nor[v + 1] = b.y * nx + u.y * ny; nor[v + 2] = b.z * nx + u.z * ny; const w = (j * cols + k) * 2; uv[w] = x / (WIDTH / 2); uv[w + 1] = len[j]; } }
    const a = this.mesh.geometry.attributes; a.position.needsUpdate = a.normal.needsUpdate = a.uv.needsUpdate = true;
  }
  /** Where something stands: d along the strand (0 to 1), x across it, y above it. */
  place(d, x, y, back, scale, out) {
    const { n, len, c, T, U, B } = this; d = ((d % 1) + 1) % 1; const want = d * this.length; let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] <= want) lo = m; else hi = m; }
    const f = (want - len[lo]) / Math.max(1e-6, len[hi] - len[lo]), h = hi % n;
    const p = _p.lerpVectors(c[lo], c[h], f), t = _t.lerpVectors(T[lo], T[h], f).normalize(), u = _u.lerpVectors(U[lo], U[h], f).normalize(), b = _b.crossVectors(u, t);
    p.addScaledVector(b, x).addScaledVector(u, THICK / 2 + y); if (back) { t.negate(); b.negate(); }
    return out.makeBasis(b, u, t).scale(_s.setScalar(scale)).setPosition(p);
  }
}
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3();

/** The little bicycle painted on a real bike lane. */
function bikeMark() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const x = c.getContext('2d'); x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = x.lineJoin = 'round'; x.lineWidth = 13;
  const line = (...p) => { x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); };
  for (const cx of [68, 188]) { x.beginPath(); x.arc(cx, 380, 44, 0, TAU); x.stroke(); }
  line([68, 380], [104, 300], [168, 300], [122, 380], [68, 380]); line([122, 380], [96, 280]); line([78, 278], [116, 278]); line([188, 380], [162, 270], [190, 262]);
  for (const y of [70, 140]) line([62, y + 50], [128, y], [194, y + 50]);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

const LOOK = {
  fleet: `
    float grain=vn(p*vec2(46.,46.))*.55+vn(p*vec2(120.,120.))*.45; base=mix(vec3(.022,.025,.032),vec3(.07,.075,.088),grain)*(.82+.3*vn(p*1.7));rough=.86;bump=grain*.012;
    float dash=step(rep(p.y,1.15),.6)*band(x,0.,.022),edge=band(abs(x),.86,.022);float line=max(dash,edge)*(.78+.22*vn(p*30.));base=mix(base,vec3(.86,.88,.9),line);rough=mix(rough,.55,line);`,
  rides: `
    base=mix(vec3(.028,.018,.06),vec3(.06,.035,.12),vn(p*vec2(30.,30.)));rough=.2+.22*vn(p*3.1);
    float w1=x-.42-.05*sin(p.y*.8),w2=x+.42+.05*sin(p.y*.7+1.);float f1=pow(fract((p.y-time*1.5)/len*3.),5.),f2=pow(fract((-p.y-time*1.25)/len*3.),5.);
    for(int k=-1;k<=1;k+=2){float o=float(k)*.115;glow+=vec3(1.,.13,.2)*exp(-pow((w1-o)*34.,2.))*f1*2.6;glow+=vec3(.86,.8,1.)*exp(-pow((w2-o)*34.,2.))*f2*2.2;}
    float edge=band(abs(x),.88,.018);glow+=vec3(.52,.27,1.)*edge*.95;base=mix(base,vec3(.4,.25,.7),edge);`,
  driver: `
    base=vec3(.006,.026,.022);rough=.09;float ax=abs(x),q=rep(p.y,.13),big=step(rep(p.y,.65),.02+.012);
    float tick=step(q,.018)*step(.80-.0,ax)*step(ax,.93)+big*step(.68,ax)*step(ax,.93);glow+=vec3(.12,.95,.66)*tick*.75;
    float route=band(x,0.,.13),ch=smoothstep(.42,.5,fract((p.y-abs(x)*.5-time*.9)/len*floor(len/.5)));glow+=vec3(.02,.62,.4)*route*.8+vec3(.55,1.,.82)*route*ch*.85;
    glow+=vec3(.02,.5,.33)*exp(-pow(x*3.1,2.))*.16;float rim=smoothstep(.95,.97,ax);base=mix(base,vec3(.55,.62,.6),rim);rough=mix(rough,.24,rim);metal=rim;`,
  rush: `
    vec2 k=vec2(x*6.5,p.y/len*floor(len*9.));vec2 id=floor(k),f=fract(k)-.5;float over=mod(id.x+id.y,2.);
    float a=over>.5?f.x:f.y,b=over>.5?f.y:f.x;float ht=sqrt(max(0.,1.-a*a*3.4))*(.62+.38*cos(b*3.14159));
    float fib=vn(over>.5?vec2(p.x*120.,p.y*9.):vec2(p.x*9.,p.y*120.));base=mix(over>.5?vec3(.86,.16,.035):vec3(1.,.36,.09),vec3(.32,.03,.01),1.-smoothstep(.1,.75,ht))*(.78+.36*fib);rough=.78;bump=ht*.022+fib*.003;
    float hem=smoothstep(.86,.875,abs(x));base=mix(base,vec3(.98,.86,.68)*(.8+.3*fib),hem);bump=mix(bump,.03+.004*fib,hem);float st=band(abs(x),.93,.014)*step(rep(p.y,.13),.085);base=mix(base,vec3(.75,.13,.03),st);bump-=st*.006;`,
  courier: `
    float grain=vn(p*vec2(50.,50.))*.6+vn(p*vec2(110.,110.))*.4,worn=smoothstep(.62,.9,vn(p*vec2(5.,1.6))*.6+grain*.5);base=mix(vec3(1.,.60,.035),vec3(.62,.36,.05),worn*.6)*(.84+.24*grain);rough=.74;bump=grain*.009;
    float edge=band(abs(x),.84,.03);float wh=edge;float per=len/floor(len/2.6);vec2 m=vec2(x*1.05+.5,(mod(p.y,per)-.5)/1.25);if(m.y>0.&&m.y<1.&&m.x>0.&&m.x<1.)wh=max(wh,texture2D(mark,vec2(m.x,m.y)).a);
    base=mix(base,vec3(.97,.97,.95)*(.88+.14*grain),wh*(1.-worn*.35));`,
  plug: `
    base=vec3(.018,.12,.86);rough=.24;float strip=band(x,0.,.075);base=mix(base,vec3(.95,.97,1.),strip);float pin=band(abs(x),.86,.012);base=mix(base,vec3(.55,.7,1.),pin);
    float per=len/6.;vec2 s=vec2(p.x,mod(p.y+per*.5,per)-per*.5);float d=length(s),aa=fwidth(d)+.002;base=mix(base,vec3(.97,.98,1.),1.-smoothstep(.36,.36+aa,d));base=mix(base,vec3(.018,.06,.36),1.-smoothstep(.265,.265+aa,d));base=mix(base,vec3(1.),1.-smoothstep(.19,.19+aa,d));bump=(1.-smoothstep(.34,.38,d))*.02;`,
};
export const clock = { value: 0 };
export function strandMaterial({ id, color }) {
  const u = { time: clock, plain: { value: 0 }, dim: { value: 0 }, hot: { value: 0 }, len: { value: 30 }, flat3: { value: new THREE.Color(color) }, ink: { value: new THREE.Color('#0d1016') }, mark: { value: id === 'courier' ? bikeMark() : null } };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.6, clearcoat: ['driver', 'plug', 'rides'].includes(id) ? 1 : 0, clearcoatRoughness: 0.12, envMapIntensity: 1 }); m.userData = u; m.customProgramCacheKey = () => 'strand-' + id;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float top;varying float vTop;varying vec2 vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTop=top;vS=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vTop;varying vec2 vS;uniform float time,plain,dim,hot,len;uniform vec3 flat3,ink;uniform sampler2D mark;float bump=0.;vec3 glow=vec3(0.);float gRough=.5,gMetal=0.;
      float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
      float rep(float v,float per){float q=len/floor(len/per+.5);return mod(v,q)*per/q;}float band(float v,float c,float w){float d=abs(v-c),a=fwidth(v)+.001;return 1.-smoothstep(w,w+a,d);}`)
      .replace('#include <color_fragment>', `
      {float x=vS.x,rough=.5,metal=0.;vec2 p=vec2(vS.x*${(WIDTH / 2).toFixed(3)},vS.y);vec3 base=flat3;if(vTop>.7){${LOOK[id]}}else{base=flat3*(vTop<-.7?.35:.92);rough=.36;}
      base=mix(base,flat3,plain);glow*=1.-plain;bump*=1.-plain;gRough=mix(rough,.42,plain);gMetal=metal*(1.-plain);glow+=flat3*hot*.22;diffuseColor.rgb=base;}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gMetal;')
      .replace('#include <normal_fragment_maps>', `vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition),r1=cross(dy,normal),r2=cross(normal,dx);float det=dot(dx,r1)*faceDirection;vec3 gr=sign(det)*(dFdx(bump)*r1+dFdy(bump)*r2);if(vTop>.7&&abs(det)>1e-9)normal=normalize(abs(det)*normal-gr);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=glow;')
      .replace('#include <opaque_fragment>', 'outgoingLight=mix(outgoingLight,ink*.9,dim);\n#include <opaque_fragment>');
  };
  return m;
}
