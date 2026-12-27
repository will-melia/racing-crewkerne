// British street furniture, signs, parked cars and farm animals. Everything static in a chunk is stamped into one
// vertex-coloured mesh + one sign mesh (own canvas atlas) + one wire mesh; knocked props are cut out and tumble.
// A parked car that is hit leaves the static set and slides away as a body in this.loose, which car/physics.js can push about (collideWith).
import * as THREE from 'three';
import { CHUNK, key, rnd, inside, hasPavement } from './world.js';
import { Debris } from './breakables.js';
import { HORSES, OPENINGS } from './bowdens.js';

const PAVE = 1.75, TAU = Math.PI * 2;
const RANK = { trunk: 7, primary: 6, secondary: 5, tertiary: 4, unclassified: 3, residential: 3 };
const rank = e => RANK[e.cls] || (e.cls === 'track' ? 0 : 1);
const mphOf = e => e.mph || (e.town ? 30 : 60);
const carLoaders = import.meta.glob(['../car/models.js', '../car/dents.js']);
const hash = s => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h; };

// ---- prototypes: lists of coloured primitives, flattened once ------------------------------------
const cache = new Map(), col = new THREE.Color();
function proto(name, make) {
  let p = cache.get(name); if (p) return p;
  const P = [], N = [], C = [];
  const add = (g, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (rx) n.rotateX(rx); if (ry) n.rotateY(ry); if (rz) n.rotateZ(rz); n.translate(x, y, z); col.set(color);
    P.push(...n.attributes.position.array); N.push(...n.attributes.normal.array); for (let i = 0; i < n.attributes.position.count; i++) C.push(col.r, col.g, col.b);
  };
  const box = (c, w, h, d, x, y, z, rx, ry, rz) => add(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
  const cyl = (c, r0, r1, h, x, y, z, s = 8, rx, ry, rz) => add(new THREE.CylinderGeometry(r0, r1, h, s), c, x, y, z, rx, ry, rz);
  const ball = (c, rx, ry, rz, x, y, z, d = 1) => add(new THREE.IcosahedronGeometry(1, d).scale(rx, ry, rz), c, x, y, z);
  make({ box, cyl, ball, add });
  p = { p: new Float32Array(P), n: new Float32Array(N), c: new Float32Array(C) }; cache.set(name, p); return p;
}
const GALV = '#8b9296', WOOD = '#6b5640', RED = '#a80f14', BLACK = '#17181a', WHITE = '#e8e8e2';

const lamp = () => proto('lamp', ({ box, cyl }) => { cyl(GALV, .06, .1, 6, 0, 3, 0); cyl(GALV, .12, .13, .9, 0, .45, 0); box(GALV, .07, .07, .9, 0, 5.98, .4, -.08); box('#4a5054', .28, .12, .55, 0, 6.02, 1.05); box('#dfe6e2', .2, .02, .4, 0, 5.95, 1.05); });
const oldLamp = () => proto('oldlamp', ({ box, cyl, ball }) => { cyl(BLACK, .05, .075, 4.4, 0, 2.2, 0, 8); cyl(BLACK, .12, .16, .7, 0, .35, 0, 8); cyl(BLACK, .1, .06, .12, 0, 4.42, 0, 8); box(BLACK, .7, .035, .035, 0, 3.9, 0); cyl('#e6e2cf', .2, .12, .46, 0, 4.72, 0, 6); cyl(BLACK, .03, .25, .2, 0, 5.05, 0, 6); ball(BLACK, .05, .07, .05, 0, 5.18, 0, 0); });
const signal = () => proto('signal', ({ box, cyl }) => { cyl('#3b4043', .055, .055, 2.5, 0, 1.25, 0, 8); box(BLACK, .28, .86, .16, 0, 2.75, .02); ['#d01c14', '#5e4712', '#123f1c'].forEach((c, i) => cyl(c, .085, .085, .03, 0, 3 - i * .26, .11, 12, Math.PI / 2)); box('#d8b52a', .13, .2, .1, 0, 1.05, .08); box(WHITE, .34, .92, .012, 0, 2.75, -.07); });
const keepLeft = () => proto('keepleft', ({ box, cyl }) => { box('#8f8b82', .7, .1, .7, 0, .05, 0); box('#e9e7de', .34, .95, .3, 0, .58, 0); for (const z of [-.16, .16]) { cyl('#1c4f9c', .15, .15, .012, 0, .76, z, 16, Math.PI / 2); box('#fff', .045, .17, .02, .01, .77, z, 0, 0, z > 0 ? .75 : -.75); } box('#e0b020', .35, .13, .31, 0, .2, 0); });
const bed = () => proto('bed', ({ box, ball }) => { for (const z of [-1.5, 1.5]) box('#a9977a', 5.6, .32, .22, 0, .16, z); for (const x of [-2.7, 2.7]) box('#a9977a', .22, .32, 3, x, .16, 0); box('#3c2f22', 5.2, .22, 2.8, 0, .12, 0);
  for (let i = 0; i < 26; i++) { const x = (rnd(i, 1) - .5) * 4.8, z = (rnd(i, 2) - .5) * 2.4, k = .16 + rnd(i, 3) * .22; ball(['#4e6a33', '#5b7a3c', '#40592c'][i % 3], k * 1.2, k, k * 1.2, x, .24 + k * .6, z, 1); if (i % 2) ball(['#c23b4e', '#e3c33a', '#d9d4e8', '#8b4aa0'][i % 8 >> 1], k * .55, k * .4, k * .55, x + .08, .3 + k * 1.35, z, 0); } });
const pavementTree = () => proto('ptree', ({ box, cyl, ball }) => { box('#7a6a52', 1.1, .5, 1.1, 0, .25, 0); box('#35291e', .94, .06, .94, 0, .5, 0); cyl('#6a5c4a', .045, .07, 2.3, 0, 1.6, 0, 7); for (let i = 0; i < 9; i++) { const a = i * 2.4, q = i ? .55 : 0; ball(i % 2 ? '#5b7a3a' : '#6b8a45', .62, .55, .62, Math.cos(a) * q, 2.9 + (i % 3) * .38, Math.sin(a) * q, 1); } });
const pole = () => proto('pole', ({ box, cyl }) => { cyl('#4d3d2c', .09, .15, 8.2, 0, 4.1, 0, 7); box('#3c3025', 1.0, .08, .08, 0, 7.8, 0); for (const x of [-.4, .4]) cyl('#cfd4d0', .035, .035, .1, x, 7.89, 0, 5); });
const post = h => proto('post' + h, ({ cyl }) => cyl(GALV, .038, .038, h, 0, h / 2, 0, 6));
const woodPost = () => proto('wpost', ({ cyl, ball }) => { cyl(WHITE, .065, .075, 2.7, 0, 1.35, 0, 8); cyl(BLACK, .08, .08, .4, 0, .2, 0, 8); ball(BLACK, .09, .11, .09, 0, 2.76, 0, 0); });
const bin = () => proto('bin', ({ cyl }) => { cyl('#1f2a22', .29, .25, .9, 0, .45, 0, 10); cyl('#b89a3c', .3, .3, .05, 0, .82, 0, 10); cyl(BLACK, .2, .31, .14, 0, 1.02, 0, 10); });
const cone = () => proto('cone', ({ box, cyl }) => { box(BLACK, .42, .05, .42, 0, .025, 0); cyl('#e85a10', .03, .16, .7, 0, .4, 0, 10); cyl(WHITE, .083, .11, .18, 0, .42, 0, 10); });
const bollard = () => proto('bollard', ({ cyl, ball }) => { cyl(BLACK, .065, .09, .9, 0, .45, 0); cyl('#a3201c', .074, .078, .07, 0, .72, 0); ball(BLACK, .085, .08, .085, 0, .93, 0, 0); });
const bench = () => proto('bench', ({ box }) => { for (const z of [-.14, 0, .14]) box('#7a5a38', 1.6, .045, .11, 0, .45, z); for (const y of [.66, .82]) box('#7a5a38', 1.6, .11, .04, 0, y, -.25, -.15);
  for (const x of [-.72, .72]) { box(BLACK, .06, .45, .06, x, .22, .17); box(BLACK, .06, .9, .06, x, .45, -.24); box(BLACK, .06, .05, .5, x, .62, -.02); } });
const pillarBox = () => proto('pillar', ({ box, cyl, ball }) => { cyl(BLACK, .26, .27, .18, 0, .09, 0, 14); cyl(RED, .23, .23, 1.2, 0, .76, 0, 14); cyl(RED, .28, .26, .1, 0, 1.4, 0, 14); ball(RED, .26, .12, .26, 0, 1.45, 0); box(BLACK, .2, .03, .02, 0, 1.18, .232); box(WHITE, .14, .18, .02, 0, .88, .232); });
const phoneBox = () => proto('phone', ({ box, ball }) => { box('#555048', 1.0, .12, 1.0, 0, .06, 0); box('#233238', .8, 2.1, .8, 0, 1.17, 0);
  for (const x of [-.42, .42]) for (const z of [-.42, .42]) box(RED, .1, 2.2, .1, x, 1.2, z);
  for (const s of [-.41, .41]) { for (const y of [.22, .62, .9, 1.18, 1.46, 1.74, 2.14]) { const h = y < .3 ? .2 : y > 2 ? .24 : .035; box(RED, .8, h, .035, 0, y, s); box(RED, .035, h, .8, s, y, 0); }
    for (const u of [-.14, .14]) { box(RED, .03, 1.9, .03, u, 1.2, s); box(RED, .03, 1.9, .03, s, 1.2, u); } box(WHITE, .6, .1, .02, 0, 2.15, s * 1.05); box(WHITE, .02, .1, .6, s * 1.05, 2.15, 0); }
  box(RED, .98, .1, .98, 0, 2.31, 0); ball(RED, .62, .2, .62, 0, 2.34, 0); });
const shelter = () => proto('shelter', ({ box, cyl }) => { for (const x of [-1.4, 1.4]) for (const z of [-.5, .5]) cyl('#2d3b33', .035, .035, 2.3, x, 1.15, z, 6); box('#3a4144', 3.1, .08, 1.4, 0, 2.34, 0); box('#6f858c', 2.8, 1.5, .03, 0, 1.25, -.52); for (const x of [-1.42, 1.42]) box('#6f858c', .03, 1.5, .7, x, 1.25, -.15); box('#7a5a38', 2.4, .06, .3, 0, .5, -.3); });
const cross = () => proto('cross', ({ box, cyl }) => { const s = '#a89f8c'; cyl('#8d8577', 1.25, 1.35, .25, 0, .12, 0, 8); cyl('#978f80', .9, .95, .25, 0, .37, 0, 8); cyl(s, .55, .6, .3, 0, .64, 0, 8); box(s, .5, .6, .5, 0, 1.08, 0); cyl(s, .11, .18, 2.4, 0, 2.55, 0, 8); box(s, .9, .17, .16, 0, 3.45, 0); box(s, .17, .65, .16, 0, 3.8, 0); });
const fieldGate = metal => proto('gate' + metal, ({ box }) => { const c = metal ? GALV : '#7d6a50', t = metal ? .045 : .09;
  for (const y of [.25, .48, .7, .93, 1.18]) box(c, 3.3, t, .05, 0, y, 0); for (const x of [-1.65, 1.65, 0]) box(c, t, 1.05, .06, x, .72, 0);
  for (const s of [-1, 1]) { box(c, 1.9, t * .8, .04, s * .82, .72, .02, 0, 0, s * .52); box('#55432f', .18, 1.45, .18, s * 1.8, .7, 0); } });
const bale = () => proto('bale', ({ cyl }) => { cyl('#b39a58', .68, .68, 1.2, 0, .66, 0, 12, 0, 0, Math.PI / 2); cyl('#8f7a44', .42, .42, 1.23, 0, .66, 0, 10, 0, 0, Math.PI / 2); });
const trough = () => proto('trough', ({ box }) => { box('#8a8880', 1.8, .12, .6, 0, .26, 0); for (const z of [-.28, .28]) box('#96948b', 1.8, .3, .07, 0, .45, z); for (const x of [-.87, .87]) box('#96948b', .07, .3, .5, x, .45, 0); box('#31454a', 1.66, .02, .5, 0, .54, 0); for (const x of [-.6, .6]) box('#6d6b64', .2, .22, .5, x, .1, 0); });
const cow = v => proto('cow' + v, ({ box, cyl, ball }) => { const w = '#e4e1d8', k = '#161513';
  ball(w, .4, .43, .92, 0, 1.0, 0); ball(w, .32, .34, .4, 0, 1.08, -.55);
  for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, z = -.6 + i * .23 + (rnd(v, i) - .5) * .2; ball(k, .09 + rnd(v, i, 2) * .06, .18 + rnd(v, i, 3) * .14, .18 + rnd(v, i, 4) * .14, s * .325, .95 + rnd(v, i, 5) * .25, z); }
  for (const x of [-.22, .22]) for (const z of [-.6, .6]) { cyl(z > 0 ? w : k, .09, .055, .8, x, .4, z, 6); cyl(k, .065, .07, .08, x, .04, z, 6); }
  const graze = v % 2, hy = graze ? .55 : 1.38, hz = graze ? 1.25 : 1.18; cyl(k, .14, .22, .62, 0, (1.15 + hy) / 2, .92, 7, graze ? 2.3 : .85);
  box(k, .27, .27, .46, 0, hy, hz, graze ? .9 : .25); box(w, .09, .2, .47, 0, hy + .05, hz + .005, graze ? .9 : .25); box('#c59a90', .22, .15, .1, 0, hy - (graze ? .2 : .07), hz + (graze ? .14 : .23));
  for (const x of [-.19, .19]) box(k, .16, .06, .09, x, hy + .13, hz - .14); ball('#d8a8a0', .17, .13, .22, 0, .6, -.45); cyl(k, .025, .025, .75, 0, .95, -.95, 5, .15); });
const sheep = v => proto('sheep' + v, ({ box, cyl, ball }) => { ball('#d8d2c0', .3, .31, .52, 0, .62, 0); ball('#cfc8b4', .24, .24, .26, 0, .68, -.3);
  for (const x of [-.14, .14]) for (const z of [-.28, .28]) cyl('#2b2723', .04, .032, .4, x, .2, z, 5);
  const g = v % 2, y = g ? .36 : .9; cyl('#cfc8b4', .09, .14, .3, 0, (y + .7) / 2, .47, 6, g ? 2.1 : .8); box('#35302b', .15, .17, .27, 0, y, .62, g ? .8 : .2); for (const x of [-.11, .11]) box('#35302b', .1, .04, .06, x, y + .05, .55); });
const horse = v => proto('horse' + v, ({ box, cyl, ball }) => { const c = ['#5a3520', '#2a1d16', '#8a6a48', '#b9b4aa'][v], m = v === 3 ? '#77726a' : '#17110d';
  ball(c, .32, .38, .82, 0, 1.25, 0); ball(c, .3, .36, .34, 0, 1.3, -.5); for (const x of [-.18, .18]) for (const z of [-.55, .55]) { cyl(c, .1, .05, .75, x, .73, z, 6); cyl(c, .048, .048, .4, x, .2, z, 6); cyl(BLACK, .06, .075, .1, x, .05, z, 6); }
  const g = v % 2, y = g ? .55 : 2.05, z = g ? 1.35 : 1.15; cyl(c, .12, .26, .95, 0, (1.4 + y) / 2, .88, 7, g ? 2.2 : .6); box(m, .07, .12, .85, 0, (1.55 + y) / 2, .8, g ? .7 : -.95);
  box(c, .2, .24, .55, 0, y - .05, z + .06, g ? 1.1 : .6); for (const x of [-.08, .08]) box(c, .05, .16, .04, x, y + .14, z - .14); cyl(m, .06, .02, .8, 0, 1.05, -.92, 6, .2); });

const PAINT = ['#b9bdc2', '#1c2430', '#e4e4e0', '#7d1518', '#2a4a7a', '#3c4043', '#101113', '#4d6150'], KINDS = ['hatch', 'estate', 'hatch', '4x4', 'estate', 'van'];
/** Stand-in parked car (nose to -z) until car/models.js is there. */
function boxCar(kind, paint) {
  return proto('car' + kind + paint, ({ add, cyl, box }) => {
    const side = (pts, w, c) => { const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))); add(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: .07, bevelSize: .06, bevelSegments: 1 }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2), c); };
    const tall = kind === 'van' ? .5 : kind === 'suv' ? .18 : 0, back = kind === 'saloon' ? 1.2 : kind === 'hatch' ? 1.75 : 1.95;
    side([[-2.05, .36], [-2, .72], [-1.05, .9], [2, .95], [2.05, .36]], 1.62, paint);
    side([[-1.05, .9], [-.4, 1.4 + tall], [back - .45, 1.42 + tall], [back, .93]], 1.45, kind === 'van' ? paint : '#1d262c');
    box(paint, 1.48, .06, back, 0, 1.46 + tall, (back - .85) / 2); box(paint, 1.6, .5 + tall, .09, 0, 1.15 + tall / 2, .35);
    for (const z of [-1.35, 1.35]) for (const x of [-.8, .8]) { cyl(BLACK, .33, .33, .24, x, .33, z, 14, 0, 0, Math.PI / 2); cyl('#a5a9ac', .2, .2, .26, x, .33, z, 10, 0, 0, Math.PI / 2); }
    for (const x of [-.58, .58]) { box('#e8ecea', .34, .12, .04, x, .66, -2.1); box('#7a0d0d', .26, .16, .04, x, .76, 2.11); }
    box('#e8e8e8', .5, .11, .03, 0, .5, -2.12); box('#e0b414', .5, .11, .03, 0, .55, 2.12);
  });
}

// ---- sign faces (canvas px; 1 px ~ 4-5 mm) ---------------------------------------------------------
const FONT = (px, w = 700) => `${w} ${px}px "Helvetica Neue", Arial, sans-serif`;
const fit = (g, s, x, y, max, px, w) => { g.font = FONT(px, w); g.fillText(s, x, y, max); };
const face = (id, pw, ph, draw) => ({ id, pw, ph, draw });
const rect = (g, w, h, bg, edge) => { g.fillStyle = edge; g.fillRect(0, 0, w, h); g.fillStyle = bg; g.fillRect(4, 4, w - 8, h - 8); };
const nameFace = n => face('n' + n, 320, 64, g => { rect(g, 320, 64, '#f2f2ee', '#222'); g.fillStyle = '#111'; g.textAlign = 'center'; fit(g, n.toUpperCase(), 160, 44, 296, 34); });
const villageFace = n => face('v' + n, 384, 192, g => { rect(g, 384, 192, '#f4f4f0', '#111'); g.fillStyle = '#111'; g.textAlign = 'center'; fit(g, n.toUpperCase(), 192, 90, 360, 54); fit(g, 'Please drive carefully', 192, 148, 350, 30, 500); });
const armFace = lines => face('f' + lines.join(), 320, 64, g => { rect(g, 320, 64, '#f2f2ee', '#222'); g.fillStyle = '#111'; lines.forEach(([n, m], i) => { const y = lines.length > 1 ? 29 + i * 26 : 43, px = lines.length > 1 ? 24 : 32; g.textAlign = 'left'; fit(g, n, 12, y, 240, px); g.textAlign = 'right'; fit(g, m, 308, y, 50, px); }); });
const dirFace = (rows, green) => face('d' + green + rows.join(), 384, 56 + rows.length * 56, g => { const h = 56 + rows.length * 56; rect(g, 384, h, green ? '#00603a' : '#f2f2ee', green ? '#fff' : '#111'); g.textAlign = 'left';
  rows.forEach(([a, n, ref], i) => { const y = 66 + i * 56; g.fillStyle = green ? '#fff' : '#111'; fit(g, a, 14, y, 40, 40); fit(g, n, 62, y, 220, 34); g.fillStyle = green ? '#ffd400' : '#111'; g.textAlign = 'right'; fit(g, ref, 370, y, 90, 32); g.textAlign = 'left'; }); });
const disc = (g, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(64, 64, r, 0, TAU); g.fill(); };
const speedFace = v => face('s' + v, 128, 128, g => { if (v >= 60) { disc(g, 63, '#111'); disc(g, 60, '#fff'); g.strokeStyle = '#111'; g.lineWidth = 17; g.beginPath(); g.moveTo(103, 25); g.lineTo(25, 103); g.stroke(); return; } disc(g, 63, '#c4121a'); disc(g, 49, '#fff'); g.fillStyle = '#111'; g.textAlign = 'center'; fit(g, String(v), 64, 86, 80, 62); });
const tri = (g, pts, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(...pts[0]); g.lineTo(...pts[1]); g.lineTo(...pts[2]); g.fill(); };
const giveWay = face('gw', 128, 112, g => { tri(g, [[0, 2], [128, 2], [64, 112]], '#c4121a'); tri(g, [[19, 13], [109, 13], [64, 91]], '#fff'); g.fillStyle = '#111'; g.textAlign = 'center'; fit(g, 'GIVE', 64, 34, 70, 18); fit(g, 'WAY', 64, 54, 50, 18); });
const chevFace = d => face('c' + d, 128, 128, g => { rect(g, 128, 128, '#111', '#eee'); g.save(); if (d < 0) { g.translate(128, 0); g.scale(-1, 1); } g.fillStyle = '#fff'; g.beginPath(); [[30, 14], [66, 14], [108, 64], [66, 114], [30, 114], [72, 64]].forEach(p => g.lineTo(...p)); g.fill(); g.restore(); });
const busFace = face('bus', 96, 128, g => { rect(g, 96, 128, '#f2f2ee', '#222'); g.fillStyle = '#1f3f8f'; g.fillRect(8, 8, 80, 60); g.fillStyle = '#fff'; g.fillRect(24, 22, 48, 28); g.fillStyle = '#1f3f8f'; g.fillRect(28, 26, 40, 11); g.fillStyle = '#fff'; for (const x of [32, 64]) { g.beginPath(); g.arc(x, 52, 6, 0, TAU); g.fill(); } g.fillStyle = '#111'; g.textAlign = 'center'; fit(g, 'Bus Stop', 48, 100, 84, 20); });
const worksFace = face('works', 128, 112, g => { tri(g, [[64, 0], [128, 112], [0, 112]], '#c4121a'); tri(g, [[64, 22], [109, 100], [19, 100]], '#fff'); g.fillStyle = '#111'; g.textAlign = 'center'; fit(g, '!', 64, 90, 30, 60); });
const plain = shape => face('back' + shape, 32, 32, g => { g.fillStyle = '#777e82'; g.beginPath(); if (shape === 1) g.arc(16, 16, 16, 0, TAU); else if (shape === 2) { g.moveTo(0, 0); g.lineTo(32, 0); g.lineTo(16, 32); } else if (shape === 3) { g.moveTo(16, 0); g.lineTo(32, 32); g.lineTo(0, 32); } else g.rect(0, 0, 32, 32); g.fill(); });

let furnMat, wireMat;
const materials = () => { furnMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, metalness: .08 }); wireMat ||= new THREE.LineBasicMaterial({ color: '#24221f', transparent: true, opacity: .55 }); };

/** Collects one chunk's geometry. */
class Batch {
  constructor() { this.P = []; this.N = []; this.C = []; this.quads = []; this.wires = []; this.faces = new Map(); this.knock = []; }
  get nv() { return this.P.length / 3; }
  /** Stamp a prototype at (x,y,z) with its +z axis along (nx,nz). */
  put(pr, x, y, z, nx = 0, nz = 1) {
    const { p, n, c } = pr, P = this.P, N = this.N, C = this.C;
    for (let i = 0; i < p.length; i += 3) { P.push(x + p[i] * nz + p[i + 2] * nx, y + p[i + 1], z - p[i] * nx + p[i + 2] * nz); N.push(n[i] * nz + n[i + 2] * nx, n[i + 1], -n[i] * nx + n[i + 2] * nz); C.push(c[i], c[i + 1], c[i + 2]); }
  }
  /** Sign panel centred at (x,y,z) facing (nx,nz), w x h metres, with a plain back unless back is another face. */
  sign(f, x, y, z, nx, nz, w, h, shape = 0, back = plain(shape)) {
    for (const [F, s] of [[f, 1], [back, -1]]) { this.faces.set(F.id, F); this.quads.push({ f: F.id, x: x + nx * .012 * s, y, z: z + nz * .012 * s, nx: nx * s, nz: nz * s, w, h }); }
  }
  meshes(shadow) {
    const out = {};
    if (this.P.length) { const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', this.P], ['normal', this.N], ['color', this.C]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); out.furn = new THREE.Mesh(g, furnMat); out.furn.castShadow = shadow; out.furn.receiveShadow = true; }
    if (this.quads.length) {
      const W = 2048, at = new Map(); let x = 0, y = 0, row = 0;
      for (const f of [...this.faces.values()].sort((a, b) => b.ph - a.ph)) { if (x + f.pw > W) { x = 0; y += row + 4; row = 0; } at.set(f.id, { x, y, f }); x += f.pw + 4; row = Math.max(row, f.ph); }
      let H = 64; while (H < y + row) H *= 2;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c2 = cv.getContext('2d');
      for (const s of at.values()) { c2.save(); c2.translate(s.x, s.y); c2.beginPath(); c2.rect(0, 0, s.f.pw, s.f.ph); c2.clip(); s.f.draw(c2); c2.restore(); }
      const pos = [], nor = [], uv = [], idx = [];
      this.quads.forEach((q, i) => { const s = at.get(q.f), rx = q.nz * q.w / 2, rz = -q.nx * q.w / 2;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(q.x + rx * a, q.y + b * q.h / 2, q.z + rz * a); nor.push(q.nx, 0, q.nz); uv.push((s.x + (a > 0 ? s.f.pw - .5 : .5)) / W, 1 - (s.y + (b < 0 ? s.f.ph - .5 : .5)) / H); }
        const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      const m = new THREE.MeshStandardMaterial({ map, roughness: .55, alphaTest: .5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .1 }); m.userData.perChunk = true; out.sign = new THREE.Mesh(g, m); out.sign.receiveShadow = true;
    }
    if (this.wires.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.wires, 3)); out.wire = new THREE.LineSegments(g, wireMat); }
    return out;
  }
}

const world_closed = w => w.closed || [];
export class Props {
  constructor(scene, world) {
    this.name = 'props'; this.scene = scene; this.w = world; this.maxLod = 1; this.items = new Map(); this.falling = []; this.parked = new Map(); this.near = new Map(); this.sig = ''; this.models = null;
    materials();
    const load = carLoaders['../car/models.js']; if (load) load().then(m => { this.models = m; this._dropCars(); }).catch(e => console.warn('props: car models', e.message));
    this._lamps(); this._junctions(); this._places(); this._roadside(); this._points(); this._centre(); this._fields(); this._cars(); this.loose = []; this.vars = [];
    const dents = carLoaders['../car/dents.js']; if (dents) dents().then(m => { this.dents = m; }).catch(() => {});
  }

  _add(x, z, type, o = {}) { const k = key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)); o.type = type; o.x = x; o.z = z; (this.items.get(k) || this.items.set(k, []).get(k)).push(o); }
  /** Spacing filter: false if something of the same group is already within r. */
  _space(group, x, z, r) { const G = 64; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of this.near.get(`${group}:${Math.floor(x / G) + i}:${Math.floor(z / G) + j}`) || []) if ((a - x) ** 2 + (b - z) ** 2 < r * r) return false;
    const k = `${group}:${Math.floor(x / G)}:${Math.floor(z / G)}`; (this.near.get(k) || this.near.set(k, []).get(k)).push([x, z]); return true; }
  _at(e, s) { let i = 0; while (i < e.n - 2 && e.s[i + 1] < s) i++; const L = e.s[i + 1] - e.s[i] || 1, t = Math.min(1, Math.max(0, (s - e.s[i]) / L)), dx = e.x[i + 1] - e.x[i], dz = e.z[i + 1] - e.z[i], l = Math.hypot(dx, dz) || 1; return { x: e.x[i] + dx * t, z: e.z[i] + dz * t, tx: dx / l, tz: dz / l }; }
  /** Point s metres from node ni along edge e, travelling away (d) from it. lx,lz = left of d. */
  _from(e, ni, s) { const fwd = e.a === ni, p = this._at(e, fwd ? s : e.len - s), dx = fwd ? p.tx : -p.tx, dz = fwd ? p.tz : -p.tz; return { x: p.x, z: p.z, dx, dz, lx: dz, lz: -dx }; }
  _off(e) { return e.hw + (hasPavement(e) ? PAVE : 0); }

  _lamps() {
    for (const e of this.w.edges) {
      if (!e.town || rank(e) < 3 || e.bridge) continue; const o = this._off(e) + .35;
      for (let s = 6 + rnd(e.id, 1) * 10, i = 0; s < e.len; s += 30, i++) { const p = this._at(e, s), side = (i + e.id) & 1 ? 1 : -1, x = p.x + p.tz * o * side, z = p.z - p.tx * o * side; if (this._space('lamp', x, z, 21)) this._add(x, z, 'lamp', { nx: -p.tz * side, nz: p.tx * side }); }
    }
  }

  _junctions() {
    const W = this.w;
    W.nodes.forEach((n, ni) => {
      const arms = [...new Set(n.edges)].map(i => W.edges[i]).filter(e => e.a !== e.b && e.len > 4).map(e => { const p = this._from(e, ni, Math.min(9, e.len)); const l = Math.hypot(p.x - n.x, p.z - n.z) || 1; return { e, dx: (p.x - n.x) / l, dz: (p.z - n.z) / l }; });
      if (arms.length < 2) return;
      // speed limit changes along a road
      for (const a of arms) { if (rank(a.e) < 3 || a.e.len < 30) continue; const from = arms.find(b => b !== a && a.dx * b.dx + a.dz * b.dz < -.8 && rank(b.e) >= 3); if (!from || mphOf(from.e) === mphOf(a.e)) continue;
        const p = this._from(a.e, ni, 8), o = this._off(a.e) + .4, x = p.x + p.lx * o, z = p.z + p.lz * o; if (this._space('speed' + mphOf(a.e), x, z, 70)) this._add(x, z, 'speed', { v: mphOf(a.e), nx: -p.dx, nz: -p.dz }); }
      if (arms.length < 3) return;
      // street name plates where each named street leaves a junction
      for (const a of arms) { const e = a.e; if (!e.name || arms.every(b => b === a || b.e.name === e.name) || e.len < 12) continue;
        const cut = Math.max(...arms.filter(b => b !== a).map(b => b.e.hw)) + 4.5, p = this._from(e, ni, Math.min(cut, e.len * .7)); if (this._space('nm' + e.name, p.x, p.z, 45)) this._add(p.x + p.lx * (this._off(e) + .35), p.z + p.lz * (this._off(e) + .35), 'name', { n: e.name, hw: e.hw, o: this._off(e), px: p.x, pz: p.z, dx: p.dx, dz: p.dz }); }
      const max = Math.max(...arms.map(a => rank(a.e)));
      // give way
      for (const a of arms) { const e = a.e, r = rank(e); if (r < 3 || r >= max || (e.town && max < 6) || e.len < 20 || e.oneway) continue; const p = this._from(e, ni, 11), o = this._off(e) + .45; // driver heads towards the node: their left is our right
        const x = p.x - p.lx * o, z = p.z - p.lz * o; if (this._space('gw', x, z, 25)) this._add(x, z, 'giveway', { nx: p.dx, nz: p.dz }); }
      // advance direction signs for numbered roads
      if (arms.some(a => /^[AB]\d/.test(a.e.ref))) for (const a of arms) { const e = a.e; if (rank(e) < 3 || e.len < 60 || e.town) continue;
        const p = this._from(e, ni, Math.min(85, e.len * .8)), rows = []; let green = false;
        for (const b of arms) { if (b === a || rank(b.e) < 3) continue; const turn = -p.dx * b.dz + p.dz * b.dx, t = turn > .5 ? '→' : turn < -.5 ? '←' : '↑', pl = this._placeToward(n.x, n.z, b.dx, b.dz)[0], ref = b.e.ref.split(';')[0]; if (!pl || rows.some(r => r[0] === t)) continue; rows.push([t, pl.n, /^[AB]/.test(ref) ? ref : '']); if (/^A(30|303|356)$/.test(ref)) green = true; }
        if (rows.length < 2) continue; const o = this._off(e) + 1.5, x = p.x - p.lx * o, z = p.z - p.lz * o; if (this._space('dir', x, z, 90)) this._add(x, z, 'dir', { rows, green, nx: p.dx, nz: p.dz }); }
      // fingerposts at country junctions
      const c = arms.filter(a => rank(a.e) >= 3 && !a.e.town);
      if (c.length >= 3 && max < 7 && this._space('finger', n.x, n.z, 120)) {
        const boards = [], used = new Set();
        for (const a of c) { const lines = this._placeToward(n.x, n.z, a.dx, a.dz).filter(p => !used.has(p.n)).slice(0, 2).map(p => { used.add(p.n); const q = Math.max(1, Math.round(Math.hypot(p.x - n.x, p.z - n.z) * 1.2 / 1609 * 4)); return [p.n, (Math.floor(q / 4) || '') + ['', '¼', '½', '¾'][q % 4]]; }); if (lines.length) boards.push({ lines, dx: a.dx, dz: a.dz }); }
        if (boards.length) this._add(n.x, n.z, 'finger', { boards, arms: arms.map(a => [a.dx, a.dz]) });
      }
    });
  }

  _placeToward(x, z, dx, dz) {
    return this.w.meta.places.map(p => { const l = Math.hypot(p.x - x, p.z - z); return { p, l, c: ((p.x - x) * dx + (p.z - z) * dz) / (l || 1) }; }).filter(q => q.l > 350 && q.l < 9000 && q.c > .72).sort((a, b) => a.l * (2 - a.c) - b.l * (2 - b.c)).map(q => q.p);
  }

  _places() {
    for (const pl of this.w.meta.places) {
      const R = pl.k === 'town' ? 1150 : pl.k === 'village' ? 420 : 230;
      for (const e of this.w.edges) { if (rank(e) < 3 || e.cls === 'residential' || e.bridge) continue;
        for (let i = 1; i < e.n; i++) { const d0 = Math.hypot(e.x[i - 1] - pl.x, e.z[i - 1] - pl.z), d1 = Math.hypot(e.x[i] - pl.x, e.z[i] - pl.z); if ((d0 - R) * (d1 - R) >= 0) continue;
          const p = this._at(e, e.s[i]), s = d0 > d1 ? 1 : -1, dx = p.tx * s, dz = p.tz * s, o = this._off(e) + .9, x = p.x + dz * o, z = p.z - dx * o;
          if (this._space('v' + pl.n, x, z, 120)) this._add(x, z, 'village', { n: pl.n, nx: -dx, nz: -dz }); } }
    }
  }

  _roadside() {
    for (const e of this.w.edges) {
      if (e.bridge) continue; const r = rank(e), id = e.id, o = this._off(e);
      // chevrons on tight country bends
      if (!e.town && r >= 3 && e.surf === 'asphalt') for (let s = 14; s < e.len - 14; s += 6) { const a = this._at(e, s - 12), b = this._at(e, s + 12), turn = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
        if (Math.abs(turn) < .75) continue; const m = this._at(e, s); if (!this._space('chev', m.x, m.z, 60)) continue; const t = Math.sign(turn);
        for (const k of [-7, 0, 7]) { const q = this._at(e, s + k), off = o + .9; this._add(q.x + q.tz * off * t, q.z - q.tx * off * t, 'chevron', { nx: -q.tx, nz: -q.tz, t }); } }
      // telegraph poles: lanes, and some estate streets
      const estate = e.town && e.cls === 'residential' && (rnd(hash(e.name), 3) < .4 || e.name === 'Barn Close'), lane = !e.town && (e.cls === 'unclassified' || e.cls === 'tertiary') && rnd(hash(e.name) || id, 5) < .65;
      if ((estate || lane) && e.len > 40) { let prev = null; for (let s = 10; s < e.len; s += estate ? 34 : 42) { const p = this._at(e, s), off = o + (estate ? .45 : 1.4), sd = e.name === 'Barn Close' && p.tz < 0 ? -1 : 1, x = p.x - p.tz * off * sd, z = p.z + p.tx * off * sd; if (OPENINGS.some(q => Math.hypot(q[0] - x, q[1] - z) < q[2] + 1) || !this._space('pole', x, z, 20)) { prev = null; continue; } this._add(x, z, 'pole', { nx: p.tx, nz: p.tz, prev }); prev = [x, z, p.tx, p.tz]; } }
      // ironwork in town streets
      if (e.town && r >= 3 && e.surf === 'asphalt') for (let s = 8 + rnd(id, 2) * 15, i = 0; s < e.len - 6; s += 23, i++) { const p = this._at(e, s), side = i & 1 ? 1 : -1; const lat = (e.hw - .24) * side; this._add(p.x + p.tz * lat, p.z - p.tx * lat, 'drain', { nx: p.tx, nz: p.tz });
        if (rnd(id, i, 4) < .5) { const m = -e.hw * (.25 + rnd(id, i, 5) * .4) * side; this._add(p.x + p.tz * m + p.tx * 7, p.z - p.tx * m + p.tz * 7, 'manhole', { nx: p.tx, nz: p.tz }); } }
      // bus stops on the through roads
      if (e.town && r >= 4) for (let s = 30; s < e.len - 10; s += 60) { const p = this._at(e, s), side = (id & 1) ? 1 : -1, off = o + .4, x = p.x + p.tz * off * side, z = p.z - p.tx * off * side; if (this._space('bus', p.x, p.z, 380)) this._add(x, z, 'busstop', { nx: -p.tz * side, nz: p.tx * side, dx: p.tx, dz: p.tz, shelter: rnd(id, 7) < .5, hw: e.hw }); }
      // bollards along pedestrian ways
      if (e.cls === 'pedestrian' && e.town) for (let s = 2; s < e.len - 2; s += 3) { const p = this._at(e, s); for (const side of [-1, 1]) this._add(p.x + p.tz * (e.hw + .35) * side, p.z - p.tx * (e.hw + .35) * side, 'bollard'); }
      // the odd set of road works, coned off on the verge
      if (r >= 3 && e.len > 90 && rnd(id, 11) < .012) { const s0 = 20 + rnd(id, 12) * (e.len - 60); for (let i = 0; i < 7; i++) { const p = this._at(e, s0 + i * 2.5); this._add(p.x + p.tz * (e.hw + .35), p.z - p.tx * (e.hw + .35), 'cone'); }
        const p = this._at(e, s0 - 9); this._add(p.x + p.tz * (o + .5), p.z - p.tx * (o + .5), 'works', { nx: -p.tx, nz: -p.tz }); }
    }
  }

  _points() {
    for (const l of this.w.pointsByChunk.values()) for (const p of l) {
      if (p.k === 'post_box' || p.k === 'telephone_box' || p.k === 'bench' || p.k === 'memorial' || p.k === 'gate') this._add(p.x, p.z, p.k);
      else if (p.k === 'pub' || p.k === 'shop' || p.k === 'cafe') { if (rnd(p.x * 10, p.z * 10) < .5 && this._space('bin', p.x, p.z, 25)) this._add(p.x, p.z, 'bin', { seek: true }); }
    }
  }

  /** Town centre, placed from the street pictures. */
  _centre() {
    const put = (what, x, z, nx = 0, nz = 1, r = .2) => this._add(x, z, 'furn', { what, nx, nz, r }), kerb = (what, x, z, off = .35, r) => { let b = null; for (const q of this.w.roadsNear(x, z)) if (q.e.cls !== 'pedestrian' && (!b || q.d < b.d)) b = q; if (!b || b.d < .1) return; const e = b.e, px = e.x[b.i] + (e.x[b.i + 1] - e.x[b.i]) * b.t, pz = e.z[b.i] + (e.z[b.i + 1] - e.z[b.i]) * b.t, nx = (x - px) / b.d, nz = (z - pz) / b.d, o = e.hw + off; put(what, px + nx * o, pz + nz * o, -nx, -nz, r); };
    put(bed, 32.2, -92, .12, 1, 0); this._add(35.6, -92.3, 'dir', { rows: [['←', 'Yeovil', 'A30'], ['→', 'Chard', 'A30'], ['↑', 'Lyme Regis', 'A356']], green: false, nx: 1, nz: 0, tight: true }); // flower beds between Church Street and Market Street
    for (const z of [-13.4, -6.6]) for (const x of [40, 48]) kerb(signal, x, z, .4); // the crossing
    for (let z = -76; z < -36; z += 2.4) kerb(bollard, 34, z, .28); for (let z = 48; z < 60; z += 2.4) kerb(bollard, 52, z, .28);
    for (const [x, z] of [[51, -17.4], [59, -17.1], [68, -16.7], [76, -16.3]]) put(pavementTree, x, z, 0, 1, .5); for (const [x, z] of [[55, -17.2], [63.5, -17], [72, -16.6]]) put(bench, x, z, 0, -1, .5); for (const x of [53, 66]) put(oldLamp, x, -21.3, 0, 1, .12); put(bin, 57.4, -21.3, 0, 1, .3); // George precinct
    put(phoneBox, 72.8, -146.8, .85, .5, .6); put(bench, 66.5, -141.5, 0, 1, .5); put(bench, 63, -140.5, 0, 1, .5); for (const [x, z] of [[111, 97.2], [77, -128.3]]) put(keepLeft, x, z, .85, .5, .35);
    const row = (ax, az, bx, bz) => { const l = Math.hypot(bx - ax, bz - az), n = Math.floor(l / 6.3); for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; let b = null; for (const q of this.w.roadsNear(x, z)) if (!q.e.bridge && q.e.cls !== 'pedestrian' && q.e.cls !== 'service' && (!b || q.d < b.d)) b = q; if (!b || rnd(x * 10, z * 10, 44) > .74) continue; const e = b.e, s = e.s[b.i] + b.t * (e.s[b.i + 1] - e.s[b.i]), end = [[e.a, s], [e.b, e.len - s]].some(([nd, d]) => d < 10 && this.w.nodes[nd].edges.length > 2); if (end) continue;
      const p = this._at(e, s), sd = (x - p.x) * p.tz - (z - p.z) * p.tx > 0 ? 1 : -1, lat = Math.max(e.hw - 1, 5.15 - e.hw) * sd, X = p.x + p.tz * lat, Z = p.z - p.tx * lat, f = e.oneway || -sd; if (this._space('car', X, Z, 5.8)) this._add(X, Z, 'car', { dx: p.tx * f, dz: p.tz * f, v: (rnd(x * 10, z * 10, 41) * 12) | 0, kerb: e.id }); } };
    row(48, 1, 49, 41); row(-20, 76, -86, 71); row(-88, 71, -170, 60.6); row(54, -122, 49, -160); row(83, -144, 69, -168); row(34, 4, 38, 38);
  }

  _fields() {
    for (const a of this.w.areas) {
      const sx = a.x1 - a.x0, sz = a.z1 - a.z0; if ((a.kind !== 'meadow' && a.kind !== 'crop') || sx * sz < 2500) continue;
      const r = rnd(a.id, 21), kind = a.kind === 'crop' ? (r < .07 ? 'bale' : null) : r < .16 ? 'cow' : r < .38 ? 'sheep' : r < .45 ? 'bale' : null; if (!kind) continue;
      const want = Math.min(kind === 'sheep' ? 16 : 9, 3 + (sx * sz / 2500 | 0)), hx = a.x0 + sx * (.25 + .5 * rnd(a.id, 22)), hz = a.z0 + sz * (.25 + .5 * rnd(a.id, 23)), spread = Math.min(90, Math.max(sx, sz) * .6);
      let n = 0; for (let i = 0; i < want * 6 && n < want; i++) { const x = hx + (rnd(a.id, i, 1) - .5) * spread, z = hz + (rnd(a.id, i, 2) - .5) * spread; if (!inside(a.p, x, z) || !this._space('beast', x, z, 3)) continue; this._add(x, z, kind, { yaw: rnd(a.id, i, 3) * TAU, v: i & 3 }); n++; }
      if (kind !== 'bale' && inside(a.p, hx, hz)) this._add(hx + 2, hz, 'trough', { yaw: rnd(a.id, 24) * TAU });
    }
    HORSES.forEach(([x, z, yaw], i) => this._add(x, z, 'horse', { yaw, v: i & 3 }));
  }

  _cars() {
    const car = (x, z, dx, dz, seed, o) => this._add(x, z, 'car', { dx, dz, v: (rnd(seed, 41) * 12) | 0, ...o });
    for (const e of this.w.edges) { if (e.cls !== 'residential' || !e.town || e.ref || e.bridge || e.surf !== 'asphalt' || e.len < 30) continue;
      const n = Math.floor(e.len / 100 * rnd(e.id, 42) * 3 + rnd(e.id, 43)), side = rnd(hash(e.name), 44) < .5 ? -1 : 1;
      for (let i = 0; i < n; i++) { const p = this._at(e, 12 + (e.len - 24) * (i + rnd(e.id, i, 45) * .8) / n), s = rnd(e.id, i, 46) < .2 ? -side : side, lat = Math.max(e.hw - 1, 5.15 - e.hw) * s;
        const x = p.x + p.tz * lat, z = p.z - p.tx * lat; if (this._space('car', x, z, 7)) car(x, z, -p.tx * s, -p.tz * s, e.id * 8 + i, { kerb: e.id }); } }
    for (const a of this.w.areas) { if (a.kind !== 'carpark') continue;
      let best = 0, ux = 1, uz = 0; const p = a.p; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], l = Math.hypot(dx, dz); if (l > best) { best = l; ux = dx / l; uz = dz / l; } }
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < p.length; i += 2) { const u = p[i] * ux + p[i + 1] * uz, v = -p[i] * uz + p[i + 1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      let n = 0; for (let v = v0 + 2.8, r = 0; v < v1 - 2.3 && n < 24; v += r++ & 1 ? 11 : 4.8) for (let u = u0 + 1.8; u < u1 - 1.2; u += 2.6) { const x = u * ux - v * uz, z = u * uz + v * ux, seed = a.id * 997 + r * 61 + (u - u0 | 0); if (rnd(seed, 47) > .42 || !inside(p, x, z)) continue; const s = r & 1 ? 1 : -1; car(x, z, -uz * s, ux * s, seed, {}); n++; } }
  }

  // ---- building a chunk ---------------------------------------------------------------------------
  /** Metres of free space beyond the nearest road edge + pavement. */
  _clear(x, z, skip = -1) { let k = 99; for (const r of this.w.roadsNear(x, z)) if (r.e.id !== skip) k = Math.min(k, r.d - this._off(r.e)); return k; }
  /** Nearest road: unit vector towards it and clearance, or null. */
  _road(x, z) { let best = null, k = 99; for (const r of this.w.roadsNear(x, z)) { const c = r.d - this._off(r.e); if (c < k) { k = c; best = r; } } if (!best) return null; const e = best.e, i = best.i, px = e.x[i] + (e.x[i + 1] - e.x[i]) * best.t, pz = e.z[i] + (e.z[i + 1] - e.z[i]) * best.t, l = Math.hypot(px - x, pz - z) || 1; return { k, nx: (px - x) / l, nz: (pz - z) / l }; }
  /** Move a mapped point back off the road/pavement; null if it cannot be. */
  _nudge(x, z, m) { for (let i = 0; i < 4; i++) { const r = this._road(x, z); if (!r || r.k >= m) return { x, z, r }; x -= r.nx * (m - r.k + .05); z -= r.nz * (m - r.k + .05); } return null; }

  * build(c, world) {
    const items = this.items.get(c.key); if (!items) return;
    const B = new Batch(), blds = [], cars = [], far = c.lod > 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of world.bldByChunk.get(key(c.cx + i, c.cz + j)) || []) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); z0 = Math.min(z0, b.p[k + 1]); z1 = Math.max(z1, b.p[k + 1]); } blds.push({ p: b.p, x0, x1, z0, z1 }); }
    const built = (x, z) => blds.some(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inside(b.p, x, z));
    const free = (x, z, m = .2) => this._clear(x, z) >= m && !built(x, z);
    const Y = (x, z) => world.heightAt(x, z);
    /** Stamp something that can be knocked flying. */
    const prop = (x, y, z, r, draw) => { const v0 = B.nv, q0 = B.quads.length; draw(); const rec = { x, y, z, v0, v1: B.nv, q0, q1: B.quads.length, dead: false }; B.knock.push(rec); c.addCircle(x, z, r, 'prop', y + 1.2, { hit: (vx, vz) => this._hit(c, rec, vx, vz) }); };
    /** The same for something long (gate, shelter): a line that gives way, with a few splinters. */
    const fell = (ax, az, bx, bz, x, z, h, draw, color) => { const y = Y(x, z), v0 = B.nv; draw(); const rec = { x, y, z, v0, v1: B.nv, q0: 0, q1: 0, dead: false }; c.addSegment(ax, az, bx, bz, 'fence', y + h, { hit: (vx, vz) => { if (rec.dead) return; this._hit(c, rec, vx, vz); for (let i = 0; i < 4; i++) { const t = (i + .5) / 4; Debris.main?.add(ax + (bx - ax) * t, y + h * .6, az + (bz - az) * t, [.5, .08, .04], t * 3, vx * .6, 2, vz * .6, color); } } }); };
    const solid = (x, z, r, top) => c.addCircle(x, z, r, 'wall', top);
    const signPost = (it, f, w, h, hgt, shape, posts = 1) => { if (!it.tight && !free(it.x, it.z)) return; const y = Y(it.x, it.z), rx = it.nz, rz = -it.nx;
      prop(it.x, y, it.z, .12, () => { for (let i = 0; i < posts; i++) { const u = posts > 1 ? (i - .5) * w * .7 : 0; B.put(post(1), it.x + rx * u - it.nx * .05, y, it.z + rz * u - it.nz * .05); this._stretch(B, hgt + h * .3); } B.sign(f, it.x, y + hgt + h / 2, it.z, it.nx, it.nz, w, h, shape); }); };
    let t0 = performance.now();
    for (const it of items) {
      if (performance.now() - t0 > 2) { yield; t0 = performance.now(); }
      const { x, z, type } = it;
      if (type === 'lamp') { if (!free(x, z)) continue; const y = Y(x, z), old = Math.hypot(x - 45, z + 50) < 170; prop(x, y, z, .12, () => B.put(old ? oldLamp() : lamp(), x, y, z, it.nx, it.nz)); continue; }
      if (type === 'furn') { if (far && it.r < .5 || this._edgeGap(x, z) < .1 && it.what !== keepLeft || built(x, z)) continue; const y = Y(x, z), draw = () => B.put(it.what(), x, y, z, it.nx, it.nz); it.r ? prop(x, y, z, it.r, draw) : draw(); continue; }
      if (type === 'pole') { if (!free(x, z)) continue; const y = Y(x, z); B.put(pole(), x, y, z, it.nx, it.nz); solid(x, z, .15, y + 8);
        const q = it.prev; if (!far && q && free(q[0], q[1]) && Math.hypot(q[0] - x, q[1] - z) < 55) { const y0 = Y(q[0], q[1]); for (const u of [-.4, .4]) { let a = null; for (let i = 0; i <= 6; i++) { const t = i / 6, b = [(q[0] + q[3] * u) * (1 - t) + (x + it.nz * u) * t, (y0 * (1 - t) + y * t) + 7.93 - .9 * t * (1 - t), (q[1] - q[2] * u) * (1 - t) + (z - it.nx * u) * t]; if (a) B.wires.push(...a, ...b); a = b; } } }
        continue; }
      if (far) continue;
      switch (type) {
        case 'name': {
          const f = nameFace(it.n), w = 1.15, h = .23;
          if (free(x, z, .15)) { const s = it.hw, nx = -it.dx + (it.px - x) * .35, nz = -it.dz + (it.pz - z) * .35, l = Math.hypot(nx, nz) || 1; signPost({ x, z, nx: nx / l, nz: nz / l }, f, w, h, .7, 0, 2); break; }
          // no room for posts: screw the plate to the house front
          const lx = it.dz, lz = -it.dx; for (let o = it.hw + .2; o < it.o + 2.5; o += .15) { const wx = it.px + lx * o, wz = it.pz + lz * o; if (!built(wx, wz)) continue; const q = o - .17, px = it.px + lx * q, pz = it.pz + lz * q; if (this._clear(px, pz) > -.1) B.sign(f, px, Y(px, pz) + 2.3, pz, -lx, -lz, w, h); break; }
          break; }
        case 'village': signPost(it, villageFace(it.n), 1.5, .75, .9, 0, 2); break;
        case 'speed': signPost(it, speedFace(it.v), .6, .6, 1.5, 1); break;
        case 'giveway': signPost(it, giveWay, .75, .66, 1.5, 2); break;
        case 'works': signPost(it, worksFace, .75, .66, .5, 3); break;
        case 'dir': { if (it.tight ? built(x, z) || this._edgeGap(x, z) < .3 : !free(x, z, .9)) break; const h = .25 + it.rows.length * .25; signPost(it, dirFace(it.rows, it.green), 1.75, h, 1.5, 0, 2); break; }
        case 'chevron': { if (!free(x, z, .3)) break; const y = Y(x, z); prop(x, y, z, .15, () => { B.put(post(1), x, y, z); this._stretch(B, .7); B.sign(chevFace(it.t), x, y + .95, z, it.nx, it.nz, .6, .6, 0, chevFace(-it.t)); }); break; }
        case 'finger': {
          let at = null; const A = it.arms.map(a => Math.atan2(a[1], a[0])).sort((p, q) => p - q);
          for (let r = 4; r < 16 && !at; r += .6) for (let i = 0; i < A.length && !at; i++) { const next = i + 1 < A.length ? A[i + 1] : A[0] + TAU, m = (A[i] + next) / 2, px = x + Math.cos(m) * r, pz = z + Math.sin(m) * r; if (free(px, pz, .45)) at = [px, pz]; }
          if (!at) break; const [px, pz] = at, y = Y(px, pz); const hung = () => { B.put(woodPost(), px, y, pz);
          it.boards.forEach((b, i) => { const h = b.lines.length > 1 ? .3 : .22, f = armFace(b.lines), yy = y + 2.5 - i * .32, cx = px + b.dx * .68, cz = pz + b.dz * .68; B.faces.set(f.id, f); // text reads correctly on both sides
            B.quads.push({ f: f.id, x: cx - b.dz * .012, y: yy, z: cz + b.dx * .012, nx: -b.dz, nz: b.dx, w: 1.2, h }, { f: f.id, x: cx + b.dz * .012, y: yy, z: cz - b.dx * .012, nx: b.dz, nz: -b.dx, w: 1.2, h }); }); }; prop(px, y, pz, .1, hung);
          break; }
        case 'busstop': { if (!free(x, z, .15)) break; signPost({ x, z, nx: -it.dx, nz: -it.dz }, busFace, .34, .45, 2.1, 0);
          if (it.shelter) { const sx = x + it.dx * 3 - it.nx * .65, sz = z + it.dz * 3 - it.nz * .65; if ([-1.6, 0, 1.6].every(u => [-.7, .7].every(v => free(sx + it.nz * u + it.nx * v, sz - it.nx * u + it.nz * v, .02)))) fell(sx + it.nz * 1.5 - it.nx * .3, sz - it.nx * 1.5 - it.nz * .3, sx - it.nz * 1.5 - it.nx * .3, sz + it.nx * 1.5 - it.nz * .3, sx, sz, 2.3, () => B.put(shelter(), sx, Y(sx, sz), sz, it.nx, it.nz), '#6f858c'); } break; }
        case 'post_box': case 'telephone_box': case 'bench': case 'memorial': {
          const rad = type === 'memorial' ? 1.3 : type === 'bench' ? .8 : type === 'telephone_box' ? .65 : .3, q = this._nudge(x, z, rad + .1); if (!q || built(q.x, q.z)) break;
          const y = Y(q.x, q.z), nx = q.r?.nx ?? 0, nz = q.r?.nz ?? 1, draw = () => B.put((type === 'memorial' ? cross : type === 'bench' ? bench : type === 'telephone_box' ? phoneBox : pillarBox)(), q.x, y, q.z, nx, nz); if (type === 'memorial') { draw(); solid(q.x, q.z, rad, y + 2); } else prop(q.x, y, q.z, type === 'bench' ? .5 : rad, draw);
          if (type === 'bench' && this._clear(q.x + nz * 1.3, q.z - nx * 1.3) > .35) { const bx = q.x + nz * 1.3, bz = q.z - nx * 1.3; if (!built(bx, bz)) prop(bx, Y(bx, bz), bz, .3, () => B.put(bin(), bx, Y(bx, bz), bz)); }
          break; }
        case 'bin': { const q = this._nudge(x, z, .35); if (q && q.r && !built(q.x, q.z)) { const y = Y(q.x, q.z); prop(q.x, y, q.z, .3, () => B.put(bin(), q.x, y, q.z)); } break; }
        case 'cone': if (!built(x, z) && this._edgeGap(x, z) > .15) { const y = Y(x, z); prop(x, y, z, .2, () => B.put(cone(), x, y, z)); } break;
        case 'bollard': if (this._edgeGap(x, z) > .15 && !built(x, z)) { const y = Y(x, z); prop(x, y, z, .1, () => B.put(bollard(), x, y, z)); } break;
        case 'gate': {
          if (!free(x, z, .6)) break; const r = this._road(x, z), nx = r?.nx ?? 0, nz = r?.nz ?? 1, rx = nz, rz = -nx; if (![-1.8, 1.8].every(u => free(x + rx * u, z + rz * u, .2))) break;
          const y = Y(x, z), metal = rnd(x * 7, z * 3) < .6; fell(x - rx * 1.8, z - rz * 1.8, x + rx * 1.8, z + rz * 1.8, x, z, 1.3, () => B.put(fieldGate(metal), x, y, z, nx, nz), metal ? GALV : '#7d6a50'); break; }
        case 'drain': case 'manhole': { if (built(x, z)) break; const y = Y(x, z) + .016; B.put(type === 'drain' ? proto('drain', ({ box }) => { box('#1b1b1a', .3, .008, .46, 0, 0, 0); for (let i = -2; i <= 2; i++) box('#4a4845', .26, .012, .035, 0, 0, i * .08); }) : proto('manhole', ({ cyl }) => { cyl('#3d3b38', .34, .34, .008, 0, 0, 0, 14); cyl('#2a2927', .27, .27, .012, 0, 0, 0, 14); }), x, y, z, it.nx, it.nz); break; }
        case 'cow': case 'sheep': case 'horse': case 'bale': case 'trough': {
          if (!free(x, z, 3)) break; const y = world.terrainY(x, z), nx = Math.sin(it.yaw), nz = Math.cos(it.yaw);
          B.put(type === 'cow' ? cow(it.v) : type === 'sheep' ? sheep(it.v & 1) : type === 'horse' ? horse(it.v) : type === 'bale' ? bale() : trough(), x, y - .03, z, nx, nz); solid(x, z, type === 'sheep' ? .45 : .8, y + 1.5); break; }
        case 'car': {
          if (it.gone || it.kerb !== undefined && world.closed?.has(it.kerb)) break; // already rammed, or the road is closed for the rally
          const { dx, dz } = it, rx = -dz, rz = dx, corners = [[-.95, -2.15], [.95, -2.15], [.95, 2.15], [-.95, 2.15]].map(([u, v]) => [x + rx * u + dx * v, z + rz * u + dz * v]);
          const skip = it.kerb ?? -1; if (built(x, z) || corners.some(([a, b]) => built(a, b) || this._clear(a, b, skip) < (it.kerb === undefined ? -1.6 : -1.7))) break;
          if (it.kerb === undefined && corners.some(([a, b]) => this._edgeGap(a, b) < .2)) break;
          const ya = Y(x + dx * 1.35, z + dz * 1.35), yb = Y(x - dx * 1.35, z - dz * 1.35), yl = Y(x + rx * .75, z + rz * .75), yr = Y(x - rx * .75, z - rz * .75);
          const a = { x, y: (ya + yb) / 2, z, dx, dz, v: it.v, pitch: Math.atan2(ya - yb, 2.7), roll: Math.atan2(yl - yr, 1.5), it }, ref = { hit: (vx, vz) => this._free(c, a, vx, vz) }; cars.push(a);
          for (let i = 0; i < 4; i++) c.addSegment(...corners[i], ...corners[(i + 1) % 4], 'car', ya + 1.6, ref); break; }
      }
    }
    const m = B.meshes(!far); for (const o of Object.values(m)) c.group.add(o);
    c.group.userData.props = m; B.P = B.N = B.C = null; c.props = m;
    if (cars.length) this.parked.set(c, cars);
  }

  _edgeGap(x, z) { let k = 99; for (const r of this.w.roadsNear(x, z)) if (r.e.cls !== 'pedestrian') k = Math.min(k, r.d - r.e.hw); return k; }
  /** Scale the height of the last 1 m post stamped. */
  _stretch(B, h) { const n = post(1).p.length, P = B.P, o = P.length - n; let lo = Infinity; for (let i = o + 1; i < P.length; i += 3) lo = Math.min(lo, P[i]); for (let i = o + 1; i < P.length; i += 3) P[i] = lo + (P[i] - lo) * h; }

  // ---- knocked over -------------------------------------------------------------------------------
  _hit(c, rec, vx, vz) {
    const m = c.props; if (rec.dead || !m) return; rec.dead = true; const g = new THREE.Group(); g.position.set(rec.x, rec.y + .4, rec.z);
    const cut = (mesh, from, to) => { if (!mesh || to <= from) return; const src = mesh.geometry, geo = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(src.attributes)) geo.setAttribute(k, new THREE.BufferAttribute(a.array.slice(from * a.itemSize, to * a.itemSize), a.itemSize));
      if (src.index) geo.setIndex(Array.from(src.index.array.slice(from / 4 * 6, to / 4 * 6), i => i - from)); geo.translate(-rec.x, -rec.y - .4, -rec.z);
      const piece = new THREE.Mesh(geo, mesh.material); piece.castShadow = true; g.add(piece); const P = src.attributes.position; for (let i = from; i < to; i++) P.setXYZ(i, rec.x, rec.y - 5, rec.z); P.addUpdateRange(from * 3, (to - from) * 3); P.needsUpdate = true; };
    cut(m.furn, rec.v0, rec.v1); cut(m.sign, rec.q0 * 4, rec.q1 * 4); c.group.add(g);
    const sp = Math.hypot(vx, vz) || 1;
    this.falling.push({ c, g, x: vx * .75, y: 1.5 + Math.min(sp, 30) * .15, z: vz * .75, axis: new THREE.Vector3(vz / sp, 0, -vx / sp), w: Math.min(11, 3 + sp * .35), a: 0, floor: rec.y + .12, t: 0 });
  }

  /** After world.closed changes: rebuild just the streamed chunks whose parked cars come or go. */
  refreshCars(chunks) { this.chunks = chunks; for (const l of this.loose) this._scrap(l); this.loose = []; for (const it of this.gone || []) { it.gone = false; const c = chunks.live.get(key(Math.floor(it.x / CHUNK), Math.floor(it.z / CHUNK))); if (c) c.lod = -1; } this.gone = []; const now = new Set(world_closed(this.w)), old = this.closed || new Set(); this.closed = now; for (const c of chunks.live.values()) if ((this.items.get(c.key) || []).some(o => o.type === 'car' && o.kerb !== undefined && now.has(o.kerb) !== old.has(o.kerb))) c.lod = -1; }
  drop(c) { this.parked.delete(c); this.falling = this.falling.filter(f => f.c !== c); c.props = null; }

  animate(t, dt, camera) {
    for (const f of this.falling) {
      if (f.t > 4) continue; f.t += dt; const p = f.g.position; f.y -= 9.81 * dt; p.x += f.x * dt; p.y += f.y * dt; p.z += f.z * dt;
      const down = p.y <= f.floor; if (down) { p.y = f.floor; f.y = f.y < -2 ? -f.y * .3 : 0; const k = Math.exp(-4 * dt); f.x *= k; f.z *= k; f.w *= k; }
      // tumble, then settle flat
      f.a += f.w * dt; if (down && f.w < 6) { const rest = (Math.round(f.a / Math.PI - .5) + .5) * Math.PI; f.a += (rest - f.a) * Math.min(1, dt * 7); }
      f.g.quaternion.setFromAxisAngle(f.axis, f.a);
    }
    for (const l of this.loose) this._slide(l, dt, t);
    this._parked(camera);
  }

  // ---- rammed parked cars ---------------------------------------------------------------------------
  _model(v) { return this.vars[v] ||= this._variant(v); }
  /** Turns a parked car into a loose body. */
  _free(c, a, vx, vz) {
    if (a.it.gone) return; a.it.gone = true; (this.gone ||= []).push(a.it); const cars = this.parked.get(c), k = cars ? cars.indexOf(a) : -1; if (k >= 0) cars.splice(k, 1); this.sig = '';
    if (this.loose.length >= 12) this._scrap(this.loose.shift()); const m = this._model(a.v), g = m.geometry; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox, wid = Math.min(2, b.max.x - b.min.x), len = b.max.z - b.min.z, mass = KINDS[a.v % KINDS.length] === 'van' ? 1900 : 1300;
    const mesh = new THREE.Mesh(g, m.material); mesh.castShadow = mesh.receiveShadow = true; mesh.rotation.order = 'YXZ'; mesh.userData.shared = true; this.scene.add(mesh);
    const l = { s: { x: a.x, y: a.y, z: a.z, yaw: Math.atan2(a.dx, -a.dz), vx: 0, vz: 0, w: 0 }, T: { wid, len, m: mass, Iz: mass * (wid * wid + len * len) / 12 * 1.1 }, mesh, lift: m.lift, pitch: a.pitch, roll: a.roll, own: false, still: 0, alarm: rnd(a.x * 10, a.z * 10, 9) < .45 ? 9 : 0,
      _hit: (kind, x, y, z, nx, nz, speed, hit) => { l.still = 0; if (hit < .06) return; const D = this.dents; if (!D?.dentGeometry) return; if (!l.own) { l.own = true; mesh.geometry = mesh.geometry.clone(); mesh.geometry.userData = {}; } const s = Math.sin(l.s.yaw), k = Math.cos(l.s.yaw), X = x - l.s.x, Z = z - l.s.z, H = Math.min(1, hit * 1.2); // world -> car: x to its right, z to its back
        D.dentGeometry(mesh.geometry, X * k + Z * s, y - l.s.y - l.lift, -X * s + Z * k, -(nx * k + nz * s), -(-nx * s + nz * k), H); } };
    if (l.alarm) { const f = new THREE.Mesh(this.blink ||= new THREE.BoxGeometry(1, .1, .05), this.amber ||= new THREE.MeshBasicMaterial({ color: '#ff9a1a' })), q = f.clone(); f.scale.x = q.scale.x = wid * .9; f.position.set(0, .72 - m.lift, b.min.z + .03); q.position.set(0, .78 - m.lift, b.max.z - .03); mesh.add(f, q); l.lamps = [f, q]; }
    this.loose.push(l); this._slide(l, 0, 0);
  }
  _scrap(l) { this.scene.remove(l.mesh); if (l.own) l.mesh.geometry.dispose(); }
  _slide(l, dt, t) {
    const s = l.s, W = this.w; if (l.alarm > 0) { l.alarm -= dt; const on = l.alarm > 0 && t * 2.4 % 1 < .5; for (const f of l.lamps) f.visible = on; } if (l.still > 1.5) return;
    const S = Math.sin(s.yaw), C = Math.cos(s.yaw); let f = s.vx * S - s.vz * C, r = s.vx * C + s.vz * S; const slow = (v, g) => Math.abs(v) < g * dt ? 0 : v - Math.sign(v) * g * dt; f = slow(f, 3.6); r = slow(r, 7.5); s.vx = f * S + r * C; s.vz = -f * C + r * S; s.w = slow(s.w * Math.exp(-1.1 * dt), 1.6); // locked wheels scrub hard sideways, less along
    s.x += s.vx * dt; s.z += s.vz * dt; s.yaw += s.w * dt; const v = Math.hypot(s.vx, s.vz); l.still = v < .05 && Math.abs(s.w) < .05 ? l.still + dt : 0;
    if (v > .3 && this.chunks) for (const e of [1, -1]) { const R = l.T.wid / 2, px = s.x + S * e * (l.T.len / 2 - R), pz = s.z - C * e * (l.T.len / 2 - R); this.chunks.near16(px, pz, o => { if (o.kind === 'car' || o.kind === 'prop' || s.y > o.top) return; let qx = o.x, qz = o.z, rr = R + (o.r || 0); if (!o.t) { const dx = o.bx - o.ax, dz = o.bz - o.az, u = Math.min(1, Math.max(0, ((px - o.ax) * dx + (pz - o.az) * dz) / (dx * dx + dz * dz || 1))); qx = o.ax + dx * u; qz = o.az + dz * u; }
      const dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz) || 1e-3; if (d >= rr) return; if (o.kind === 'fence' && v > 3) { o.dead = true; o.ref?.hit?.(s.vx, s.vz); s.vx *= .85; s.vz *= .85; return; } const nx = dx / d, nz = dz / d, vn = s.vx * nx + s.vz * nz; s.x += nx * (rr - d); s.z += nz * (rr - d); if (vn >= 0) return; s.vx -= nx * vn * 1.2; s.vz -= nz * vn * 1.2; s.w += (S * nz + C * nx) * e * vn * -.15; l._hit('wall', qx, s.y + .5, qz, nx, nz, v, Math.min(1, -vn / 14)); }); }
    const Y = (a, b) => W.heightAt(s.x + S * a + C * b, s.z - C * a + S * b), ya = Y(1.35, 0), yb = Y(-1.35, 0), yl = Y(0, .75), yr = Y(0, -.75), k = dt ? Math.min(1, dt * 12) : 1; s.y += ((ya + yb) / 2 - s.y) * k; l.pitch += (Math.atan2(ya - yb, 2.7) - l.pitch) * k; l.roll += (Math.atan2(yl - yr, 1.5) - l.roll) * k;
    l.mesh.position.set(s.x, s.y + l.lift, s.z); l.mesh.rotation.set(l.pitch, -s.yaw, l.roll);
  }

  // Parked cars: one InstancedMesh per model/colour for the whole scene, holding those within 230 m.
  _dropCars() { for (const m of this.carMeshes || []) if (m) { this.scene.remove(m); m.dispose(); } this.carMeshes = null; this.vars = []; this.sig = ''; }
  _variant(v, simple) {
    const kind = KINDS[v % KINDS.length], paint = PAINT[(v * 5 + 1) % PAINT.length];
    if (this.models && !simple) try { const m = this.models.buildTrafficCar(kind, paint); m.geometry.computeBoundingBox(); return { geometry: m.geometry, material: m.material, lift: -m.geometry.boundingBox.min.y }; } catch (e) { console.warn('props: traffic car', kind, e.message); }
    const p = boxCar(kind, paint), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.n, 3)); g.setAttribute('color', new THREE.BufferAttribute(p.c, 3)); g.userData.shared = true;
    return { geometry: g, material: this.paintMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .28, metalness: .35 }), lift: 0 };
  }
  _parked(camera) { // full models with shadows close by, simple ones further off, nothing behind the camera
    const px = camera.position.x, pz = camera.position.z, E = camera.matrixWorld.elements, l = Math.hypot(E[8], E[10]) || 1, fx = -E[8] / l, fz = -E[10] / l; let sig = `${px / 12 | 0},${pz / 12 | 0},${Math.atan2(fx, fz) * 6 | 0}`; const live = [];
    for (const [c, cars] of this.parked) if (c.group.parent) { live.push(cars); sig += ',' + c.group.id; }
    if (sig === this.sig) return; this.sig = sig; this.carMeshes ||= []; const count = new Array(24).fill(0), M = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const cars of live) for (const a of cars) {
      const dx = a.x - px, dz = a.z - pz, d = Math.hypot(dx, dz); if (d > 230 || (d > 30 && dx * fx + dz * fz < d * .35)) continue; const v = a.v + (d > 62 ? 12 : 0); if (count[v] >= 64) continue;
      let m = this.carMeshes[v]; if (!m) { const g = v > 11 ? this._variant(a.v, true) : this._model(a.v); m = this.carMeshes[v] = new THREE.InstancedMesh(g.geometry, g.material, 64); m.userData.lift = g.lift; m.castShadow = v < 12; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); }
      eu.set(a.pitch, Math.atan2(-a.dx, -a.dz), a.roll); M.compose(pos.set(a.x, a.y + m.userData.lift, a.z), q.setFromEuler(eu), one); m.setMatrixAt(count[v]++, M);
    }
    this.carMeshes.forEach((m, i) => { if (m) { m.count = count[i]; m.visible = count[i] > 0; m.instanceMatrix.needsUpdate = true; } });
  }
}
