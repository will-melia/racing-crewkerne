// Dust, tyre smoke, flames, sparks (one instanced sprite draw), stones/clods/leaves (one instanced mesh), tyre marks (one ribbon mesh). 3 draw calls in all.
import * as THREE from 'three';
import { SURF } from './physics.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sat = v => clamp(v, 0, 1), rand = (a, b) => a + Math.random() * (b - a);
const lin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const DUST = { dirt: lin('#b9a78c'), gravel: lin('#c2b9a8'), soil: lin('#94806a'), grass: lin('#99927a'), asphalt: lin('#dcdddf'), paving: lin('#d6d3cc'), pavement: lin('#dcdddf'), water: lin('#dfe6ea') };
const BITS = { dirt: ['#6b533a', '#84694a', '#5a4630'], gravel: ['#9c9284', '#b3a894', '#7f776b'], soil: ['#4c3827', '#5f4731', '#3d2d20'], grass: ['#56702c', '#4a3a26', '#6b8536'], water: ['#dfe8ec'], hedge: ['#4d6b27', '#6d8a35', '#38521f', '#7d7440'], wall: ['#a58f63', '#c2ab7a', '#8a8378'] }; for (const k in BITS) BITS[k] = BITS[k].map(h => new THREE.Color(h));
const RUT = { dirt: [.62, .55, .47], gravel: [.72, .69, .64], soil: [.5, .42, .35], grass: [.62, .58, .4], water: [.8, .82, .84] };
const NP = 1600, ND = 320, NR = 3000;

/** 2x2 atlas of puffs: rg = surface slope (for lighting), b = density. */
function puffs() {
  const S = 128, N = S * 2, d = new Uint8Array(N * N * 4), h = (x, y, s) => { let q = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); q = Math.imul(q ^ q >>> 13, 1274126177); return ((q ^ q >>> 16) >>> 0) / 4294967296; };
  const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return lerp(lerp(h(i, j, s), h(i + 1, j, s), a), lerp(h(i, j + 1, s), h(i + 1, j + 1, s), a), b); }, fbm = (x, y, s) => noise(x, y, s) * .5 + noise(x * 2.1, y * 2.1, s + 1) * .27 + noise(x * 4.3, y * 4.3, s + 2) * .15 + noise(x * 8.7, y * 8.7, s + 3) * .08;
  for (let c = 0; c < 4; c++) { const D = new Float32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S * 2 - 1, v = y / S * 2 - 1, r = Math.hypot(u, v) + (fbm(u * 2.2 + 9, v * 2.2 + 9, c * 17) - .5) * .85; D[y * S + x] = sat((.8 - r) * 1.7) * lerp(.55, 1, fbm(u * 3 + 30, v * 3 + 5, c * 31)) * sat((1 - Math.hypot(u, v)) * 6); }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const g = (a, b) => D[clamp(b, 0, S - 1) * S + clamp(a, 0, S - 1)], o = ((y + (c >> 1) * S) * N + x + (c & 1) * S) * 4, u = x / S * 2 - 1, v = y / S * 2 - 1; d[o] = 127 + clamp((g(x - 3, y) - g(x + 3, y)) * 1.6 + u * .45, -1, 1) * 127; d[o + 1] = 127 + clamp((g(x, y - 3) - g(x, y + 3)) * 1.6 + v * .45, -1, 1) * 127; d[o + 2] = g(x, y) * 255; d[o + 3] = 255; } }
  const t = new THREE.DataTexture(d, N, N); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export class Effects {
  constructor(scene, world, gfx) {
    Object.assign(this, { scene, world, gfx, time: 0, dt: 1 / 60, st: new WeakMap(), g: {}, amount: gfx?.quality === 'low' ? .5 : 1 });
    // ---- sprites
    const a = this.a = { p: new Float32Array(NP * 4), c: new Float32Array(NP * 4), v: new Float32Array(NP * 4) }; this.P = Array.from({ length: NP }, () => ({ life: 0 })); this.pi = 0;
    const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); this.at = {}; for (const k in a) { this.at[k] = new THREE.InstancedBufferAttribute(a[k], 4).setUsage(THREE.DynamicDrawUsage); q.setAttribute('i' + k, this.at[k]); } q.instanceCount = 0;
    this.u = { tP: { value: puffs() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(.5, .5, .5) }, uFog: { value: new THREE.Color() }, uDens: { value: 0 } };
    this.puff = new THREE.Mesh(q, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      // ip: xyz + size, ic: colour + alpha (alpha < 0: glowing), iv: glow = streak direction, puff = (turn, ground y, atlas cell)
      vertexShader: `attribute vec4 ip,ic,iv; varying vec2 vUv,vQ; varying vec4 vC; varying float vY,vF; varying vec3 vR,vU;
        void main(){ vC=ic; vec4 m=viewMatrix*vec4(ip.xyz,1.); vec2 p=position.xy; vQ=p; vR=vec3(1.,0.,0.); vU=vec3(0.,1.,0.);
          if(ic.a<0.){ vec3 e=(viewMatrix*vec4(iv.xyz,0.)).xyz; float l=length(e.xy); vec2 d=l>1e-4?e.xy/l:vec2(0.,1.); m.xy+=(d*p.y*(ip.w+l*.5)+vec2(d.y,-d.x)*p.x*ip.w); vUv=p*.5+.5; vY=1.; }
          else { float c=cos(iv.x),s=sin(iv.x); vec2 r=vec2(p.x*c-p.y*s,p.x*s+p.y*c); vR=vec3(c,s,0.); vU=vec3(-s,c,0.); m.xy+=r*ip.w; vec2 o=vec2(mod(iv.z,2.),floor(iv.z*.5)); vUv=(p*.49+.5+o)*.5; vY=ip.y+(vec4(r,0.,0.)*viewMatrix).y*ip.w-iv.y; }
          vF=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `uniform sampler2D tP; uniform vec3 uSun,uSunC,uAmb,uFog; uniform float uDens; varying vec2 vUv,vQ; varying vec4 vC; varying float vY,vF; varying vec3 vR,vU;
        void main(){ if(vC.a<0.){ float r=length(vQ); float g=pow(max(0.,1.-r),2.2); gl_FragColor=vec4(vC.rgb*g*-vC.a*(1.+3.*g),0.); return; }
          vec4 t=texture2D(tP,vUv); float a=t.b*vC.a*smoothstep(-.02,.32,vY)*smoothstep(.4,2.6,vF); if(a<.003) discard; vec2 n=t.rg*2.-1.; vec3 N=normalize(vR*n.x+vU*n.y+vec3(0.,0.,.75));
          float d=dot(N,uSun)*.5+.5, back=pow(max(0.,-uSun.z),3.)*.8; vec3 c=vC.rgb*(uSunC*(d*d*.7+.26+back*(1.3-t.b))+uAmb*(.8+.25*N.y));
          float f=1.-exp(-uDens*uDens*vF*vF); gl_FragColor=vec4(mix(c,uFog,f)*a,a); }` }));
    // ---- bits
    this.bits = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: .95, flatShading: true }), ND); this.bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.bits.setColorAt(0, new THREE.Color()); this.bits.count = 0; this.D = Array.from({ length: ND }, () => ({ life: 0, c: new THREE.Color(), x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, r: 0, w: 0, flat: 1, g: 0, leaf: false })); this.di = 0;
    // ---- tyre marks: multiplied onto the road, so sun and shade still show
    const r = new THREE.BufferGeometry(), rb = this.rb = { p: new Float32Array(NR * 12), c: new Float32Array(NR * 16), q: new Float32Array(NR * 12) }; this.ra = { p: new THREE.BufferAttribute(rb.p, 3), c: new THREE.BufferAttribute(rb.c, 4), q: new THREE.BufferAttribute(rb.q, 3) }; for (const k in this.ra) this.ra[k].setUsage(THREE.DynamicDrawUsage); r.setAttribute('position', this.ra.p); r.setAttribute('col', this.ra.c); r.setAttribute('q', this.ra.q);
    const ix = new Uint16Array(NR * 6); for (let i = 0; i < NR; i++) ix.set([0, 1, 2, 1, 3, 2].map(k => i * 4 + k), i * 6); r.setIndex(new THREE.BufferAttribute(ix, 1)); r.setDrawRange(0, 0); this.ri = 0; this.rn = 0; this.ru = { uT: { value: 0 }, uDens: this.u.uDens };
    this.marks = new THREE.Mesh(r, new THREE.ShaderMaterial({ uniforms: this.ru, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
      vertexShader: 'attribute vec4 col; attribute vec3 q; varying vec4 vC; varying vec3 vQ; varying float vF; void main(){ vC=col; vQ=q; vec4 m=modelViewMatrix*vec4(position,1.); vF=-m.z; gl_Position=projectionMatrix*m; }',
      fragmentShader: `uniform float uT,uDens; varying vec4 vC; varying vec3 vQ; varying float vF; float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
        void main(){ float x=abs(vQ.x), e=smoothstep(1.,.72,x), s=.55+.45*n(vec2(vQ.x*4.,vQ.y*2.5))+.25*(n(vec2(vQ.x*9.,vQ.y*.7))-.5), age=1.-smoothstep(22.,45.,uT-vQ.z); float a=vC.a*e*s*age*exp(-uDens*uDens*vF*vF)*smoothstep(130.,70.,vF); gl_FragColor=vec4(mix(vec3(1.),vC.rgb,clamp(a,0.,1.)),1.); }` }));
    for (const m of [this.marks, this.bits, this.puff]) { m.frustumCulled = false; m.matrixAutoUpdate = false; scene.add(m); } this.marks.renderOrder = 1; this.puff.renderOrder = 20;
  }

  clear() { for (const p of this.P) p.life = 0; for (const d of this.D) d.life = 0; this.rn = this.ri = 0; this.marks.geometry.setDrawRange(0, 0); this.puff.geometry.instanceCount = 0; this.bits.count = 0; this.st = new WeakMap(); }
  dispose() { for (const m of [this.marks, this.bits, this.puff]) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } this.u.tP.value.dispose(); }

  _puff(x, y, z, vx, vy, vz, size, grow, life, col, alpha, gy, drag = 1.6, rise = .25) { const p = this.P[this.pi = (this.pi + 1) % NP]; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.s = size; p.grow = grow; p.life = p.max = life; p.r = col[0]; p.g = col[1]; p.b = col[2]; p.a = alpha; p.gy = gy; p.drag = drag; p.rise = rise; p.rot = rand(0, 6.28); p.vr = rand(-.5, .5); p.cell = Math.random() * 4 | 0; p.glow = 0; }
  _glow(x, y, z, vx, vy, vz, size, grow, life, r, g, b, k, grav = 0, streak = 0) { const p = this.P[this.pi = (this.pi + 1) % NP]; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.s = size; p.grow = grow; p.life = p.max = life; p.r = r; p.g = g; p.b = b; p.a = 1; p.glow = k; p.grav = grav; p.streak = streak; p.gy = -1e9; }
  _bit(x, y, z, vx, vy, vz, size, pal, leaf, gy) { const d = this.D[this.di = (this.di + 1) % ND]; d.x = x; d.y = y; d.z = z; d.vx = vx; d.vy = vy; d.vz = vz; d.s = size * rand(.6, 1.4); d.life = leaf ? rand(1.2, 2.4) : rand(.7, 1.3); d.c.copy(pal[Math.random() * pal.length | 0]).multiplyScalar(rand(.8, 1.2)); d.r = rand(0, 6); d.w = rand(-16, 16); d.flat = leaf ? .12 : rand(.45, .9); d.leaf = leaf; d.g = gy; }

  /** Dust, marks and bits for one car (AI cars: call before update, scale < 1 for fewer sprites). */
  emitFor(v, scale = .6, dt = this.dt) {
    let S = this.st.get(v); if (!S) this.st.set(v, S = { acc: [0, 0, 0, 0], bit: [0, 0, 0, 0], rib: [null, null, null, null], pop: v.popId, imp: v.impactId, leaf: 0, spark: 0, fl: 0, px: v.pos.x, pz: v.pos.z }); if (Math.hypot(v.pos.x - S.px, v.pos.z - S.pz) > 15) S.rib.fill(null); S.px = v.pos.x; S.pz = v.pos.z;
    const n = this.amount * scale, sy = Math.sin(v.yaw), cy = Math.cos(v.yaw), sp = Math.hypot(v.vel.x, v.vel.z), T = v.T, tilt = v.groundRoll;
    for (let i = 0; i < 4; i++) { const w = v.wheels[i], sf = SURF[w.surf] || SURF.grass, rear = i > 1, sl = w.slip; if (!w.contact || v.airborne) { S.rib[i] = null; continue; }
      const spin = Math.max(0, w.omega * T.d.wheelR - v.speed), loose = sf.loose, col = DUST[w.surf] || DUST.grass, back = Math.min(6, spin * .35 + sp * .1);
      // clouds
      let rate; if (loose) rate = loose * (sat((sp - 3) / 24) * (rear ? 20 : 7) + sl * sat(sp / 7 + spin / 6) * (rear ? 38 : 16)); else rate = sl > .35 ? (sl - .35) * 1.55 * sat(sp / 9 + spin / 8) * (rear ? 46 : 18) : 0; if (w.surf === 'grass') rate *= .35; if (w.surf === 'water') rate *= 3;
      S.acc[i] += rate * n * dt; let guard = 0; while (S.acc[i] >= 1 && guard++ < 6) { S.acc[i]--; const f = Math.random() * dt, x = w.x - v.vel.x * f + rand(-.15, .15), z = w.z - v.vel.z * f + rand(-.15, .15), side = rand(-1, 1);
        if (loose) this._puff(x, w.y + rand(.08, .3), z, v.vel.x * .22 - sy * back + cy * side + rand(-.5, .5), rand(.4, 1.3) + sl * .8, v.vel.z * .22 + cy * back + sy * side + rand(-.5, .5), rand(.28, .5), rand(1.5, 2.8) * (.7 + .5 * sat(sp / 25)), rand(1.3, 3.1), col, lerp(.26, .58, Math.max(sl, sat(sp / 30))) * (w.surf === 'grass' ? .5 : 1), w.y, 1.7, w.surf === 'water' ? -4 : .12);
        else this._puff(x, w.y + rand(.04, .16), z, v.vel.x * .3 - sy * back * .6 + rand(-.6, .6), rand(.3, .9), v.vel.z * .3 + cy * back * .6 + rand(-.6, .6), rand(.22, .38), rand(1.5, 2.7), rand(.9, 2.2), col, lerp(.14, .5, sat((sl - .35) * 1.6)), w.y, 2, .55); }
      if (guard >= 6) S.acc[i] = 0;
      // stones, clods
      if (loose) { S.bit[i] += loose * (sat((sp - 8) / 25) * 4 + (sl * sat(sp / 6) + sat(spin / 6)) * 14) * (rear ? 1 : .4) * n * dt; while (S.bit[i] >= 1) { S.bit[i]--; const k = rand(.15, .5), o = rand(-1.6, 1.6); this._bit(w.x, w.y + .06, w.z, v.vel.x * k - sy * back * .5 + cy * o, rand(1.2, 3.8) * (.6 + sl), v.vel.z * k + cy * back * .5 + sy * o, w.surf === 'gravel' ? .015 : w.surf === 'dirt' ? .016 : .027, BITS[w.surf] || BITS.dirt, false, w.y); } }
      // marks
      const rut = loose > 0, al = rut ? (w.surf === 'grass' ? .22 : .3) * sat(sp / 3) + sl * .45 : sat((sl - .3) * 1.7) * .72; if (al > .04 && sp + spin > 1) this._mark(S, i, w, al, rut ? RUT[w.surf] || RUT.dirt : [.17, .17, .18], (rut ? .14 : .11) * (1 + .25 * Math.abs(Math.sin(v.slipAngle))), v, sp, tilt); else S.rib[i] = null; }
    // ---- smoke from a beaten-up car: grey wisps from the bonnet, thick and dark once it is wrecked
    if (v.damage > .6) { S.smk = (S.smk || 0) + lerp(5, 22, (v.damage - .6) / .4) * Math.max(.5, n) * dt; const f = T.len * .32, g = lerp(.5, .06, (v.damage - .6) / .4); while (S.smk >= 1) { S.smk--; this._puff(v.pos.x + sy * f + rand(-.3, .3), v.pos.y + rand(.75, .95), v.pos.z - cy * f + rand(-.3, .3), v.vel.x * .55, rand(.7, 1.6), v.vel.z * .55, rand(.18, .32), rand(1, 1.9), rand(1, 2.2), [g, g, g * 1.04], lerp(.25, .62, (v.damage - .6) / .4), v.groundY - 1, 1.3, .7); } }
    // ---- hedges and walls
    const c = v.contact; if (c.t < .05 && sp > 2) { const tx = -c.nz, tz = c.nx, sg = v.vel.x * tx + v.vel.z * tz > 0 ? 1 : -1;
      if (c.kind === 'hedge') { S.leaf += (10 + 45 * sat(sp / 25)) * n * dt; while (S.leaf >= 1) { S.leaf--; const k = rand(.2, .7); this._bit(c.x + rand(-.5, .5), c.y + rand(0, 1), c.z + rand(-.5, .5), v.vel.x * k + c.nx * rand(.3, 2.2), rand(.5, 3.4), v.vel.z * k + c.nz * rand(.3, 2.2), rand(.022, .042), BITS.hedge, true, v.groundY ?? c.y - .5); } if (Math.random() < 9 * dt * n) this._puff(c.x, c.y + .3, c.z, v.vel.x * .3 + c.nx, .5, v.vel.z * .3 + c.nz, .3, 1, .9, DUST.grass, .16, c.y - .5); }
      else if (c.kind === 'wall' || c.kind === 'car') { S.spark += (c.speed > 3 ? 90 * sat(c.speed / 25) : 0) * n * dt; while (S.spark >= 1) { S.spark--; this._spark(c, v, tx * sg, tz * sg); } } }
    if (v.impactId !== S.imp) { S.imp = v.impactId; const k = v.impact, hedge = c.kind === 'hedge', m = Math.round((hedge ? 26 : 18) * k * n) + 2; if (c.t < .1) for (let i = 0; i < m; i++) { if (!hedge && c.kind !== 'fence' && i % 2) this._spark(c, v, rand(-1, 1), rand(-1, 1)); this._bit(c.x, c.y + rand(0, .6), c.z, v.vel.x * .3 + c.nx * rand(1, 5) + rand(-2, 2), rand(1, 5), v.vel.z * .3 + c.nz * rand(1, 5) + rand(-2, 2), hedge ? .035 : .025, hedge ? BITS.hedge : BITS.wall, hedge, c.y - .4); if (i % 4 === 0) this._puff(c.x, c.y, c.z, c.nx * 2 + rand(-1, 1), rand(.3, 1.2), c.nz * 2 + rand(-1, 1), .3, 1.6, rand(.7, 1.4), hedge ? DUST.grass : DUST.gravel, .3, c.y - .4); } }
    if (v.landing > .3 && !S.land) { S.land = 1; for (const w of v.wheels) for (let i = 0; i < 4 * n; i++) this._puff(w.x, w.y + .1, w.z, v.vel.x * .3 + rand(-2, 2), rand(.3, 1), v.vel.z * .3 + rand(-2, 2), .3, 1.8, rand(.8, 1.7), DUST[w.surf] || DUST.dirt, (SURF[w.surf]?.loose ? .4 : .14), w.y); } else if (v.landing < .1) S.land = 0;
    // ---- exhaust: pops on lift-off, blue flame on nitro
    const ex = v.exhausts || (v.exhausts = [[-(T.len / 2) + .02, T.wid * .24, .3], [-(T.len / 2) + .02, -T.wid * .24, .3]]), at = e => [v.pos.x + sy * e[0] + cy * e[1], v.pos.y + e[2] + e[0] * Math.sin(v.pitch), v.pos.z - cy * e[0] + sy * e[1]];
    if (v.popId !== S.pop) { S.pop = v.popId; const e = at(ex[v.popId % ex.length]); for (let i = 0; i < 5; i++) { const b = rand(2, 6); this._glow(...e, v.vel.x - sy * b + rand(-.4, .4), rand(-.2, .5), v.vel.z + cy * b + rand(-.4, .4), rand(.05, .1), .6, rand(.04, .1), 1, .42, .1, 1.9, 0, .035); } this._puff(...e, v.vel.x * .7 - sy, .3, v.vel.z * .7 + cy, .12, .9, .5, DUST.asphalt, .1, v.groundY); }
    if (v.nitroOn) { S.fl += 130 * dt * Math.min(1, scale * 1.4); while (S.fl >= 1) { S.fl--; for (const x of ex) { const e = at(x), b = rand(5, 11), f = Math.random() * dt, hot = Math.random(); this._glow(e[0] - sy * f * b, e[1], e[2] + cy * f * b, v.vel.x - sy * b, rand(-.25, .25), v.vel.z + cy * b, lerp(.12, .055, hot), .15, rand(.03, .075), lerp(.16, .75, hot), lerp(.4, .85, hot), 1.25, 1.7, 0, .04); } } }
  }
  _spark(c, v, tx, tz) { const k = rand(.3, .95); this._glow(c.x + rand(-.1, .1), c.y + rand(-.2, .35), c.z + rand(-.1, .1), v.vel.x * k + c.nx * rand(.5, 4) + tx * rand(0, 2), rand(.3, 4.2), v.vel.z * k + c.nz * rand(.5, 4) + tz * rand(0, 2), .011, 0, rand(.18, .6), 1, rand(.45, .75), .16, 5, 9, .035); }

  _mark(S, i, w, al, col, hw, v, sp) {
    let R = S.rib[i]; const lift = r => .016 + (r.road ? .032 * sat(1 - r.d / r.road.hw) : 0); const step = clamp(sp * .035, .22, 1.1); if (R && Math.hypot(w.x - R.x, w.z - R.z) < step) return;
    let dx = R ? w.x - R.x : v.vel.x, dz = R ? w.z - R.z : v.vel.z; const l = Math.hypot(dx, dz); if (l < .02) return; dx /= l; dz /= l; const E = s => { const x = w.x - dz * hw * s, z = w.z + dx * hw * s, g = this.world.ground(x, z, w.y + .4, this.g); return [x, g.y + lift(g), z]; }, a = E(-1), b = E(1), N = { x: w.x, z: w.z, a, b, al, s: R ? R.s + l : 0 };
    S.rib[i] = N; if (!R || l > 3 || Math.abs(a[1] - R.a[1]) > .5) { N.al = 0; return; } const o = this.ri, { p, c, q } = this.rb; this.ri = (o + 1) % NR; this.rn = Math.min(NR, this.rn + 1);
    p.set(R.a, o * 12); p.set(R.b, o * 12 + 3); p.set(a, o * 12 + 6); p.set(b, o * 12 + 9); for (let k = 0; k < 4; k++) { c.set(col, (o * 4 + k) * 4); c[(o * 4 + k) * 4 + 3] = k < 2 ? R.al : al; } q.set([-1, R.s, this.time, 1, R.s, this.time, -1, N.s, this.time, 1, N.s, this.time], o * 12);
    for (const [k, m] of [['p', 12], ['c', 16], ['q', 12]]) { this.ra[k].addUpdateRange(o * m, m); this.ra[k].needsUpdate = true; } this.marks.geometry.setDrawRange(0, this.rn * 6);
  }

  /** v may be null (menus). Emits for the player's car, then moves and draws everything. */
  update(dt, v, camera) {
    dt = Math.min(dt, .05); this.dt = dt; this.time += dt; this.ru.uT.value = this.time; if (v) this.emitFor(v, 1, dt); const g = this.gfx, u = this.u, cp = camera.position;
    if (g?.sun) { u.uSunC.value.copy(g.sun.color).multiplyScalar(g.sun.intensity / Math.PI); u.uSun.value.copy(g.sunDir).transformDirection(camera.matrixWorldInverse); } const f = this.scene.fog; if (f) { u.uFog.value.copy(f.color); u.uDens.value = f.density || 0; u.uAmb.value.copy(f.color).lerp(new THREE.Color(1, 1, 1), .3).multiplyScalar((this.scene.environmentIntensity ?? 1) * .85); }
    // ---- sprites, drawn far to near
    const L = this._l || (this._l = []); L.length = 0; for (const p of this.P) { if (p.life <= 0) continue; p.life -= dt; if (p.life <= 0) continue; const k = Math.exp(-(p.glow ? .8 : p.drag) * dt); p.vx *= k; p.vz *= k; if (p.glow) p.vy -= p.grav * dt; else { p.vy = p.vy * k + p.rise * dt; p.vx += .35 * dt; p.rot += p.vr * dt; } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.s += p.grow * dt * (p.glow ? 1 : Math.max(.25, p.life / p.max)); if (!p.glow && p.y < p.gy + .05) { p.y = p.gy + .05; p.vy = Math.abs(p.vy) * .2; } p.d = (p.x - cp.x) ** 2 + (p.y - cp.y) ** 2 + (p.z - cp.z) ** 2; L.push(p); }
    L.sort((a, b) => b.d - a.d); const { p: A, c: C, v: V } = this.a; let i = 0; for (const p of L) { const o = i++ * 4, t = 1 - p.life / p.max; A[o] = p.x; A[o + 1] = p.y; A[o + 2] = p.z; A[o + 3] = p.s; C[o] = p.r; C[o + 1] = p.g; C[o + 2] = p.b; if (p.glow) { C[o + 3] = -p.glow * (1 - t * t); V[o] = p.vx * p.streak; V[o + 1] = p.vy * p.streak; V[o + 2] = p.vz * p.streak; } else { C[o + 3] = p.a * Math.min(1, t * 9) * (1 - t) ** 1.4; V[o] = p.rot; V[o + 1] = p.gy; V[o + 2] = p.cell; } }
    this.puff.geometry.instanceCount = i; this.puff.visible = i > 0; for (const k in this.at) { const a = this.at[k]; a.clearUpdateRanges(); a.addUpdateRange(0, i * 4); a.needsUpdate = i > 0; }
    // ---- bits
    const m = this._m || (this._m = new THREE.Matrix4()), q = this._q || (this._q = new THREE.Quaternion()), e = this._e || (this._e = new THREE.Euler()), ps = this._p || (this._p = new THREE.Vector3()), sc = this._s || (this._s = new THREE.Vector3()); let n = 0;
    for (const d of this.D) { if (d.life <= 0) continue; d.life -= dt; if (d.life <= 0) continue; if (d.leaf) { const k = Math.exp(-2.4 * dt); d.vx = d.vx * k + Math.sin(d.r * 1.3) * 1.5 * dt; d.vz = d.vz * k + Math.cos(d.r) * 1.5 * dt; d.vy = Math.max(d.vy * k - 4 * dt, -1.3); } else d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; if (d.y < d.g + .02) { d.y = d.g + .02; d.vy = d.vy < -1 ? -d.vy * .3 : 0; d.vx *= .6; d.vz *= .6; d.w *= .5; } d.r += d.w * dt; e.set(d.r, d.r * .7, d.r * .4); const s = d.s * Math.min(1, d.life * 5) * sat(Math.hypot(d.x - cp.x, d.y - cp.y, d.z - cp.z) / 2.2 - .3); m.compose(ps.set(d.x, d.y, d.z), q.setFromEuler(e), sc.set(s, s * d.flat, s * (d.leaf ? .6 : 1))); this.bits.setMatrixAt(n, m); this.bits.setColorAt(n++, d.c); }
    this.bits.count = n; this.bits.visible = n > 0; if (n) { this.bits.instanceMatrix.needsUpdate = true; this.bits.instanceColor.needsUpdate = true; }
  }
}
