// Everything that only exists on race day: truss gantries, straw bales, arrow boards, tape, flags and people behind it. One instance per race.
//   const s = new RaceScenery({ scene, world, route, checkpoints: [s...], event, crowd: 1 });   crowd 0..1 scales the number of spectators
//   s.update(t, dt, camPos)  ·  s.collide(vehicle) -> strength 0..1  ·  s.passed(i) turns a checkpoint green  ·  s.fresh() resets them for a new lap  ·  s.dispose()
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rnd, hasPavement, inside, CHUNK, key } from '../world/world.js';
import { pbr } from '../world/materials.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = V(0, 1, 0), ONE = V(1, 1, 1), TMP = V(0, 0, 0);
const paint = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const FONT = '"Arial Narrow","Helvetica Neue Condensed","Roboto Condensed",Impact,sans-serif';

function banner(text, sub, kind) { // kind: cp | cpOn | start | finish
  const [bg, fg, a, b] = { cp: ['#f4f6f1', '#101418', '#2fae3b', '#d6f3cf'], cpOn: ['#2fb544', '#fff', '#fff', '#1e8a31'], start: ['#12305e', '#fff', '#e0a63c', '#12305e'], finish: ['#f4f4f2', '#111', '#111', '#f4f4f2'] }[kind];
  return paint(1024, 160, (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); const n = 4, q = H / n; for (const x0 of [0, W - q * 6]) for (let i = 0; i < 6; i++) for (let j = 0; j < n; j++) { g.fillStyle = (i + j) & 1 ? a : b; g.beginPath(); const x = x0 + i * q; g.moveTo(x + q * .3, j * q); g.lineTo(x + q * 1.3, j * q); g.lineTo(x + q, (j + 1) * q); g.lineTo(x, (j + 1) * q); g.fill(); }
    g.fillStyle = bg; g.fillRect(q * 6.2, 0, W - q * 12.4, H); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 900 ${sub ? 92 : 112}px ${FONT}`; const m = Math.min(1, (W - q * 13.4) / g.measureText(text).width); g.save(); g.translate(W / 2, sub ? H * .4 : H * .54); g.scale(m, 1); g.fillText(text, 0, 0); g.restore(); if (sub) { g.font = `italic 700 34px ${FONT}`; g.fillText(sub, W / 2, H * .83, W - q * 14); } });
}

/** Square-section bar between two points, appended to a list of geometries. */
function bar(list, a, b, r) { const d = b.clone().sub(a), l = d.length(), g = new THREE.BoxGeometry(r, l, r); g.translate(0, l / 2, 0); g.applyQuaternion(Q.setFromUnitVectors(UP, d.normalize())); g.translate(a.x, a.y, a.z); list.push(g); }
/** Truss box from a to b (both corners of the lower chord line), square of side w. */
function truss(list, a, b, w, side) { const d = b.clone().sub(a), l = d.length(), u = d.clone().normalize(), v = u.clone().cross(side).normalize().multiplyScalar(w), s = side.clone().multiplyScalar(w), n = Math.max(2, Math.round(l / (w * 1.15))), c = [V(0, 0, 0), v, s, v.clone().add(s)];
  for (const o of c) bar(list, a.clone().add(o), b.clone().add(o), .055); const P = (i, o) => a.clone().addScaledVector(d, i / n).add(o);
  for (let i = 0; i < n; i++) for (const [p, q] of [[0, 1], [2, 3], [0, 2], [1, 3]]) { bar(list, P(i, c[i & 1 ? p : q]), P(i + 1, c[i & 1 ? q : p]), .026); if (!(i % 2)) bar(list, P(i, c[p]), P(i, c[q]), .026); } }

const clothes = ['#1f3b63', '#b3262b', '#2c5d3a', '#e7e3d8', '#3a3d42', '#d98f2b', '#6b7f94', '#7a2f4f', '#c9b48a', '#1b1d21', '#4f86b8', '#e8c53a'], legsC = ['#28344a', '#1e1f24', '#5a5346', '#3c4a5c', '#8b7a5e'], skinC = ['#e8b897', '#d9a27e', '#f0c7a8', '#8a5a3c', '#c98f6a'], hairC = ['#2a1c12', '#5b3a1f', '#8d8a86', '#c79a56', '#14100e'];
let people; // shared geometry for every spectator
function personGeo() {
  if (people) return people; const cap = (r, l, x, y, z, sx = 1, sz = 1, rx = 0, rz = 0) => { const g = new THREE.CapsuleGeometry(r, l, 3, 8); g.scale(sx, 1, sz); if (rx || rz) g.rotateZ(rz).rotateX(rx); g.translate(x, y, z); return g; };
  const legs = mergeGeometries([cap(.075, .68, -.09, .44, 0), cap(.075, .68, .09, .44, 0), cap(.055, .13, -.09, .05, -.05, 1, 1, Math.PI / 2), cap(.055, .13, .09, .05, -.05, 1, 1, Math.PI / 2), cap(.14, .1, 0, .88, 0, 1.08, .8)]), torso = [cap(.155, .3, 0, 1.2, 0, 1.12, .78), cap(.07, .06, 0, 1.47, 0)];
  people = { legs, down: mergeGeometries([...torso, cap(.05, .4, -.235, 1.17, 0, 1, 1, 0, -.12), cap(.05, .4, .235, 1.17, 0, 1, 1, 0, .12)]), up: mergeGeometries([...torso, cap(.05, .26, -.27, 1.5, -.03, 1, 1, 0, .5), cap(.045, .26, -.33, 1.76, -.05), cap(.05, .26, .27, 1.5, -.03, 1, 1, 0, -.5), cap(.045, .26, .33, 1.76, -.05)]),
    skin: mergeGeometries([(() => { const g = new THREE.SphereGeometry(.105, 12, 9); g.scale(.88, 1.15, 1); g.translate(0, 1.645, -.01); return g; })()]), hair: (() => { const g = new THREE.SphereGeometry(.115, 12, 6, 0, Math.PI * 2, 0, Math.PI * .52); g.rotateX(.38); g.scale(.92, 1.1, 1.02); g.translate(0, 1.66, .012); return g; })() };
  for (const g of Object.values(people)) g.userData.shared = true; return people;
}

export class RaceScenery {
  constructor({ scene, world, route, checkpoints = [], event = {}, crowd = 1 }) {
    Object.assign(this, { scene, world, route, posts: [], props: [], gantries: [], tex: [], mats: [], time: { value: 0 } }); this.group = new THREE.Group(); this.group.name = 'race-scenery'; const own = this.own = new Set(route.pts.map(p => p.edge)), B = this.bales = [], A = this.boards = [], S = this.stakes = [], T = this.tapes = [], C = this.people = [];
    this.steel = this.mat({ color: '#c3c8cc', metalness: .75, roughness: .38 }); this.dark = this.mat({ color: '#23272b', roughness: .7 });
    const closed = route.closed, t0 = banner(closed ? 'START / FINISH' : 'START', event.name, 'start'), t1 = closed ? null : banner('FINISH', event.name, 'finish'); this.cp = this.keep(banner('CHECKPOINT', '', 'cp')); this.cpOn = this.keep(banner('CHECKPOINT', '', 'cpOn')); this.keep(t0); if (t1) this.keep(t1);
    this.gantry(route.startS, t0, -1, true); checkpoints.forEach((s, i) => this.gantry(s, this.cp, i)); if (t1) this.gantry(route.finishS, t1, -2, true);
    // corners: bales and an arrow board where you'd otherwise go straight on, people behind some of them
    const sharp = route.notes.filter(n => n.kind === 'hairpin' || n.kind === 'square' || (n.kind === 'turn' && n.grade <= 3)); let crowds = 0; const maxC = Math.round(9 * crowd);
    sharp.forEach((n, i) => { const far = Math.abs(n.s - route.startS); if (B.length > 420) return; const spot = this.corner(n, i); if (spot && crowds < maxC && (far < 900 || rnd(i, n.s, 5) < .35)) { crowds++; this.crowd(spot.x, spot.z, spot.yaw, 5 + Math.floor(rnd(i, 3) * 9), 7, i); } });
    for (const s of [route.startS, ...(closed ? [] : [route.finishS])]) for (const side of [-1, 1]) for (const k of closed ? [-14, 12] : [-10, 10]) { const p = route.at(s + k), off = p.hw + (hasPavement(p.edge) ? 1.9 : 1.6); if (crowd > 0) this.crowd(p.x + Math.cos(p.yaw) * off * side, p.z + Math.sin(p.yaw) * off * side, p.yaw - side * Math.PI / 2, Math.round(9 * crowd), 9, s + k * side, true); }
    this.build(); scene.add(this.group);
  }
  mat(o) { const m = new THREE.MeshStandardMaterial(o); this.mats.push(m); return m; }
  keep(t) { this.tex.push(t); return t; }

  // ---- where may things stand? --------------------------------------------------------------------------------
  free(x, z, gap = .5, routeOnly = false) { // clear of the tarmac (only of the race route when routeOnly) and not inside a house
    for (const r of this.world.roadsNear(x, z)) if ((!routeOnly || this.own.has(r.e)) && r.d < r.e.hw + gap) return false;
    if (!this.world.bldByChunk) return true; const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const b of this.world.bldByChunk.get(key(cx + i, cz + j)) || []) if (Math.abs(b.cx - x) < 40 && Math.abs(b.cz - z) < 40 && inside(b.p, x, z)) return false; return true;
  }
  y(x, z) { return this.world.heightAt(x, z); }

  gantry(s, tex, i, big = false) {
    const p = this.route.at(s), c = Math.cos(p.yaw), sn = Math.sin(p.yaw), off = p.hw + (hasPavement(p.edge) ? 2.05 : .85), g = { s, i, x: p.x, z: p.z, yaw: p.yaw, off, tex, big, group: null }; this.gantries.push(g);
    for (const k of [-1, 1]) for (const d of [.25]) this.posts.push({ x: p.x + c * (off + d) * k, z: p.z + sn * (off + d) * k, r: .34 });
  }
  buildGantry(g) {
    const l = [], w = .46, h = 5.05, c = Math.cos(g.yaw), s = Math.sin(g.yaw), G = g.group = new THREE.Group(), base = this.world.ground(g.x, g.z, undefined, {}).y, side = V(0, 0, 1), yL = this.y(g.x - c * (g.off + .2), g.z - s * (g.off + .2)) - base, yR = this.y(g.x + c * (g.off + .2), g.z + s * (g.off + .2)) - base;
    truss(l, V(-g.off - w, yL - .1, -w / 2), V(-g.off - w, h + w, -w / 2), w, side); truss(l, V(g.off, yR - .1, -w / 2), V(g.off, h + w, -w / 2), w, side); truss(l, V(-g.off - w, h + w, -w / 2), V(g.off + w, h + w, -w / 2), w, side);
    for (const [x, y] of [[-g.off - w / 2, yL], [g.off + w / 2, yR]]) { const b = new THREE.BoxGeometry(1.15, .09, 1.5); b.translate(x, y + .03, 0); l.push(b); for (const k of [-1, 1]) bar(l, V(x, y + .05, .7 * k), V(x, y + 1.9, .2 * k), .05); }
    const steel = new THREE.Mesh(mergeGeometries(l), this.steel); l.forEach(q => q.dispose()); steel.castShadow = steel.receiveShadow = true; G.add(steel);
    const W = g.off * 2 + w * 1.4, H = Math.min(1.35, W * .156), geo = new THREE.PlaneGeometry(W, H, 16, 1), P = geo.attributes.position; for (let k = 0; k < P.count; k++) P.setZ(k, Math.sin((P.getX(k) / W + .5) * Math.PI * 3) * .03); geo.computeVertexNormals();
    g.mat = this.mat({ map: g.tex, roughness: .82 }); for (const f of [1, -1]) { const m = new THREE.Mesh(geo, g.mat); m.position.set(0, h - H / 2 + .06, f * (w / 2 + .05)); if (f < 0) m.rotation.y = Math.PI; m.castShadow = f > 0; G.add(m); }
    if (g.big) for (const k of [-1, 1]) for (const z of [-3.4, 3.4]) G.add(this.flag((g.off + .55) * k, k < 0 ? yL : yR, z, k, z > 0)); G.position.set(g.x, base, g.z); G.rotation.y = -g.yaw; this.group.add(G); G.updateMatrixWorld(true);
  }
  flag(x, y, z, k, alt) { // tall feather flag that moves in the wind
    if (!this.flagMat) { const map = this.keep(paint(128, 512, (g, W, H) => { const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, '#1f9d3a'); q.addColorStop(.55, '#12305e'); q.addColorStop(1, '#0c1d3b'); g.fillStyle = q; g.fillRect(0, 0, W, H); g.fillStyle = '#e0a63c'; g.fillRect(0, H * .5, W, 10); g.save(); g.translate(W * .56, H * .73); g.rotate(-Math.PI / 2); g.fillStyle = '#fff'; g.font = `italic 900 62px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CREWKERNE', 0, 0, 230); g.restore(); }));
      this.flagMat = this.mat({ map, side: THREE.DoubleSide, roughness: .85 }); this.flagMat.onBeforeCompile = sh => { sh.uniforms.uT = this.time; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.z += sin(uT*5.+position.y*2.2+modelMatrix[3][0])*.14*uv.x; transformed.x -= .06*uv.x*(1.+sin(uT*3.1+position.y));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vec2(gl_FrontFacing ? vMapUv.x : 1.-vMapUv.x, vMapUv.y));'); }; } // lettering reads properly from both sides
    const G = new THREE.Group(), geo = new THREE.PlaneGeometry(.8, 3.2, 5, 14), P = geo.attributes.position; for (let i = 0; i < P.count; i++) { const v = P.getY(i) / 3.2 + .5, u = P.getX(i) / .8 + .5; P.setXY(i, u * .8 * Math.min(1, Math.sqrt(Math.max(0, 1.02 - v) * 3.2)) * (v < .08 ? .55 + v * 5 : 1), .75 + v * 3.2); } geo.computeVertexNormals(); const f = new THREE.Mesh(geo, this.flagMat); f.castShadow = true;
    const pole = new THREE.Mesh(this.poleGeo ||= new THREE.CylinderGeometry(.014, .025, 4, 6).translate(0, 2, 0), this.dark); G.add(f, pole); G.position.set(x + k * .25, y, z); return G;
  }

  /** Bales + arrow board on the outside of a corner. Returns where people can stand, or null. */
  corner(n, i) {
    const a = this.route.at(n.s + 1), dx = Math.sin(a.yaw), dz = -Math.cos(a.yaw), cx = -dz, cz = dx, out = n.dir === 'right' ? -1 : 1, pv = hasPavement(a.edge) ? 1.2 : 0; let hit = null;
    for (let t = a.hw + 1; t < 24; t += .5) { const x = a.x + dx * t, z = a.z + dz * t; if (this.free(x, z, .75 + pv, true)) { hit = t; break; } } if (hit === null) return null;
    const bx = a.x + dx * hit, bz = a.z + dz * hit, row = []; for (let k = -4; k <= 4; k++) { const q = k * 1.02 + out * 1.4, x = bx + cx * q, z = bz + cz * q; if (this.free(x, z, .7 + pv, true)) row.push([x, z, k]); }
    if (row.length < 3) return null; for (const [x, z, k] of row) { const y = this.y(x, z); if (Math.abs(y - a.y) > 2.2) continue; this.bales.push({ x, y, z, yaw: a.yaw + (rnd(i, k) - .5) * .16, h: 0 }); if (k % 2 && rnd(i, k, 2) < .75) this.bales.push({ x: x + cx * .5, y: y + .46, z: z + cz * .5, yaw: a.yaw + (rnd(i, k, 4) - .5) * .2, h: 1 }); }
    const ax = bx + dx * .95, az = bz + dz * .95; if (this.free(ax, az, .8, true)) this.boards.push({ x: ax, y: this.y(ax, az), z: az, yaw: a.yaw, dir: n.dir === 'right' ? 1 : -1 });
    const px = bx + dx * 4 + cx * out * 2, pz = bz + dz * 4 + cz * out * 2; return this.free(px, pz, .3) ? { x: px, z: pz, yaw: a.yaw + Math.PI } : null;
  }
  /** n people in a strip `w` wide, facing yaw, with tape in front of them. */
  crowd(x, z, yaw, n, w, seed, roadside = false) {
    const c = Math.cos(yaw), s = Math.sin(yaw), fx = Math.sin(yaw), fz = -Math.cos(yaw), P = []; let y0 = this.y(x, z);
    for (let k = 0; k < n; k++) { const u = (k + .5) / n * w - w / 2 + (rnd(seed, k, 1) - .5) * .5, v = (roadside ? .35 : .5) + rnd(seed, k, 2) * (roadside ? .5 : 2.2), X = x + c * u - fx * v, Z = z + s * u - fz * v; if (!this.free(X, Z, roadside ? 1 : .35)) continue; const y = this.y(X, Z); if (Math.abs(y - y0) > 1.6) continue; this.people.push({ x: X, y, z: Z, yaw: yaw + (rnd(seed, k, 3) - .5) * .7, h: .9 + rnd(seed, k, 4) * .2, up: rnd(seed, k, 5) < .4, r: rnd(seed, k, 6), k: k + seed * 31 | 0 }); P.push(u); }
    if (P.length < 3) return; const pts = []; for (let u = -w / 2 - .4; u <= w / 2 + .5; u += (w + .8) / 4) { const X = x + c * u, Z = z + s * u; if (this.free(X, Z, roadside ? .7 : .3)) pts.push([X, this.y(X, Z), Z]); else if (pts.length > 1) break; else pts.length = 0; }
    if (pts.length > 1) { this.stakes.push(...pts); this.tapes.push(pts); }
  }

  // ---- instanced drawing ------------------------------------------------------------------------------------------
  inst(geo, mat, list, set, shadow = true) { if (!list.length) return null; const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((o, i) => { set(o, M4); m.setMatrixAt(i, M4); }); m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); this.group.add(m); return m; }
  build() {
    const at = (x, y, z, yaw, s = ONE) => M4.compose(TMP.set(x, y, z), Q.setFromAxisAngle(UP, -yaw), s);
    const straw = pbr('thatch', { color: '#bda872', normal: 1.2 }); this.mats.push(straw); const bg = new THREE.BoxGeometry(1, .46, .48, 4, 2, 2), P = bg.attributes.position; for (let i = 0; i < P.count; i++) { const j = rnd(i % 7, P.getX(i) * 40, P.getY(i) * 90) * .03; P.setXYZ(i, P.getX(i) * (1 - j), P.getY(i) * (1 - j) + .23, P.getZ(i) * (1 - j)); } bg.computeVertexNormals(); const uv = bg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * .35, uv.getX(i) * .7);
    const ties = [-.26, .26].map(x => new THREE.BoxGeometry(.018, .475, .495).translate(x, .23, 0)), tg = mergeGeometries(ties);
    this.baleM = this.inst(bg, straw, this.bales, o => at(o.x, o.y, o.z, o.yaw)); this.tieM = this.inst(tg, this.mat({ color: '#d8622a', roughness: .6 }), this.bales, o => at(o.x, o.y, o.z, o.yaw), false);
    for (const o of this.bales) this.props.push(Object.assign(o, { kind: 'bale', r: .55, vx: 0, vy: 0, vz: 0, spin: 0, tilt: 0, y0: o.y, live: false }));
    const arrows = this.keep(paint(512, 128, (g, W, H) => { g.fillStyle = '#f2c21a'; g.fillRect(0, 0, W, H); g.fillStyle = '#14161a'; g.fillRect(0, 0, W, 6); g.fillRect(0, H - 6, W, 6); for (let i = 0; i < 4; i++) { const x = 34 + i * 122; g.beginPath(); g.moveTo(x, 16); g.lineTo(x + 40, 16); g.lineTo(x + 88, H / 2); g.lineTo(x + 40, H - 16); g.lineTo(x, H - 16); g.lineTo(x + 48, H / 2); g.fill(); } }));
    const face = new THREE.PlaneGeometry(2.2, .56), faceL = face.clone(); for (let i = 0; i < 4; i++) faceL.attributes.uv.setX(i, 1 - faceL.attributes.uv.getX(i)); const bm = this.mat({ map: arrows, roughness: .45 }), frame = mergeGeometries([new THREE.BoxGeometry(2.26, .62, .04).translate(0, 1.3, -.03), new THREE.BoxGeometry(.06, 1.3, .05).translate(-.85, .64, -.05), new THREE.BoxGeometry(.06, 1.3, .05).translate(.85, .64, -.05)]);
    for (const [d, g] of [[1, face], [-1, faceL]]) this.inst(g.translate(0, 1.3, .001), bm, this.boards.filter(b => b.dir === d), o => at(o.x, o.y, o.z, o.yaw)); this.inst(frame, this.dark, this.boards, o => at(o.x, o.y, o.z, o.yaw)); // both face back at the oncoming car (+z of a yaw-aligned object)
    this.inst(new THREE.CylinderGeometry(.02, .02, 1.15, 6).translate(0, .55, 0), this.mat({ color: '#e8e6df', roughness: .7 }), this.stakes, o => at(o[0], o[1], o[2], 0));
    if (this.tapes.length) { const pos = [], uvs = [], idx = []; for (const t of this.tapes) { let L = 0; for (let i = 0; i < t.length - 1; i++) { const [ax, ay, az] = t[i], [bx, by, bz] = t[i + 1], l = Math.hypot(bx - ax, bz - az); for (let k = 0; k < 6; k++) { const v = pos.length / 3; for (const q of [k / 6, (k + 1) / 6]) { const sag = Math.sin(q * Math.PI) * .07; for (const h of [.93, 1.01]) { pos.push(ax + (bx - ax) * q, ay + (by - ay) * q + h - sag, az + (bz - az) * q); uvs.push((L + l * q) / .8, h > 1 ? 1 : 0); } } idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); } L += l; } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); const map = this.keep(paint(64, 16, (c, W, H) => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = '#d3202a'; c.beginPath(); c.moveTo(8, 0); c.lineTo(40, 0); c.lineTo(32, H); c.lineTo(0, H); c.fill(); })); map.wrapS = THREE.RepeatWrapping; this.group.add(new THREE.Mesh(g, this.mat({ map, side: THREE.DoubleSide, roughness: .5 }))); }
    // spectators: four instanced parts, two poses
    const G = personGeo(), F = this.people, put = o => at(o.x, o.y, o.z, o.yaw, V(o.h, o.h, o.h)), pick = (a, o, k) => a[Math.floor(rnd(o.k, k, 77) * a.length)], col = new THREE.Color(), parts = [[G.legs, F, legsC, 1], [G.up, F.filter(o => o.up), clothes, 2], [G.down, F.filter(o => !o.up), clothes, 2], [G.skin, F, skinC, 3], [G.hair, F, hairC, 4]];
    this.crowdM = parts.map(([g, l, pal, k]) => { const m = this.inst(g, this.mat({ roughness: k === 3 ? .6 : .85 }), l, put); if (m) l.forEach((o, i) => m.setColorAt(i, col.set(pick(pal, o, k)))); return m && { m, l }; }).filter(Boolean);
  }

  update(t, dt, cam) {
    this.time.value = t; for (const g of this.gantries) { const d = (g.x - cam.x) ** 2 + (g.z - cam.z) ** 2, near = d < 800 * 800; if (near && !g.group) this.buildGantry(g); if (g.group) g.group.visible = near; }
    if ((this._f = (this._f || 0) + 1) % 2 === 0) for (const { m, l } of this.crowdM || []) { let ch = false; l.forEach((o, i) => { if ((o.x - cam.x) ** 2 + (o.z - cam.z) ** 2 > 60 * 60) return; const e = Math.max(0, Math.sin(t * (4 + o.r * 3) + o.k)), hop = (o.up ? .11 : .025) * e; M4.compose(TMP.set(o.x, o.y + hop, o.z), Q.setFromAxisAngle(UP, -(o.yaw + Math.sin(t * 1.3 + o.k) * .12)), V(o.h, o.h, o.h)); m.setMatrixAt(i, M4); ch = true; }); if (ch) m.instanceMatrix.needsUpdate = true; }
    let mv = false; for (const [i, o] of this.bales.entries()) { if (!o.live) continue; mv = true; o.vy -= 9.81 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.yaw += o.spin * dt; o.tilt += o.spin * 1.2 * dt; const g = this.y(o.x, o.z); if (o.y < g) { o.y = g; if (Math.abs(o.vy) < 1.2 && Math.hypot(o.vx, o.vz) < .6) { o.live = false; o.tilt = Math.round(o.tilt / (Math.PI / 2)) * Math.PI / 2; } o.vy = Math.abs(o.vy) * .28; o.vx *= .72; o.vz *= .72; o.spin *= .7; }
      const q = new THREE.Quaternion().setFromAxisAngle(UP, -o.yaw).multiply(Q.setFromAxisAngle(V(1, 0, 0), o.tilt)), up = V(0, .23, 0).applyQuaternion(q); M4.compose(TMP.set(o.x - up.x, o.y + .24 - up.y, o.z - up.z), q, ONE); this.baleM.setMatrixAt(i, M4); this.tieM.setMatrixAt(i, M4); }
    if (mv) { this.baleM.instanceMatrix.needsUpdate = this.tieM.instanceMatrix.needsUpdate = true; this.baleM.computeBoundingSphere(); this.tieM.boundingSphere = this.baleM.boundingSphere; }
  }
  passed(i) { const g = this.gantries.find(q => q.i === i); if (g?.mat) { g.mat.map = this.cpOn; } if (g) g.tex = this.cpOn; }
  fresh() { for (const g of this.gantries) if (g.i >= 0) { g.tex = this.cp; if (g.mat) g.mat.map = this.cp; } }

  /** Car against bales (they fly) and gantry legs (they don't). Works on Vehicle's physics state. */
  collide(v) {
    const s = v.s, R = v.T.wid / 2, e = v.T.len / 2 - R, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), sp = Math.hypot(s.vx, s.vz); let hit = 0;
    for (const o of this.bales) { const dx = o.x - s.x, dz = o.z - s.z; if (dx * dx + dz * dz > 12 || Math.abs(o.y - s.y) > 1.2) continue; const f = Math.max(-e, Math.min(e, dx * sy - dz * cy)), qx = dx - sy * f, qz = dz + cy * f, d = Math.hypot(qx, qz); if (d > R + .42 || sp < .4) continue;
      const nx = qx / (d || 1), nz = qz / (d || 1); if (o.live && o.vx * nx + o.vz * nz > sp * .4) continue; const k = .85 + rnd(o.x, o.z) * .4; o.vx = s.vx * k + nx * 2; o.vz = s.vz * k + nz * 2; o.vy = Math.min(5, 1 + sp * .13); o.spin = (rnd(o.z, o.x) - .5) * sp * .7; o.live = true; s.vx *= .965; s.vz *= .965; hit = Math.max(hit, Math.min(.3, sp / 90)); v._hit?.('prop', o.x, s.y + .4, o.z, -nx, -nz, sp, hit); }
    for (const p of this.posts) { if ((p.x - s.x) ** 2 + (p.z - s.z) ** 2 > 16) continue; for (const k of [1, 0, -1]) { const x = s.x + sy * e * k, z = s.z - cy * e * k, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1e-3, pen = R + p.r - d; if (pen <= 0) continue; const nx = dx / d, nz = dz / d, vn = s.vx * nx + s.vz * nz; s.x += nx * pen; s.z += nz * pen; if (vn < 0) { s.vx -= nx * vn * 1.15; s.vz -= nz * vn * 1.15; s.w += (cy * nx + sy * nz) * k * Math.min(1.6, -vn * .15); const h = Math.min(1, -vn / 16); hit = Math.max(hit, h); v._hit?.('wall', p.x, s.y + .5, p.z, nx, nz, sp, h); } } }
    return hit;
  }
  dispose() { this.scene.remove(this.group); this.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); this.mats.forEach(m => m.dispose()); this.tex.forEach(t => t.dispose()); }
}
