// Hedges, trees, grass, stone walls, fences, water and railway.
// Hedges and trees are instanced: each chunk holds a plain hedge body and tree billboards, and a few global meshes around the camera
// carry the detail (leaf cards, wild plants, full trees), so a whole view costs very few draw calls. Where the laser scan reaches
// (public/data/canopy.json, made by tools/lidar_nature.py) every tree stands where it really stands and hedges have their measured height.
import * as THREE from 'three';
import { CHUNK, key, rnd, inside, hasPavement } from './world.js';
import { pbr } from './materials.js';
import { LANDCOL } from './terrain.js';
import { panel } from './breakables.js';
import { HEDGES, OPENINGS, groundAt } from './bowdens.js';
import { HR, FENCE, WALL, GATE } from './hedges.js';

const TS = 512, STEP = 2.5, FAR = 890, LAYERS = ['bark', 'dense', 'sprig', 'clump', 'oak', 'ash', 'lime', 'fir', 'thorn', 'grass', 'parsley', 'nettle', 'ivy', 'dandelion', 'twig'], L = Object.fromEntries(LAYERS.map((n, i) => [n, i]));
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const vnoise = (x, z, s = 0) => { const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j); return lerp(lerp(rnd(i, j, s), rnd(i + 1, j, s), u), lerp(rnd(i, j + 1, s), rnd(i + 1, j + 1, s), u), v); };
const mixHex = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
// the film-like grade darkens and saturates greens, so leaf colours start a little paler to end up natural on screen
const soften = (hex, k = .27, g = 1.08) => { const c = new THREE.Color(hex), l = c.r * .3 + c.g * .6 + c.b * .1; return '#' + c.setRGB((c.r + (l - c.r) * k) * g, (c.g + (l - c.g) * k) * g, (c.b + (l - c.b) * k) * g).getHexString(); };
// CLEAR: nothing may hang lower than this over a road (metres). KINDS: the number of tree models in SPEC.
const CLEAR = 5.5, KINDS = 9, PAVE = 1.75, pav = e => hasPavement(e) ? PAVE : 0;

// ---------------------------------------------------------------- leaf textures, painted once: colour+alpha and normals, one array layer each
function paintLayers(hedgeHex) {
  const mk = () => new OffscreenCanvas(TS, TS).getContext('2d', { willReadFrequently: true }), C = mk(), N = mk(), n = LAYERS.length, col = new Uint8Array(TS * TS * 4 * n), nor = new Uint8Array(col.length);
  let sd = 0; const R = (a = 1, b) => b === undefined ? rnd(++sd, 91) * a : a + rnd(++sd, 91) * (b - a), PI = Math.PI;
  const enc = (x, y) => { const l = Math.hypot(x, y, 1); return `rgb(${(x / l * .5 + .5) * 255 | 0},${(y / l * .5 + .5) * 255 | 0},${(1 / l * .5 + .5) * 255 | 0})`; };
  const half = {
    oval: (g, l, w) => g.quadraticCurveTo(l * .35, w * 1.9, l, 0), lance: (g, l, w) => g.quadraticCurveTo(l * .25, w * 2, l, 0),
    lobe: (g, l, w) => { const A = [.55, .95, 1.1, .7]; for (let i = 0; i < 4; i++) g.quadraticCurveTo(l * (i + .4) / 4, w * A[i] * 1.7, l * (i + 1) / 4, i < 3 ? w * A[i] * .5 : 0); },
    ivy: (g, l, w) => { g.lineTo(-l * .12, w); g.lineTo(l * .3, w * .62); g.lineTo(l * .45, w * .95); g.lineTo(l * .62, w * .4); g.lineTo(l, 0); } };
  const leaf = (x, y, l, w, an, h, s, li, sh = 'oval', wrap) => { const tx = R(-.6, .6), ty = R(-.6, .6), c = Math.cos(an), q = Math.sin(an);
    for (const ox of wrap && x < l ? [0, TS] : wrap && x > TS - l ? [0, -TS] : [0]) for (const oy of wrap && y < l ? [0, TS] : wrap && y > TS - l ? [0, -TS] : [0]) for (const k of [1, -1]) for (const g of [C, N]) {
      g.setTransform(c, q, -q, c, x + ox, y + oy); g.beginPath(); g.moveTo(0, 0); half[sh](g, l, w * k); g.fillStyle = g === C ? `hsl(${h} ${s}% ${li * (k > 0 ? 1.12 : .88)}%)` : enc(tx - q * k * .4, ty + c * k * .4); g.fill(); } };
  const stem = (x0, y0, x1, y1, w, c, bend = 0) => { for (const g of [C, N]) { g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1); g.lineWidth = w; g.lineCap = 'round'; g.strokeStyle = g === C ? c : enc(0, 0); g.stroke(); } };
  const dot = (x, y, r, c) => { for (const g of [C, N]) { g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = g === C ? c : enc(R(-.5, .5), R(-.5, .5)); g.fill(); } };
  // a leafy spray: rosettes of leaves filling a ragged disc, dark ones first
  const spray = (count, per, l, w, h, s, sh, rad = 205) => { for (let i = 0; i < 9; i++) stem(256, 270, 256 + R(-170, 170), 256 + R(-170, 170), 3, '#4a3d2c', R(-30, 30));
    for (let i = 0; i < count; i++) { const a = i * 2.39996, r = Math.sqrt(R(.02, 1)) * rad * R(.8, 1.08), x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r, dep = i / count, H = h + R(-9, 9); for (let j = 0; j < per; j++) { const b = a + R(-1.9, 1.9), k = R(.7, 1.2); leaf(x + R(-10, 10), y + R(-10, 10), l * k, w * k, b, H + R(-5, 5), s, 19 + dep * 21 + R(-4, 6), sh); } } };
  const P = {
    bark() { C.fillStyle = '#6b6152'; C.fillRect(0, 0, TS, TS); for (let i = 0; i < 1500; i++) { const x = R(TS), y = R(TS), l = R(20, 120), w = R(1.5, 7), li = i % 3 ? R(14, 30) : R(38, 58); C.strokeStyle = `hsl(${R(28, 60)} ${R(8, 20)}% ${li}% / .6)`; C.lineWidth = w; for (const o of [0, -TS, TS]) { C.beginPath(); C.moveTo(x + o, y); C.quadraticCurveTo(x + o + R(-9, 9), y + l / 2, x + o + R(-5, 5), y + l); C.stroke(); C.beginPath(); C.moveTo(x + o, y - TS); C.lineTo(x + o, y - TS + l); C.stroke(); } } for (let i = 0; i < 60; i++) { C.fillStyle = `hsl(75 30% 32% / .16)`; C.beginPath(); C.ellipse(R(TS), R(TS), R(10, 40), R(20, 60), 0, 0, 7); C.fill(); } },
    dense() { C.fillStyle = '#0d1207'; C.fillRect(0, 0, TS, TS); N.fillStyle = enc(0, 0); N.fillRect(0, 0, TS, TS); for (let i = 0; i < 70; i++) { const x = R(TS), y = R(TS); stem(x, y, x + R(-90, 90), y + R(-110, 40), R(1.5, 4), '#4a3b29'); } for (let p = 0; p < 4; p++) for (let i = 0; i < 720; i++) leaf(R(TS), R(TS), R(17, 30), R(5, 9), R(2 * PI), R(70, 100), R(28, 46), [12, 20, 29, 38][p] + R(-4, 5), i % 7 ? 'oval' : 'lobe', 1); },
    sprig() { for (let p = 0; p < 2; p++) for (let i = 0; i < 9; i++) { const a = -PI / 2 + (i / 8 - .5) * 1.7 + R(-.14, .14), l = R(300, 480) * (p ? .95 : .75), bx = R(-26, 26); stem(256 + bx, 508, 256 + bx + Math.cos(a) * l, 508 + Math.sin(a) * l, 3.5, '#4d3f2d', bx); for (let t = .08; t < 1.02; t += .055) for (let j = 0; j < 5; j++) leaf(256 + bx + Math.cos(a) * l * t + R(-26, 26), 508 + Math.sin(a) * l * t + R(-24, 24), R(19, 33), R(6, 9.5), a + R(-1.7, 1.7), R(72, 96), R(28, 40), 20 + p * 7 + t * 9 + R(-5, 6)); } },
    clump() { for (let i = 0; i < 14; i++) stem(256 + R(-60, 60), 330, 256 + R(-200, 200), 256 + R(-200, 150), 3, '#43372a', R(-30, 30)); const out = a => 212 * (.82 + .11 * Math.sin(a * 3 + 1) + .09 * Math.sin(a * 7 + 2) + .06 * Math.sin(a * 13));
      for (let p = 0; p < 4; p++) for (let i = 0; i < 430; i++) { const a = R(2 * PI), q = Math.sqrt(R(.01, 1)), m = out(a) * q; leaf(256 + Math.cos(a) * m, 256 + Math.sin(a) * m, R(22, 38), R(7, 11), q > .8 ? a + R(-.9, .9) : R(2 * PI), R(70, 98), R(28, 44), [10, 18, 28, 38][p] + R(-4, 6) - Math.sin(a) * q * 4, i % 6 ? 'oval' : 'lobe'); } },
    oak() { spray(84, 12, 25, 5.6, 72, 34, 'lobe'); }, lime() { spray(92, 12, 21, 6, 84, 36, 'oval'); }, thorn() { spray(80, 11, 19, 5.6, 84, 34, 'lobe'); },
    ash() { for (let i = 0; i < 9; i++) stem(256, 280, 256 + R(-190, 190), 256 + R(-190, 190), 4, '#5d574a', R(-30, 30)); for (let i = 0; i < 44; i++) { const a = i * 2.4, r = Math.sqrt(R()) * 175, x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r, b = a + R(-.8, .8), l = R(60, 95), li = 22 + i * .4; stem(x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, 1.6, '#6b7040'); for (let t = .25; t <= 1; t += .19) for (const k of [1, -1]) leaf(x + Math.cos(b) * l * t, y + Math.sin(b) * l * t, 30, 5, b + k * .85, R(72, 88), 36, li + R(-3, 5), 'lance'); } },
    fir() { stem(256, 508, 256, 20, 6, '#3f3426'); for (let i = 0; i < 26; i++) { const t = i / 26, y = 480 - t * 445, l = 215 * (1 - t * .75) * R(.85, 1.1); for (const k of [1, -1]) { const a = -PI / 2 + k * R(.8, 1.1), ex = 256 + Math.cos(a) * l, ey = y + Math.sin(a) * l * .7 + 18; stem(256, y, ex, ey, 2.4, '#40382a'); for (let q = .06; q < 1.02; q += .075) for (const m of [1, -1]) for (let z = 0; z < 2; z++) leaf(lerp(256, ex, q), lerp(y, ey, q), R(22, 36), R(2.6, 4.2), a + m * R(.25, .9), R(88, 130), R(18, 28), 7 + t * 6 + z * 9 + R(0, 14), 'lance'); } } },
    grass() { for (let i = 0; i < 105; i++) { const x = R(50, 462), h = R(170, 490) * (1 - Math.abs(x - 256) / 520), le = R(-90, 90) + (x - 256) * .25, w = R(3.5, 8), li = R(34, 66), tx = R(-.5, .5); for (const g of [C, N]) { g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.moveTo(x - w, 512); g.quadraticCurveTo(x - w * .5, 512 - h * .6, x + le, 512 - h); g.quadraticCurveTo(x + w * .9, 512 - h * .55, x + w, 512); g.fillStyle = g === C ? `hsl(${R(62, 88)} ${R(22, 40)}% ${li}%)` : enc(tx, 0); g.fill(); } } },
    parsley() { for (let i = 0; i < 16; i++) { const x = 256 + R(-40, 40), a = -PI / 2 + R(-1.3, 1.3), l = R(90, 190); stem(x, 508, x + Math.cos(a) * l, 508 + Math.sin(a) * l, 2, '#5f7a3a'); for (let t = .3; t < 1; t += .08) for (const k of [1, -1]) leaf(x + Math.cos(a) * l * t, 508 + Math.sin(a) * l * t, R(20, 40) * (1.2 - t), 6, a + k * .9, R(82, 98), 40, R(24, 38), 'lobe'); }
      for (let i = 0; i < 6; i++) { const x = 256 + R(-30, 30), tx = 256 + (i - 2.5) * 72 + R(-18, 18), ty = R(40, 190), fx = lerp(x, tx, .72), fy = lerp(508, ty, .72); stem(x, 508, fx, fy, 4, '#74904a'); for (let u = 0; u < 3; u++) { const ux = tx + (u - 1) * R(24, 44), uy = ty + R(-14, 22); stem(fx, fy, ux, uy + 14, 2, '#7d9a50'); for (let r = 0; r < 15; r++) { const a = R(2 * PI), q = Math.sqrt(R()), X = ux + Math.cos(a) * q * 40, Y = uy + Math.sin(a) * q * 13; stem(ux, uy + 14, X, Y, 1, '#8ba65c'); for (let d = 0; d < 6; d++) dot(X + R(-7, 7), Y + R(-4, 4), R(1.8, 3.6), `hsl(60 ${R(10, 30)}% ${R(76, 93)}%)`); } } } },
    nettle() { for (let i = 0; i < 8; i++) { const x = 256 + (i - 3.5) * 48, le = (i - 3.5) * R(0, 20), h = R(260, 470); stem(x, 510, x + le, 510 - h, 4, '#54633a'); for (let t = .12; t < 1.02; t += .09) for (const k of [1, -1]) leaf(x + le * t, 510 - h * t, R(50, 74) * (1.15 - t * .7), 12 * (1.15 - t * .6), k > 0 ? R(-.35, .35) : PI + R(-.35, .35), R(88, 104), 38, 17 + t * 15 + R(-3, 4), 'lobe'); } },
    ivy() { for (let i = 0; i < 230; i++) { const a = R(2 * PI), r = Math.sqrt(R()) * 215; leaf(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, R(34, 52), R(17, 25), PI / 2 + R(-.9, .9), R(92, 118), R(26, 38), 13 + i / 230 * 15 + R(-3, 4), 'ivy'); } },
    dandelion() { for (let i = 0; i < 26; i++) leaf(256 + R(-70, 70), 500, R(110, 230), 14, -PI / 2 + R(-1.35, 1.35), R(80, 95), 42, R(26, 42), 'lobe'); },
    twig() { const br = (x, y, a, l, w) => { const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; stem(x, y, X, Y, w, `hsl(32 14% ${R(26, 40)}%)`); if (w < 1.3) { for (let i = 0; i < 3; i++) leaf(X, Y, R(8, 17), 3.4, a + R(-1, 1), R(62, 84), 34, R(26, 38)); return; } for (let i = 0; i < 3; i++) br(lerp(x, X, R(.55, 1)), lerp(y, Y, R(.55, 1)), a + R(-.75, .75), l * R(.62, .86), w * .66); }; br(256, 508, -PI / 2, 125, 7); br(256, 508, -PI / 2 - .5, 110, 5); br(256, 508, -PI / 2 + .5, 110, 5); } };
  const after = { // flowers go on after the greens have been colour-matched
    thorn() { for (let i = 0; i < 46; i++) { const a = R(2 * PI), r = Math.sqrt(R()) * 195, x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r; for (let j = 0; j < 9; j++) dot(x + R(-13, 13), y + R(-11, 11), R(2.4, 4), `hsl(50 ${R(12, 30)}% ${R(78, 94)}%)`); } },
    dandelion() { for (let i = 0; i < 4; i++) { const x = 256 + (i - 1.5) * 85 + R(-20, 20), y = R(90, 260); stem(256 + (x - 256) * .3, 500, x, y, 5, '#8a9a5a'); for (let r = 26; r > 4; r -= 5) for (let j = 0; j < 12; j++) { const a = R(2 * PI); dot(x + Math.cos(a) * r, y + Math.sin(a) * r * .55, 5, `hsl(${R(46, 54)} 88% ${R(46, 56)}%)`); } } } };
  const hex = { bark: '#6f675a', dense: hedgeHex, sprig: mixHex(hedgeHex, '#8a9c50', .08), clump: mixHex(hedgeHex, '#7f9048', .06), oak: '#66752f', ash: '#617239', lime: '#5b7231', fir: '#2f4227', thorn: '#566b32', grass: '#808080', nettle: '#45602c', ivy: '#374f24', dandelion: '#56752f', twig: '#5d6038' }, lin = v => (v / 255) ** 2.2;
  for (const k in hex) if (k !== 'bark' && k !== 'grass') hex[k] = soften(hex[k]);
  LAYERS.forEach((name, k) => {
    for (const g of [C, N]) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, TS, TS); } P[name](); let D = C.getImageData(0, 0, TS, TS), d = D.data; const m = [0, 0, 0]; let c = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { c++; for (let q = 0; q < 3; q++) m[q] += lin(d[i + q]); }
    const T = hex[name] && [1, 3, 5].map(o => parseInt(hex[name].slice(o, o + 2), 16)), gain = m.map((v, q) => T ? (name === 'grass' ? lin(T[q]) / ((m[0] + m[1] + m[2]) / 3 / c) : lin(T[q]) / (v / c)) ** (1 / 2.2) : 1);
    if (T) for (let i = 0; i < d.length; i += 4) { d[i] *= gain[0]; d[i + 1] *= gain[1]; d[i + 2] *= gain[2]; }
    if (after[name]) { C.setTransform(1, 0, 0, 1, 0, 0); C.putImageData(D, 0, 0); after[name](); D = C.getImageData(0, 0, TS, TS); d = D.data; }
    const bg = T || [95, 115, 60], nd = N.getImageData(0, 0, TS, TS).data, o = k * TS * TS * 4;
    if (name === 'bark') { const lum = (x, y) => d[((y & 511) * TS + (x & 511)) * 4]; for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const i = (y * TS + x) * 4; nd[i] = clamp(128 + (lum(x - 1, y) - lum(x + 1, y)) * 1.4, 0, 255); nd[i + 1] = clamp(128 + (lum(x, y - 1) - lum(x, y + 1)) * 1.4, 0, 255); nd[i + 2] = 220; nd[i + 3] = 255; } }
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 24) { d[i] = bg[0]; d[i + 1] = bg[1]; d[i + 2] = bg[2]; } if (nd[i + 3] < 24) { nd[i] = nd[i + 1] = 128; nd[i + 2] = 255; } nd[i + 3] = 255; }
    col.set(d, o); nor.set(nd, o);
  });
  const arr = (data, srgb) => { const t = new THREE.DataArrayTexture(data, TS, TS, n); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true; return t; };
  return [arr(col, true), arr(nor, false)];
}

// ---------------------------------------------------------------- shaders
const MIP = 'vec2 qx=dFdx(vU.xy)*512.,qy=dFdy(vU.xy)*512.; float mip=max(0.,.5*log2(max(dot(qx,qx),dot(qy,qy))));', IGN = 'fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))';
const HEAD_V = `invariant gl_Position; uniform float uT; uniform vec3 uCam; uniform vec2 uR,uM; uniform float uDq,uFar; varying vec3 vU,vC; varying float vS,vF; varying vec3 vR;
  vec3 tint(float s){ return mix(vec3(.9,.98,1.02),vec3(1.08,1.03,.84),s)*(.88+.24*fract(s*7.3)); }\n`;
const HEDGE_V = (card, mid) => `attribute vec3 off; attribute vec3 uvl; attribute vec2 sh; attribute vec4 iA,iB,iN,iS;\n#define CODE float t=position.x,a=position.y,b=position.z; vec3 o=off,ln=normal; ${card ? 'if(iS.y>.5){t=1.-t;o.x=-o.x;ln.x=-ln.x;} if(fract(iS.y*7.)>.5){a=-a;o.z=-o.z;ln.z=-ln.z;}' : ''} \\
  vec3 p0=mix(iA.xyz,iB.xyz,t); float H=mix(iA.w,iB.w,t); vec2 N2=mix(iN.xy,iN.zw,t); float hw=length(N2); vec2 n2=N2/hw, al=normalize(iB.xz-iA.xz); \\
  P=p0+vec3(n2.x*a*hw,b*H-.35*(1.-step(.01,b)),n2.y*a*hw); Nn=normalize(vec3(al.x*ln.x+n2.x*ln.z,ln.y,al.y*ln.x+n2.y*ln.z)); vec3 w=P; \\
  float dd=(sin(w.x*1.7+w.y*1.3+sin(w.z*.9)*1.5)+sin(w.z*1.9-w.y*1.7+sin(w.x*.8)*1.5))*.075+sin(w.x*4.1+w.z*3.3+w.y*2.9)*.045+(sin(w.x*.43+w.z*.2)+sin(w.z*.51))*.06; \\
  P+=${card ? 'Nn' : '(uvl.x>.5?normalize(vec3(n2.x*o.z,o.y,n2.y*o.z)):Nn)'}*dd*iS.z*smoothstep(.02,.3,b); float dep=smoothstep(0.,.7,b*H/2.2); vC=tint(fract(iS.w+.5*sin(w.x*.09+iS.w*3.)*sin(w.z*.11))); vF=1.; vR=vec3(0.); \\
  ${card ? `float dq=distance(uCam.xz,P.xz), f=${mid ? 'smoothstep(uM.y,uM.x,dq)*smoothstep(uR.y*.55,uR.y*.85,dq)' : 'smoothstep(uR.y,uR.x,dq)'}; o*=f*(uvl.z==${L.clump}.?clamp(H*.42,.55,1.5)*step(.01,H):uvl.z==${L.twig}.?iS.z:uvl.z==${L.parsley}.?step(.5,fract(iS.w+iS.y*.35)):1.); if(uvl.z>${L.thorn}.5) o*=step(.4,iS.z); P+=vec3(al.x*o.x+n2.x*o.z,o.y,al.y*o.x+n2.y*o.z); P.xz+=sh.y*.03*vec2(sin(uT*2.3+w.x*1.3+w.z),cos(uT*1.9+w.z*1.4)); vU=uvl; vS=sh.x*(b<.03?1.:mix(.58,1.,dep)); if(uvl.z>${L.thorn}.5) vC=mix(vec3(1.),vC,.5); if(uvl.z==${L.grass}.) vC=vec3(.74,.9,.46)*(.6+.25*iS.w);`
    : 'vU=vec3((iS.x+t*distance(iA.xz,iB.xz)+uvl.x*a*hw)/1.05,-(b*H+(1.-abs(a))*hw)/1.05,1.); vS=mix(.5,1.08,dep)*(1.+dd*1.4)*mix(.58,1.,smoothstep(uM.x*.6,uM.y,distance(uCam.xz,P.xz)));'}\n`;
const TREE_V = `attribute vec3 uvl; attribute vec2 sh; attribute vec4 iT,iU;\n#define CODE float st=floor(iU.x/10.), ro=iU.x-10.*st, c=cos(ro),s=sin(ro); vec3 p=position*iT.w; p.xz*=st*.01; p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); Nn=normalize(vec3(normal.x*c+normal.z*s,normal.y,-normal.x*s+normal.z*c)); \\
  float ph=dot(iT.xz,vec2(.13,.17)), k=p.y*.075; p.xz+=k*k*.09*vec2(sin(uT*1.1+ph)+.5*sin(uT*2.3+ph*2.),cos(uT*.9+ph)); p+=sh.y*.05*vec3(sin(uT*3.1+p.x*2.+ph),sin(uT*2.7+p.z*3.),cos(uT*2.9+p.y*2.)); \\
  float D=iU.z*uDq; vF=1.-smoothstep(D-12.,D,distance(uCam.xz,iT.xz)); P=iT.xyz+(vF>0.?p:vec3(0.)); vU=uvl; vS=sh.x; vC=uvl.z<.5?vec3(1.):tint(iU.w); vR=vec3(0.);\n`;
const IMP_V = `uniform vec2 uSp[${KINDS}]; attribute vec4 iT,iU;\n#define CODE vec2 d=uCam.xz-iT.xz; float l=length(d); d/=l; float D=iU.z*uDq; vF=smoothstep(D-12.,D,l); vec2 S=uSp[int(iU.y)]*iT.w*(vF>0.?smoothstep(uFar,uFar-70.,l):0.); float st=floor(iU.x/10.), ro=iU.x-10.*st; S.x*=st*.01; \\
  vR=vec3(d.y,0.,-d.x); P=iT.xyz+vR*position.x*S.x+vec3(0.,position.y*S.y,0.); Nn=vec3(d.x,0.,d.y); vU=vec3((floor(fract(ro*3.7)*4.)+position.x+.5)/4.,(iU.y+position.y)/${KINDS}.,0.); vC=tint(iU.w); vS=1.;\n`;
const GRASS_V = `attribute vec4 gP,gQ,gC;\n#define CODE float f=smoothstep(40.,26.,distance(uCam.xz,gP.xz)), c=cos(gQ.x),s=sin(gQ.x); vec2 q=vec2(position.x*c+position.z*s,-position.x*s+position.z*c)*gQ.z*min(1.,f*2.); float h=position.y*gP.w*f; \\
  P=gP.xyz+vec3(q.x,h,q.y)+position.y*position.y*gP.w*.16*vec3(sin(uT*1.7+gP.x*.35+gP.z*.2)+gQ.w,0.,cos(uT*1.3+gP.z*.4)); Nn=normalize(vec3(q.x*.5,1.,q.y*.5)); vU=vec3(normal.x*.94+.5,1.-position.y*.97,gQ.y); vC=gC.rgb; vS=mix(gC.w,1.12,position.y); vF=1.; vR=vec3(0.);\n`;
const HEAD_F = 'uniform sampler2DArray tA,tN; uniform sampler2D tI,tJ; varying vec3 vU,vC,vR; varying float vS,vF;\n';

/** Lit material for one of the vertex programs above, plus its shadow material and a depth-only one. Leaf cards overlap many times over, so
 *  `pre` first lays down their cut-out depth and the costly lighting then runs once per pixel, where depth is equal. */
function foliage(U, name, vert, { solid = false, imp = false, trans = .32, bump = .9 } = {}) {
  const uni = s => { for (const k in U) s.uniforms[k] = U[k]; }, m = new THREE.MeshLambertMaterial({ side: solid ? THREE.FrontSide : THREE.DoubleSide, depthFunc: solid ? THREE.LessEqualDepth : THREE.EqualDepth, depthWrite: solid });
  m.onBeforeCompile = s => { uni(s);
    s.vertexShader = HEAD_V + vert + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 P,Nn; { CODE } vec3 objectNormal=Nn;').replace('#include <begin_vertex>', 'vec3 transformed=P;');
    s.fragmentShader = HEAD_F + s.fragmentShader.replace('#include <map_fragment>', imp ? 'vec4 tx=texture2D(tI,vU.xy); tx.rgb/=max(tx.a,.02); diffuseColor=vec4(tx.rgb*tx.rgb*vC,1.);' : 'vec4 tx=texture(tA,vec3(vU.xy,floor(vU.z+.5))); diffuseColor=vec4(tx.rgb*vC*vS,1.);')
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;')
      .replace('#include <normal_fragment_maps>', imp ? 'vec4 nq=texture2D(tJ,vU.xy); vec3 nm=nq.xyz/max(nq.a,.02)*2.-1.; normal=normalize((viewMatrix*vec4(vR*nm.x+vec3(0.,nm.y,0.)+cross(vR,vec3(0.,1.,0.))*(nm.z+.4),0.)).xyz);'
        : `vec3 nm=texture(tN,vec3(vU.xy,floor(vU.z+.5))).xyz*2.-1.; vec3 q0=dFdx(vViewPosition),q1=dFdy(vViewPosition); vec2 s0=dFdx(vU.xy),s1=dFdy(vU.xy); float dt=sign(s0.x*s1.y-s1.x*s0.y); normal=normalize(normal-(normalize(q0*s1.y-q1*s0.y+1e-9)*nm.x+normalize(q1*s0.x-q0*s1.x+1e-9)*nm.y)*dt*${bump.toFixed(2)});`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*vec3(1.15,1.2,.45)*RECIPROCAL_PI*${trans.toFixed(2)}*(saturate(-dot(normal,directLight.direction))+.8*pow(saturate(dot(-geometryViewDir,directLight.direction)),4.)+.25);
        #endif
        reflectedLight.indirectDiffuse*=1.55;`); };
  m.customProgramCacheKey = () => 'nat' + name;
  const depthOnly = (key, o, body, end) => { const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, ...o }); d.onBeforeCompile = s => { uni(s); s.vertexShader = HEAD_V + vert + s.vertexShader.replace('#include <begin_vertex>', 'vec3 P,Nn; { CODE } vec3 transformed=P;'); if (body) s.fragmentShader = HEAD_F + s.fragmentShader.replace('#include <map_fragment>', body); if (end) s.fragmentShader = s.fragmentShader.replace(/}\s*$/, 'gl_FragColor=vec4(0.,0.,0.,diffuseColor.a); }'); }; d.customProgramCacheKey = () => key + name; return d; };
  const cut = MIP + ' diffuseColor.a=min(1.,texture(tA,vec3(vU.xy,floor(vU.z+.5))).a*(1.+mip*.3));';
  if (!imp) m.userData.depth = depthOnly('natD', { alphaTest: solid ? 0 : .5 }, solid ? '' : cut);
  if (!solid) m.userData.pre = depthOnly('natP', { alphaTest: .42, colorWrite: false }, imp ? 'if(vF<.999&&' + IGN + '<1.-vF) discard; diffuseColor.a=min(1.,texture2D(tI,vU.xy).a*1.35);' : 'float gn=' + IGN + '; ' + cut + ' if(vF<.999&&gn>=vF) discard;', true);
  return m;
}

// ---------------------------------------------------------------- models
const bag = () => ({ p: [], n: [], u: [], s: [], o: [], i: [] });
function geoOf(g, off) { const a = (v, n) => new THREE.Float32BufferAttribute(v, n), o = { position: a(g.p, 3), normal: a(g.n, 3), uvl: a(g.u, 3), sh: a(g.s, 2) }; if (off) o.off = a(g.o, 3); return { attr: o, index: new THREE.BufferAttribute(new Uint16Array(g.i), 1) }; }
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// One 2.5 m length of hedge in its own coordinates (t along, a across -1..1, b height 0..1); the vertex shader bends it to the lane.
function hedgeBody(nt, prof) {
  const g = bag(), m = prof.length; for (let j = 0; j <= nt; j++) for (const [a, b, na, nb] of prof) { g.p.push(j / nt, a, b); g.n.push(0, nb, na); g.u.push(0, 0, 0); g.s.push(1, 0); g.o.push(0, 0, 0); }
  for (let j = 0; j < nt; j++) for (let i = 0; i < m - 1; i++) { const o = j * m + i; g.i.push(o, o + 1, o + m, o + 1, o + m + 1, o + m); }
  for (const e of [0, 1]) { const o = g.p.length / 3; for (const [a, b, na, nb] of prof) { g.p.push(e, a, b); g.n.push(e * 2 - 1, .2, 0); g.u.push(1, 0, 0); g.s.push(1, 0); g.o.push(0, nb, na); } for (let i = 1; i < m - 1; i++) e ? g.i.push(o, o + i, o + i + 1) : g.i.push(o, o + i + 1, o + i); }
  return geoOf(g, true);
}
/** For chunks far away: up to five hedge pieces in a row that run straight on become one. */
function longer(H) {
  const o = []; for (let i = 0; i < H.length;) { let e = i, x = H[i + 4] - H[i], z = H[i + 6] - H[i + 2]; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
    while (e + 16 < H.length && e - i < 64) { const n = e + 16, u = H[n + 4] - H[n], v = H[n + 6] - H[n + 2]; if (H[n] !== H[e + 4] || H[n + 2] !== H[e + 6] || u * x + v * z < .96 * Math.hypot(u, v) || Math.abs(H[n + 7] - H[i + 3]) > .9) break; e = n; }
    if (H[i + 3] < 1.2 && H[e + 7] < 1.2) { i = e + 16; continue; } // low garden hedges can't be made out from there
    for (let k = 0; k < 16; k++) o.push(H[(k >= 4 && k < 8 || k === 10 || k === 11 ? e : i) + k]); i = e + 16; }
  return Float32Array.from(o);
}
const PROF = [[-.88, 0, -1, 0], [-1, .52, -1, .45], [-.8, .93, -.7, .8], [0, 1.02, 0, 1], [.8, .93, .7, .8], [1, .52, 1, .45], [.88, 0, 1, .2]], PROF1 = [[-1, 0, -1, .1], [-.72, .98, -.6, .8], [.72, .98, .6, .8], [1, 0, 1, .1]];
/** Leaf cards of one hedge length: ragged clumps that overlap like scales with sprigs, wild plants and grass (near), or a handful of big clumps (mid). */
function hedgeCards(mid) {
  const g = bag(); let sd = mid ? 500 : 0; const R = (a, b) => a + rnd(++sd, 17) * (b - a);
  const card = (t, a, b, base, dir, wid, layer, n, ao, wind) => { const o = g.p.length / 3; for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { g.p.push(t, a, b); g.o.push(base.x + dir.x * v + wid.x * u, base.y + dir.y * v + wid.y * u, base.z + dir.z * v + wid.z * u); g.n.push(n.x, n.y, n.z); g.u.push(.5 + u * .48, .985 - v * .97, layer); g.s.push(ao * lerp(.74, 1.06, v), wind * v); } g.i.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const wOf = (d, h, r) => { const w = V(1, R(-.35, .35), R(-.5, .5) * r); return w.addScaledVector(d, -w.dot(d) / d.lengthSq()).normalize().multiplyScalar(h); };
  const clump = (t, a, b, s, k, up) => { const d = V(R(-.4, .4), 1, up ? R(-.5, .5) : k * R(-.5, .3)).normalize().multiplyScalar(s); card(t, a, b, d.clone().multiplyScalar(up ? -.55 : -.5).add(V(0, 0, up ? 0 : k * R(-.02, .14))), d, wOf(d, s * R(.5, .62), up ? 2 : 1), L.clump, V(R(-.3, .3), up ? 1 : lerp(.05, .75, b), up ? a * .6 : k).normalize(), up ? 1.06 : lerp(.66, 1.04, b), .5); };
  const rows = mid ? [.36, .82] : [.2, .52, .84], nc = mid ? 2 : 3, big = mid ? 1.5 : 1.12;
  for (const k of [-1, 1]) {
    rows.forEach((b, i) => { for (let j = 0; j < nc; j++) clump((j + .5 + R(-.3, .3) + (i % 2 ? .18 : -.18)) / nc, k, b + R(-.05, .05), big * R(.88, 1.14), k); }); if (mid) continue;
    for (let i = 0; i < 3; i++) { const s = R(.5, .8), d = V(R(-.8, .8), R(.4, 1), k * R(.15, .5)).normalize().multiplyScalar(s); card((i + R(.1, .9)) / 3, k, .25 + .6 * ((i * .618) % 1), V(0, -.12, -k * .06), d, wOf(d, s * .5, .5), i ? L.sprig : L.ivy, V(0, .5, k).normalize(), .95, 1); }
    for (let i = 0; i < 4; i++) { const s = R(.4, .72); card((i + R(0, 1)) / 4, k, 0, V(0, .02, k * R(0, .4)), V(R(-.1, .1), s, k * R(0, .25)), V(R(.3, .44), 0, R(-.2, .2)), L.grass, V(0, 1, k * .3).normalize(), .85, 1.5); }
    for (let i = 0; i < 2; i++) { const p = i === 1, s = p ? R(.55, .85) : R(.45, .75); card(R(0, 1), k, 0, V(0, .02, k * R(.08, .4)), V(R(-.12, .12), s, k * R(.05, .25)), V(s * .45, 0, R(-.2, .2)), p ? L.parsley : L.nettle, V(0, 1, k * .4).normalize(), .95, 2); }
  }
  for (let i = 0, n = mid ? 3 : 5; i < n; i++) clump((i + .5 + R(-.35, .35)) / n, R(-.6, .6), 1, big * R(.7, 1), 1, true); if (mid) return geoOf(g, true);
  for (let i = 0; i < 4; i++) { const s = R(.4, .8), d = V(R(-.5, .5), 1, R(-.5, .5)).normalize().multiplyScalar(s); card((i + R(0, 1)) / 4, R(-.7, .7), 1, V(0, -.12, 0), d, wOf(d, s * .45, 2), i ? L.sprig : L.twig, V(0, 1, 0), 1.05, 1.4); }
  return geoOf(g, true);
}

// H height, R crown radius, base crown bottom, tr trunk radius, lobes x cards of size cs
const SPEC = [
  { H: 13, R: 6.1, base: 2.6, tr: .42, lobes: 16, cards: 11, cs: 1.78, layer: L.oak, e: f => Math.sin(Math.PI * clamp(f * .8 + .13)) ** .55, rise: .35 },
  { H: 15.5, R: 4.7, base: 4, tr: .31, lobes: 15, cards: 9, cs: 1.5, layer: L.ash, twig: 1, e: f => Math.sin(Math.PI * clamp(f * .84 + .1)) ** .7, rise: .9 },
  { H: 16, R: 5, base: 1.8, tr: .36, lobes: 17, cards: 11, cs: 1.85, layer: L.lime, e: f => Math.sin(Math.PI * clamp(f ** .85 * .85 + .12)) ** .7, rise: .55 },
  { H: 17, R: 3.7, base: .8, tr: .3, layer: L.fir },
  { H: 4.8, R: 2.5, base: 1, tr: .11, lobes: 9, cards: 9, cs: .96, layer: L.thorn, e: f => Math.sin(Math.PI * clamp(f * .8 + .14)) ** .55, rise: .45 },
  { H: 3.1, R: 1.9, base: -.3, tr: 0, lobes: 7, cards: 8, cs: .95, layer: L.lime, twig: 1, e: f => Math.sqrt(1 - f * f * .75), rise: .5 }];
// Oak, ash and lime as they grow beside a lane: a long bare trunk and the whole crown high up, clear of passing lorries.
for (const k of [0, 1, 2]) SPEC.push({ ...SPEC[k], H: 17, R: SPEC[k].R * .92, base: 8.2, lobes: SPEC[k].lobes + 3, tr: SPEC[k].tr * 1.1, rise: .75 });
// which of those stands in for each kind that would hang over a road (the last three are themselves)
const LIFT = [6, 7, 8, 7, 6, 8, 6, 7, 8];
/** How far the leaves and twigs of a model reach out from the trunk, and how close to the ground they come. */
const extent = m => { const p = m.attr.position.array, u = m.attr.uvl.array; let reach = 0, low = 1e9; for (let i = 0; i < p.length; i += 3) if (u[i + 2] !== L.bark) { reach = Math.max(reach, Math.hypot(p[i], p[i + 2])); low = Math.min(low, p[i + 1]); } return { reach, low }; };
function treeModel(S, seed) {
  const g = bag(); let sd = 0; const R = (a, b) => a + rnd(++sd, seed) * (b - a);
  const tube = (pts, rad, sides, ao) => { const o = g.p.length / 3; let len = 0; pts.forEach((p, j) => { const t = (pts[j + 1] || p).clone().sub(pts[j - 1] || p).normalize(), x = Math.abs(t.y) > .9 ? V(1, 0, 0) : V(0, 1, 0), A = x.cross(t).normalize(), B = t.clone().cross(A); if (j) len += p.distanceTo(pts[j - 1]);
    for (let i = 0; i <= sides; i++) { const a = i / sides * 2 * Math.PI, n = A.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)); g.p.push(p.x + n.x * rad[j], p.y + n.y * rad[j], p.z + n.z * rad[j]); g.n.push(n.x, n.y, n.z); g.u.push(i / sides * Math.max(1, Math.round(rad[0] * 5)), len / 1.6, L.bark); g.s.push(ao, 0); } });
    for (let j = 0; j < pts.length - 1; j++) for (let i = 0; i < sides; i++) { const q = o + j * (sides + 1) + i, r = q + sides + 1; g.i.push(q, q + 1, r, q + 1, r + 1, r); } };
  const card = (c, w, h, layer, nf, af) => { const o = g.p.length / 3; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = c.clone().addScaledVector(w, u).addScaledVector(h, v), n = nf(p); g.p.push(p.x, p.y, p.z); g.n.push(n.x, n.y, n.z); g.u.push(.5 + u * .48, .5 - v * .48, layer); g.s.push(af(p), 1); } g.i.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const { H, base } = S;
  if (S.layer === L.fir) { tube([V(0, -.3, 0), V(0, 1, 0), V(.05, H * .5, 0), V(0, H * .97, 0)], [S.tr * 1.3, S.tr, S.tr * .55, .03], 7, .6);
    for (let j = 0; j < 23; j++) { const f = j / 22, m = Math.round(8 - f * 4); for (let i = 0; i < m; i++) { const a = i / m * 6.283 + j * 2.4 + R(-.35, .35), y = base + f * (H - base - .4) + R(-.45, .45) * (1 - f), r = (S.R * (1 - f) ** .72 + .35) * R(.66, 1.12) * (.9 + .16 * Math.sin(a * 3 + j * .5)), d = V(Math.cos(a), lerp(-.42, .7, f * f) + R(-.16, .16), Math.sin(a));
      for (let q = 0; q < 2; q++) { const w = V(-d.z, q ? R(.6, 1.4) * (i % 2 ? 1 : -1) : R(-.3, .3), d.x).normalize().multiplyScalar(r * .4 + .18), c = V(0, y, 0).addScaledVector(d, r * .52); card(c, w, d.clone().multiplyScalar(r * .5), L.fir, p => V(p.x, .35 * Math.hypot(p.x, p.z) + .45, p.z).normalize(), p => .34 + .72 * clamp(Math.hypot(p.x, p.z) / r) ** 1.4); } } }
    return g; }
  const cy = (Math.max(base, 0) + H) / 2, hh = (H - base) / 2, norm = p => Math.hypot(p.x / S.R, (p.y - cy) / hh, p.z / S.R), top = H * .72;
  const tr = []; if (S.tr) { for (let j = 0; j < 6; j++) tr.push(V(j ? R(-.1, .1) * j * .35 : 0, j ? j / 5 * top : -.3, j ? R(-.1, .1) * j * .35 : 0)); tr.splice(1, 0, V(0, .5, 0)); tube(tr, [1.5, 1.02, .9, .74, .55, .34, .12].map(k => k * S.tr), 8, .85); }
  const at = y => { for (let j = 1; j < tr.length; j++) if (tr[j].y >= y) return tr[j - 1].clone().lerp(tr[j], (y - tr[j - 1].y) / (tr[j].y - tr[j - 1].y)); return (tr.at(-1) || V(0, 0, 0)).clone(); };
  for (let l = 0; l < S.lobes; l++) {
    const f = (l + .5) / S.lobes, e = S.e(f), a = l * 2.39996 + R(-.3, .3), r = S.R * e * R(.5, .78) * (f > .93 ? .3 : 1), lr = S.R * R(.33, .46) * (.65 + .35 * e), c = V(Math.cos(a) * r, lerp(Math.max(base, 0) + lr * .6, H - lr * .8, f), Math.sin(a) * r);
    if (S.tr) { const y0 = clamp(c.y - r * S.rise - .6, base * .6, top * .95), p0 = at(y0), mid = p0.clone().lerp(c, .5).add(V(R(-.3, .3), R(-.2, .5) * S.R * .12, R(-.3, .3))), rr = S.tr * lerp(.42, .16, f); tube([p0, mid, c], [rr, rr * .65, rr * .22], 4, .7); if (S.twig) for (let i = 0; i < 3; i++) { const d = V(R(-1, 1), R(.1, 1), R(-1, 1)).normalize().multiplyScalar(lr * .9); tube([c.clone().lerp(mid, .3), c.clone().add(d)], [rr * .3, .012], 3, .8); } }
    for (let i = 0; i < S.cards; i++) { const u = 1 - 2 * (i + .5) / S.cards, q = Math.sqrt(1 - u * u), b = i * 2.39996 + l, d = V(q * Math.cos(b), u, q * Math.sin(b)), p = c.clone().addScaledVector(d, lr * R(.55, 1)), s = S.cs * R(.72, 1.12), up = d.clone().add(V(R(-.9, .9), R(-.4, .9), R(-.9, .9))).normalize(), w = V(R(-1, 1), R(-1, 1), R(-1, 1)).cross(up).normalize();
      card(p, w.multiplyScalar(s), up.multiplyScalar(s), S.twig && i % 6 === 0 ? L.twig : S.layer, v => V((v.x - c.x) / lr * .5 + v.x / S.R * .8, (v.y - c.y) / lr * .5 + (v.y - cy) / hh * .5 + .4, (v.z - c.z) / lr * .5 + v.z / S.R * .8).normalize(), v => clamp(.26 + .7 * norm(v) ** 1.5, .28, 1.08) * lerp(.74, 1.06, clamp((v.y - base) / (H - base)))); }
  }
  return g;
}

/** Photographs each tree model from 4 sides into one atlas (colour, normals) for the distant billboards. */
function bakeTrees(renderer, models, tA, sizes) {
  const T = 320, rt = () => new THREE.WebGLRenderTarget(4 * T, KINDS * T, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }), out = [rt(), rt()], sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(), ac = renderer.autoClear, old = renderer.getRenderTarget();
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { tA: { value: tA }, uN: { value: 0 } }, vertexShader: 'attribute vec3 uvl; attribute vec2 sh; varying vec3 vU,vN; varying float vS; void main(){ vU=uvl; vS=sh.x; vN=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2DArray tA; uniform float uN; varying vec3 vU,vN; varying float vS; void main(){ ${MIP} vec4 t=texture(tA,vec3(vU.xy,floor(vU.z+.5))); if(t.a*(1.+mip*.3)<.4) discard; gl_FragColor=uN>.5?vec4(normalize(vN)*.5+.5,1.):vec4(sqrt(t.rgb*vS),1.); }` });
  renderer.autoClear = false; renderer.setClearColor(0, 0); // transparent black: the billboard shader divides by alpha again
  models.forEach((m, k) => { const g = new THREE.BufferGeometry(); for (const n in m.attr) g.setAttribute(n, m.attr[n]); g.setIndex(m.index); const me = new THREE.Mesh(g, mat); me.frustumCulled = false; sc.add(me); const [w, h] = sizes[k]; Object.assign(cam, { left: -w / 2, right: w / 2, bottom: 0, top: h, near: 1, far: 100 }); cam.updateProjectionMatrix();
    for (let q = 0; q < 2; q++) { mat.uniforms.uN.value = q; const t = out[q]; t.scissorTest = true; for (let v = 0; v < 4; v++) { const a = v * Math.PI / 2; cam.position.set(Math.sin(a) * 50, 0, Math.cos(a) * 50); cam.lookAt(0, 0, 0); t.viewport.set(v * T, k * T, T, T); t.scissor.set(v * T, k * T, T, T); renderer.setRenderTarget(t); renderer.clear(); renderer.render(sc, cam); } }
    sc.remove(me); });
  renderer.setRenderTarget(old); renderer.setClearColor(cc, ca); renderer.autoClear = ac; mat.dispose(); return out.map(t => t.texture);
}

// ---------------------------------------------------------------- hard-edged things: beams with texture coordinates in metres
export class Solid {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(a, b, c, d, n, u, v, col) { const o = this.p.length / 3; this.p.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { this.n.push(...n); this.c.push(...col); } this.u.push(...u[0], ...u[1], ...u[2], ...u[3]); this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  /** Box from A to B; S and U are its sideways and upward half-sizes (vectors). */
  beam(A, B, S, U, col = [1, 1, 1], uv = 1, off = 0, ends = true) {
    const D = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = Math.hypot(...D), s = Math.hypot(...S), h = Math.hypot(...U), P = (e, i, j) => { const q = e ? B : A; return [q[0] + S[0] * i + U[0] * j, q[1] + S[1] * i + U[1] * j, q[2] + S[2] * i + U[2] * j]; }, un = (v, k, m) => v.map(x => x * k / m);
    const f = (i0, j0, i1, j1, n, w) => this.quad(P(0, i0, j0), P(1, i0, j0), P(1, i1, j1), P(0, i1, j1), n, [[off / uv, 0], [(off + l) / uv, 0], [(off + l) / uv, 2 * w / uv], [off / uv, 2 * w / uv]], 0, col);
    f(1, -1, 1, 1, un(S, 1, s), h); f(-1, 1, -1, -1, un(S, -1, s), h); f(1, 1, -1, 1, un(U, 1, h), s); if (Math.abs(D[1]) > l * .7) f(-1, -1, 1, -1, un(U, -1, h), s); // the underside only shows on upright ones
    if (ends) for (const e of [0, 1]) this.quad(P(e, -1, -1), P(e, 1, -1), P(e, 1, 1), P(e, -1, 1), un(D, e * 2 - 1, l || 1), [[0, 0], [2 * s / uv, 0], [2 * s / uv, 2 * h / uv], [0, 2 * h / uv]], 0, col);
  }
  get nv() { return this.p.length / 3; }
  mesh(mat) { const g = new THREE.BufferGeometry(), a = (k, v, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(v, n)); a('position', this.p, 3); a('normal', this.n, 3); a('uv', this.u, 2); a('color', this.c, 3); g.setIndex(this.i); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; return m; }
}

const RURAL = new Set(['unclassified', 'tertiary', 'secondary', 'residential', 'track', 'primary', 'trunk', 'trunk_link', 'living_street']), SMALL = new Set(['service', 'track', 'path', 'footway', 'bridleway', 'cycleway']);
const HOUSE = new Set(['house', 'church', 'civic', 'school', 'shop']), OPEN = new Set(['', 'crop', 'meadow', 'orchard', 'lawn', 'scrub', 'pitch']), NOHEDGE = new Set(['wood', 'water', 'carpark', 'paved', 'yard']);
const QUAL = { low: { tree: .5, near: [32, 22], mid: 110, grass: 0 }, medium: { tree: .75, near: [58, 42], mid: 160, grass: .5 }, high: { tree: 1, near: [85, 62], mid: 210, grass: 1 } };

const twin = (m, cull) => { const p = new THREE.Mesh(m.geometry, m.material.userData.pre); p.frustumCulled = cull; p.matrixAutoUpdate = false; p.renderOrder = -1; m.renderOrder = .5; return p; };

export class Nature {
  constructor(scene, world, gfx) {
    this.name = 'nature'; this.maxLod = 1; Object.assign(this, { scene, w: world, gfx }); const st = world.style || {}, sh = st.hedge || {};
    const [tA, tN] = paintLayers(sh.sunlit ? mixHex(sh.shaded || '#33421f', sh.sunlit, .62) : '#56683a'); this.hLane = [1.5, Math.max(3.6, sh.laneHeight?.[1] || 0)]; this.hClip = sh.clippedHeight || [1.1, 2]; this.vergeCol = new THREE.Color(st.verge?.grass || '#6b8038').lerp(new THREE.Color('#75803f'), .6);
    const sizes = SPEC.map(s => [s.R * 2.9, s.H * 1.09]), U = this.U = { uT: { value: 0 }, uCam: { value: V(0, 0, 0) }, uR: { value: new THREE.Vector2(85, 120) }, uM: { value: new THREE.Vector2(130, 170) }, uDq: { value: 1 }, uFar: { value: FAR }, uSp: { value: sizes.map(s => new THREE.Vector2(...s)) }, tA: { value: tA }, tN: { value: tN }, tI: { value: null }, tJ: { value: null } };
    this.models = SPEC.map((s, i) => geoOf(treeModel(s, 31 + i))); this.ext = this.models.map(extent); [U.tI.value, U.tJ.value] = bakeTrees(gfx.renderer, this.models, tA, sizes);
    this.mBody = foliage(U, 'body', HEDGE_V(false), { solid: true, trans: .12, bump: 1.1 }); this.mCard = foliage(U, 'card', HEDGE_V(true)); this.mMid = foliage(U, 'mid', HEDGE_V(true, true)); this.mTree = foliage(U, 'tree', TREE_V, { trans: .4 }); this.mImp = foliage(U, 'imp', IMP_V, { imp: true, trans: .3 }); this.mGrass = foliage(U, 'grass', GRASS_V, { trans: .12, bump: .5 });
    this.gBody = [hedgeBody(1, PROF), hedgeBody(1, PROF1)]; this.gImp = { attr: { position: new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3), normal: new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3) }, index: new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1) };
    this.mWall = pbr('hamstone', { color: '#c9ab74', vertexColors: true, roughness: .97 }); this.mFence = pbr('bark', { color: '#7b7060', vertexColors: true }); this.mRail = pbr('gravel', { color: '#8b8379', vertexColors: true }); this.mWater = this._waterMat();
    this.live = new Map(); this.cache = new Map(); this.last = V(1e9, 0, 0); this.areaY = new Map(); this._o = [0, 0]; this.dirty = true;
    // detail around the camera
    const near = (model, mat, stride, names, cap, cast = true) => { const g = this._inst(model, new Float32Array(cap * stride), stride, names, true); g.instanceCount = 0; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = cast; m.receiveShadow = true; m.customDepthMaterial = mat.userData.depth; const pre = twin(m, false); scene.add(m, pre); return { m, pre, g, cap, n: 0, buf: g.userData.buf }; };
    this.nTree = this.models.map(m => near(m, this.mTree, 8, ['iT', 'iU'], 420)); const HI = ['iA', 'iB', 'iN', 'iS']; this.nCard = near(hedgeCards(), this.mCard, 16, HI, 900, false); this.nMid = near(hedgeCards(true), this.mMid, 16, HI, 2400, false);
    this.ready = false; this._scanLoad().catch(e => console.warn('nature: no laser scan,', e.message)).then(() => { this.ready = true; });
    this._index(); this._chains(); this._grassInit(scene); this.setQuality(gfx.quality);
  }
  /** Laser scan: trees by chunk, and this.vg, one bit per 8 m, set where they were left out of the file (deep woods). Layout: tools/lidar_nature.py. */
  async _scanLoad() {
    const j = await (await fetch('./data/canopy.json')).json(), z = Uint8Array.from(atob(j.data), c => c.charCodeAt(0)), raw = new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    const n = j.sq.reduce((a, q) => a + q[2], 0), X = new Uint16Array(raw.slice(0, 2 * n).buffer), Z = new Uint16Array(raw.slice(2 * n, 4 * n).buffer), cov = new Map(), scan = new Map(); let k = 0;
    j.sq.forEach(([x0, z0, m], i) => { cov.set(Math.round((x0 + 65) / 1000) * 64 + Math.round((z0 + 330) / 1000), { x: x0, z: z0, o: 6 * n + i * 1954 }); for (const e = k + m; k < e; k++) { const x = x0 + X[k] / 10, z = z0 + Z[k] / 10, c = key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)); (scan.get(c) || scan.set(c, []).get(c)).push([x, z, raw[4 * n + k] / 5, raw[5 * n + k] / 10]); } });
    Object.assign(this, { vg: raw, cov, scan });
  }
  /** Did the scan leave the trees at this point to us? */
  _guess(x, z) { const s = this.cov?.get(Math.floor((x + 65) / 1000) * 64 + Math.floor((z + 330) / 1000)); if (!s) return true; const b = Math.floor((z - s.z) / 8) * 125 + Math.floor((x - s.x) / 8); return (this.vg[s.o + (b >> 3)] >> (b & 7) & 1) === 1; }
  setQuality(q) { this.q = q; const Q = this.Q = QUAL[q] || QUAL.high; this.U.uR.value.set(Q.near[1], Q.near[0]); this.U.uM.value.set(Q.mid * .75, Q.mid); this.U.uDq.value = Q.tree; this.dirty = true; this.gm.visible = this.gPre.visible = Q.grass > 0; this.gKey.fill(1e9); }
  /** Shared model + one interleaved per-instance buffer (vec4s). */
  _inst(model, data, stride, names, dyn) { const g = new THREE.InstancedBufferGeometry(); for (const n in model.attr) g.setAttribute(n, model.attr[n]); g.setIndex(model.index); const b = new THREE.InstancedInterleavedBuffer(data, stride, 1); if (dyn) b.setUsage(THREE.DynamicDrawUsage); names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); g.instanceCount = data.length / stride; g.userData = { shared: true, own: names, buf: b }; return g; }
  _waterMat() { const m = new THREE.MeshStandardMaterial({ color: '#37422f', roughness: .07, metalness: 0, envMapIntensity: 1.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    m.onBeforeCompile = s => { s.uniforms.uT = this.U.uT; s.vertexShader = 'varying vec3 vWp;\n' + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp=transformed;');
      s.fragmentShader = 'uniform float uT; varying vec3 vWp;\n' + s.fragmentShader.replace('#include <normal_fragment_maps>', `{ vec2 p=vWp.xz, n=vec2(0.); float a=.6,f=1.7; for(int i=0;i<7;i++){ float an=float(i)*2.4+.5; vec2 d=vec2(cos(an),sin(an)); n+=d*cos(dot(p,d)*f+uT*(1.1+.35*float(i))+sin(dot(p,d.yx)*f*.6)*1.3)*a; f*=1.45; a*=.82; }
        normal=normalize(normal+(viewMatrix*vec4(n.x,0.,n.y,0.)).xyz*.045*(1.-.7*smoothstep(15.,120.,length(vViewPosition)))); }`); }; m.customProgramCacheKey = () => 'natW'; return m; }

  // ---- look-ups, built once -------------------------------------------------------------------
  _index() { // map lines resampled to even steps and filed by chunk; hedges + walls also in a grid for "is there one already?"
    const W = this.w; this.runs = new Map(); this.grid = new Map(); const steps = { hedge: STEP, wall: 2, fence: STEP, treerow: 8, rail: 4, stream: 5, river: 5 };
    const extra = [], side = (e, z0, z1, x1, out, east) => { const p = []; for (let i = 0; i < e.n; i++) if (e.z[i] > z0 && e.z[i] < z1 && e.x[i] < x1) { const j = Math.min(e.n - 2, i), dx = e.x[j + 1] - e.x[j], dz = e.z[j + 1] - e.z[j], l = Math.hypot(dx, dz) || 1, s = dz > 0 === east ? -1 : 1; p.push(e.x[i] - dz / l * out * s, e.z[i] + dx / l * out * s); } if (p.length > 4) extra.push({ kind: 'wall', p, h: 1.6 }); };
    for (const e of W.edges) if (e.name === 'Barn Close' && e.town) { side(e, 236, 318, -255, e.hw + PAVE + 1.5, false); }
    [...HR ? W.lines.filter(l => l.kind !== 'hedge' && l.kind !== 'fence') : W.lines, ...extra, ...HEDGES].forEach((l, id) => { const P = l.p, st = steps[l.kind]; if (!st) return; const s = [0]; for (let i = 2; i < P.length; i += 2) s.push(s.at(-1) + Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1])); const len = s.at(-1); if (len < 1) return;
      const n = Math.max(1, Math.round(len / st)), q = new Float32Array(n * 2 + 2); for (let k = 0, i = 0; k <= n; k++) { const d = len * k / n; while (i < s.length - 2 && s[i + 1] < d) i++; const t = clamp((d - s[i]) / (s[i + 1] - s[i] || 1)); q[2 * k] = lerp(P[2 * i], P[2 * i + 2], t); q[2 * k + 1] = lerp(P[2 * i + 1], P[2 * i + 3], t); }
      const o = { id, kind: l.kind, q, n, h: l.h }; this._file(this.runs, o, n, k => [(q[2 * k] + q[2 * k + 2]) / 2, (q[2 * k + 1] + q[2 * k + 3]) / 2]);
      if (l.kind === 'hedge' || l.kind === 'wall') for (let i = 2; i < P.length; i += 2) { const a = [P[i - 2], P[i - 1], P[i], P[i + 1]]; for (let x = Math.floor((Math.min(a[0], a[2]) - 6) / 32); x <= Math.floor((Math.max(a[0], a[2]) + 6) / 32); x++) for (let z = Math.floor((Math.min(a[1], a[3]) - 6) / 32); z <= Math.floor((Math.max(a[1], a[3]) + 6) / 32); z++) { const k = x * 2048 + z; (this.grid.get(k) || this.grid.set(k, []).get(k)).push(a); } } });
  }
  _file(map, o, n, at) { let k0 = null, a = 0; for (let k = 0; k <= n; k++) { const p = k < n && at(k), c = p ? key(Math.floor(p[0] / CHUNK), Math.floor(p[1] / CHUNK)) : null; if (c !== k0) { if (k0 !== null) (map.get(k0) || map.set(k0, []).get(k0)).push({ o, a, b: k }); k0 = c; a = k; } } }
  _mapped(x, z, m) { const l = this.grid.get(Math.floor(x / 32) * 2048 + Math.floor(z / 32)); if (l) for (const [ax, az, bx, bz] of l) { const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)); if (Math.hypot(x - ax - dx * t, z - az - dz * t) < m) return true; } return false; }
  _chains() { // roads joined through plain bends into long runs, so hedges don't break where the map data does
    const W = this.w, used = new Set(), ok = e => RURAL.has(e.cls) && !e.bridge && e.len > 1, out = (e, n) => { const f = e.a === n, i = f ? 0 : e.n - 1, j = f ? Math.min(2, e.n - 1) : Math.max(0, e.n - 3), dx = e.x[j] - e.x[i], dz = e.z[j] - e.z[i], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }; this.road = new Map();
    const walk = (e, n, add) => { for (;;) { const N = W.nodes[n]; if (N.edges.length !== 2) return n; const o = W.edges[N.edges[0] === e.id ? N.edges[1] : N.edges[0]]; if (!ok(o) || used.has(o.id)) return n; used.add(o.id); const f = o.a === n; add(o, f); n = f ? o.b : o.a; e = o; } };
    const gaps = (n, own) => { const N = W.nodes[n], g = [0, 0]; if (N.edges.length < 3) return g; const d = out(own, n); for (const s of [0, 1]) { let best = 2.62, q = null; for (const id of N.edges) { const o = W.edges[id]; if (o === own) continue; const v = out(o, n), cr = d[0] * v[1] - d[1] * v[0], an = Math.acos(clamp(d[0] * v[0] + d[1] * v[1], -1, 1)); if ((s ? cr > 0 : cr < 0) && an < best) { best = an; q = o; } } if (q) { const sn = Math.max(.35, Math.sin(best)); g[s] = SMALL.has(q.cls) || SMALL.has(own.cls) ? (q.hw + 1.6) / sn + 1 : Math.max(10.5, (q.hw + 3) / sn + 4); } } return g; };
    for (const e of W.edges) { if (!ok(e) || used.has(e.id)) continue; used.add(e.id); const seq = [[e, true]], nb = walk(e, e.b, (o, f) => seq.push([o, f])), na = walk(e, e.a, (o, f) => seq.unshift([o, !f]));
      const X = [], Z = [], E = [], S = [0]; for (const [q, f] of seq) for (let i = 0; i < q.n; i++) { const j = f ? i : q.n - 1 - i, x = q.x[j], z = q.z[j]; if (X.length) { const d = Math.hypot(x - X.at(-1), z - Z.at(-1)); if (d < .05) continue; S.push(S.at(-1) + d); } X.push(x); Z.push(z); E.push(q.id); }
      const len = S.at(-1), n = Math.max(2, Math.round(len / STEP)), q = new Float32Array(n * 2 + 2), ed = new Int32Array(n + 1); if (X.length < 2) continue; for (let k = 0, i = 0; k <= n; k++) { const d = len * k / n; while (i < S.length - 2 && S[i + 1] < d) i++; const t = clamp((d - S[i]) / (S[i + 1] - S[i] || 1)); q[2 * k] = lerp(X[i], X[i + 1], t); q[2 * k + 1] = lerp(Z[i], Z[i + 1], t); ed[k] = E[i + 1]; }
      const gb = gaps(nb, seq.at(-1)[0]); this._file(this.road, { id: e.id, q, ed, n, len, ga: gaps(na, seq[0][0]), gb: [gb[1], gb[0]] }, n, k => [(q[2 * k] + q[2 * k + 2]) / 2, (q[2 * k + 1] + q[2 * k + 3]) / 2]); }
  }
  _area(x, z) { const w = this.w, h = w.meta.half, l = w.areaCells.get(Math.floor((z + h) / 128) * w.aw + Math.floor((x + h) / 128)); if (l) for (let i = l.length - 1; i >= 0; i--) { const a = l[i]; if (x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1 && inside(a.p, x, z)) return a; } return null; }
  _blds(cx, cz) { const out = [], x0 = cx * CHUNK - 32, z0 = cz * CHUNK - 32, x1 = x0 + CHUNK + 64, z1 = z0 + CHUNK + 64; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const b of (this.w.bldByChunk.get(key(cx + i, cz + j)) || []).flatMap(b => b.p0 ? [b, { ...b, p: b.p0 }] : [b])) { let a = 1e9, c = 1e9, d = -1e9, e = -1e9; for (let k = 0; k < b.p.length; k += 2) { a = Math.min(a, b.p[k]); d = Math.max(d, b.p[k]); c = Math.min(c, b.p[k + 1]); e = Math.max(e, b.p[k + 1]); } if (a < x1 && d > x0 && c < z1 && e > z0) out.push({ id: b.id, p: b.p, x: b.cx, z: b.cz, house: HOUSE.has(b.kind), x0: a, z0: c, x1: d, z1: e }); } return out; }
  /** Distance to the nearest building (at most m; -1 inside one). */
  _bd(bl, x, z, m) { for (const b of bl) { if (x < b.x0 - m || x > b.x1 + m || z < b.z0 - m || z > b.z1 + m) continue; if (inside(b.p, x, z)) return -1; const p = b.p; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], t = clamp(((x - p[j]) * dx + (z - p[j + 1]) * dz) / (dx * dx + dz * dz || 1)), d = Math.hypot(x - p[j] - dx * t, z - p[j + 1] - dz * t); if (d < m) m = d; } } return m; }
  /** Metres from the nearest road or pavement edge (negative = on it). */
  _clear(x, z) { let k = 99; for (const r of this.w.roadsNear(x, z)) if (!r.e.bridge) k = Math.min(k, r.d - r.e.hw - pav(r.e)); return k; }
  /** On a bridge, or within m metres of one? */
  _bridge(x, z, m) { return this.w.roadsNear(x, z).some(r => r.e.bridge && r.d < r.e.hw + m); }
  /** Slides a point off any road so that something `h` wide each way fits; false if it sits in the middle of one. Result in this._o. */
  _off(x, z, h) { for (let it = 0; it < 4; it++) { let b = null, bk = 1e9; for (const r of this.w.roadsNear(x, z)) { if (r.e.bridge) continue; const k = r.d - r.e.hw - pav(r.e) - h - .3; if (k < bk) { bk = k; b = r; } } if (!b || bk >= -.01) { this._o[0] = x; this._o[1] = z; return true; } if (it === 3 || b.d < b.e.hw * .55) return false; const e = b.e, px = lerp(e.x[b.i], e.x[b.i + 1], b.t), pz = lerp(e.z[b.i], e.z[b.i + 1], b.t), s = (b.d - bk + .02) / b.d; x = px + (x - px) * s; z = pz + (z - pz) * s; } return false; }

  /** Keeps the roads clear overhead. A tree whose leaves would hang low over one is swapped for a high-crowned one (grown a bit if
   *  need be); a shrub is drawn in to the verge instead. Returns {sp, s, wide}, or null if it cannot stand there at all. */
  _trim(x, y, z, sp, s, wide) {
    let edge = 1e9, road = -1e9; const { reach, low } = this.ext[sp], top = SPEC[sp].H * s;
    for (const r of this.w.roadsNear(x, z)) { const k = r.d - r.e.hw - .3; if (k >= reach * s * wide || y + top < r.y + .5 || y + low * s >= r.y + CLEAR) continue; edge = Math.min(edge, k); road = Math.max(road, r.y); }
    if (edge === 1e9) return { sp, s, wide };
    if (top >= 6.5) { const to = LIFT[sp], need = Math.max(top / SPEC[to].H, (road + CLEAR - y) / this.ext[to].low); if (need < 1.5) return { sp: to, s: need, wide: clamp(wide * s * SPEC[sp].R / (need * SPEC[to].R), .6, 1.5) }; }
    const w = edge / (reach * s); if (w >= .55) return { sp, s, wide: Math.min(wide, w) };
    const small = edge / (reach * .55); return small > .45 ? { sp, s: small, wide: .55 } : null;
  }

  // ---- what stands where in a chunk (kept, so a change of detail level costs nothing) -------------------------------
  * _place(cx, cz) {
    while (!this.ready) yield; const K = key(cx, cz), hit = this.cache.get(K); if (hit) return hit; const W = this.w, x0 = cx * CHUNK, z0 = cz * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK, P = { H: [], T: [], F: [], W: [], rail: [], wet: [] }, bl = this._blds(cx, cz); let t0 = performance.now(); const late = () => performance.now() - t0 > 1.6;
    const open = (x, z, m = 0) => OPENINGS.some(o => Math.hypot(o[0] - x, o[1] - z) < o[2] + m), guess = (x, z) => this._guess(x, z);
    const inC = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1, Y = (x, z) => inC(x, z) ? W.terrainY(x, z) : W.carved(x, z);
    const tree = (x, z, sp, s, D = 85, room = 1.4) => { if (sp > 3) room = Math.max(room, SPEC[sp].R * s * .8 + .3); if (!inC(x, z) || this._clear(x, z) < room || this._bd(bl, x, z, 2.2 + SPEC[sp].R * s * .45) < 2 + SPEC[sp].R * s * .4) return; put(x, z, sp, s, D, .9 + .2 * rnd(x * 10, z * 10, 5)); }, put = (x, z, sp, s, D, wide) => { const y = Y(x, z) - .08, t = this._trim(x, y, z, sp, s, wide); if (t) P.T.push(x, y, z, t.s, Math.round(t.wide * 100) * 10 + rnd(x * 10, z * 10, 1) * 6.283, t.sp, D, rnd(x * 10, z * 10, 2)); };
    // hedges: pieces between consecutive samples that both exist
    const lay = (n, a, b, at, gate, id) => { const S = []; for (let k = a - 1; k <= b + 1; k++) S.push(k < 0 || k > n ? null : at(k)); const A = k => S[k - a + 1], miss = k => k < 0 || k >= n || !A(k) || !A(k + 1) || !!A(k).f || !!A(k + 1).f || gate(k);
      for (let k = a; k < b; k++) { const p = A(k), q = A(k + 1); if (miss(k)) { if (gate(k)) { const r = A(k + 2); if (gate(k + 1) && p && r && !p.f && !r.f) P.F.push([p.x, p.y, p.z, r.x, r.y, r.z, 2]); } else if (p && q) P.F.push([p.x, p.y, p.z, q.x, q.y, q.z, (p.f || q.f) - 1]); else if (!HR && p && !p.f && p.seen && rnd(id, k, 9) < .55) { const r = [A(k + 2), A(k + 3)].find(v => v && !v.f); if (r) P.F.push([p.x, p.y, p.z, r.x, r.y, r.z, 2]); } continue; }
        if (Math.hypot(p.x - q.x, p.z - q.z) > 6) continue; const ta = miss(k - 1) ? .55 : 1, tb = miss(k + 1) ? .55 : 1, r = rnd(id, k, 3); P.H.push(p.x, p.y, p.z, p.h * (ta < 1 ? .74 : 1), q.x, q.y, q.z, q.h * (tb < 1 ? .74 : 1), p.nx * p.w * ta, p.nz * p.w * ta, q.nx * q.w * tb, q.nz * q.w * tb, k * STEP, r, p.r, p.t);
        if (r < .026 && p.h > 1.2 && !p.low && !p.seen) tree(p.x + p.nx * .2, p.z + p.nz * .2, r < .009 ? 0 : r < .017 ? 1 : r < .022 ? 4 : 2, .62 + rnd(id, k, 4) * .5, 85, 1); } };
    const shape = (x, z, s) => { const n = clamp((vnoise(x / 80, z / 80, s) - .22) / .56); return { h: lerp(this.hLane[0], this.hLane[1], n * n * (3 - 2 * n)), w: .6 + .3 * vnoise(x / 50, z / 50, s + 1), r: vnoise(x / 60, z / 60, s + 2) < .55 ? .7 : 1.35, t: vnoise(x / 45, z / 45, s + 3) }; };
    for (const { o: c, a, b } of this.road.get(K) || []) for (const sd of [0, 1]) { const sg = sd * 2 - 1, st = c.len / c.n, G = 22, id = c.id * 2 + sd;
      const gate = k => { const g = Math.floor(k / G), at = g * G + 4 + Math.floor(rnd(id, g, 6) * 13); return rnd(id, g, 5) < .4 && (k === at || k === at + 1) && at + 2 < c.n; };
      lay(c.n, a, b, k => { const s = k * st; if (s < c.ga[sd] || c.len - s < c.gb[sd]) return null; const e = W.edges[c.ed[k]], q = c.q, x = q[2 * k], z = q[2 * k + 1], i = Math.max(0, k - 1), j = Math.min(c.n, k + 1); let tx = q[2 * j] - q[2 * i], tz = q[2 * j + 1] - q[2 * i + 1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; const nx = -tz * sg, nz = tx * sg;
        const v = shape(x + nx * 60, z + nz * 60, 11), big = e.cls === 'primary' || e.cls === 'trunk' || e.cls === 'trunk_link', o = e.hw + pav(e) + (big ? 2.6 : 1.25) + (big ? 1.4 : .6) * vnoise(x / 40, z / 40, 15) + v.w, X = x + nx * o, Z = z + nz * o, ar = this._area(X + nx * 1.5, Z + nz * 1.5), ki = ar ? ar.kind : ''; if (open(x, z, 1) || open(X, Z, 1)) return null;
        if (e.name === 'Barn Close' && x < -255) return this._barnClose(x, z, nx, nz, sg, v, HR && { h: HR.height(x + nx * (e.hw + 2.4), z + nz * (e.hw + 2.4), 2.6) || (nx < 0 ? 2.4 : 0) }, e, bl, Y); if (NOHEDGE.has(ki)) return null;
        if (HR) { // every hedge is known: a field with nothing beside the road gets post and wire
          if (e.town || ki !== 'meadow' || e.cls === 'track' || vnoise(x / 60, z / 60, 33) >= .5 || HR.near(X, Z, 5) || this._mapped(X, Z, 4.6) || this._bd(bl, X, Z, 6) < 6 || this._clear(X, Z) < .5) return null; return { x: X, y: Y(X, Z) - .05, z: Z, nx: nx * sg, nz: nz * sg, ...v, f: 1 }; }
        if (e.town && (!OPEN.has(ki) || this._bd(bl, X, Z, 20) < (e.cls === 'residential' ? 18 : 12))) return null;
        if (e.cls === 'track' && vnoise(x / 130, z / 130, 21 + sd) < .38) return null; if (this._mapped(X, Z, 4.6) || this._bd(bl, X, Z, v.w + .9) < v.w + .85 || this._clear(X, Z) < v.w + .35) return null;
        let low = ki === 'garden'; for (const h of bl) if (h.house) { const ax = h.x - x, az = h.z - z, la = ax * nx + az * nz; if (la > 0 && la < 30) { const al = ax * tx + az * tz; if (Math.abs(al) < 16) low = true; if (Math.abs(al - (rnd(h.id) < .5 ? 5 : -5)) < 2.1) return null; if (la < 9 && Math.abs(al) < 7) return null; } }
        const f = !low && e.cls !== 'track' && vnoise(x / 34 + sd * 40, z / 34, 31) < .11 ? 1 : 0; if (low) { v.h = lerp(this.hClip[0], this.hClip[1], v.t); v.r = .6; }
        return { x: X, y: Y(X, Z) - .05, z: Z, nx: nx * sg, nz: nz * sg, ...v, f, low }; }, gate, id); if (late()) { yield; t0 = performance.now(); } }
    if (HR) { yield* this._scanned(P, bl, lay, Y, inC, open, vnoise, x0, z0, x1, z1); t0 = performance.now(); }
    const gates = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const p of W.pointsByChunk.get(key(cx + i, cz + j)) || []) if (p.k === 'gate') gates.push(p);
    for (const { o: l, a, b } of this.runs.get(K) || []) { const q = l.q, nrm = k => { const i = Math.max(0, k - 1), j = Math.min(l.n, k + 1), dx = q[2 * j] - q[2 * i], dz = q[2 * j + 1] - q[2 * i + 1], d = Math.hypot(dx, dz) || 1; return [-dz / d, dx / d]; };
      if (l.kind === 'hedge') lay(l.n, a, b, k => { let x = q[2 * k], z = q[2 * k + 1]; const v = shape(x, z, 40 + l.id % 7); if (!this._off(x, z, v.w)) return null; x = this._o[0]; z = this._o[1]; for (const g of gates) if (Math.hypot(g.x - x, g.z - z) < 2.6) return null; if (this._bd(bl, x, z, v.w + .5) < v.w + .4) return null;
        if (open(x, z)) return null; const [nx, nz] = nrm(k), m = l.h ? { h: l.h * (.8 + .4 * v.t) } : null; if (m) { if (!m.h) return null; v.h = clamp(m.h, .9, 3.7); v.w = clamp(.34 + .17 * v.h, .5, .95); v.r = v.h > 1.7 ? 1.35 : .8; } else v.h *= .92; return { x, y: Y(x, z) - .05, z, nx, nz, ...v, seen: !!m }; }, () => false, 1e5 + l.id);
      else if (l.kind === 'treerow') { const sp = [2, 0, 1, 2, 0, 3, 4][Math.floor(rnd(l.id, 8) * 7)]; for (let k = a; k < b; k++) { const j = rnd(l.id, k); if (j > .9 || !guess(q[2 * k], q[2 * k + 1])) continue; tree(q[2 * k] + (j - .5) * 2, q[2 * k + 1] + (rnd(l.id, k, 2) - .5) * 2, rnd(l.id, k, 3) < .75 ? sp : Math.floor(rnd(l.id, k, 5) * 3), .7 + rnd(l.id, k, 4) * .45); } }
      else if (l.kind === 'wall' || l.kind === 'fence') { let prev = null; for (let k = a; k <= b; k++) { let x = q[2 * k], z = q[2 * k + 1], ok = this._off(x, z, .25); if (ok) { x = this._o[0]; z = this._o[1]; ok = this._bd(bl, x, z, .5) > .3 && !open(x, z); for (const g of gates) if (Math.hypot(g.x - x, g.z - z) < 1.6) ok = false; } const p = ok ? { x, y: Y(x, z), z } : null; if (p && prev) l.kind === 'wall' ? P.W.push([prev.x, prev.y, prev.z, p.x, p.y, p.z, l.h || 1.2 + rnd(l.id, 4) * .4]) : P.F.push([prev.x, prev.y, prev.z, p.x, p.y, p.z, rnd(l.id, 9) < .45 ? 1 : 0]); prev = p; } }
      else if (l.kind === 'rail') { const R = []; for (let k = a; k <= b; k++) { const x = q[2 * k], z = q[2 * k + 1], [nx, nz] = nrm(k); let y = 0, r0 = null; for (let i = -3; i <= 3; i++) y += W.baseHeight(x - nz * i * 9, z + nx * i * 9) / 7; y = Math.max(y + .3, W.carved(x, z) + .1); for (const r of W.roadsNear(x, z)) if (!r.e.bridge && r.d < r.e.hw + 1.6) r0 = r; if (r0) y = r0.y - .12; R.push({ x, y, z, nx, nz, x_: !!r0 }); } P.rail.push(R); }
      else { const hw = l.kind === 'river' ? 2.3 : .55, R = []; for (let k = a; k <= b; k++) { const x = q[2 * k], z = q[2 * k + 1], [nx, nz] = nrm(k), w = hw * (.8 + .5 * rnd(l.id, k)); let r0 = false; for (const r of W.roadsNear(x, z)) if (r.d < r.e.hw + 1.3) r0 = true; R.push(r0 || this._area(x, z)?.kind === 'water' ? null : { x, z, nx: nx * w, nz: nz * w, y: Math.max(Y(x, z), Y(x + nx * w, z + nz * w), Y(x - nx * w, z - nz * w)) + .04 }); } P.wet.push({ R, big: hw > 1 }); }
      if (late()) { yield; t0 = performance.now(); } }
    if (K === key(-2, 2)) this._home(P, Y);
    // single trees, then woods, scrub, orchards and gardens
    for (const [x0, z0, h, r] of this.scan?.get(K) || []) { let x = x0, z = z0; const tr = clamp(h * .05, .5, 1.3); if (this._bridge(x, z, tr)) continue; if (h > 5 && this._clear(x, z) < tr + .2) { if (!this._off(x, z, tr)) continue; [x, z] = this._o; } if (!inC(x, z) || open(x, z, 1.5) || this._clear(x, z) < (h > 5 ? .6 : r * .8 + .3) || this._bd(bl, x, z, 1.2) < 1) continue;
      const a = this._area(x, z), wood = a?.kind === 'wood', q = rnd(x * 10, z * 10, 3), slim = r / h; if (a?.kind === 'orchard') continue; const cedar = Math.hypot(x - 120, z - 108) < 9 || x > -338 && x < -318 && z > 400 && z < 560 && h > 4.5;
      const sp = cedar ? 3 : h < 4.2 ? (q < .7 ? 5 : 4) : h < 6.4 ? (q < .75 ? 4 : 2) : wood ? (q < .62 ? 2 : q < .82 ? 1 : 0) : slim < .14 && q < .3 ? 3 : q < .32 ? 0 : q < .55 ? 1 : 2, S = SPEC[sp], s = h / S.H; put(x, z, sp, s, wood && this._clear(x, z) > 20 ? 48 : clamp(22 + h * 5, 34, 105), clamp(Math.max(r, h * .2) / (S.R * s), .75, 1.7)); }
    if (late()) { yield; t0 = performance.now(); }
    for (const t of W.treesByChunk.get(K) || []) if (guess(t.x, t.z)) tree(t.x, t.z, t.conifer ? 3 : [0, 1, 2, 2, 4][Math.floor(rnd(t.x * 10, t.z * 10) * 5)], .65 + rnd(t.x * 10, t.z * 10, 7) * .5, 110, .7);
    const as = W.areasIn(x0, z0, x1, z1), has = k => as.some(a => a.kind === k); yield; t0 = performance.now();
    if (has('wood')) for (let j = 0; j < 32; j++) { for (let i = 0; i < 32; i++) { const X = x0 + i * 8, Z = z0 + j * 8, x = X + rnd(X, Z, 1) * 7, z = Z + rnd(X, Z, 2) * 7, a = this._area(x, z); if (a?.kind !== 'wood' || !guess(x, z)) continue; let edge = false; for (const [u, v] of [[11, 0], [-11, 0], [0, 11], [0, -11]]) if (this._area(x + u, z + v)?.kind !== 'wood') { edge = true; break; } edge ||= this._clear(x, z) < 11; const r = rnd(X, Z, 3), con = rnd(a.id, 5) < .16; if (!edge && r > .84) continue;
      tree(x, z, con && r < .7 ? 3 : r < .24 ? 0 : r < .45 ? 1 : 2, .78 + rnd(X, Z, 4) * .42, edge ? 72 : 42, 1.9); if (edge) { for (let u = 0; u < 2; u++) if (rnd(X, Z, 5 + u) < .8) tree(X + rnd(X, Z, 7 + u) * 8, Z + rnd(X, Z, 9 + u) * 8, rnd(X, Z, 12 + u) < .8 ? 5 : 4, .7 + rnd(X, Z, 11 + u) * .6, 75, .9); } } if (late()) { yield; t0 = performance.now(); } }
    if (has('scrub')) for (let X = x0; X < x1; X += 5) { for (let Z = z0; Z < z1; Z += 5) if (rnd(X, Z, 21) < (guess(X, Z) ? .5 : .2)) { const x = X + rnd(X, Z, 22) * 5, z = Z + rnd(X, Z, 23) * 5; if (this._area(x, z)?.kind === 'scrub') tree(x, z, rnd(X, Z, 24) < .6 ? 5 : 4, .6 + rnd(X, Z, 25) * .6, 80, 1.2); } if (late()) { yield; t0 = performance.now(); } }
    if (has('garden')) for (let X = x0; X < x1; X += 16) { for (let Z = z0; Z < z1; Z += 16) { const r = rnd(X, Z, 31); if (r > .5 || !guess(X, Z)) continue; const x = X + rnd(X, Z, 32) * 16, z = Z + rnd(X, Z, 33) * 16; if (this._area(x, z)?.kind === 'garden') tree(x, z, r < .17 ? 5 : r < .36 ? 4 : r < .4 ? 3 : r < .45 ? 1 : 2, r < .36 ? .65 + r : .42 + r * .4, 90, 1.6); } if (late()) { yield; t0 = performance.now(); } }
    for (const a of as) if (a.kind === 'orchard') { const an = rnd(a.id, 3) * Math.PI, c = Math.cos(an), s = Math.sin(an), mx = (a.x0 + a.x1) / 2, mz = (a.z0 + a.z1) / 2, cxx = (Math.max(a.x0, x0) + Math.min(a.x1, x1)) / 2 - mx, czz = (Math.max(a.z0, z0) + Math.min(a.z1, z1)) / 2 - mz, R = Math.hypot(Math.min(a.x1, x1) - Math.max(a.x0, x0), Math.min(a.z1, z1) - Math.max(a.z0, z0)) / 2, u0 = cxx * c + czz * s, v0 = -cxx * s + czz * c; for (let u = Math.ceil((u0 - R) / 6.5); u * 6.5 < u0 + R; u++) for (let v = Math.ceil((v0 - R) / 5); v * 5 < v0 + R; v++) { const x = mx + u * 6.5 * c - v * 5 * s, z = mz + u * 6.5 * s + v * 5 * c; if (inC(x, z) && rnd(u, v, a.id) < .94 && this._area(x, z) === a) tree(x, z, 4, .72 + rnd(u, v, 5) * .2, 80, 2); } }
    for (const a of as) if (a.kind === 'water') { const p = clip(a.p, x0, z0, x1, z1); if (p.length < 6) continue; let f = this.areaY.get(a.id); if (f === undefined) { const h = []; for (let i = 0; i < a.p.length; i += 2) h.push(W.carved(a.p[i], a.p[i + 1])); h.sort((u, v) => u - v); f = h.at(-1) - h[0] > .5 ? null : h[h.length >> 1] + .12; this.areaY.set(a.id, f); }
      if (f !== null) { P.wet.push({ poly: p, y: f, big: true }); continue; } // level ponds are one sheet; anything on a slope is draped in 8 m tiles
      for (let v = z0; v < z1; v += 8) { if (v > a.z1 || v + 8 < a.z0) continue; const row = clip(p, x0, v, x1, v + 8); if (row.length < 6) continue; for (let u = x0; u < x1; u += 8) { if (u > a.x1 || u + 8 < a.x0) continue; const q = clip(row, u, v, u + 8, v + 8); if (q.length < 6) continue; const y = []; for (let i = 0; i < q.length; i += 2) y.push(Y(q[i], q[i + 1]) + .1); P.wet.push({ poly: q, y, big: true }); } if (late()) { yield; t0 = performance.now(); } } }
    P.H = Float32Array.from(P.H); P.T = Float32Array.from(P.T); this.cache.set(K, P); if (this.cache.size > 170) this.cache.delete(this.cache.keys().next().value); return P;
  }

  /** 49 Barn Close: a low rubble wall with a clipped hedge on it along the front, a pale picket gate beside a stone gatepost, and the big laurel at the right-hand end. */
  /** The lines of hedges.json in this chunk. Each piece belongs to the chunk its middle lies in. */
  * _scanned(P, bl, lay, Y, inC, open, noise, x0, z0, x1, z1) {
    let t0 = performance.now(); const o = this._o, own = (x, z) => { if (x > -255 || z < 225 || z > 640) return false; for (const r of this.w.roadsNear(x, z)) if (r.e.name === 'Barn Close' && r.d < r.e.hw + 4.6) return x < lerp(r.e.x[r.i], r.e.x[r.i + 1], r.t) || z > 358 || z < 322; return false; }; // Barn Close follows the pictures
    for (const l of HR.lines(x0, z0, x1, z1)) { const kind = HR.kind[l], R = HR.run(l, kind === WALL ? 2 : kind === GATE ? 99 : STEP), { q, h, w, n } = R, lane = R.len > 25; let a = -1;
      const nrm = k => { const i = Math.max(0, k - 1), j = Math.min(n, k + 1), dx = q[2 * j] - q[2 * i], dz = q[2 * j + 1] - q[2 * i + 1], d = Math.hypot(dx, dz) || 1; return [-dz / d, dx / d]; };
      const at = k => { const X = q[2 * k], Z = q[2 * k + 1], hw = clamp(w[k] * .4, kind ? .12 : .28, 1.4); if (!this._off(X, Z, Math.min(hw, .8) + .05) || Math.hypot(o[0] - X, o[1] - Z) > 2.6) return null; const x = o[0], z = o[1]; if (open(x, z) || own(x, z) || this._bridge(x, z, hw + .2) || this._mapped(x, z, x > 2080 && x < 2380 && z > -4930 && z < -4700 ? 4 : 1.4)) return null; const d = this._bd(bl, x, z, hw + .3); if (d < .3) return null;
        if (kind) return { x, y: Y(x, z), z }; const [nx, nz] = nrm(k), t = noise(x / 45, z / 45, 43), H = clamp(h[k], .55, 4.2); return { x, y: Y(x, z) - .05, z, nx, nz, h: H * (.95 + .1 * t), w: Math.min(hw, d - .05), r: hw > .9 || lane && H > 1.6 && this._bd(bl, x, z, 16) >= 16 ? 1.3 : .45, t, seen: true }; };
      for (let k = 0; k <= n; k++) { const c = k < n && inC((q[2 * k] + q[2 * k + 2]) / 2, (q[2 * k + 1] + q[2 * k + 3]) / 2); if (c && a < 0) a = k; if (c || a < 0) continue; const b = k;
        if (!kind) lay(n, a, b, at, () => false, 2e5 + l); else { let p = null; for (let i = a; i <= b; i++) { const v = at(i); if (p && v) kind === WALL ? P.W.push([p.x, p.y, p.z, v.x, v.y, v.z, clamp((h[i] + h[i - 1]) / 2, .5, 2.4)]) : P.F.push([p.x, p.y, p.z, v.x, v.y, v.z, kind === GATE ? 2 : h[i] > 1.25 ? 3 : 1]); p = v; } } a = -1; }
      if (performance.now() - t0 > 1.6) { yield; t0 = performance.now(); } }
  }
  _home(P, Y) {
    const tx = .287, tz = -.958, nx = .958, nz = .287, L = []; for (let i = 0; i <= 14; i++) { const x = -353 + tx * i * 1.02, z = 627.9 + tz * i * 1.02; let o = 2.5; while (o > .85 && this._clear(x + nx * o, z + nz * o) < .3) o -= .1; L.push(o > .85 ? [x + nx * o, z + nz * o] : null); }
    for (let i = 0; i < 14; i++) { const a = L[i], b = L[i + 1]; if (!a || !b) continue; const ya = Y(...a), yb = Y(...b); if (i === 6) { P.F.push([a[0], ya, a[1], b[0], yb, b[1], 4]); P.W.push([a[0] - tx * .34, ya, a[1] - tz * .34, a[0], ya, a[1], 1.4]); continue; }
      P.W.push([a[0], ya, a[1], b[0], yb, b[1], i > 10 ? .7 : 1.05]); if (i < 11) P.H.push(a[0] - nx * .12, ya + .8, a[1] - nz * .12, .85, b[0] - nx * .12, yb + .8, b[1] - nz * .12, .85, nx * .34, nz * .34, nx * .34, nz * .34, i * 1.02, rnd(i, 49), .35, .35); }
    const x = -347.9, z = 612.4; if (this._clear(x, z) > 1) P.T.push(x, Y(x, z) - .1, z, 1.05, 1050, 5, 90, .2);
  }

  /** The player's street, from the pictures: a tall wild hedge right beside the tarmac on the west side, grey panel fences and clipped beech on the east. */
  _barnClose(x, z, nx, nz, sg, v, m, e, bl, Y) {
    const west = nx < 0; if (Math.hypot(x + 356, z - 623) < 21 || m && !m.h) return null; if (!west && z < 360) return null; const fence = !west && vnoise(z / 19, 3, 5) < .56, w = west ? .85 : .45, o = west ? e.hw + 1.75 : e.hw + PAVE + (fence ? .3 : .2 + w), X = x + nx * o, Z = z + nz * o; if (this._bd(bl, X, Z, w + .6) < w + .5) return null;
    for (const r of this.w.roadsNear(X, Z)) if (r.e.id !== e.id && r.e.name !== e.name && r.d < r.e.hw + w + .4) return null; return { x: X, y: Y(X, Z) - .05, z: Z, nx: nx * sg, nz: nz * sg, h: west ? clamp((m ? m.h : 2.6) * 1.3, 2.2, 3.7) : clamp(m ? m.h : 1.5, 1.1, 2), w, r: west ? 1.4 : .5, t: west ? v.t : .9, f: fence ? 4 : 0, seen: true };
  }

  * build(c) {
    const P = yield* this._place(c.cx, c.cz), y = this.w.baseHeight(c.x0 + 128, c.z0 + 128), ball = new THREE.Sphere(V(c.x0 + 128, y + 6, c.z0 + 128), 205), mine = c.nat = []; yield;
    const add = (model, data, stride, names, mat, cast) => { const g = this._inst(model, data, stride, names); g.boundingSphere = ball; const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.receiveShadow = !c.lod; if (cast) { m.castShadow = true; m.customDepthMaterial = mat.userData.depth; } c.group.add(m); if (mat.userData.pre) c.group.add(twin(m, true)); mine.push(g); };
    if (P.H.length) add(this.gBody[c.lod], c.lod ? longer(P.H) : P.H, 16, ['iA', 'iB', 'iN', 'iS'], this.mBody, !c.lod); if (P.T.length) add(this.gImp, P.T, 8, ['iT', 'iU'], this.mImp, false);
    if (P.W.length) c.group.add(this._walls(c, P.W).mesh(this.mWall)); if (P.F.length && !c.lod) c.group.add(this._fences(c, P.F)); if (P.rail.length) c.group.add(this._rails(c, P.rail).mesh(this.mRail)); this._water(c, P.wet); yield;
    if (!c.lod) { const H = P.H, T = P.T, redraw = i => { this.dirty = true; const b = mine[i]?.userData.buf; if (b) b.needsUpdate = true; };
      for (let i = 0; i < H.length; i += 16) { const h = (H[i + 3] + H[i + 7]) / 2, y = H[i + 1]; if (h <= 0) continue;
        if (h < 1.6) c.addSegment(H[i], H[i + 2], H[i + 4], H[i + 6], 'fence', y + h, panel(0, 0, { ax: H[i], az: H[i + 2], bx: H[i + 4], bz: H[i + 6], y, h, color: '#4d5a30', kind: 'hedge', onBreak: () => { H[i + 3] = H[i + 7] = 0; H[i + 1] -= 60; H[i + 5] -= 60; redraw(0); } })); // a low hedge gives way
        else for (const s of [-.75, .75]) c.addSegment(H[i] + H[i + 8] * s, H[i + 2] + H[i + 9] * s, H[i + 4] + H[i + 10] * s, H[i + 6] + H[i + 11] * s, 'hedge', y + H[i + 3]); } yield;
      for (let i = 0; i < T.length; i += 8) { const s = SPEC[T[i + 5]], r = s.tr * T[i + 3] * 1.05; if (r <= 0) continue; if (r > .2) { c.addCircle(T[i], T[i + 2], r, 'wall', T[i + 1] + 6); continue; }
        c.addCircle(T[i], T[i + 2], Math.max(.08, r), 'prop', T[i + 1] + 3, panel(0, 0, { ax: T[i] - .4, az: T[i + 2], bx: T[i] + .4, bz: T[i + 2], y: T[i + 1], h: 2, color: '#5b4a35', kind: 'hedge', onBreak: () => { T[i + 3] = 0; redraw(P.H.length ? 1 : 0); } })); } }
    this.live.set(c.key, { c, P }); this.dirty = true;
  }
  drop(c) { for (const g of c.nat || []) { for (const n of Object.keys(g.attributes)) if (!g.userData.own.includes(n)) g.deleteAttribute(n); g.setIndex(null); g.dispose(); } if (this.live.get(c.key)?.c === c) { this.live.delete(c.key); this.dirty = true; } }

  _walls(c, L) { const S = new Solid(); let off = 0; for (const [ax, ay, az, bx, by, bz, h] of L) { const l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l, t = .85 + .25 * rnd(ax * 10, az * 10); S.beam([ax, ay + h / 2 - .15, az], [bx, by + h / 2 - .15, bz], [nx * .22, 0, nz * .22], [0, h / 2 + .15, 0], [t, t * .98, t * .94], 1.9, off, true); off += l; c.addSegment(ax, az, bx, bz, 'wall', Math.max(ay, by) + h);
      const n = c.lod ? 1 : Math.max(1, Math.round(l / .34)); for (let i = 0; i < n; i++) { const r = rnd(ax * 10 + i, az * 10, 3), u = i / n, v = (i + 1) / n, k = c.lod ? .05 : .045 + r * .014, q = .86 + r * .2, y = lerp(ay, by, (u + v) / 2) + h + k; S.beam([lerp(ax, bx, u), y, lerp(az, bz, u)], [lerp(ax, bx, v), y, lerp(az, bz, v)], [nx * (.24 + r * .03), 0, nz * (.24 + r * .03)], [0, k, 0], [q * .92, q * .9, q * .86], 1.9, off + i * .7); } } return S; }
  /** t: 0 post and wire, 1 post and rail, 2 field gate between posts, 3 grey panels between concrete posts. Every stretch can be smashed. */
  _fences(c, L) { const S = new Solid(), refs = []; for (const [ax, ay, az, bx, by, bz, t] of L) { const l = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / l, dz = (bz - az) / l, nx = -dz, nz = dx, r = rnd(ax * 10, az * 10), q = .75 + r * .5, C = [q, q, q], v0 = S.nv, post = (x, y, z, h, w, C1 = C) => S.beam([x, y - .2, z], [x + (r - .5) * .06, y + h, z], [w * dx, 0, w * dz], [w * nx, 0, w * nz], C1, .8, r), rail = (h, k, w, u = 0, v = 1, h2 = h, C1 = C) => S.beam([lerp(ax, bx, u) + nx * .05, lerp(ay, by, u) + h, lerp(az, bz, u) + nz * .05], [lerp(ax, bx, v) + nx * .05, lerp(ay, by, v) + h2, lerp(az, bz, v) + nz * .05], [nx * w, 0, nz * w], [0, k, 0], C1, .8, r * 3); let h = 1.1, kind = 'rail', color = '#7d705c';
      if (t === 2) { h = 1.25; kind = 'gate'; const G = r < .55 ? [1.75, 1.85, 1.9] : C, th = r < .55 ? .022 : .038; post(ax + dx * .55, ay, az + dz * .55, 1.35, .1); post(bx - dx * .55, by, bz - dz * .55, 1.35, .1); if (r < .55) { kind = 'metal'; color = '#9aa1a4'; } const a = .7 / l, b = 1 - a; for (const y of [.25, .45, .66, .9, 1.17]) rail(y, th, .014, a, b, y, G); rail(.25, .03, .014, a, .5, 1.15, G); rail(1.15, .03, .014, .5, b, .25, G); for (const u of [a + .02, .5, b - .02]) rail(.7, .48, .014, u - .012, u + .012, .7, G); }
      else if (t === 4) { h = 1; kind = 'gate'; color = '#c9bfa8'; const K = [2.5, 2.45, 2.3]; for (let i = 0; i < 8; i++) { const u = (i + .5) / 8; S.beam([lerp(ax, bx, u), lerp(ay, by, u) + .08, lerp(az, bz, u)], [lerp(ax, bx, u), lerp(ay, by, u) + .92 + .08 * Math.sin(u * Math.PI), lerp(az, bz, u)], [nx * .012, 0, nz * .012], [dx * .04, 0, dz * .04], K, .8, i); } for (const y of [.25, .75]) rail(y, .035, .02, 0, 1, y, K); }
      else if (t === 3) { h = 1.75; kind = 'panel'; color = '#8b8780'; post(ax, ay, az, 1.8, .06, [1.75, 1.72, 1.66]); const n = Math.max(2, Math.round(l / .3)); for (let i = 0; i < n; i++) { const k = 1.15 + .3 * rnd(ax * 10 + i, az * 10, 4), K = [k, k * 1.01, k * 1.02], o = i % 2 * .018; S.beam([lerp(ax, bx, (i + .5) / n) + nx * o, lerp(ay, by, (i + .5) / n) + .12, lerp(az, bz, (i + .5) / n) + nz * o], [lerp(ax, bx, (i + .5) / n) + nx * o, lerp(ay, by, (i + .5) / n) + 1.72, lerp(az, bz, (i + .5) / n) + nz * o], [nx * .011, 0, nz * .011], [dx * l / n * .54, 0, dz * l / n * .54], K, .8, i, false); } for (const y of [.12, 1.74]) rail(y, .05, .02, 0, 1, y, [1.3, 1.3, 1.3]); }
      else if (t) { post(ax, ay, az, 1.2, .055); for (const y of [.4, .75, 1.08]) rail(y, .045, .018); } else { post(ax, ay, az, 1.15, .04); for (const y of [.35, .7, 1.05]) rail(y, .007, .007); }
      const ref = panel(v0, S.nv - v0, { ax, az, bx, bz, y: Math.min(ay, by), h, color, kind }); refs.push(ref); c.addSegment(ax, az, bx, bz, 'fence', Math.max(ay, by) + h, ref); } const m = S.mesh(this.mFence); for (const r of refs) r.geo = m.geometry; return m; }
  _rails(c, L) { const S = new Solid(), n3 = V(0, 0, 0); for (const R of L) for (let i = 1; i < R.length; i++) { const a = R[i - 1], b = R[i], P = (p, o, h) => [p.x + p.nx * o, p.y + h, p.z + p.nz * o], l = Math.hypot(b.x - a.x, b.z - a.z), st = i * 4 / 1.6, strip = (o0, h0, o1, h1, col) => { n3.set(-(h1 - h0) * a.nx, o1 - o0, -(h1 - h0) * a.nz).normalize(); S.quad(P(a, o0, h0), P(b, o0, h0), P(b, o1, h1), P(a, o1, h1), [n3.x, n3.y, n3.z], [[st, o0 / 1.6], [st + l / 1.6, o0 / 1.6], [st + l / 1.6, o1 / 1.6], [st, o1 / 1.6]], 0, col); };
      if (!a.x_ && !b.x_) { strip(3.1, -1.1, 1.75, 0, [.95, .92, .88]); strip(1.75, 0, -1.75, 0, [1, .97, .93]); strip(-1.75, 0, -3.1, -1.1, [.95, .92, .88]); if (!c.lod) { const m = Math.round(l / .66); for (let k = 0; k < m; k++) { const t = (k + .5) / m, x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t) + .03, z = lerp(a.z, b.z, t), g = .95 + .3 * rnd(x * 10, z * 10); S.beam([x - a.nx * 1.27, y, z - a.nz * 1.27], [x + a.nx * 1.27, y, z + a.nz * 1.27], [a.nz * .125, 0, -a.nx * .125], [0, .06, 0], [g, g * .98, g * .95], 1.6, k); } } }
      for (const o of [-.7525, .7525]) { S.beam(P(a, o, .16), P(b, o, .16), [a.nx * .032, 0, a.nz * .032], [0, .07, 0], [.42, .3, .22], 1.6, 0, false); S.beam(P(a, o, .235), P(b, o, .235), [a.nx * .026, 0, a.nz * .026], [0, .006, 0], [1.5, 1.5, 1.55], 1.6, 0, false); } } return S; }
  _water(c, L) { const p = [], ix = []; for (const o of L) { if (c.lod && !o.big) continue; if (o.poly) { const q = o.poly, pts = []; for (let i = 0; i < q.length; i += 2) pts.push(new THREE.Vector2(q[i], q[i + 1])); const b = p.length / 3; pts.forEach((v, i) => p.push(v.x, Array.isArray(o.y) ? o.y[i] : o.y, v.y)); for (const [u, v, w] of THREE.ShapeUtils.triangulateShape(pts, [])) { const cr = (pts[v].x - pts[u].x) * (pts[w].y - pts[u].y) - (pts[v].y - pts[u].y) * (pts[w].x - pts[u].x); cr > 0 ? ix.push(b + u, b + w, b + v) : ix.push(b + u, b + v, b + w); } }
      else { let pr = -1; for (const r of o.R) { if (!r) { pr = -1; continue; } const b = p.length / 3; p.push(r.x - r.nx, r.y, r.z - r.nz, r.x + r.nx, r.y, r.z + r.nz); if (pr >= 0) ix.push(pr, b, pr + 1, pr + 1, b, b + 1); pr = b; } } }
    if (!ix.length) return; const g = new THREE.BufferGeometry(), n = new Float32Array(p.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setIndex(ix); const m = new THREE.Mesh(g, this.mWater); m.receiveShadow = true; m.matrixAutoUpdate = false; c.group.add(m); }

  // ---- detail that follows the camera -------------------------------------------------------------------
  animate(t, dt, cam) {
    this.U.uT.value = t; const p = cam.position; this.U.uCam.value.copy(p); if (this.gfx.quality !== this.q) this.setQuality(this.gfx.quality);
    const dx = p.x - this.last.x, dz = p.z - this.last.z, m = cam.matrixWorld.elements, l = Math.hypot(m[8], m[10]) || 1, fx = -m[8] / l, fz = -m[10] / l, cs = Math.cos(Math.min(2.6, Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect) + .32 + (l < .8 ? .6 : 0)));
    if (this.dirty || dx * dx + dz * dz > 9 || fx * this.fx + fz * this.fz < .99) this._gather(p.x, p.z, fx, fz, cs);
    if (this.Q.grass) { const g = this.gLast; if (this._grass(p.x, p.z) || (p.x - g[0]) ** 2 + (p.z - g[1]) ** 2 > 3 || fx * g[2] + fz * g[3] < .99) this._grassPack(p.x, p.z, fx, fz, cs); }
  }
  _gather(px, pz, fx, fz, cs) { // copy the trees and hedge pieces near the camera and in view into the detailed meshes; close ones always, for their shadows
    this.dirty = false; this.fx = fx; this.fz = fz; const seen = (x, z, d2) => d2 < 1200 || x * fx + z * fz > cs * Math.sqrt(d2); this.last.set(px, 0, pz); const dq = this.Q.tree, hr = (this.Q.near[0] + 5) ** 2, h0 = (this.Q.near[0] * .5) ** 2, mr = (this.U.uM.value.y + 3) ** 2, hc = this.nCard, hm = this.nMid, add = (h, H, i) => { const o = h.n++ * 16, b = h.buf.array; for (let k = 0; k < 16; k++) b[o + k] = H[i + k]; }; for (const n of this.nTree) n.n = 0; hc.n = hm.n = 0;
    for (const { c, P } of this.live.values()) { const ex = Math.max(0, c.x0 - px, px - c.x1), ez = Math.max(0, c.z0 - pz, pz - c.z1); const e2 = ex * ex + ez * ez; if (e2 > mr) continue; const T = e2 > 16000 ? [] : P.T, H = P.H;
      for (let i = 0; i < T.length; i += 8) { const x = T[i] - px, z = T[i + 2] - pz, D = T[i + 6] * dq + 4, d2 = x * x + z * z; if (d2 > D * D || T[i + 3] <= 0 || !seen(x, z, d2)) continue; const n = this.nTree[T[i + 5]]; if (n.n < n.cap) { const o = n.n++ * 8, b = n.buf.array; for (let k = 0; k < 8; k++) b[o + k] = T[i + k]; } }
      for (let i = 0; i < H.length; i += 16) { const x = H[i] - px, z = H[i + 2] - pz, d2 = x * x + z * z; if (d2 > mr || H[i + 3] <= 0 || !seen(x, z, d2)) continue; if (d2 < hr && hc.n < hc.cap) add(hc, H, i); if (d2 > h0 && hm.n < hm.cap) add(hm, H, i); } }
    for (const n of [...this.nTree, hc, hm]) { n.g.instanceCount = n.n; n.m.visible = n.pre.visible = n.n > 0; if (n.n) { n.buf.clearUpdateRanges(); n.buf.addUpdateRange(0, n.n * n.buf.stride); n.buf.needsUpdate = true; } }
  }
  _grassInit(scene) { // 11 x 11 cells of 8 m that wrap round the camera, each with a fixed slot in gData; the ones in view are packed into the draw buffer
    const N = this.gN = 11, M = this.gM = 200, p = [], u = []; for (const [x, z] of [[1, 0], [.17, .98]]) for (const [a, y] of [[-.5, 0], [.5, 0], [.5, 1], [-.5, 1]]) p.push(a * x, y, a * z); for (let q = 0; q < 8; q += 4) u.push(q, q + 1, q + 2, q, q + 2, q + 3);
    const pos = Float32Array.from(p), nx = new Float32Array(24); for (let i = 0; i < 8; i++) nx[i * 3] = [-.5, .5, .5, -.5][i % 4]; // normal.x carries the texture coordinate
    const g = this._inst({ attr: { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nx, 3) }, index: new THREE.BufferAttribute(new Uint16Array(u), 1) }, new Float32Array(N * N * M * 12), 12, ['gP', 'gQ', 'gC'], true); g.instanceCount = 0; this.gBuf = g.userData.buf; this.gData = new Float32Array(N * N * M * 12); this.gCnt = new Uint16Array(N * N); this.gLast = [1e9, 0, 0, 0]; const m = this.gm = new THREE.Mesh(g, this.mGrass); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; scene.add(m, this.gPre = twin(m, false));
    this.gKey = new Float64Array(N * N).fill(1e9); this.gOrd = []; const h = N >> 1; for (let j = -h; j <= h; j++) for (let i = -h; i <= h; i++) this.gOrd.push([i, j]); this.gOrd.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2); this.gBl = { k: null, l: [] };
  }
  _grass(px, pz) { const N = this.gN, ci = Math.floor(px / 8), cj = Math.floor(pz / 8); let todo = 0; for (let q = 0; q < this.gOrd.length; q++) { const i = ci + this.gOrd[q][0], j = cj + this.gOrd[q][1]; if (this.gKey[((i % N + N) % N) * N + (j % N + N) % N] !== i * 65536 + j) todo++; } if (!todo) return false;
    const all = todo > 60, t0 = performance.now(); for (let q = 0; q < this.gOrd.length; q++) { const i = ci + this.gOrd[q][0], j = cj + this.gOrd[q][1], s = ((i % N + N) % N) * N + (j % N + N) % N, k = i * 65536 + j; if (this.gKey[s] === k) continue; this.gKey[s] = k; this._cell(i, j, s); if (!all && performance.now() - t0 > .9) break; } return true; }
  _grassPack(px, pz, fx, fz, cs) { const N = this.gN, D = this.gData, A = this.gBuf.array, st = this.gM * 12, ci = Math.floor(px / 8), cj = Math.floor(pz / 8); let o = 0; for (let q = 0; q < this.gOrd.length; q++) { const i = ci + this.gOrd[q][0], j = cj + this.gOrd[q][1], s = ((i % N + N) % N) * N + (j % N + N) % N, x = i * 8 + 4 - px, z = j * 8 + 4 - pz, d = Math.sqrt(x * x + z * z); if (this.gKey[s] !== i * 65536 + j || d > 46 || d > 9 && x * fx + z * fz < cs * d - 6) continue; for (let k = s * st, e = k + this.gCnt[s] * 12; k < e; k++) A[o++] = D[k]; }
    this.gm.geometry.instanceCount = o / 12; if (o) { this.gBuf.clearUpdateRanges(); this.gBuf.addUpdateRange(0, o); this.gBuf.needsUpdate = true; } const l = this.gLast; l[0] = px; l[1] = pz; l[2] = fx; l[3] = fz; }
  _col(a) { if (!this.cols) { this.cols = {}; for (const k in LANDCOL) this.cols[k] = LANDCOL[k].map(h => new THREE.Color(h)); } const l = this.cols[a ? a.kind : '']; return a ? l[Math.floor(rnd(a.id, 7) * l.length)] : l[0]; }
  _cell(i, j, slot) {
    const W = this.w, A = this.gData, M = this.gM, x0 = i * 8, z0 = j * 8, b0 = slot * M * 12, ck = key(Math.floor(x0 / CHUNK), Math.floor(z0 / CHUNK)); let n = 0; if (this.gBl.k !== ck) { this.gBl.k = ck; this.gBl.l = this._blds(Math.floor(x0 / CHUNK), Math.floor(z0 / CHUNK)); }
    const bl = this.gBl.l.filter(b => b.x0 < x0 + 11 && b.x1 > x0 - 3 && b.z0 < z0 + 11 && b.z1 > z0 - 3), road = this._clear(x0 + 4, z0 + 4) < 9.5, a0 = this._area(x0 + 4, z0 + 4), same = [[0, 0], [8, 0], [0, 8], [8, 8]].every(([u, v]) => this._area(x0 + u, z0 + v) === a0), den = this.Q.grass, tries = road ? 440 : 230, vc = this.vergeCol;
    for (let q = 0; q < tries * den && n < M; q++) { let x = x0 + rnd(i, j, q * 5) * 8, z = z0 + rnd(i, j, q * 5 + 1) * 8; const r = rnd(i, j, q * 5 + 2), r2 = rnd(i, j, q * 5 + 3), a = same ? a0 : this._area(x, z), ki = a ? a.kind : ''; let k = 99, ry = 0, pv = false, tw = false, hard = false; if (road) for (const e of W.roadsNear(x, z)) { if (e.e.bridge) continue; const pw = pav(e.e), d = e.d - e.e.hw - pw; if (d < k) { k = d; ry = e.y; pv = pw > 0; tw = e.e.town; hard = tw && !pv && W.paved(e.e); } }
      const verge = k < 2.6 && !pv && !hard; if (hard && k < 1.4) continue; if (k < (pv ? .25 : .1)) continue; if (ki === 'water' || !verge && (ki === 'yard' || ki === 'paved' || ki === 'carpark')) continue; if (bl.length && this._bd(bl, x, z, .4) < .35 || groundAt(x, z)) continue; if (tw && k < 2.4 && bl.length && k + this._bd(bl, x, z, 2.5) < 2.4) continue; // no grass between pavement and shop fronts
      let lay = L.grass, h, w = .62 + r2 * .32, c = this._col(a), base = .8, lum = 4.1 * (.84 + r2 * .32), cr = c.r * lum * 1.05, cg = c.g * lum * .95, cb = c.b * lum * 1.4;
      if (verge) { h = lerp(.12, .42, smooth(.1, 1.6, k)) * (.7 + r2 * .7); const m = smooth(1, 2.6, k) * .6; cr = lerp(vc.r * lum, cr, m); cg = lerp(vc.g * lum, cg, m); cb = lerp(vc.b * lum * 1.5, cb, m); base = .62; const pn = vnoise(x * .11, z * .11, 7); if (k > .5 && r < .16 * smooth(.42, .7, pn)) { lay = L.parsley; h = .55 + r2 * .45; w = h * .85; } else if (k < 1.7 && r > .955) { lay = L.dandelion; h = .16 + r2 * .1; w = .3; } else if (k > 1.1 && r > .9) { lay = L.nettle; h = .3 + r2 * .35; w = h * .9; } if (r > .4 && r < .46) { cr *= 1.4; cg *= 1.15; cb *= 1.3; } }
      else { const thin = ki === 'crop' ? 1 : ki === 'pitch' || ki === 'garden' || ki === 'allot' ? .35 : ki === 'wood' ? .3 : .62; if (rnd(i, j, q * 5 + 4) > thin) continue; h = ki === 'garden' || ki === 'pitch' ? .05 + r2 * .05 : ki === 'wood' ? .2 + r2 * .25 : .08 + r2 * r2 * .2;
        if (ki === 'crop') { const green = c.g > c.r; if (!green && r > .3) continue; const an = rnd(a.id, 3) * Math.PI, sx = -Math.sin(an), sz = Math.cos(an), d = x * sx + z * sz, o = Math.round(d / .5) * .5 - d; x += sx * o; z += sz * o; h = green ? .22 + r2 * .1 : .1; w = .4; if (!green) { cr = .42; cg = .62; cb = .2; } }
        else if (ki === 'wood') { cr = .3; cg = .42; cb = .14; if (r < .3) { lay = L.nettle; h = .35; w = .4; } } else if (r > .985 && ki !== 'pitch') { lay = L.dandelion; h = .13; w = .26; } }
      if (lay !== L.grass) cr = cg = cb = .95 + r2 * .15; else if (!verge) w = Math.min(w, .2 + h * 2.2); const ty = W.terrainY(x, z), y = !pv && k < 1.6 ? lerp(ry, ty, k / 1.6) : ty, o = b0 + n++ * 12; A[o] = x; A[o + 1] = y - .02; A[o + 2] = z; A[o + 3] = h * (lay === L.grass ? 1.25 : 1); A[o + 4] = r * 44; A[o + 5] = lay; A[o + 6] = w; A[o + 7] = r2 - .5; A[o + 8] = cr; A[o + 9] = cg; A[o + 10] = cb; A[o + 11] = base; }
    this.gCnt[slot] = n;
  }
}
function clip(p, x0, z0, x1, z1) { // polygon cut to a chunk
  for (const [ax, lim, sg] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) { const o = []; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const a = (p[j + ax] - lim) * sg, b = (p[i + ax] - lim) * sg; if (a >= 0 !== b >= 0) { const t = a / (a - b); o.push(lerp(p[j], p[i], t), lerp(p[j + 1], p[i + 1], t)); } if (b >= 0) o.push(p[i], p[i + 1]); } p = o; if (!p.length) break; } return p;
}
