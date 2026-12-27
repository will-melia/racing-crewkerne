// Road surfaces: tarmac with UK markings painted in the shader, kerbs + pavements in town, dirt/gravel lanes, junction fills.
import * as THREE from 'three';
import { CHUNK, key, hasPavement } from './world.js';
import { tex, avg } from './materials.js';

const RANK = { trunk: 7, trunk_link: 6, primary: 6, secondary: 5, tertiary: 4, unclassified: 3, residential: 3, living_street: 2, pedestrian: 1, service: 1, construction: 2, track: 0 };
export const rank = e => RANK[e.cls] ?? 1;
const YELLOW = new Set(['Market Street', 'Market Square', 'South Street', 'East Street', 'North Street', 'West Street', 'Church Street', 'Abbey Street', 'Falkland Square', 'Hermitage Street']);
// marking codes: 0 none, 1 centre dashes 30/40mph, 2 centre dashes fast + edge lines, 3 one-way lane lines, +4 double yellow
const markOf = e => { if (e.surf !== 'asphalt') return 0; const big = rank(e) >= 4; let m = 0; if (big && !e.oneway && e.w >= 5.4) m = e.town || (e.mph && e.mph <= 40) ? 1 : 2; if (YELLOW.has(e.name) && e.parish) m += 4; return m; };

function roadMaterial(loose) {
  const m = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tA: { value: tex(loose ? 'dirt' : 'asphalt') }, tN: { value: tex(loose ? 'gravel' : 'asphalt', 'nor') }, tG: { value: tex('grass') }, tR: { value: tex('gravel') } });
    s.vertexShader = 'attribute vec4 rd; attribute vec4 ri; varying vec4 vR; varying vec4 vI; varying vec3 vWp;\n' + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz; vR=rd; vI=ri;');
    s.fragmentShader = `uniform sampler2D tA,tN,tG,tR; varying vec4 vR; varying vec4 vI; varying vec3 vWp;
    float line(float d,float w){ float f=max(fwidth(d),.004); return 1.-smoothstep(w-f,w+f,abs(d)); }
    float dash(float v,float on,float per){ float p=mod(v,per), f=max(fwidth(v),.01); return smoothstep(0.,f,p)*(1.-smoothstep(on-f,on+f,p)); }
    float roughV;\n` + s.fragmentShader.replace('#include <map_fragment>', `
      float u=vR.x, v=vR.y, hw=vR.z, ed=vR.w, mk=floor(vI.x+.5), pav=vI.y, sf=floor(vI.z+.5), sd=sign(u); float au=abs(u);
      float dist=length(vWp-cameraPosition), nk=1.-smoothstep(25.,160.,dist);
      vec2 wp=vWp.xz; float n1=texture2D(tG,wp*.021).g/.2361, n2=texture2D(tG,wp*.17+.3).g/.2361; vec3 gr=texture2D(tG,wp*.45).rgb/vec3(${avg('grass').join()});
      vec3 grass=vec3(.20,.27,.085)*mix(vec3(1.),vec3(dot(gr,vec3(.33))),.8)*mix(.85,1.15,n1-.5); vec3 col; roughV=.92;
      ${loose ? `
      vec3 dt=texture2D(tA,wp*.3).rgb/vec3(${avg('dirt').join()}), gv=texture2D(tR,wp*.42).rgb/vec3(${avg('gravel').join()});
      vec3 dirtC=vec3(.235,.148,.082)*mix(vec3(1.),dt*mix(vec3(1.),gv,.6),.9), gravC=vec3(.34,.27,.19)*gv;
      col = sf<1.5 ? gravC : sf<2.5 ? dirtC : sf<3.5 ? mix(dirtC,grass,.75) : vec3(.33,.27,.21)*mix(vec3(1.),gv,.4);
      float rut=smoothstep(.55,.1,abs(au-hw*.55)); col*=mix(1.08,.78,rut);
      if(sf<3.5){ float mid=smoothstep(.42,.12,au+ (n2-1.)*.35); col=mix(col,grass,mid*.85); }
      float edge=smoothstep(hw-.35,hw+.1,au+(n2-1.)*.7); if(sf<3.5) col=mix(col,grass,edge);
      ` : `
      vec3 as=texture2D(tA,wp*.31).rgb/vec3(${avg('asphalt').join()}); float al=mix(1.,clamp(dot(as,vec3(.33)),.72,1.4),.7*nk);
      float tone= mk>1.5||mod(mk,4.)>0. ? .125 : .15; col=vec3(1.,.985,.95)*tone*al*mix(.84,1.16,clamp(n1-.45,0.,1.));
      col*=1.-.16*smoothstep(.5,.1,abs(au-hw*.5))*step(1.,hw-1.); // wheel tracks polished darker
      float patchy=smoothstep(1.25,1.5,texture2D(tG,wp*.013+.7).g/.2361); col*=1.-.22*patchy;
      float wear=smoothstep(.35,.95,al*.8+n2*.22); vec3 white=vec3(.70,.70,.66)*wear, yel=vec3(.72,.50,.06)*wear; float cm=mod(mk,4.); float L=0.;
      if(ed>3.){ if(cm==1.) L=line(u,.055)*dash(v,2.,6.); if(cm==2.){ L=line(u,.06)*dash(v,3.,9.); L=max(L,line(au-(hw-.28),.07)); } }
      if(vI.w>.5 && u*vI.w>0. ){} 
      if(vI.w!=0. && ed<1.3 && u*sign(vI.w)>-.0 && au<hw-.1){ L=max(L,(line(ed-.35,.09)+line(ed-.85,.09))*dash(u,.6,.9)); }
      col=mix(col,white,clamp(L,0.,1.)*.9);
      if(mk>3.5 && ed>2.){ float Y=line(au-(hw-.2),.045)+line(au-(hw-.38),.045); col=mix(col,yel,clamp(Y,0.,1.)*.9); }
      float gut=smoothstep(hw-.5,hw,au); col*=1.-.18*gut;
      if(pav>.5){ float k=au-hw; if(k>-.005){ col=k<.13? vec3(.33,.32,.295)*(.8+.3*n2)*(1.-.5*(1.-smoothstep(.0,.03,abs(mod(v,.9)-.0)))) : vec3(.215,.208,.195)*mix(1.,al,.7)*mix(.85,1.15,n1-.5); if(pav<1.5) col=mix(col,grass,smoothstep(1.6,1.95,k+(n2-1.)*.3)); roughV=.95; } }
      else { float edge=smoothstep(hw-.22,hw+.1,au+(n2-1.)*.55); vec3 mudv=vec3(.17,.125,.075)*gr.g; if(pav>.2) col=mix(col,vec3(.215,.208,.195)*mix(.85,1.15,n1-.5),smoothstep(hw-.02,hw+.02,au)); else { col=mix(col,mudv,smoothstep(hw-.55,hw,au+(n2-1.)*.5)*.55); col=mix(col,grass,edge); } }
      roughV=mix(.94,.78,smoothstep(.5,.1,abs(au-hw*.5)));`}
      diffuseColor.rgb=col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=roughV;')
      .replace('#include <normal_fragment_maps>', `{ vec3 nm=texture2D(tN,vWp.xz*${loose ? '.42' : '.31'}).xyz*2.-1.; float k=(1.-smoothstep(8.,60.,length(vWp-cameraPosition)))*${loose ? '.9' : '.5'}; normal=normalize(normal+(viewMatrix*vec4(nm.x,0.,-nm.y,0.)).xyz*k); }`);
  };
  m.customProgramCacheKey = () => 'road' + (loose ? 1 : 0); return m;
}

export class Roads {
  constructor(world) {
    this.name = 'roads'; this.w = world; this.matA = roadMaterial(false); this.matL = roadMaterial(true); this.byChunk = new Map(); this.nodeChunk = new Map(); this.prof = [];
    const put = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
    for (const e of world.edges) { let i0 = 0, k0 = null; for (let i = 0; i < e.n - 1; i++) { const k = key(Math.floor((e.x[i] + e.x[i + 1]) / 2 / CHUNK), Math.floor((e.z[i] + e.z[i + 1]) / 2 / CHUNK)); if (k !== k0) { if (k0 !== null) put(this.byChunk, k0, { e, a: i0, b: i }); i0 = i; k0 = k; } } put(this.byChunk, k0, { e, a: i0, b: e.n - 1 }); }
    world.nodes.forEach((n, i) => { if (n.edges.length > 1) put(this.nodeChunk, key(Math.floor(n.x / CHUNK), Math.floor(n.z / CHUNK)), i); });
  }
  /** Outgoing direction of edge e at its end (0 = a, 1 = b). */
  dir(e, end) { const i = end ? e.n - 1 : 0, j = end ? Math.max(0, e.n - 3) : Math.min(e.n - 1, 2), dx = e.x[j] - e.x[i], dz = e.z[j] - e.z[i], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }
  /** Junction layout at a node: ends sorted by angle with how far each road is cut back. */
  junction(ni) {
    const n = this.w.nodes[ni]; if (n.j) return n.j; const ends = [], seen = new Set();
    for (const id of n.edges) { const e = this.w.edges[id]; for (const end of [0, 1]) { if ((end ? e.b : e.a) !== ni || seen.has(id * 2 + end)) continue; seen.add(id * 2 + end); const [dx, dz] = this.dir(e, end); ends.push({ e, end, dx, dz, an: Math.atan2(dz, dx), r: 0 }); } }
    ends.sort((a, b) => a.an - b.an);
    if (ends.length === 2) { const [p, q] = ends; let tx = p.dx - q.dx, tz = p.dz - q.dz; const l = Math.hypot(tx, tz); if (l > .5) { p.tan = [tx / l, tz / l]; q.tan = [-tx / l, -tz / l]; } else p.r = q.r = Math.min(3, p.e.len * .3, q.e.len * .3); }
    else if (ends.length > 2) for (let i = 0; i < ends.length; i++) for (const o of [ends[(i + 1) % ends.length], ends[(i + ends.length - 1) % ends.length]]) { const p = ends[i]; if (o === p) continue; const co = p.dx * o.dx + p.dz * o.dz, si = Math.abs(p.dx * o.dz - p.dz * o.dx); let r; if (co < -.85) r = .4; else r = (o.e.hw + p.e.hw * co) / Math.max(si, .25) + 1; p.r = Math.max(p.r, Math.min(r, .42 * p.e.len, 16)); }
    return n.j = { ends, max: Math.max(...ends.map(q => rank(q.e))) };
  }
  profile(e) { // points of the ribbon after trimming the ends back from junctions
    if (this.prof[e.id]) return this.prof[e.id];
    const ja = this.junction(e.a).ends.find(q => q.e === e && q.end === 0), jb = this.junction(e.b).ends.find(q => q.e === e && q.end === 1), s0 = ja?.r || 0, s1 = e.len - (jb?.r || 0), S = [s0];
    for (let i = 0; i < e.n; i++) if (e.s[i] > s0 + .3 && e.s[i] < s1 - .3) S.push(e.s[i]); S.push(Math.max(s1, s0 + .01));
    const at = s => { let i = 0; while (i < e.n - 2 && e.s[i + 1] < s) i++; const t = Math.min(1, Math.max(0, (s - e.s[i]) / (e.s[i + 1] - e.s[i] || 1))); return [e.x[i] + (e.x[i + 1] - e.x[i]) * t, e.y[i] + (e.y[i + 1] - e.y[i]) * t, e.z[i] + (e.z[i + 1] - e.z[i]) * t]; };
    const P = S.map(at), out = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[2] - a[2]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; return { x: p[0], y: p[1], z: p[2], s: S[i], tx, tz }; });
    if (ja?.tan) [out[0].tx, out[0].tz] = ja.tan; if (jb?.tan) { out.at(-1).tx = -jb.tan[0]; out.at(-1).tz = -jb.tan[1]; }
    const mx = this.junction(e.a).max, my = this.junction(e.b).max; // give-way lines where a lesser road meets a greater one
    out.gA = this.junction(e.a).ends.length > 2 && rank(e) < mx && rank(e) >= 2; out.gB = this.junction(e.b).ends.length > 2 && rank(e) < my && rank(e) >= 2; out.s0 = s0; out.s1 = s1;
    return this.prof[e.id] = out;
  }
  * build(c, world) {
    const A = buf(), L = buf(), SF = { asphalt: 0, gravel: 1, dirt: 2, grass: 3, paving: 4 };
    for (const run of this.byChunk.get(c.key) || []) {
      const e = run.e, P = this.profile(e), sa = e.s[run.a], sb = e.s[run.b], B = e.surf === 'asphalt' ? A : L, hw = e.hw, mk = markOf(e), pav = !c.lod && hasPavement(e), sf = SF[e.surf], hard = world.paved(e), beyond = (p, s) => pav ? (mk > 3 || hard || world.nearWall(p.x - p.tz * s * (hw + 2.2), p.z + p.tx * s * (hw + 2.2), 2) ? 2 : 1) : hard ? .4 : 0; let prev = -1; // what lies past the kerb: 0 grass, .4 paving with no kerb, 1 pavement then grass, 2 pavement then more paving
      for (let i = 0; i < P.length; i++) {
        const p = P[i]; if ((p.s < sa - .01 && !(P[i + 1]?.s > sa)) || (p.s > sb + .01 && !(P[i - 1]?.s < sb))) { prev = -1; continue; }
        const nx = -p.tz, nz = p.tx, ed = Math.min(P.gA || P.s0 ? p.s - P.s0 : 99, P.gB || P.s1 < e.len ? P.s1 - p.s : 99), g = P.gA && p.s - P.s0 < e.len / 2 ? -1 : P.gB ? 1 : 0; // drive on the left
        const pl = beyond(p, -1), pr = beyond(p, 1), row = B.n, V = (u, y) => B.v(p.x + nx * u, y, p.z + nz * u, u, p.s, hw, ed, mk, u < 0 ? pl : pr, sf, g), Y = p.y + .02;
        if (pav) { V(-hw - 3, world.terrainY(p.x - nx * (hw + 3), p.z - nz * (hw + 3)) - .03); V(-hw - 1.75, Y + .1); V(-hw - .01, Y + .1); V(-hw, Y); V(0, Y + .03); V(hw, Y); V(hw + .01, Y + .1); V(hw + 1.75, Y + .1); V(hw + 3, world.terrainY(p.x + nx * (hw + 3), p.z + nz * (hw + 3)) - .03); }
        else if (e.bridge) { V(-hw, Y - .6); V(-hw, Y); V(0, Y + .02); V(hw, Y); V(hw, Y - .6); }
        else { const o = 1.6, ty = u => c.lod ? Y - .14 : world.terrainY(p.x + nx * u, p.z + nz * u) - .02; V(-hw - o, ty(-hw - o)); V(-hw, Y); V(0, Y + .03); V(hw, Y); V(hw + o, ty(hw + o)); }
        const w = B.n - row; if (prev >= 0) for (let k = 0; k < w - 1; k++) B.i.push(prev + k, prev + k + 1, row + k, prev + k + 1, row + k + 1, row + k); prev = row;
      }
      if (e.bridge && !c.lod) this._parapet(c, e, run); yield;
    }
    for (const ni of this.nodeChunk.get(c.key) || []) {
      const J = this.junction(ni); if (J.ends.length < 3 && !J.ends[0].r) continue; const n = world.nodes[ni], top = J.ends.reduce((a, b) => rank(b.e) > rank(a.e) || (rank(b.e) === rank(a.e) && b.e.surf === 'asphalt') ? b : a).e, B = top.surf === 'asphalt' ? A : L, sf = SF[top.surf], ring = [];
      const pt = (q, side) => { const P = this.profile(q.e), p = q.end ? P.at(-1) : P[0], s = q.end ? -1 : 1, hw = q.e.hw; return [p.x - p.tz * s * side * hw, p.y, p.z + p.tx * s * side * hw]; };
      J.ends.forEach((q, i) => { const a = pt(q, -1), b = pt(q, 1), nx = J.ends[(i + 1) % J.ends.length], d = pt(nx, -1); ring.push(a, b);
        const si = q.dx * nx.dz - q.dz * nx.dx; if (si > .2) { const t = ((d[0] - b[0]) * nx.dz - (d[2] - b[2]) * nx.dx) / si, X = b[0] + q.dx * t, Z = b[2] + q.dz * t; if (Math.hypot(X - n.x, Z - n.z) < 22) for (const k of [.3, .5, .7]) { const u = 1 - k; ring.push([u * u * b[0] + 2 * u * k * X + k * k * d[0], (b[1] + d[1]) / 2, u * u * b[2] + 2 * u * k * Z + k * k * d[2]]); } } });
      const c0 = B.v(n.x, n.y + .03, n.z, 0, 0, 90, 99, 0, 0, sf, 0), r0 = B.n; for (const p of ring) B.v(p[0], p[1] + .021, p[2], 0, 0, 90, 99, 0, 0, sf, 0); for (let i = 0; i < ring.length; i++) B.i.push(c0, r0 + (i + 1) % ring.length, r0 + i);
    }
    yield;
    for (const [B, m] of [[A, this.matA], [L, this.matL]]) if (B.i.length) { const M = new THREE.Mesh(B.geo(), m); M.receiveShadow = true; M.renderOrder = B === A ? 2 : 1; c.group.add(M); }
  }
  _parapet(c, e, run) { // hamstone walls on bridges
    const v = [], ix = [], uv = []; for (const sd of [-1, 1]) { let pr = -1; for (let i = run.a; i <= run.b; i++) { const j = Math.min(e.n - 2, i), dx = e.x[j + 1] - e.x[j], dz = e.z[j + 1] - e.z[j], l = Math.hypot(dx, dz) || 1, b = v.length / 3; if (this.w.roadsNear(e.x[i] - dz / l * sd * (e.hw + .2), e.z[i] + dx / l * sd * (e.hw + .2)).some(r => r.e !== e && r.d < r.e.hw + .3 && Math.abs(r.y - e.y[i]) < 3)) { pr = -1; continue; } /* not across a road that joins here */ for (const [o, h] of [[.02, -.8], [.02, .95], [.36, .95], [.36, -.8]]) { const u = sd * (e.hw + o); v.push(e.x[i] - dz / l * u, e.y[i] + h, e.z[i] + dx / l * u); uv.push(e.s[i] / 1.6, (h + o) / 1.6); }
      if (pr >= 0) { for (let k = 0; k < 3; k++) ix.push(pr + k, pr + k + 1, b + k, pr + k + 1, b + k + 1, b + k); const u = sd * (e.hw + .1), ax = e.x[i - 1] - dz / l * u, az = e.z[i - 1] + dx / l * u; c.addSegment(ax, az, e.x[i] - dz / l * u, e.z[i] + dx / l * u, 'wall', e.y[i] + 1); } pr = b; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.wall ||= new THREE.MeshStandardMaterial({ map: tex('hamstone'), normalMap: tex('hamstone', 'nor'), roughness: .95, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; c.group.add(m);
  }
}
function buf() { const p = [], rd = [], ri = [], i = []; return { n: 0, i, v(x, y, z, ...a) { p.push(x, y, z); rd.push(a[0], a[1], a[2], a[3]); ri.push(a[4], a[5], a[6], a[7]); return this.n++; }, geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('rd', new THREE.Float32BufferAttribute(rd, 4)); g.setAttribute('ri', new THREE.Float32BufferAttribute(ri, 4)); g.setIndex(i); g.computeVertexNormals(); const N = g.attributes.normal; for (let k = 0; k < N.count; k++) if (N.getY(k) < .3) N.setXYZ(k, 0, 1, 0); return g; } }; }
