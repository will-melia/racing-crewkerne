// Arcade-rally car: 4 sprung wheels, slip-curve tyres with a friction circle, auto gearbox, drift assists, walls. Fixed 120 Hz, drawn interpolated.
// Body frame: +lx forward, +ly right. yaw 0 = north (-z), clockwise. pitch > 0 nose up, roll > 0 right side down. steer > 0 right.
import { Vector3 } from 'three';

const G = 9.81, H = 1 / 120, DROOP = .13, BUMP = .1, HARD = .17;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sat = v => v < 0 ? 0 : v > 1 ? 1 : v;
const sm = (a, b, v) => { v = sat((v - a) / (b - a)); return v * v * (3 - 2 * v); }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** mu grip, ap slip angle of peak grip (rad), fall grip left when fully sliding, roll rolling drag, drag speed drag (1/s), rough bumpiness, loose 0..1 throws dirt */
export const SURF = {
  asphalt: { mu: 1, ap: .135, fall: .86, roll: .012, drag: 0, rough: .05, loose: 0 }, paving: { mu: .95, ap: .14, fall: .86, roll: .014, drag: 0, rough: .25, loose: 0 }, pavement: { mu: .97, ap: .135, fall: .86, roll: .014, drag: 0, rough: .12, loose: 0 },
  gravel: { mu: .68, ap: .21, fall: .93, roll: .03, drag: .008, rough: .6, loose: .9 }, dirt: { mu: .62, ap: .22, fall: .94, roll: .032, drag: .008, rough: .55, loose: 1 }, grass: { mu: .5, ap: .2, fall: .93, roll: .06, drag: .03, rough: .7, loose: .45 },
  soil: { mu: .45, ap: .24, fall: .97, roll: .1, drag: .05, rough: 1, loose: .85 }, water: { mu: .4, ap: .22, fall: .95, roll: .16, drag: .35, rough: .5, loose: .2 },
};
const GEARS = [.21, .34, .49, .65, .82, 1.03];
const torque = r => 1.32 * (r < .4 ? lerp(.72, 1, r / .4) : r < .72 ? 1 : lerp(1, .74, (r - .72) / .28)); // scaled so peak power = P

/** Friendly spec -> engineering numbers. Ratings (grip, accel, handling) are 0..100; grip may also be a multiplier (0.8..1.3), accel may be 0-60 seconds (< 15); power is bhp and weight kg, or ratings when <= 100. */
export function tune(spec = {}) {
  const d = { wheelbase: 2.55, track: 1.6, wheelR: .33, cgH: .5, ...(spec.dims || {}) }, num = (v, k) => Number.isFinite(v) ? v : k, wt = num(spec.weight, 1230), m = wt <= 100 ? 800 + wt * 11 : wt;
  const pw = num(spec.power, 300), hp = pw <= 100 ? 60 + pw * 3.3 : pw, gr = num(spec.grip, 75), ac = num(spec.accel, 75), hd = sat(num(spec.handling, 75) / 100);
  const accel = ac < 15 ? sat((7 - ac) / 3.8) : sat(ac / 100), grip = gr <= 3 ? gr : lerp(.94, 1.14, sat(gr / 100)), vmax = num(spec.topSpeed, 130) * .44704, split = { FWD: 1, RWD: 0 }[spec.drive] ?? .42;
  let P = hp * 745.7 * .9; const F6 = P * torque(1 / 1.03) / (GEARS[5] * vmax), rollF = m * G * .012; let c2 = (.86 * F6 - rollF) / vmax ** 2, boostP = 1;
  if (c2 < .4) { boostP = (.4 * vmax ** 2 + rollF) / .86 / F6; c2 = .4; } P *= boostP;
  const N0 = m * G / 4, k = N0 / DROOP;
  return { d, m, P, c2, vmax, split, hd, grip, launch: lerp(5, 9.6, accel) * m, a: d.wheelbase / 2, t: d.track / 2, h: d.cgH, Iz: m * lerp(1.75, 1.5, hd), Ip: m * 1.55, Ir: m * .42, N0, k, cB: .3 * 2 * Math.sqrt(k * m / 4), cR: .5 * 2 * Math.sqrt(k * m / 4), bar: k * 1.1, len: d.length || d.wheelbase + 1.55, wid: d.width || d.track + .22 };
}

/** new Vehicle(world, chunks, { ...CARS[i], dims: car.dims }) */
export class Vehicle {
  constructor(world, chunks, spec = {}) {
    Object.assign(this, { world, chunks, spec, T: tune(spec), pos: new Vector3(), vel: new Vector3(), yaw: 0, yawRate: 0, pitch: 0, roll: 0, groundPitch: 0, groundRoll: 0, speed: 0, kmh: 0, mph: 0, gear: 1, rpm: .12, rpmReal: 1000, steer: 0, steerAngle: 0, throttle: 0, brake: 0, handbrake: false,
      slipAngle: 0, drifting: false, driftScore: 0, driftTime: 0, driftMult: 1, driftTotal: 0, lastDrift: 0, nitro: 1, nitroOn: false, airborne: false, airTime: 0, impact: 0, impactId: 0, landing: 0, shift: 0, boost: 0, popId: 0, wheelspin: 0, surf: 'asphalt', offroad: false, stuck: 0, odo: 0, ax: 0, ay: 0 });
    /** last thing touched: kind wall|hedge|prop|car, t seconds ago, speed along it, point and normal */
    this.contact = { kind: '', t: 9, x: 0, y: 0, z: 0, nx: 0, nz: 0, speed: 0, hit: 0 };
    const { a, t } = this.T; this.wheels = [[a, -t], [a, t], [-a, -t], [-a, t]].map(([lx, ly], i) => ({ i, lx, ly, x: 0, y: 0, z: 0, spin: 0, omega: 0, steer: 0, comp: 0, slip: 0, surf: 'asphalt', contact: true, load: 1, g: 0, gv: 0, sl: 0, wet: false }));
    this.s = { x: 0, y: 0, z: 0, yaw: 0, p: 0, r: 0, vx: 0, vy: 0, vz: 0, w: 0, vp: 0, vr: 0 }; this.o = { ...this.s }; this.ok = { ...this.s }; this.acc = 0; this._g = {}; this._cc = []; this._seed = 1; this.reset(0, 0, 0);
  }

  reset(x, z, yaw = 0, yHint) {
    const s = this.s, w = this.world; const y = w.ground(x, z, yHint, this._g).y; Object.assign(s, { x, y, z, yaw, p: 0, r: 0, vx: 0, vy: 0, vz: 0, w: 0, vp: 0, vr: 0 });
    const sy = Math.sin(yaw), cy = Math.cos(yaw); let f = 0, b = 0, l = 0, r = 0; for (const q of this.wheels) { q.g = w.ground(x + sy * q.lx + cy * q.ly, z - cy * q.lx + sy * q.ly, y + .5, this._g).y; q.gv = q.omega = q.slip = q.sl = 0; if (q.lx > 0) f += q.g / 2; else b += q.g / 2; if (q.ly > 0) r += q.g / 2; else l += q.g / 2; }
    s.y = (f + b) / 2; s.p = (f - b) / (2 * this.T.a); s.r = (l - r) / (2 * this.T.t); this.o = { ...s }; this.ok = { ...s }; this.acc = 0;
    Object.assign(this, { gear: 1, shift: 0, boost: 0, rpm: .12, steer: 0, steerAngle: 0, impact: 0, landing: 0, airTime: 0, airborne: false, drifting: false, driftScore: 0, driftTime: 0, stuck: 0, throttle: 0, brake: 0, _di: 0, ax: 0, ay: 0, _slide: 0 }); this.contact.t = 9; this._out(1, 1e-3); return this;
  }
  /** Puts the car on the nearest road, on the left, facing along it (keeps rough heading). */
  resetToRoad(x = this.s.x, z = this.s.z, yaw = this.s.yaw) {
    let b = null, bd = 1e9; for (const e of this.world.edges || []) { if (e.cls === 'service' && e.len < 40) continue; for (let i = 0; i < e.n - 1; i++) { const dx = e.x[i + 1] - e.x[i], dz = e.z[i + 1] - e.z[i], L = dx * dx + dz * dz || 1e-6, t = sat(((x - e.x[i]) * dx + (z - e.z[i]) * dz) / L), qx = e.x[i] + dx * t, qz = e.z[i] + dz * t, d = (x - qx) ** 2 + (z - qz) ** 2; if (d < bd) { bd = d; b = { x: qx, z: qz, y: e.y[i] + (e.y[i + 1] - e.y[i]) * t, h: Math.atan2(dx, -dz), hw: e.hw }; } } }
    if (!b) return this.reset(x, z, yaw); let h = b.h; if (Math.cos(h - yaw) < 0) h += Math.PI; const o = b.hw > 2.6 ? b.hw * .45 : 0; return this.reset(b.x - Math.cos(h) * o, b.z - Math.sin(h) * o, wrap(h), b.y + .5);
  }

  update(dt, input) {
    dt = clamp(+dt || 0, 0, .1); this.acc += dt; const I = input || {}; let n = 0;
    while (this.acc >= H - 1e-9 && n++ < 13) { this.acc -= H; Object.assign(this.o, this.s); this._step(H, I); const s = this.s;
      if (Number.isFinite(s.x + s.y + s.z + s.yaw + s.p + s.r + s.vx + s.vy + s.vz + s.w + s.vp + s.vr)) Object.assign(this.ok, s); else { const k = this.ok; for (const q of this.wheels) { q.gv = q.omega = q.sl = 0; q.g = k.y; } Object.assign(s, k, { vx: 0, vy: 0, vz: 0, w: 0, vp: 0, vr: 0 }); Object.assign(this.o, s); this.boost = this.shift = this.steerAngle = this.ax = this.ay = 0; } }
    this._out(sat(this.acc / H), dt);
  }

  _step(h, I) { this._rev = I.brake > .3;
    const T = this.T, s = this.s, W = this.wheels, world = this.world, { a, t, m } = T, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    let u = s.vx * sy - s.vz * cy, w = s.vx * cy + s.vz * sy; const v = Math.hypot(u, w), beta = v > 1.5 && u > -1 ? Math.atan2(w, Math.max(u, .5)) : 0;
    // ---- pedals: brake doubles as reverse once stopped ------------------------------------------------
    const thrI = sat(I.throttle || 0), brkI = sat(I.brake || 0), hb = !!I.handbrake, st = clamp(I.steer || 0, -1, 1); let thr = thrI, brk = brkI;
    if (this.gear < 0) { if (thrI > .05 && u > -.6) this.gear = 1; else { thr = brkI; brk = thrI; } } else if (brkI > .05 && thrI < .05 && u < .5 && v < 1.2) { this.gear = -1; thr = brkI; brk = 0; }
    this.throttle = thr; this.brake = brk; this.handbrake = hb; if (thr < .02 && brk < .02 && v < .7) brk = .6; // holds itself on hills
    // ---- wheels on the ground: spring, damper, bump stop ----------------------------------------------
    let Fz = 0, Mp = 0, Mr = 0, nC = 0, lift = 0, liftV = 0; const sp = s.p, sr = s.r;
    for (const q of W) { const x = s.x + sy * q.lx + cy * q.ly, z = s.z - cy * q.lx + sy * q.ly, g = world.ground(x, z, s.y + .4, this._g), S = SURF[g.surf] || SURF.grass; q.surf = SURF[g.surf] ? g.surf : 'grass'; q.S = S;
      let gy = g.y; if (S.rough > .2 && v > 1) gy += (Math.sin(x * 2.1 + z * 1.3) + Math.sin(z * 2.9 - x * .8)) * .007 * S.rough; // washboard
      const pr = q.g + q.gv * h, e = gy - pr; if (Math.abs(e) > .6) { q.g = gy; q.gv = 0; } else { q.g = pr + e * .4; q.gv += e * .07 / h; } // tracks slopes without lag, rounds off kerbs
      const c = q.g - (s.y + q.lx * sp - q.ly * sr), cv = q.gv - (s.vy + q.lx * s.vp - q.ly * s.vr); q.comp = c; q.contact = c > -DROOP; q.cv = cv; q.x = x; q.z = z; }
    for (const q of W) { let F = 0; const c = q.comp; if (q.contact) { F = T.N0 + T.k * c + clamp((q.cv > 0 ? T.cB : T.cR) * q.cv, -T.N0 * 1.6, T.N0 * 2.2); if (c > BUMP) F += T.k * 7 * (c - BUMP); const o = W[q.i ^ 1]; F += T.bar * (clamp(c, -DROOP, BUMP) - clamp(o.comp, -DROOP, BUMP)) * .5; F = Math.max(0, F); nC++; if (c > HARD) { const L = Math.min(.15, c - HARD); if (L > lift) { lift = L; liftV = q.gv; } } } q.load = F; Fz += F; Mp += F * q.lx; Mr -= F * q.ly; }
    const down = Math.min(.3 * m * G, .9 * v * v), grounded = nC >= 2, N = W.map(q => Math.min(q.load + (q.contact ? down / 4 : 0), T.N0 * 2.1)), sF = clamp((W[0].g + W[1].g - W[2].g - W[3].g) / (4 * a), -.9, .9), sR = clamp((W[1].g + W[3].g - W[0].g - W[2].g) / (4 * t), -.9, .9);
    // ---- steering: straight-line authority falls with speed; in a slide the wheels follow the road and the stick asks for more or less angle
    const S0 = W[0].S, S1 = W[2].S, muF = S0.mu * T.grip, drift = sm(.13, .34, Math.abs(beta)) * sm(4, 9, u), into = st * beta > 0 ? -Math.abs(beta) : Math.abs(beta), loose = S1.loose;
    const tail = T.split === 1 ? .8 : T.split === 0 ? 1.12 : 1, deep = lerp(.56, .66, loose) * tail + (hb ? .17 : 0), base = lerp(.24, .42, loose) * tail * sat(thr * 1.3 - .15) * sm(.45, .95, Math.abs(st)) * sm(7, 13, v); // slide angles that are held / that full lock and power settle into
    const stE = st * clamp((deep + .15 - into) / .24, -.4, 1), dMax = Math.min(.62, Math.atan(2 * a * muF * G / Math.max(v * v, 1)) * 1.08 + S0.ap * 1.05), psi = Math.atan2(w + s.w * a, Math.max(u, 3));
    const want = u < -.5 ? st * .5 : lerp(stE * dMax, clamp(psi, -.75, .75) * .96 + stE * S0.ap * 1.25, drift); this.steer += clamp(st - this.steer, -9 * h, 9 * h); this.steerAngle += clamp((want - this.steerAngle) * .3, -(5 + 3 * T.hd) * h, (5 + 3 * T.hd) * h); const dl = this.steerAngle, cd = Math.cos(dl), sd = Math.sin(dl);
    // ---- engine and gearbox -----------------------------------------------------------------------------
    const vt = T.vmax, nit = I.nitro && this.nitro > .01 && thr > .2 && this.gear > 0 && !(this._nLock && this.nitro < .12); this._nLock = !nit && this.nitro < .12 || this.nitro <= .01; this.nitroOn = nit; if (nit) this.nitro = Math.max(0, this.nitro - h / (3.6 * (this.spec?.nitro || 1)));
    let gi = Math.max(0, this.gear - 1), top = this.gear < 0 ? 11 : GEARS[gi] * vt; const rn = Math.abs(u) / top; this.shift = Math.max(0, this.shift - h);
    if (this.gear > 0 && this.shift === 0 && grounded) { if (rn > .965 && gi < 5 && thr > .1) { this.gear++; this.shift = .17; if (thr > .8 && this._rnd() < .5) this.popId++; } else if (gi > 0 && v < GEARS[gi - 1] * vt * lerp(.62, .84, thr)) { this.gear--; this.shift = .12; } gi = this.gear - 1; top = GEARS[gi] * vt; }
    this.boost += (thr * sat(this.rpm * 2.2) - this.boost) * (thr > this.boost ? 3.2 : 9) * h; if (this._lt > .6 && thr < .15 && this.rpm > .5) this._crackle = .55; this._lt = thr; if (this._crackle > 0) { this._crackle -= h; if (this._rnd() < h * 13) this.popId++; }
    const lim = vt * (nit ? 1.13 : 1), r = Math.max(rn, .2); let Fe = this.gear < 0 ? -thr * m * 5.5 * sat((8.5 - Math.abs(u)) / 2) : thr * Math.min(T.launch, T.P * torque(Math.min(1, r)) / top) * (.8 + .2 * this.boost) * (nit ? 1.55 : 1) * sat((lim - u) / (.025 * lim)) * (this.shift > 0 ? .25 : 1);
    const eb = thr < .05 ? -Math.sign(u) * m * .75 * sat(rn * 1.3) * sat(Math.abs(u) / 3) * (this.gear > 0 && gi < 3 ? 1.4 : 1) : 0;
    // ---- tyres -------------------------------------------------------------------------------------------
    let X = 0, Y = 0, Mz = 0, spinMax = 0; const slide = this._slide += (sm(.1, .3, Math.abs(beta)) * sm(5, 10, v) - (this._slide || 0)) * 6 * h;
    for (const q of W) { const f = q.lx > 0, S = q.S, Ni = N[q.i]; let bf = u - s.w * q.ly, br = w + s.w * q.lx, vl = bf, vs = br; if (f) { vl = bf * cd + br * sd; vs = -bf * sd + br * cd; } q.steer = f ? dl : 0;
      if (!q.contact || Ni <= 0) { q.sl += (0 - q.sl) * 5 * h; const tgt = f && T.split < 1 && T.split > 0 || !f && T.split < 1 || f && T.split === 1 ? thr * vt * .5 : 0; q.omega += (Math.max(tgt, 0) / T.d.wheelR - q.omega) * (tgt ? 3 : .5) * h; q.spin += q.omega * h; q.slip = Math.max(0, q.slip - 4 * h); continue; }
      const cap = S.mu * T.grip * Ni * (f ? 1 : lerp(.965, 1.02, T.hd)), sgn = vl / (Math.abs(vl) + .25), dr = (Fe + eb) * (f ? T.split : 1 - T.split) / 2; let Fx = dr - brk * cap * (f ? .97 : .82) * sgn, lat = 1, sx = 0;
      if (!f && hb) { Fx = -cap * .5 * sgn; lat = .3; sx = -1; } else { const over = Math.abs(Fx) / cap; if (over > .97) { sx = Math.sign(Fx) * Math.min(1, (over - .97) * 1.6 + .05); Fx *= .97 / over; } lat = Math.sqrt(Math.max(f ? .42 : .5, 1 - (Fx / cap) ** 2)); if (!f) lat *= 1 - .1 * thr * slide; }
      const al = Math.atan2(vs, Math.abs(vl) + 2.2), ap = S.ap * lerp(1.12, .92, T.hd), k = Math.abs(al) / ap, cur = k < 1 ? k * (2 - k) : S.fall + (1 - S.fall) * Math.exp(-(k - 1) * .8); let Fy = -Math.sign(al) * cap * cur * lat; const mx = Math.abs(vs) * m * .3 / h; Fy = clamp(Fy, -mx, mx);
      Fx -= Ni * S.roll * vl / (Math.abs(vl) + .6) + S.drag * m * .25 * vl; let F = Fx, L = Fy; if (f) { F = Fx * cd - Fy * sd; L = Fx * sd + Fy * cd; } X += F; Y += L; Mz += q.lx * L - q.ly * F;
      q.sl += (sat((k - .85) * .9) * sm(2, 7, v) - q.sl) * 18 * h; const sl = Math.max(q.sl, Math.abs(sx) * (sx < 0 ? sm(1, 5, v) : 1)); q.slip += (sl - q.slip) * 16 * h; if (sx > 0) spinMax = Math.max(spinMax, sx);
      const om = sx < 0 && !f && hb ? 0 : (vl + (sx > 0 ? sx * (4 + 6 * thr) * Math.sign(dr) : sx * Math.abs(vl) * .25)) / T.d.wheelR; q.omega += (om - q.omega) * Math.min(1, 28 * h); q.spin += q.omega * h; }
    this.wheelspin += (spinMax - this.wheelspin) * 9 * h; const loadK = Math.min(1, Fz / (m * G));
    X -= T.c2 * u * Math.abs(u); Y -= .6 * T.c2 * w * Math.abs(w);
    if (grounded) { X -= m * G * sF / (1 + sF * sF) * loadK; Y -= m * G * sR / (1 + sR * sR) * loadK; }
    // ---- assists: keep a slide's momentum, damp its rate of change, swing the tail on the handbrake ----------
    const ay = Y / m; this.ay += (ay - this.ay) * 14 * h; this.ax += (X / m - this.ax) * 14 * h;
    if (nC) { const c = nC / 4, away0 = st * beta > 0, push = m * slide * thr * lerp(2.6, 2, loose) * sat((vt * .8 - v) / 8) * c; const pull = away0 ? 0 : -Math.sign(beta) * Math.abs(st) * slide * m * 1.7 * S1.mu * c; if (v > 4) { X += (push * u - pull * w) / v; Y += (push * w + pull * u) / v; } // pull: tucks the slide into the bend
      const path = v > 4 ? clamp((this.ay * u - this.ax * w) / (v * v), -2, 2) : 0, still = 1 - Math.abs(st); // heading rate that keeps the slide angle constant
      const dir = Math.sign(st) || -Math.sign(beta), away = away0, grab = hb ? 1 : Math.max(slide, base > .1 ? sm(.5, .95, Math.abs(st)) * .75 : 0), ang = Math.abs(beta), k = Math.abs(st); let want = 0; // wanted rate of change of the slide angle
      const floor = into > base + .1 ? lerp(base, deep, .55 * sat(thr * 1.5) * k) : base; this._hold = clamp(Math.max((this._hold || 0) - (.14 + (1 - thr) * .7 + (1 - k) * 3) * h, Math.min(into, deep), floor), 0, deep); if (slide < .1 || away) this._hold = base;
      if (hb) want = dir * k * lerp(2.3, 1.6, sm(15, 45, v)) * clamp((deep - into) / .35, -.6, 1); else if (away) want = Math.sign(beta) * (2.2 * ang + 1.2 * k); else if (k > .05) want = dir * clamp((this._hold - into) * (into > this._hold ? 3 : 4.5), -1.1, 1.3); else want = Math.sign(beta) * ang * 3;
      const kd = v > 4 ? lerp(1.1 + 2.4 * still * sm(4, 12, v), 8, grab) : 1; Mz -= T.Iz * kd * (s.w - path - want * grab) * c * (hb ? sm(3, 8, u) : 1);
      const over = Math.abs(beta) - .95; if (over > 0 && u > 4) Mz += T.Iz * Math.sign(beta) * over * 22 * c; }
    // ---- integrate ------------------------------------------------------------------------------------------
    u = (X / m) * h; w = (Y / m) * h; s.vx += u * sy + w * cy; s.vz += -u * cy + w * sy; s.w = clamp(s.w + Mz / T.Iz * h, -4.5, 4.5);
    s.vy += ((Fz - (nC ? 0 : m * 1.6)) / m - G) * h; s.vp += (Mp + (nC ? X * T.h * .75 : 0)) / T.Ip * h; s.vr += (Mr - (nC ? Y * T.h * .8 : 0)) / T.Ir * h;
    if (!nC) { this.airTime += h; const vh = Math.hypot(s.vx, s.vz), tp = clamp(Math.atan2(s.vy, vh + 2) * .6, -.3, .3); s.vp += ((tp - s.p) * 5 - s.vp * 2.5) * h; s.vr += (-s.r * 8 - s.vr * 3) * h; s.w *= 1 - .8 * h; }
    else { if (this.airTime > .12) { const hit = Math.max(0, -(s.vy - (W[0].gv + W[1].gv + W[2].gv + W[3].gv) / 4)); this.landing = Math.max(this.landing, sat(hit / 7)); if (hit > 3) this.impact = Math.max(this.impact, sat(hit / 14)); } this.airTime = 0; s.vp -= s.vp * 1.5 * h; s.vr -= s.vr * 1.5 * h; }
    this.airborne = nC === 0 && this.airTime > .08; if (lift > 0) { s.y += lift; if (s.vy < liftV) s.vy = liftV; }
    const pg = Math.atan(sF), rg = -Math.atan(sR); if (nC) { s.p = clamp(s.p, pg - .16, pg + .16); s.r = clamp(s.r, rg - .15, rg + .15); } else { s.p = clamp(s.p, -.6, .6); s.r = clamp(s.r, -.45, .45); } // never rolls over
    if (brk > .3 && Math.abs(Fe) < 1 && nC && Math.hypot(s.vx, s.vz) < .25) { s.vx *= .7; s.vz *= .7; s.w *= .7; }
    const vv = Math.hypot(s.vx, s.vz), cap = vt * 1.5; if (vv > cap) { s.vx *= cap / vv; s.vz *= cap / vv; }
    const ox = s.x, oz = s.z; s.x += s.vx * h; s.z += s.vz * h; s.y += s.vy * h; s.yaw += s.w * h; s.p += s.vp * h; s.r += s.vr * h; if (this.chunks) this._solids(ox, oz, h);
    const half = this.world.meta?.half; if (half) { const L = half - 80; if (Math.abs(s.x) > L) { s.x = clamp(s.x, -L, L); s.vx *= .5; } if (Math.abs(s.z) > L) { s.z = clamp(s.z, -L, L); s.vz *= .5; } }
    // ---- dials and score -----------------------------------------------------------------------------------
    const idle = .115, rv = sat(Math.abs(rn) * .95), tr = Math.max(idle, this.gear === 1 || this.gear < 0 ? Math.max(rv, thr * lerp(.5, .3, sat(v / 8))) : rv) + this.wheelspin * .16 * thr + (nC ? 0 : thr * .25); this.rpm += (Math.min(tr, 1) - this.rpm) * (this.shift > 0 ? 16 : 11) * h; if (this.rpm > .97) this.rpm -= .035 * this._rnd();
    this.impact = Math.max(0, this.impact - 1.8 * h); this.landing = Math.max(0, this.landing - 2.5 * h); this.contact.t += h; this.odo += vv * h;
    const dn = nC && Math.abs(beta) > .19 && u > 6; this._di = dn ? .35 : Math.max(0, (this._di || 0) - h); this.drifting = this._di > 0 && u > 5;
    if (this.drifting) { this.driftTime += h; this.driftMult = Math.min(5, 1 + Math.floor(this.driftTime / 1.5) * .5); if (dn) this.driftScore += Math.min(1, Math.abs(beta) / .6) * v * h * 6 * this.driftMult; this.nitro = Math.min(1, this.nitro + h * .13 * (nit ? 0 : 1)); } else if (this.driftTime > 0) { this.lastDrift = this.driftTime > .5 ? Math.round(this.driftScore) : 0; this.driftTotal += this.lastDrift; this.driftScore = this.driftTime = 0; this.driftMult = 1; }
    if (!nit) this.nitro = Math.min(1, this.nitro + h * (nC ? .012 * sat(v / 20) : .15)); this.stuck = thr > .4 && v < .8 ? this.stuck + h : 0;
  }
  _rnd() { this._seed = (this._seed * 16807) % 2147483647; return this._seed / 2147483647; }

  // ---- solid things: three circles along the car ----------------------------------------------------------
  _solids(ox, oz, h) {
    const s = this.s, T = this.T, R = T.wid / 2, e = T.len / 2 - R, y = s.y + .15, cc = this._cc, add = this._add || (this._add = c => { if (!c.dead && !(c.top < this._y) && !cc.includes(c)) cc.push(c); });
    this._y = y; cc.length = 0; const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw); this.chunks.near16(s.x + sy * e, s.z - cy * e, add); this.chunks.near16(s.x - sy * e, s.z + cy * e, add); if (!cc.length) return;
    // wedged (say between a hedge and a parked car): reverse is held but nothing moves. Let go of everything except buildings for a moment.
    this._jam = this._rev && Math.hypot(s.vx, s.vz) < 1 ? (this._jam || 0) + h : 0; if (this._jam > .45) { this._jam = 0; this._loose = 1.3; }
    if (this._loose > 0) { this._loose -= h; for (let i = cc.length - 1; i >= 0; i--) if (cc[i].who !== 'buildings') cc.splice(i, 1); if (!cc.length) return; }
    const oy = s.yaw - s.w * h, so = Math.sin(oy), co = Math.cos(oy);
    for (let it = 0; it < 3; it++) { let any = false; for (const c of cc) { if (c.dead) continue; for (let k = 1; k >= -1; k--) { const px = sy * e * k, pz = -cy * e * k, x = s.x + px, z = s.z + pz, soft = c.kind === 'hedge', r = soft ? R * 1.05 : R; let qx, qz, side = 1;
      if (c.t) { qx = c.x; qz = c.z; if ((x - qx) ** 2 + (z - qz) ** 2 > (r + c.r) ** 2) continue; }
      else { const dx = c.bx - c.ax, dz = c.bz - c.az, L = dx * dx + dz * dz || 1e-9, u = sat(((x - c.ax) * dx + (z - c.az) * dz) / L); qx = c.ax + dx * u; qz = c.az + dz * u;
        // was the circle's centre on the other side a moment ago? then it went through: push back out that way
        const ax = ox + so * e * k, az = oz - co * e * k, s0 = dx * (az - c.az) - dz * (ax - c.ax), s1 = dx * (z - c.az) - dz * (x - c.ax); if (s0 * s1 < 0) { const f = s0 / (s0 - s1), hx = ax + (x - ax) * f, hz = az + (z - az) * f, g = ((hx - c.ax) * dx + (hz - c.az) * dz) / L; if (g > -.001 && g < 1.001) side = -1; }
        if (side > 0 && (x - qx) ** 2 + (z - qz) ** 2 > r * r) continue; }
      let nx = x - qx, nz = z - qz, d = Math.hypot(nx, nz); if (d < 1e-6) { nx = -s.vx; nz = -s.vz; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; if (l === 1 && !nx) nx = 1; } else { nx /= d; nz /= d; } nx *= side; nz *= side; d *= side; const pen = r + (c.t ? c.r : 0) - d; if (pen <= 0) continue; any = true;
      const v = Math.hypot(s.vx, s.vz); if (c.kind === 'prop') { c.dead = true; try { c.ref?.hit?.(s.vx, s.vz); } catch (err) { console.warn(err); } s.vx *= .95; s.vz *= .95; s.w += (this._rnd() - .5) * .3 * sat(v / 15); this._hit('prop', qx, y + .4, qz, nx, nz, v, sat(v / 60)); break; }
      if (!soft && it === 0 && sy * nx - cy * nz < 0) s.w += (cy * nx + sy * nz) * 5 * h * sat(v / 8); // nose swings along the wall
      const deep = soft ? pen - r * .55 : pen, cx = qx + nx * (c.t ? c.r : 0), cz = qz + nz * (c.t ? c.r : 0);
      if (soft && it === 0) { const vn = s.vx * nx + s.vz * nz, vt = Math.sqrt(Math.max(0, v * v - vn * vn)), g = sat(pen / (r * .55)); const push = (g * 26 - vn * 5) * h; if (push > 0) { s.vx += nx * push; s.vz += nz * push; } const dr = Math.min(.5, (3 + g * 11) * h / Math.max(v, 1) * sat(v / 4)); s.vx -= s.vx * dr; s.vz -= s.vz * dr; if (sy * nx - cy * nz < 0) s.w += (cy * nx + sy * nz) * 3 * h * sat(v / 8); this._hit('hedge', cx, y + .4, cz, nx, nz, vt, sat(-vn / 22) * .5); }
      if (deep <= 0) continue; s.x += nx * deep; s.z += nz * deep;
      const rx = px - nx * R, rz = pz - nz * R, vx = s.vx - s.w * rz, vz = s.vz + s.w * rx, vn = vx * nx + vz * nz; if (vn >= 0) { if (!soft) this._hit('wall', cx, y + .35, cz, nx, nz, v, 0); continue; }
      const rn = (rx * nz - rz * nx) * .75, tx = -nz, tz = nx, rt = (rx * tz - rz * tx) * .75, vt = vx * tx + vz * tz, bounce = soft ? 0 : vn < -3 ? .16 : 0, j = -(1 + bounce) * vn / (1 / T.m + rn * rn / T.Iz), jt = clamp(-vt / (1 / T.m + rt * rt / T.Iz), -j * (soft ? .3 : .2), j * (soft ? .3 : .2)); // slides along, sheds speed
      s.vx += (nx * j + tx * jt) / T.m; s.vz += (nz * j + tz * jt) / T.m; s.w = clamp(s.w + (rn * j + rt * jt) / T.Iz, -2.6, 2.6); this._hit(soft ? 'hedge' : 'wall', cx, y + .35, cz, nx, nz, Math.abs(vt), sat(-vn / (soft ? 30 : 16)));
    } } if (!any) break; }
  }
  _hit(kind, x, y, z, nx, nz, speed, hit) { const c = this.contact; if (c.t < .02 && c.kind === 'wall' && kind === 'hedge') return; Object.assign(c, { kind, x, y, z, nx, nz, speed, hit, t: 0 }); if (hit > .04) { if (hit > this.impact + .05) this.impactId++; this.impact = Math.max(this.impact, hit); } }

  /** Car against car. Returns strength 0..1 (0 = no touch). Call once per pair per frame. */
  collideWith(o) {
    const A = this.s, B = o.s, dx = A.x - B.x, dz = A.z - B.z; if (o === this || dx * dx + dz * dz > 40 || Math.abs(A.y - B.y) > 1.5) return 0; let bp = 0, b = null;
    const C = (T, s) => { const R = T.wid / 2, e = T.len / 2 - R; return [1, 0, -1].map(k => ({ x: s.x + Math.sin(s.yaw) * e * k, z: s.z - Math.cos(s.yaw) * e * k, R })); };
    for (const p of C(this.T, A)) for (const q of C(o.T, B)) { const ex = p.x - q.x, ez = p.z - q.z, d = Math.hypot(ex, ez), pen = p.R + q.R - d; if (pen > bp) { bp = pen; b = d > 1e-4 ? { nx: ex / d, nz: ez / d, x: q.x + ex / d * q.R, z: q.z + ez / d * q.R } : { nx: Math.cos(B.yaw), nz: Math.sin(B.yaw), x: q.x, z: q.z }; } }
    if (!b) return 0; const { nx, nz } = b, ma = this.T.m, mb = o.T.m, ka = mb / (ma + mb), kb = 1 - ka; A.x += nx * bp * ka; A.z += nz * bp * ka; B.x -= nx * bp * kb; B.z -= nz * bp * kb;
    const ax = b.x - A.x, az = b.z - A.z, bx = b.x - B.x, bz = b.z - B.z, vx = A.vx - A.w * az - B.vx + B.w * bz, vz = A.vz + A.w * ax - B.vz - B.w * bx, vn = vx * nx + vz * nz; if (vn >= 0) return .01;
    const ra = (ax * nz - az * nx) * .6, rb = (bx * nz - bz * nx) * .6, j = -1.2 * vn / (1 / ma + 1 / mb + ra * ra / this.T.Iz + rb * rb / o.T.Iz), jt = clamp(-(-vx * nz + vz * nx) / (1 / ma + 1 / mb), -j * .15, j * .15), fx = nx * j - nz * jt, fz = nz * j + nx * jt, hit = sat(-vn / 12);
    A.vx += fx / ma; A.vz += fz / ma; A.w = clamp(A.w + ra * j / this.T.Iz, -2.4, 2.4); B.vx -= fx / mb; B.vz -= fz / mb; B.w = clamp(B.w - rb * j / o.T.Iz, -2.4, 2.4); this._hit('car', b.x, A.y + .5, b.z, nx, nz, Math.hypot(vx, vz), hit); o._hit('car', b.x, B.y + .5, b.z, -nx, -nz, Math.hypot(vx, vz), hit); return Math.max(.01, hit);
  }

  _out(f, dt) { // public, interpolated state
    const s = this.s, o = this.o, T = this.T, W = this.wheels, L = k => o[k] + (s[k] - o[k]) * f; this.pos.set(L('x'), L('y'), L('z')); this.vel.set(s.vx, s.vy, s.vz); this.yaw = L('yaw'); this.yawRate = s.w; this.pitch = L('p'); this.roll = L('r');
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), u = s.vx * sy - s.vz * cy, w = s.vx * cy + s.vz * sy, v = Math.hypot(u, w), lag = (f - 1) * H; this.speed = u; this.kmh = Math.abs(u) * 3.6; this.mph = Math.abs(u) * 2.23694; this.rpmReal = 800 + this.rpm * 7000; this.slipAngle = v > 2 && u > 0 ? Math.atan2(w, u) : 0;
    let sF = 0, sR = 0, m = 0, worst = W[2]; for (const q of W) { const hang = this.pos.y + q.lx * this.pitch - q.ly * this.roll - DROOP * .8; q.x = this.pos.x + sy * q.lx + cy * q.ly; q.z = this.pos.z - cy * q.lx + sy * q.ly; q.y = Math.max(q.g + q.gv * lag, hang); m += q.y / 4; sF += Math.sign(q.lx) * q.y / (4 * T.a); sR -= Math.sign(q.ly) * q.y / (4 * T.t); q.spinV = q.spin + q.omega * lag; if (q.surf !== 'asphalt') worst = q; }
    this.groundY = m; this.groundPitch = Math.atan(sF); this.groundRoll = Math.atan(sR); this.surf = W[2].surf === W[3].surf ? W[2].surf : worst.surf; this.offroad = SURF[this.surf].loose > .3 && this.surf !== 'dirt' && this.surf !== 'gravel';
  }

  /** Poses a model from models.js. group = wheel contact plane, body = leans and heaves on its springs, wheels = hub height, steer, spin. */
  apply(car) {
    const { group, body, wheels } = car, T = this.T; if (car.exhausts && this._car !== car) { this._car = car; this.exhausts = car.exhausts.map(e => [-e.z, e.x, e.y]); } group.rotation.order = 'YXZ'; group.position.set(this.pos.x, this.groundY, this.pos.z); group.rotation.set(this.groundPitch, -this.yaw, -this.groundRoll);
    if (body) { const b = body.userData.rest || (body.userData.rest = body.position.clone()); body.rotation.order = 'YXZ'; const p = clamp((this.pitch - this.groundPitch) * 1.15, -.13, .13), r = clamp((this.roll - this.groundRoll) * 1.15, -.12, .12); body.rotation.set(p, 0, -r); body.position.set(b.x, b.y + clamp(this.pos.y - this.groundY, -.11, .1), b.z); }
    const sp = Math.sin(this.groundPitch), sr = Math.sin(this.groundRoll); for (let i = 0; i < 4 && wheels; i++) { const w = wheels[i], q = this.wheels[i]; if (!w) continue; const b = w.userData.rest || (w.userData.rest = w.position.clone()); w.rotation.order = 'YXZ'; w.position.y = b.y + clamp(q.y - (this.groundY + q.lx * sp - q.ly * sr), -.12, .12); const turn = -(q.spinV % (Math.PI * 2)), hub = w.userData.spin; if (hub) hub.rotation.x = turn; w.rotation.set(hub ? 0 : turn, -q.steer, 0); }
    car.setLights?.({ brake: this.brake > .05 && this.gear > 0 || this.handbrake, reverse: this.gear < 0 });
  }
}
