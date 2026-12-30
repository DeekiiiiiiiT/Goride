/** What grows, lies and flows: trees, asphalt, mountains, sea. The surfaces are photographs (make-nature.mjs says from where); the rest of the town stays drawn. */
import * as THREE from 'three';
import { shared } from './surfaces.js';

const NOISE = `float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}`;
/** The photographs, each tried twice. `ready` waits for them, so nothing shows half dressed. */
export function photos(renderer, path = (n) => `/s/${n}.webp`) {
  const load = new THREE.ImageLoader(), all = {}, waits = [], most = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const n of ['asphalt', 'asphalt-n', 'bark', 'bark-n', 'grass', 'grass-n', 'rock', 'rock-n', 'leaves', 'leaves-a']) waits.push(new Promise((ok, no) => { const t = new THREE.Texture(), get = (left) => load.load(path(`n-${n}`), (i) => { t.image = i; t.needsUpdate = true; ok(); }, undefined, () => (left ? setTimeout(get, 1200, left - 1) : no(new Error(`${n} didn't load`)))); get(1); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = most; if (!/-/.test(n)) t.colorSpace = THREE.SRGBColorSpace; all[n] = t; }));
  const ready = Promise.all(waits); ready.catch(() => undefined); return { ...all, ready, dispose() { Object.values(all).forEach((t) => t.dispose()); } };
}

// ---- trees
/** Bark on a real trunk; leaves lit through from behind, warmed by the street, moving a little in the wind. */
export function treeMaterials(tex) {
  const bark = new THREE.MeshStandardMaterial({ map: tex.bark, normalMap: tex['bark-n'], normalScale: new THREE.Vector2(2.2, 2.2), color: new THREE.Color(1.25, 1.08, 0.94), roughness: 0.95, envMapIntensity: 0.35 });
  const leaf = new THREE.MeshStandardMaterial({ map: tex.leaves, alphaMap: tex['leaves-a'], alphaTest: 0.5, side: 2, vertexColors: true, roughness: 0.85, envMapIntensity: 0.22, color: '#d5dcc4' }); leaf.alphaToCoverage = true;
  leaf.onBeforeCompile = (s) => { Object.assign(s.uniforms, { time: shared.time, day: shared.day, lamps: shared.lamps });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;varying vec3 vW;varying float vUp;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 at=position;vUp=position.y;
      #ifdef USE_INSTANCING
      at=(instanceMatrix*vec4(position,1.)).xyz;
      #endif
      float far=length(position.xz);transformed+=vec3(sin(time*.9+at.x*.35+at.z*.2),.4*sin(time*1.7+at.x*1.1),cos(time*.8+at.z*.4))*.022*far+vec3(0.,.012,0.)*sin(time*3.1+at.x*5.+at.y*4.);vW=(modelMatrix*vec4(at,1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float day,lamps;varying vec3 vW;varying float vUp;')
      // Far away the outline is blurred into nothing, so it's brought back; close by it's cut cleanly.
      .replace('#include <alphatest_fragment>', `{vec2 dx=dFdx(vMapUv*1024.),dy=dFdy(vMapUv*1024.);float lod=max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy))));float a=diffuseColor.a*(1.+lod*.22);diffuseColor.a=clamp((a-.5)/max(fwidth(a),.0001)+.5,0.,1.);if(diffuseColor.a<.02)discard;}`)
      // Both faces of a leaf take the light of the crown they belong to.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec3 eye=normalize(vW-cameraPosition);float through=pow(max(dot(eye,normalize(vec3(.1,.1,-1.))),0.),3.);
      totalEmissiveRadiance+=diffuseColor.rgb*(vec3(1.,.62,.25)*through*day*1.1+vec3(1.,.62,.32)*lamps*.13*smoothstep(8.,2.,vUp)*exp(-abs(vW.y)*.05));`); };
  return { bark, leaf };
}

/**
 * Grows a tree: a flared, slightly leaning trunk that divides into limbs, branches and twigs, and a spray of leaves on every twig.
 * full: seen close, with every branch. Otherwise a lighter one for woods further off.
 */
export function growTree(seed = 3, full = true) {
  let s = seed * 991; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
  const wood = { p: [], n: [], u: [], i: [] }, leaf = { p: [], n: [], u: [], c: [], i: [] }, tips = [];
  /** One limb as a bent, tapering tube. */
  const tube = (pts, radii, sides, flare) => { const base = wood.p.length / 3, turns = Math.max(1, Math.round(radii[0] * Math.PI * 2 / 0.55)); let side = V(1, 0, 0), run = r() * 3;
    pts.forEach((c, k) => { const t = (pts[k + 1] ?? c).clone().sub(pts[k - 1] ?? c).normalize(); side.addScaledVector(t, -side.dot(t)).normalize(); const b = t.clone().cross(side); if (k) run += c.distanceTo(pts[k - 1]);
      for (let j = 0; j <= sides; j++) { const a = j / sides * Math.PI * 2, q = flare ? 1 + (0.16 * Math.sin(a * 5 + 1) + 0.09 * Math.sin(a * 3)) * (0.3 + 1.6 * Math.exp(-c.y * 3)) : 1, d = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a)); wood.p.push(c.x + d.x * radii[k] * q, c.y + d.y * radii[k] * q, c.z + d.z * radii[k] * q); wood.n.push(d.x, d.y, d.z); wood.u.push(j / sides * turns, run / 0.9); }
      if (k) for (let j = 0; j < sides; j++) { const a = base + (k - 1) * (sides + 1) + j, z = a + sides + 1; wood.i.push(a, a + 1, z, a + 1, z + 1, z); } }); };
  const grow = (from, dir, len, rad, depth) => { const n = depth ? 3 : 6, pts = [from.clone()], radii = [rad * (depth ? 1.12 : 1.75)], d = dir.clone();
    for (let k = 1; k <= n; k++) { d.add(V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(depth ? 0.36 : 0.13)); if (depth) d.y += depth === 1 ? 0.13 : 0.02; d.normalize(); pts.push(pts[k - 1].clone().addScaledVector(d, len / n)); radii.push(rad * (1 - 0.48 * k / n) * (depth ? 1 : 1 + 0.45 * Math.exp(-k * 1.1))); }
    tube(pts, radii, full ? [11, 7, 5, 3][depth] : [5, 3, 3, 3][depth], !depth); const on = (u) => { const f = u * n, k = Math.min(n - 1, Math.floor(f)); return pts[k].clone().lerp(pts[k + 1], f - k); }, last = full ? 3 : 2;
    if (depth === last) { tips.push([on, d.clone(), len]); return; }
    const kids = full ? [6, 4, 4][depth] : [5, 5][depth], spin = r() * 6.3; for (let k = 0; k < kids; k++) { const end = depth && k === kids - 1, u = end ? 1 : depth ? 0.38 + 0.6 * k / kids : 0.76 + 0.24 * (k + 1) / kids, a = spin + k * 2.4 + r() * 0.5, open = end ? 0.2 : depth ? 0.75 + r() * 0.35 : k === kids - 1 ? 0.18 : 0.62 + r() * 0.38, x = Math.abs(d.y) > 0.9 ? V(1, 0, 0) : UP.clone(), side = d.clone().cross(x).normalize(), q = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(d.clone().cross(side), Math.sin(a)); grow(on(u), d.clone().multiplyScalar(Math.cos(open)).addScaledVector(q, Math.sin(open)).normalize(), (full ? [1.75, 1.05, 0.55] : [1.8, 1.0])[depth] * (0.82 + r() * 0.36), rad * (depth ? 0.52 : 0.5), depth + 1); } };
  grow(V(0, -0.15, 0), V(0.05, 1, 0.02).normalize(), full ? 2.55 : 2.4, 0.165, 0);
  const mid = tips.reduce((q, [on]) => q.add(on(1)), V(0, 0, 0)).divideScalar(tips.length), wide = Math.max(...tips.map(([on]) => on(1).distanceTo(mid)));
  for (const [on, dir, len] of tips) for (let k = 0, n = full ? 13 : 8; k < n; k++) { const c = on(k / (n - 1)).add(V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(full ? 0.3 : 0.5)), size = (full ? 0.5 : 0.92) * (0.8 + r() * 0.4), d = dir.clone().add(V(r() - 0.5, r() * 0.7 - 0.42, r() - 0.5).multiplyScalar(k === n - 1 ? 0.8 : 2.1)).normalize(), side = d.clone().cross(V(r() - 0.5, 1.2, r() - 0.5)).normalize(), nor = side.clone().cross(d).normalize(), cell = Math.floor(r() * 4), cu = (cell % 2) / 2, cv = (cell >> 1) / 2, base = leaf.p.length / 3;
    // Folded along its stem and drooping at the end, as a real spray hangs.
    for (let y = 0; y < 3; y += 2) for (let x = -1; x <= 1; x++) { const q = c.clone().addScaledVector(d, size * y / 2).addScaledVector(side, x * size * 0.5).addScaledVector(nor, Math.abs(x) * size * 0.13); q.y -= size * 0.1 * (y / 2) ** 2 * (1 + Math.abs(x)); const o = q.clone().sub(mid), far = Math.min(1, o.length() / wide), N = o.normalize().multiplyScalar(0.85).addScaledVector(nor.y < 0 ? nor.clone().negate() : nor, 0.55); N.y += 0.22; N.normalize(); const shade = (0.34 + 0.66 * far ** 1.6) * (0.8 + 0.2 * clamp(N.y + 0.4)); leaf.p.push(q.x, q.y, q.z); leaf.n.push(N.x, N.y, N.z); leaf.u.push(cu + (x + 1) / 4, cv + y / 4); leaf.c.push(shade, shade, shade * 0.95); }
    for (const x of [0, 1]) { const a = base + x; leaf.i.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); } }
  const make = (o) => { const g = new THREE.BufferGeometry(); for (const [k, n, z] of [['position', 'p', 3], ['normal', 'n', 3], ['uv', 'u', 2], ['color', 'c', 3]]) if (o[n]) g.setAttribute(k, new THREE.Float32BufferAttribute(o[n], z)); g.setIndex(o.i); return g; };
  return { trunk: make(wood), leaf: make(leaf) };
}
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// ---- the road's surface
/** GLSL: asphalt(metres) gives how light the stone is (about 1 on average) and which way it leans. Laid twice, turned and shifted, so no crack repeats down the road. */
export const ASPHALT = `uniform sampler2D stone,stoneN;
vec3 asphalt(vec2 m){float w=smoothstep(.35,.65,noise(m*.11)+.12*(noise(m*1.3)-.5));vec2 a=m/3.1,b=mat2(.8,.6,-.6,.8)*m/3.7+.37;
  vec2 ax=dFdx(a),ay=dFdy(a),bx=dFdx(b),by=dFdy(b);float l=mix(textureGrad(stone,a,ax,ay).g,textureGrad(stone,b,bx,by).g,w);vec2 n=mix(textureGrad(stoneN,a,ax,ay).xy,textureGrad(stoneN,b,bx,by).xy,w)*2.-1.;l/=.105;float crack=smoothstep(.62,.30,l);return vec3(mix(l,.86,crack*.8),n*(1.-crack*.7));}`;
/** Gives a plain street the same asphalt as the main road. */
export function layAsphalt(m, tex) { m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { stone: { value: tex.asphalt }, stoneN: { value: tex['asphalt-n'] } }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 gm;').replace('#include <begin_vertex>', '#include <begin_vertex>\ngm=position.xz;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 gm;${NOISE}${ASPHALT}`).replace('#include <color_fragment>', '#include <color_fragment>\nvec3 as=asphalt(gm);diffuseColor.rgb*=mix(1.,as.x,.9)*(.86+.28*fbm(gm*.3));').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+(viewMatrix*vec4(as.y,0.,-as.z,0.)).xyz*.55);'); }; return m; }

// ---- mountains
/** Forested slopes, grass and bare rock where it's steep. `land` gives the height; the shape is made finer where nobody stands. */
export function mountains({ tex, land, small, key }) {
  const g = new THREE.PlaneGeometry(900, 1000, small ? 150 : 280, small ? 166 : 310); g.rotateX(-Math.PI / 2); g.translate(0, 0, -400); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, land(p.getX(i), p.getZ(i))); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { day: shared.day, haze: shared.haze, moon: { value: key.clone().normalize() }, grass: { value: tex.grass }, grassN: { value: tex['grass-n'] }, rock: { value: tex.rock }, rockN: { value: tex['rock-n'] } },
    vertexShader: 'varying vec3 w,n;varying float f;void main(){w=(modelMatrix*vec4(position,1.)).xyz;n=normal;vec4 m=viewMatrix*vec4(w,1.);f=length(m.xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: `varying vec3 w,n;varying float f;uniform float day;uniform vec3 haze,moon;uniform sampler2D grass,grassN,rock,rockN;${NOISE}
    // Tree crowns seen from outside the wood: x,y how the crown leans, z how high, w which tree.
    vec4 crowns(vec2 p){p+=(vec2(noise(p*2.3),noise(p*2.3+17.))-.5)*.75+(vec2(noise(p*7.),noise(p*7.+31.))-.5)*.34;vec2 i=floor(p),q=p-i;float best=9.,id=0.;vec2 d=vec2(0.);for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 c=vec2(x,y),r=c+.5+.42*(vec2(hash(i+c),hash(i+c+41.3))*2.-1.)-q;float size=.62+.75*hash(i+c+7.7),l=dot(r,r)/(size*size);if(l<best){best=l;d=-r/size;id=hash(i+c+3.1);}}return vec4(d,1.-best,id);}
    vec3 sides(sampler2D t,vec3 p,vec3 b){return texture2D(t,p.zy).rgb*b.x+texture2D(t,p.xz).rgb*b.y+texture2D(t,p.xy).rgb*b.z;}
    void main(){vec3 N=normalize(n),b=pow(abs(N),vec3(4.));b/=b.x+b.y+b.z;float big=fbm(w.xz*.021),mid=fbm(w.xz*.13+7.);
      float steep=smoothstep(.80,.60,N.y+(mid-.5)*.22+(big-.5)*.12),near=1.-smoothstep(60.,220.,f);
      // grass and scrub on the open ground
      vec3 g1=texture2D(grass,w.xz/8.).rgb,g2=texture2D(grass,mat2(.8,.6,-.6,.8)*w.xz/41.).rgb;vec3 lawn=mix(g2,g1,.35+.4*near)*mix(1.,.45+texture2D(grass,mat2(.6,.8,-.8,.6)*w.xz/2.1).g*5.5,.6*(1.-smoothstep(10.,60.,f)))*mix(vec3(.50,.86,.42),vec3(.92,.96,.62),smoothstep(.35,.65,mid))*1.25;vec2 gn=texture2D(grassN,w.xz/8.).xy*2.-1.;
      // cliffs
      vec3 stone=mix(sides(rock,w/31.,b),sides(rock,w/9.+.4,b),.35*near)*mix(vec3(.80,.84,.92),vec3(1.05,.96,.84),big);vec2 rn=sides(rockN,w/31.,b).xy*2.-1.;
      // forest above the road, thinner on the cliffs
      float wood=smoothstep(2.5,9.,w.y-N.y*1.5+(mid-.5)*9.)*(1.-steep*.85)*smoothstep(.22,.42,big+mid*.35);vec4 c1=crowns(w.xz/5.2),c2=crowns(w.xz/3.1+9.);vec4 c=c1.z>c2.z*.8?c1:c2;float seen=1.-smoothstep(260.,620.,f)*.6;
      float tuft=noise(w.xz*2.1+w.y)*.55+noise(w.xz*6.3-w.y*3.)*.45;vec3 leaf=mix(vec3(.026,.056,.018),vec3(.095,.125,.036),clamp(c.w*.7+big*.6-.15,0.,1.))*(.35+1.3*tuft)*(.45+.65*smoothstep(-.35,.8,c.z));leaf=mix(vec3(.045,.078,.024),leaf,seen);
      vec3 col=mix(mix(lawn*.62,stone,steep),leaf,wood);vec3 dn=mix(vec3(gn.x,0.,-gn.y)*.8*near,vec3(rn.x,rn.y*.4,-rn.y)*1.15,steep);dn=mix(dn,vec3(c.x,0.,c.y)*.95*seen+vec3(tuft-.5,0.,noise(w.xz*4.7+3.)-.5)*1.1+vec3(gn.x,0.,gn.y)*.3,wood);vec3 M=normalize(N+dn);
      float sky=.5+.5*M.y,hollow=mix(.55,1.,smoothstep(.25,.7,big))*mix(1.,.45+.55*smoothstep(-.2,.7,c.z),wood*seen);
      vec3 light=mix(vec3(.20,.25,.44),vec3(.42,.34,.42),day)*sky*hollow+mix(vec3(.30,.36,.56),vec3(.30,.24,.25),day)*max(dot(M,moon),0.);
      light+=vec3(2.5,1.15,.5)*pow(max(dot(M,normalize(vec3(.1,.22,-1.))),0.),1.2)*day*day;light+=vec3(.42,.20,.24)*(1.-day)*.55*max(dot(M,normalize(vec3(0.,.35,-1.))),0.);
      vec3 k=col*light*1.35;k=mix(k,haze,1.-exp(-pow(f*.0026,1.7)));gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` }));
}

// ---- sea
/** Wind waves of many sizes, each with a sharp crest and a long trough; the sky on them, green where it's shallow, foam at the shore. */
export function sea({ land, sunDir, small }) {
  // How deep it is, so the water knows where the shore lies. A small map of the ground below it.
  const n = 160, d = new Uint8Array(n * n * 4), area = [-450, -900, 900, 600]; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = clamp((-5 - land(area[0] + (i + 0.5) / n * area[2], area[1] + (j + 0.5) / n * area[3])) / 11) * 255, o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255; }
  const deep = new THREE.DataTexture(d, n, n); deep.minFilter = deep.magFilter = THREE.LinearFilter; deep.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4000, 2600), new THREE.ShaderMaterial({ defines: { WAVES: small ? 15 : 26 }, uniforms: { day: shared.day, time: shared.time, haze: shared.haze, sd: { value: sunDir }, deep: { value: deep }, area: { value: new THREE.Vector4(...area) } }, vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader: `varying vec3 w;uniform float day,time;uniform vec3 haze,sd;uniform vec4 area;uniform sampler2D deep;${NOISE}
    /** x,y: how the water leans; z: how high it stands, 0 to 1 */
    vec3 waves(vec2 p,float px){float f=.17,a=1.,t=1.05,sum=0.,all=0.;vec2 lean=vec2(0.);for(int i=0;i<WAVES;i++){float r=float(i)*2.399+.6;vec2 dir=normalize(vec2(sin(r)*.75,cos(r)*.55+.75));float x=dot(dir,p)*f+time*t+float(i)*1.7,e=exp(sin(x)-1.),dx=e*cos(x),k=a*exp(-pow(px*f*.55,2.));lean+=dir*dx*k*f;p-=dir*dx*a*.42;sum+=e*k;all+=a;a*=.815;f*=1.2;t*=1.085;}return vec3(lean/all*8.2,sum/all);}
    vec3 above(vec3 r){float h=max(r.y,0.);vec3 night=mix(vec3(.17,.19,.38),vec3(.018,.04,.13),smoothstep(0.,.42,h))+vec3(.42,.18,.09)*exp(-h*11.);vec3 dawn=mix(vec3(1.,.50,.20),vec3(.62,.23,.30),smoothstep(0.,.13,h));dawn=mix(dawn,vec3(.10,.15,.38),smoothstep(.07,.42,h));dawn+=vec3(1.,.55,.22)*pow(max(dot(r,sd),0.),14.)*.5;return mix(night,dawn,day);}
    void main(){vec3 v=normalize(w-cameraPosition);float d=length(w-cameraPosition),px=d*.0013/max(-v.y,.03);vec3 q=waves(w.xz,min(px,9.));float gust=.72+.5*fbm(w.xz*.012+time*.01);
      vec3 N=normalize(vec3(-q.x*gust,1.,-q.y*gust));vec3 r=reflect(v,N);r.y=abs(r.y);float look=max(dot(-v,N),0.),fr=.02+.98*pow(1.-look,5.);fr=min(fr,.86);
      vec2 mu=(w.xz-area.xy)/area.zw;float dep=all(greaterThan(mu,vec2(0.)))&&all(lessThan(mu,vec2(1.)))?texture2D(deep,mu).r:1.;
      vec3 deepC=mix(vec3(.006,.020,.040),vec3(.012,.060,.085),day),shoal=mix(vec3(.02,.10,.12),vec3(.10,.26,.24),day);vec3 body=mix(shoal,deepC,smoothstep(.0,.55,dep));
      body+=mix(vec3(.01,.05,.06),vec3(.05,.19,.17),day)*smoothstep(.36,.75,q.z)*(.35+.65*pow(max(dot(v,vec3(sd.x,0.,sd.z)),0.),2.))*exp(-d*.006);
      vec3 flat0=reflect(v,normalize(vec3(-q.x*.35,1.,-q.y*.35)));flat0.y=abs(flat0.y);vec3 k=mix(body,mix(above(r),above(flat0),.42),fr);
      float s=max(dot(r,sd),0.);k+=vec3(1.,.60,.28)*(pow(s,mix(420.,70.,smoothstep(20.,400.,d)))*5.+pow(s,24.)*.28)*day;
      // foam: a few white crests, and lines that run up the shore
      float lace=smoothstep(.42,.72,fbm(w.xz*1.3+q.xy*1.5+time*.05)),cap=smoothstep(.60,.78,q.z*gust*1.12)*lace*exp(-d*.010);float run=sin(dep*46.-time*.9+fbm(w.xz*.12)*7.);float shore=dep<.995?(smoothstep(.10,.0,dep)*.8+smoothstep(.55,1.,run)*smoothstep(.42,.04,dep)*.75)*lace:0.;
      k=mix(k,mix(vec3(.16,.20,.32),vec3(.88,.66,.56),day),clamp(cap*.7+shore,0.,.9));
      k=mix(k,haze,(1.-exp(-d*.0011))*.8);gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` })); m.rotation.x = -Math.PI / 2; m.position.set(0, -5, -1700); m.userData.deep = deep; return m;
}
