/** What things are made of: weathered walls, glass with a room behind it, lit signs, leaves. Works for single and repeated things. */
import * as THREE from 'three';
import { signSheet } from './kit.js';

const NOISE = `float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}`;
const FOG = 'k=mix(k,haze,1.-exp(-pow(dist*.0026,1.7)));';
export const shared = { day: { value: 0 }, haze: { value: new THREE.Color('#101c3a') }, time: { value: 0 }, lamps: { value: 1 } };

/** Plaster, paint and concrete: patchy, streaked below ledges, dirty at the foot, warmed by the street. */
export function wallMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.55 });
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { lamps: shared.lamps });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow;varying float vGlow;varying vec3 vL,vW,vNo;varying float vR;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlow=glow;vL=position;vNo=normal;vec4 wp=vec4(position,1.);vR=0.;
      #ifdef USE_INSTANCING
      wp=instanceMatrix*wp;vR=fract(sin(dot(instanceMatrix[3].xz,vec2(12.98,78.2)))*43758.5);
      #endif
      vW=(modelMatrix*wp).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vGlow,vR;varying vec3 vL,vW,vNo;uniform float lamps;${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      vec2 wq=abs(vNo.x)>.5?vL.zy:abs(vNo.z)>.5?vL.xy:vL.xz;float grain=vn(wq*9.)*.5+vn(wq*31.)*.5,patchy=vn(wq*.45+vR*40.),streak=vn(vec2(wq.x*5.,wq.y*.35)+vR*9.);
      float up=step(.5,abs(vNo.y));diffuseColor.rgb*=(.80+.20*grain)*(.80+.26*patchy)*(1.-(1.-up)*.26*smoothstep(.5,.95,streak));
      diffuseColor.rgb*=mix(.62,1.,smoothstep(0.,1.6,vL.y+up*2.+vn(wq*2.)*.5));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance+=diffuseColor.rgb*vGlow*1.6;float street=exp(-max(vL.y-1.,0.)*.24)*(.55+.45*vn(vW.xz*.09));totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.56,.25)*street*lamps*(vNo.y<-.5?.75:.34);`); };
  return m;
}

/** A window you can look through: a room with a floor, ceiling, lamps, curtains or shelves, and the sky on the glass. */
export function glassMaterial() {
  return new THREE.ShaderMaterial({ uniforms: shared, vertexShader: `attribute vec2 size,kind;varying vec2 u,S,K;varying vec3 vd,wn,w;varying float R;
    void main(){u=uv;S=size;K=kind;mat4 M=modelMatrix;R=kind.y;
    #ifdef USE_INSTANCING
    M=modelMatrix*instanceMatrix;R=fract(kind.y*57.3+sin(dot(instanceMatrix[3].xz,vec2(12.98,78.2)))*437.5);
    #endif
    vec4 q=M*vec4(position,1.);w=q.xyz;wn=normalize(mat3(M)*normal);vec3 v=q.xyz-cameraPosition,t=normalize(cross(vec3(0.,1.,0.),wn));vd=vec3(dot(v,t),v.y,dot(v,wn));gl_Position=projectionMatrix*viewMatrix*q;}`,
    fragmentShader: `varying vec2 u,S,K;varying vec3 vd,wn,w;varying float R;uniform float day,time;uniform vec3 haze;${NOISE}
    float bar(float x,float c,float h){float a=fwidth(x);return 1.-smoothstep(h,h+a,abs(x-c));}
    void main(){float dist=length(w-cameraPosition),k1=K.x;bool shop=k1>1.5&&k1<2.5,office=k1>.5&&k1<1.5,stair=k1>2.5;
      vec3 d=normalize(vd);d.z=min(d.z,-.05);float D=shop?4.5:office?6.:3.6;vec3 p=vec3(u,0.);float H=S.y+(shop?.0:.35),x0=-.5,x1=S.x+.5;
      float tx=((d.x>0.?x1:x0)-p.x)/(abs(d.x)<1e-4?1e-4:d.x),ty=((d.y>0.?H:-(shop?.4:.7))-p.y)/(abs(d.y)<1e-4?1e-4:d.y),tz=-D/d.z,t=min(min(tx,ty),tz);vec3 h=p+d*t;
      float a=h21(vec2(R*91.,3.)),b=h21(vec2(R*47.,8.)),on=shop||stair?1.:office?step(.42,a):step(.56,a);
      vec3 warm=mix(vec3(1.,.66,.34),vec3(1.,.82,.58),b),cool=vec3(.78,.90,1.),L=shop?vec3(1.,.86,.66):office?mix(cool,warm,step(.7,b)):stair?vec3(1.,.8,.55):warm;
      vec3 wall=office?vec3(.62,.66,.7):mix(vec3(.75,.62,.48),mix(vec3(.55,.66,.62),vec3(.78,.72,.66),step(.5,b)),step(.35,b)),k=wall;
      float far=clamp(-h.z/D,0.,1.);
      if(t==ty){if(d.y>0.){k=vec3(.82);vec2 q=office?fract(vec2(h.x/1.6,-h.z/2.)):vec2(h.x/max(S.x,.1),-h.z/D);float lamp=office?step(.2,q.x)*step(q.x,.8)*step(.38,q.y)*step(q.y,.62):smoothstep(.2,.06,length(q-.5));k+=lamp*3.;}else k=shop?vec3(.5,.46,.42):vec3(.36,.25,.17);}
      else if(t==tz){float fy=h.y/H;
        if(shop){vec2 g=vec2(h.x*2.1+R*7.,h.y*2.);vec2 i=floor(g),f=fract(g);vec3 it=mix(vec3(.85,.3,.2),mix(vec3(.2,.45,.8),mix(vec3(.9,.75,.3),vec3(.3,.65,.4),step(.5,h21(i+9.))),step(.3,h21(i+5.))),step(.35,h21(i)));float has=step(.12,f.x)*step(f.x,.86)*step(f.y,.35+.45*h21(i+2.))*step(.1,f.y);k=mix(vec3(.5,.45,.38),it,has);k*=mix(1.,.35,step(f.y,.08));}
        else if(!office){float so=step(abs(h.x-S.x*(.3+.4*b)),.8)*step(h.y,.45+.12*step(.3,fract(h.x*1.2)));k=mix(k,vec3(.3,.22,.2)+.25*vec3(a,b,R),so);vec2 pq=vec2(h.x-S.x*.5,h.y-1.35);k=mix(k,vec3(.22,.3,.36),step(abs(pq.x),.34)*step(abs(pq.y),.24));}
        else{k=mix(k,vec3(.24,.28,.34),step(h.y,.75)*step(.15,fract(h.x*.55)));}}
      float dim=1.05-.5*far;k*=L*dim*(shop?1.25:office?.8:.95);
      if(shop&&-h.z>1.2){}
      // things just behind the glass: goods on show, curtains, blinds
      if(shop&&u.y<.95){vec2 g=vec2(u.x*1.5+R*5.,u.y);float i=floor(g.x),f=fract(g.x),hh=.35+.5*h21(vec2(i,R));float item=step(.18,f)*step(f,.82)*step(g.y,hh);k=mix(k,mix(vec3(.55,.35,.2),vec3(.25,.4,.6),h21(vec2(i,2.)))*.8,item*.85);}
      if(!shop&&!office&&!stair){float cw=S.x*(.12+.20*b),e=min(u.x,S.x-u.x),fold=.72+.28*sin(u.x*38.);float cur=1.-smoothstep(cw-.01,cw+.01,e);vec3 cc=mix(vec3(.86,.78,.66),vec3(.55,.62,.68),step(.5,R));k=mix(k,cc*fold*L*.62,cur);if(a>.93)k=cc*L*.55*(.8+.2*sin(u.x*26.));}
      if(office&&b>.72){float dn=S.y*(1.-.6*a);k=mix(k,vec3(.7)*L*(.42+.2*step(.35,fract(u.y*9.))),step(dn,u.y));}
      k*=on*mix(1.,.55,day);
      // the glass itself: sky, a pale horizon, and a street behind you
      vec3 V=normalize(w-cameraPosition),r=reflect(V,wn);float fr=.05+.95*pow(1.-max(dot(-V,wn),0.),4.);vec3 sky=mix(vec3(.24,.28,.44),vec3(.05,.09,.22),smoothstep(0.,.55,r.y));sky+=vec3(.10,.09,.12)*smoothstep(.35,.6,vn(r.xz*3.+R*5.));sky=mix(sky,mix(vec3(.95,.5,.32),vec3(.35,.34,.56),smoothstep(0.,.4,r.y)),day);if(r.y<0.)sky=mix(vec3(.10,.10,.13),vec3(.16,.11,.09),step(.5,vn(vec2(atan(r.x,r.z)*9.,R*3.)))); 
      k=k*(1.-fr)+sky*(fr+.42*(1.-on));
      // frame and bars
      float fw=.055,m=max(max(bar(u.x,0.,fw),bar(u.x,S.x,fw)),max(bar(u.y,0.,fw),bar(u.y,S.y,fw)));float n=max(1.,floor(S.x/1.15+.5));if(n>1.)m=max(m,bar(mod(u.x+S.x/n*.5,S.x/n),S.x/n*.5,.028)*step(.1,u.x)*step(u.x,S.x-.1));if(!shop&&S.y>1.9)m=max(m,bar(u.y,S.y*.72,.025));
      k=mix(k,(k1<.5?vec3(.66,.65,.62):vec3(.05,.058,.075))*(.30+.25*day)+(k1<.5?.08:0.),m*(1.-smoothstep(90.,200.,dist)));
      ${FOG}gl_FragColor=vec4(k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` });
}

export function signMaterial() { return new THREE.MeshStandardMaterial({ map: signSheet(), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.85, emissiveMap: null, onBeforeCompile(s) { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance*=diffuseColor.rgb;'); } }); }

/** A street tree: a forked trunk and a crown of leaf sprays, soft because they share the crown's roundness. */
export function tree(seed = 3, sprays = 330, size = 0.85) {
  let s = seed * 991; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const limbs = [], add = (a, b, r0, r1) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 7, 1, true); g.translate(0, d.length() / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); limbs.push(g.toNonIndexed()); };
  const top = new THREE.Vector3(0.1, 2.3, 0); add(new THREE.Vector3(), top, 0.17, 0.12); const tips = []; for (let i = 0; i < 6; i++) { const a = i * 1.05 + r(), e = new THREE.Vector3(Math.cos(a) * (0.9 + r() * 0.6), 3.4 + r() * 1.3, Math.sin(a) * (0.9 + r() * 0.6)); add(top, e, 0.08, 0.03); tips.push(e); }
  const join = (list) => { const n = list.reduce((q, g) => q + g.attributes.position.count, 0), g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const z = k === 'uv' ? 2 : 3, a = new Float32Array(n * z); let o = 0; for (const q of list) { a.set(q.attributes[k].array, o); o += q.attributes[k].array.length; } g.setAttribute(k, new THREE.BufferAttribute(a, z)); } return g; };
  const leaves = [], mid = new THREE.Vector3(0, 4.1, 0); for (let i = 0; i < sprays; i++) { const c = tips[i % 6].clone().add(new THREE.Vector3(r() - 0.5, r() - 0.42, r() - 0.5).normalize().multiplyScalar(Math.cbrt(r()) * 1.3)), g = new THREE.PlaneGeometry(size, size).toNonIndexed(); g.rotateX(r() * 6.3); g.rotateY(r() * 6.3); g.translate(c.x, c.y, c.z); const N = c.clone().sub(mid).normalize(); for (let j = 0; j < 6; j++) g.attributes.normal.setXYZ(j, N.x, N.y * 0.8 + 0.35, N.z); leaves.push(g); }
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); for (let i = 0; i < 26; i++) { x.save(); x.translate(64 + (r() - 0.5) * 82, 64 + (r() - 0.5) * 82); x.rotate(r() * 6.3); x.fillStyle = `hsl(${95 + r() * 28},${38 + r() * 18}%,${22 + r() * 20}%)`; x.beginPath(); x.ellipse(0, 0, 15, 6.5, 0, 0, 7); x.fill(); x.restore(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { trunk: join(limbs), leaf: join(leaves), bark: new THREE.MeshStandardMaterial({ color: '#54453a', roughness: 1 }), leafy: new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, side: 2, roughness: 0.8, envMapIntensity: 0.5 }) };
}
