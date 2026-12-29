import * as THREE from 'three';
import { HR } from './hedges.js';
import { CHUNK, LAT, LN, rnd, key, hasPavement } from './world.js';
import { tex, avg } from './materials.js';

// Ground colours (sRGB), matched by eye to Street View / aerial views around Crewkerne in spring.
export const LANDCOL = { crop: ['#7c8f45', '#80644a', '#6e8640', '#8c7550', '#86954c', '#735642'], meadow: ['#7a9148', '#84984e', '#708845', '#8d9754'], '': ['#788e46', '#80954d', '#6d8543', '#899551'],
  garden: ['#7b8f50'], orchard: ['#748c46'], allot: ['#7b6a44'], yard: ['#8d8473'], paved: ['#7f7d78'], lawn: ['#78934a'], scrub: ['#6b7d3b'], wood: ['#4b4a2a'], pitch: ['#6f9146'], carpark: ['#6b6b6a'], water: ['#3d4a3c'] };
const colOf = a => { const l = LANDCOL[a.kind]; return l[Math.floor(rnd(a.id, 7) * l.length)]; };

export function paintGround(g, world, x0, z0, size, px, far = false) {
  const s = px / size, X = x => (x - x0) * s, Z = z => (z - z0) * s;
  g.fillStyle = LANDCOL[''][0]; g.fillRect(0, 0, px, px);
  const path = p => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[0]), Z(p[1])); g.closePath(); };
  for (const a of world.areasIn(x0, z0, x0 + size, z0 + size)) {
    path(a.p); g.fillStyle = colOf(a); g.fill();
    if (a.kind === 'wood' && far) { g.fillStyle = '#3f5426'; g.fill(); }
    if (!far && (a.kind === 'crop' || a.kind === 'pitch')) { // tramlines / mowing stripes
      g.save(); g.clip(); const an = rnd(a.id, 3) * Math.PI, w = (a.kind === 'pitch' ? 5 : 3) * s; g.translate(X((a.x0 + a.x1) / 2), Z((a.z0 + a.z1) / 2)); g.rotate(an); g.fillStyle = a.kind === 'pitch' ? 'rgba(255,255,200,.10)' : 'rgba(40,30,10,.10)';
      const R = Math.hypot(a.x1 - a.x0, a.z1 - a.z0) / 2 * s, step = a.kind === 'pitch' ? w * 2 : 14 * s; if (R / step < 400) for (let q = -R; q < R; q += step) g.fillRect(-R, q, 2 * R, a.kind === 'pitch' ? w : .9 * s); g.restore();
    }
  }
  g.lineCap = g.lineJoin = 'round';
  if (HR) { g.strokeStyle = '#4d6330'; for (const l of HR.lines(x0 - 40, z0 - 40, x0 + size + 40, z0 + size + 40)) { if (HR.kind[l]) continue; g.beginPath(); for (let i = HR.at[l], a = i; i < HR.at[l + 1]; i++) i > a ? g.lineTo(X(HR.x[i]), Z(HR.z[i])) : g.moveTo(X(HR.x[i]), Z(HR.z[i])); g.lineWidth = Math.max(.6, (far ? 4.5 : HR.w[HR.at[l]] / 10 + .6) * s); g.stroke(); } }
  for (const l of world.lines) { if (HR && l.kind === 'hedge') continue; if (l.kind === 'hedge' || l.kind === 'treerow' || l.kind === 'stream' || l.kind === 'river') { const p = l.p; let hit = false; for (let i = 0; i < p.length; i += 2) if (p[i] > x0 - 40 && p[i] < x0 + size + 40 && p[i + 1] > z0 - 40 && p[i + 1] < z0 + size + 40) { hit = true; break; } if (!hit) continue;
    g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[0]), Z(p[1])); g.lineWidth = Math.max(.6, (l.kind === 'river' ? 5 : l.kind === 'stream' ? 1.6 : far ? 5 : 3) * s); g.strokeStyle = l.kind === 'river' || l.kind === 'stream' ? '#46513f' : '#4d6330'; g.stroke(); } }
  const es = roadsIn(world, x0 - 12, z0 - 12, x0 + size + 12, z0 + size + 12);
  const road = (e, w, c) => { g.beginPath(); for (let i = 0; i < e.n; i++) i ? g.lineTo(X(e.x[i]), Z(e.z[i])) : g.moveTo(X(e.x[0]), Z(e.z[0])); g.lineWidth = Math.max(.7, w * s); g.strokeStyle = c; g.stroke(); };
  for (const e of es) if (!e.bridge) hasPavement(e) ? road(e, e.w + 3.6, '#83817c') : road(e, e.w + 2.6, world.paved(e) ? '#83817c' : e.surf === 'asphalt' ? '#6f7a45' : '#7d7048');
  if (!far) aprons(g, world, x0, z0, size, s);
  for (const e of es) road(e, e.w + (far ? 1 : 0), { asphalt: '#6a6a69', gravel: '#9a8a70', dirt: '#86684a', grass: '#78863f', paving: '#96897a' }[e.surf]);
}
/** Town houses that front straight onto the pavement: the paving runs up to their walls. */
function aprons(g, w, x0, z0, size, s) {
  g.lineCap = 'butt'; g.strokeStyle = '#83817c'; const c = v => Math.floor(v / CHUNK); for (let j = c(z0 - 20); j <= c(z0 + size + 20); j++) for (let i = c(x0 - 20); i <= c(x0 + size + 20); i++) for (const b of w.bldByChunk.get(key(i, j)) || []) { const p = b.p; if (!p.some((_, k) => !(k & 1) && w.roadsNear(p[k], p[k + 1]).some(r => r.e.town))) continue;
    for (let k = 0, q = p.length - 2; k < p.length; q = k, k += 2) { const ax = p[q], az = p[q + 1], bx = p[k], bz = p[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 3); for (let m = 0; m < n; m++) { const u = (m + .5) / n; let gap = 9; for (const r of w.roadsNear(ax + (bx - ax) * u, az + (bz - az) * u)) if (r.e.town && !r.e.bridge && (hasPavement(r.e) || w.paved(r.e))) gap = Math.min(gap, r.d - r.e.hw - (hasPavement(r.e) ? 1.8 : 1.3)); if (gap > 2) continue;
      g.lineWidth = 2 * (Math.max(0, gap) + .9) * s; g.beginPath(); g.moveTo((ax + (bx - ax) * m / n - x0) * s, (az + (bz - az) * m / n - z0) * s); g.lineTo((ax + (bx - ax) * (m + 1) / n - x0) * s, (az + (bz - az) * (m + 1) / n - z0) * s); g.stroke(); } } }
  g.lineCap = 'round';
}
export function roadsIn(w, x0, z0, x1, z1) { const s = new Set(), C = 32, h = w.meta.half, gw = w.gw, c = v => Math.min(gw - 1, Math.max(0, Math.floor((v + h) / C))); for (let j = c(z0); j <= c(z1); j++) for (let i = c(x0); i <= c(x1); i++) for (let k = w.cellStart[j * gw + i]; k < w.cellStart[j * gw + i + 1]; k++) s.add(w.seg.e[w.cellList[k]]); return [...s].map(i => w.edges[i]); }

const LIVE = 72, SINK = 40; // chunks across the map (with a margin), metres the coarse ground drops by
const HEAD = `uniform sampler2D tGrass,tSoil,tGrassN; varying vec3 vWp;\n`;
/** live: which chunks are built (1 texel each). The coarse map-wide ground drops out of sight under those, so it can never bury the detailed ground. */
export function groundMaterial(map, live) {
  const m = new THREE.MeshLambertMaterial({ map }); m.userData.perChunk = !live;
  m.onBeforeCompile = s => {
    s.uniforms.tGrass = { value: tex('grass') }; s.uniforms.tSoil = { value: tex('soil') }; s.uniforms.tGrassN = { value: tex('grass', 'nor') }; if (live) { s.uniforms.tLive = { value: live }; s.vertexShader = `uniform sampler2D tLive; float built(vec2 p){ return texelFetch(tLive,ivec2(floor(p/${CHUNK}.))+${LIVE / 2},0).r; }\n` + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y-=${SINK}.*step(.5,min(min(built(position.xz+1.),built(position.xz-1.)),min(built(position.xz+vec2(1.,-1.)),built(position.xz+vec2(-1.,1.)))));`); }
    s.vertexShader = 'varying vec3 vWp;\n' + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = HEAD + s.fragmentShader.replace('#include <map_fragment>', `
      vec3 mc=texture2D(map,vMapUv).rgb; vec2 wp=vWp.xz; float dist=length(vWp-cameraPosition);
      float gw=smoothstep(-.02,.05,mc.g-max(mc.r*.92,mc.b)); float nearK=1.-smoothstep(30.,220.,dist);
      vec3 g1=texture2D(tGrass,wp*.42).rgb/vec3(${avg('grass').join()}), g2=texture2D(tGrass,mat2(.8,.6,-.6,.8)*wp*.061).rgb/vec3(${avg('grass').join()});
      vec3 so=texture2D(tSoil,wp*.3).rgb/vec3(${avg('soil').join()});
      float lg=dot(g1,vec3(.33)), l2=dot(g2,vec3(.33));
      vec3 dg=mix(vec3(1.),mix(vec3(lg),g1,.35),.75*nearK)*mix(1.,l2,.45);
      vec3 ds=mix(vec3(1.),so,.8*nearK+.1);
      float big=texture2D(tGrass,wp*.0043).g/.2361;
      diffuseColor.rgb*=mc*mix(ds,dg,gw)*mix(.82,1.18,clamp(big-.45,0.,1.));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 nm=texture2D(tGrassN,vWp.xz*.42).xyz*2.-1.; float k=1.-smoothstep(10.,70.,length(vWp-cameraPosition)); vec3 wn=normalize(vec3(nm.x,1.8,-nm.y)); normal=normalize(normal+(viewMatrix*vec4(wn-vec3(0.,1.,0.),0.)).xyz*.55*k); }`);
  };
  m.customProgramCacheKey = () => 'ground' + (live ? 1 : 0); return m;
}

const idxCache = {};
function gridIndex(n) { if (idxCache[n]) return idxCache[n]; const a = []; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const o = j * n + i; a.push(o, o + n, o + 1, o + 1, o + n, o + n + 1); }
  let b = n * n; const skirt = (f, flip) => { for (let i = 0; i < n - 1; i++) { const p = f(i), q = f(i + 1), P = b + i, Q = b + i + 1; flip ? a.push(p, P, q, q, P, Q) : a.push(p, q, P, q, Q, P); } b += n; };
  skirt(i => i, 0); skirt(i => (n - 1) * n + i, 1); skirt(i => i * n, 1); skirt(i => i * n + n - 1, 0); return idxCache[n] = new THREE.BufferAttribute(new Uint32Array(a), 1); }

export class Terrain {
  constructor(scene, world) { this.name = 'terrain'; this._far(scene, world); }
  * build(c, world) {
    const L = world.lattice(c.cx, c.cz), st = c.lod ? 2 : 1, n = (LN - 1) / st + 1, T = n * n + 4 * n, pos = new Float32Array(T * 3), nor = new Float32Array(T * 3), uv = new Float32Array(T * 2); yield;
    const H = (i, j) => i >= 0 && j >= 0 && i < LN && j < LN ? L[j * LN + i] : world.carved(c.x0 + i * LAT, c.z0 + j * LAT), v = new THREE.Vector3();
    let k = 0; const put = (i, j, dy) => { const I = i * st, J = j * st, y = H(I, J); v.set(H(I - st, J) - H(I + st, J), 2 * LAT * st, H(I, J - st) - H(I, J + st)).normalize(); pos.set([c.x0 + I * LAT, y - dy, c.z0 + J * LAT], k * 3); nor.set([v.x, v.y, v.z], k * 3); uv.set([I / (LN - 1), J / (LN - 1)], k * 2); k++; };
    for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) put(i, j, 0); if (j % 16 === 15) yield; }
    for (let i = 0; i < n; i++) put(i, 0, 3); for (let i = 0; i < n; i++) put(i, n - 1, 3); for (let j = 0; j < n; j++) put(0, j, 3); for (let j = 0; j < n; j++) put(n - 1, j, 3); yield;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(gridIndex(n));
    const px = c.lod ? 256 : 1024, cv = new OffscreenCanvas(px, px); paintGround(cv.getContext('2d'), world, c.x0, c.z0, CHUNK, px); yield;
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
    const m = new THREE.Mesh(g, groundMaterial(t)); m.receiveShadow = true; m.renderOrder = 6; c.group.add(m); // drawn after the roads and houses that hide it
  }
  _far(scene, world) { // the whole map out to the horizon, coarse
    const S = 64, h = world.meta.half, n = 2 * h / S + 1, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), v = [];
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) { const x = i * S - h, z = j * S - h; const wood = world.areaAt(x, z) === 'wood'; pos.set([x, world.baseHeight(x, z) + (wood ? 9 : 0), z], k * 3); uv.set([i / (n - 1), j / (n - 1)], k * 2); if (i && j) v.push(k - n - 1, k - 1, k - n, k - n, k - 1, k); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(v); g.computeVertexNormals();
    const px = 4096, cv = new OffscreenCanvas(px, px); paintGround(cv.getContext('2d'), world, -h, -h, 2 * h, px, true); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
    this.live = new THREE.DataTexture(new Uint8Array(LIVE * LIVE), LIVE, LIVE, THREE.RedFormat); this.live.needsUpdate = true; const m = this.farMesh = new THREE.Mesh(g, groundMaterial(t, this.live)); m.frustumCulled = false; m.renderOrder = 7; scene.add(m);
  }
  /** Called after every streaming step with the chunks that are on show. */
  update(px, pz, live) {
    const d = this.live.image.data, o = LIVE / 2; let same = live.size === this.n; if (same) for (const c of live.values()) if (!d[(c.cz + o) * LIVE + c.cx + o]) { same = false; break; } if (same) return;
    d.fill(0); for (const c of live.values()) d[(c.cz + o) * LIVE + c.cx + o] = 255; this.n = live.size; this.live.needsUpdate = true;
  }
}
