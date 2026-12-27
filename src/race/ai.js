// Rival drivers. They run on rails with feel: a speed profile from the road's own corners, their own line, overtaking, slides and mistakes.
//   const r = new Rival({ world, route, profile, spec, id, livery, name, skill: .9, seed: 3 });   profile = pace(route)
//   r.place(d, lat)                 d = distance along the route (may be negative on the grid, grows past route.length each lap)
//   r.update(dt, { go, cars, player, focus })   cars = every car with {d, lat, v}; focus = Vector3 near which full ground detail is worth it
//   r.apply(model)                  same as Vehicle.apply; r also has every public field of Vehicle (pos, vel, yaw, speed, wheels, rpm, slipAngle, surf...)
// player.collideWith(r) works; call r.takeHit() straight after it when it returned > 0.
import { Vector3 } from 'three';
import { Vehicle, SURF, tune } from '../car/physics.js';
import { GRIP, speedProfile } from './routes.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, G = 9.81;
const PACE = 1.3; // cornering grip (g) rivals drive to: a touch under what the player's car can do, so they are beatable on the way in and out of a bend
export const pace = route => speedProfile(route, { grip: PACE, power: 270 });
export const NAMES = ['J. Hallett', 'M. Pomeroy', 'S. Vincent', 'R. Gummer', 'T. Bartlett', 'K. Pattemore', 'D. Hebditch', 'A. Sweetland', 'L. Dabinett'];

export class Rival {
  constructor({ world, route, profile, spec = {}, id = '', livery = 0, name = 'Rival', skill = .9, seed = 1 }) {
    Object.assign(this, { world, route, profile, spec, id, livery, name, skill, T: tune(spec), pos: new Vector3(), vel: new Vector3(), yaw: 0, yawRate: 0, pitch: 0, roll: 0, groundPitch: 0, groundRoll: 0, groundY: 0, speed: 0, kmh: 0, mph: 0, gear: 1, rpm: .12, rpmReal: 1000, steer: 0, steerAngle: 0, throttle: 0, brake: 0, handbrake: false,
      slipAngle: 0, drifting: false, driftScore: 0, driftMult: 1, nitro: 1, nitroOn: false, airborne: false, impact: 0, impactId: 0, landing: 0, shift: 0, boost: 0, popId: 0, wheelspin: 0, surf: 'asphalt', offroad: false, isRival: true, d: 0, lat: 0, v: 0, vlat: 0, finished: 0, damage: 0, frail: .42, wrecked: 0, _cool: 0 });
    this.contact = { kind: '', t: 9, x: 0, y: 0, z: 0, nx: 0, nz: 0, speed: 0, hit: 0 }; const { a, t } = this.T;
    this.wheels = [[a, -t], [a, t], [-a, -t], [-a, t]].map(([lx, ly], i) => ({ i, lx, ly, x: 0, y: 0, z: 0, g: 0, gv: 0, spin: 0, spinV: 0, omega: 0, steer: 0, comp: 0, slip: 0, surf: 'asphalt', contact: true, load: 1 }));
    this.s = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, w: 0 }; this._p = {}; this._g = {}; this._r = seed * 7919 + 13; for (let i = 0; i < 4; i++) this.rnd(); // small seeds start out alike
    this.style = .7 + this.rnd() * .6; this.bias = (this.rnd() - .5) * .8; this.react = .08 + this.rnd() * .45 * (1.2 - skill); this.err = 25 + this.rnd() * 60; this.wide = 0; this.slide = 0; this.twist = 0; this.twistV = 0; this.wob = this.rnd() * 9; this.pass = 0; this.t = 0; this.lean = 0; this.dive = 0;
  }
  rnd() { this._r = this._r * 16807 % 2147483647; return this._r / 2147483647; }
  place(d, lat = 0) { Object.assign(this, { d, lat, v: 0, vlat: 0, twist: 0, twistV: 0, slide: 0, t: 0 }); this._pose(0, true); return this; }

  update(dt, { go = true, cars = [], player = null, focus = null } = {}) {
    dt = Math.min(dt, .05); const R = this.route, L = R.length, P = R.pts; this.t += dt; if (go) this.react -= dt; const live = go && this.react <= 0;
    const p = R.at(this.d, this._p), look = R.index(this.d + 2 + this.v * .12), mu = (GRIP[p.surf] || .6) * PACE, room = Math.max(.12, p.hw - .98), q = P[R.index(this.d + this.v * .45)];
    // ---- speed ------------------------------------------------------------------------------------------
    const gap = player ? player.d - this.d : 0, band = 1 + clamp(gap / 260, -1, 1) * (gap > 0 ? .06 : .045); let vt = this.profile[look] * this.skill * band, a = Math.abs(p.k) * this.v * this.v / (mu * G);
    this.err -= dt * (a > .6 ? 2.5 : .4); if (this.err < 0 && a > .55 && !this.wide) { this.wide = .9 + this.rnd() * .8; this.wideTo = -Math.sign(p.k) * (room + .55); this.err = 40 + this.rnd() * 130 * this.skill; } // braked too late: runs wide
    if (this.wide > 0) { this.wide = Math.max(0, this.wide - dt); vt *= .74; }
    if (!R.closed) vt = Math.min(vt, Math.sqrt(Math.max(0, 2 * 5 * (L - 4 - (this.stopGap || 0) - this.d)))); if (this.finished && R.closed) vt = Math.min(vt, 15);
    // ---- line and traffic ---------------------------------------------------------------------------------
    let want = clamp((p.lo * .4 + q.lo * .6) + this.bias * room * .5 + Math.sin(this.t * .37 + this.wob) * room * .18, -room, room); if (this.wide) want = this.wideTo;
    for (const o of cars) { if (o === this) continue; let g = o.d - this.d; if (R.closed) g -= L * Math.round(g / L); if (g > 6 + this.v * .95 || g < -5.2) continue; const dl = o.lat - this.lat, near = Math.abs(g) < 4.9;
      if (near) { if (Math.abs(dl) < 2.15) { const side = Math.sign(-dl) || (this.bias > 0 ? 1 : -1); want = side > 0 ? Math.max(want, o.lat + 2.15) : Math.min(want, o.lat - 2.15); if (Math.abs(dl) < 1.75) { this.vlat += side * 5 * dt; if (g > 1.5) vt = Math.min(vt, o.v * .97); } } continue; }
      if (g < 0 || o.v > this.v + 1.5 || Math.abs(o.lat - want) > 2.1) continue;
      const l = o.lat - 2.2, r = o.lat + 2.2, lim = room + .3, okL = l >= -lim, okR = r <= lim; // which side is there room on?
      if (okL || okR) { if (!this.pass || (this.pass < 0 && !okL) || (this.pass > 0 && !okR)) this.pass = okL && okR ? (Math.abs(l - this.lat) < Math.abs(r - this.lat) ? -1 : 1) : okL ? -1 : 1; want = this.pass < 0 ? l : r; if (g < 7 && Math.abs(o.lat - this.lat) < 1.8) vt = Math.min(vt, o.v + .6); }
      else { vt = Math.min(vt, Math.max(0, o.v + (g - 6.2) * .9)); if (o === player && g < 0) want = Math.sign(this.lat || 1) * lim; } }
    if (!cars.some(o => o !== this && Math.abs(o.d - this.d) < 30)) this.pass = 0;
    // let a clearly faster player by on narrow lanes: two wheels on the verge
    if (player && gap < 0 && gap > -14 && player.v > this.v + .5 && p.hw < 2.6) { want = Math.sign(this.lat - player.lat || 1) * (room + .5); vt *= .93; }
    if (this.wrecked > 0) { if (this.v < 1) this.wrecked -= dt; vt = 0; want = Math.sign(this.lat || this.spinDir) * room; this.twist += this.spinDir * dt * this.v * .11; this.twistV = 0; if (this.wrecked <= 0) { this.wrecked = 0; this.damage = .3; this.twist = Math.atan2(Math.sin(this.twist), Math.cos(this.twist)); } }
    if (!live) vt = 0;
    const acc = Math.min(mu * G * .62, this.T.P / this.T.m / Math.max(7, this.v)) * (this.wide ? .5 : 1), dv = clamp(vt - this.v, -mu * G * .95 * dt, acc * dt), ax = dt ? dv / dt : 0; this.v = Math.max(0, this.v + dv); if (live && this.v < .3 && vt > 1) this.v = .3;
    const w = 1.5 + this.v * .035, cap = .25 + this.v * .13; this.vlat += ((want - this.lat) * w * w - 2 * w * this.vlat) * dt; this.vlat = clamp(this.vlat, -cap, cap); this.lat += this.vlat * dt * Math.min(1, this.v / 3); const edge = room + .75; if (Math.abs(this.lat) > edge) { this.lat = clamp(this.lat, -edge, edge); this.vlat *= .3; }
    this.d += this.v * dt * clamp(1 - p.k * this.lat, .75, 1.3) ** -1;
    // ---- slides: the nose turns in further than the car is going ----------------------------------------------
    const loose = SURF[p.surf]?.loose || 0, kq = q.k * .55 + p.k * .45, use = clamp(kq * this.v * this.v / (mu * G), -1.15, 1.15), slip = Math.sign(use) * Math.max(0, Math.abs(use) - .32) * (loose > .3 ? .72 : .24) * this.style + (this.wide ? Math.sign(p.k) * .22 : 0);
    this.slide += (slip - this.slide) * Math.min(1, (loose > .3 ? 4.2 : 6) * dt); if (!this.wrecked) { this.twistV += (-this.twist * 26 - this.twistV * 6) * dt; this.twist += this.twistV * dt; if (this.v > 8 && Math.abs(this.twist) > .7) this.twist = clamp(this.twist, -.7, .7); }
    this.lean += (clamp(-use * mu * .055, -.07, .07) - this.lean) * 7 * dt; this.dive += (clamp(ax * .0045, -.05, .035) - this.dive) * 6 * dt; this.throttle = live ? clamp(ax / Math.max(.5, acc) + .15, 0, 1) : (go ? 0 : .35 + .3 * Math.sin(this.t * 5 + this.wob)); this.brake = live && ax < -1.5 ? clamp(-ax / 8, 0, 1) : 0;
    this.use = use; this.loose = loose; this.near = !focus || (this.pos.x - focus.x) ** 2 + (this.pos.z - focus.z) ** 2 < 170 * 170; this._pose(dt, this.near);
  }

  _pose(dt, full) {
    const R = this.route, p = R.at(this.d, this._p), c = Math.cos(p.yaw), sn = Math.sin(p.yaw), x = p.x + c * this.lat, z = p.z + sn * this.lat, old = this.yaw, yaw = p.yaw + Math.atan2(this.vlat, Math.max(4, this.v)) + this.slide + this.twist; this.surf = p.surf;
    const sy = Math.sin(yaw), cy = Math.cos(yaw); let m = 0, sF = 0, sR = 0; const T = this.T, om = this.v / T.d.wheelR;
    this.yaw = yaw; if (dt) this.yawRate += (clamp(Math.atan2(Math.sin(yaw - old), Math.cos(yaw - old)) / dt, -4, 4) - this.yawRate) * .3; this.steerAngle = clamp((p.k || 0) * 2 * T.a * 1.5 - this.slide * .9 - this.twist * .5, -.55, .55); this.steer = this.steerAngle / .55;
    for (const q of this.wheels) { q.x = x + sy * q.lx + cy * q.ly; q.z = z - cy * q.lx + sy * q.ly; let y = p.y + .02;
      if (full) { const g = this.world.ground(q.x, q.z, p.y + 1, this._g); y = g.y; q.surf = SURF[g.surf] ? g.surf : 'grass'; } else q.surf = p.surf;
      q.g = !dt || Math.abs(y - q.g) > .5 ? y : q.g + (y - q.g) * Math.min(1, 24 * dt); q.y = q.g; m += q.g / 4; sF += Math.sign(q.lx) * q.g / (4 * T.a); sR -= Math.sign(q.ly) * q.g / (4 * T.t); // smooth over kerbs
      const rear = q.lx < 0; q.steer = rear ? 0 : this.steerAngle; q.omega = om * (rear && this.throttle > .6 && this.loose > .3 ? 1.25 : 1); q.spin += q.omega * dt; q.spinV = q.spin; q.slip = clamp(Math.abs(this.slide) * (rear ? 3.4 : 2.2) + (this.wide ? .5 : 0) + (this.brake > .6 && this.loose > .3 ? .3 : 0) + (rear && this.v < 9 && this.throttle > .7 && dt ? .5 : 0), 0, 1) * Math.min(1, this.v / 4); }
    this.groundY = m; this.groundPitch = Math.atan(sF); this.groundRoll = Math.atan(sR); const bump = (SURF[p.surf]?.rough || 0) * Math.min(1, this.v / 18) * .012; this.pitch = this.groundPitch + this.dive + Math.sin(this.t * 19 + this.wob) * bump; this.roll = this.groundRoll + this.lean + Math.sin(this.t * 23 + this.wob) * bump;
    this.pos.set(x, m + Math.sin(this.t * 27) * bump, z); const dir = p.yaw + Math.atan2(this.vlat, Math.max(4, this.v)); this.vel.set(Math.sin(dir) * this.v, 0, -Math.cos(dir) * this.v); this.speed = this.v; this.kmh = this.v * 3.6; this.mph = this.v * 2.23694; this.slipAngle = this.v > 2 ? -(this.slide + this.twist) : 0; this.drifting = Math.abs(this.slipAngle) > .19 && this.v > 6;
    this.offroad = Math.abs(this.lat) > p.hw; this.contact.t += dt; this._cool -= dt; this.impact = Math.max(0, this.impact - 1.8 * dt);
    const vm = T.vmax, gears = [.21, .34, .49, .65, .82, 1.03]; let gi = gears.findIndex(g => this.v < g * vm * .96); if (gi < 0) gi = 5; if (gi + 1 < this.gear && this.v > gears[gi] * vm * .8) gi = this.gear - 1; if (gi + 1 > this.gear) this.shift = .15; this.shift = Math.max(0, this.shift - dt); this.gear = gi + 1;
    const rt = Math.max(.12, this.v < 6 ? this.throttle * .5 : 0, this.v / (gears[gi] * vm)); this.rpm += (Math.min(1, rt) - this.rpm) * Math.min(1, 11 * dt); this.rpmReal = 800 + this.rpm * 7000; this.boost += (this.throttle - this.boost) * Math.min(1, 3 * dt);
    Object.assign(this.s, { x, y: m, z, yaw, vx: this.vel.x, vy: 0, vz: this.vel.z, w: this.yawRate });
  }
  /** Too much damage: spins off, stands smoking for a while, then limps on. */
  wreck() { if (this.wrecked > 0 || this.finished) return false; this.wrecked = 3.6; this.damage = 1; this.spinDir = Math.sign(this.twist || this.lat || 1); this.wide = 0; return true; }
  /** Turns what Vehicle.collideWith did to this.s into a shove along and across the road. */
  takeHit() { const { s, _p: p } = this, sn = Math.sin(p.yaw), c = Math.cos(p.yaw), dx = s.x - this.pos.x, dz = s.z - this.pos.z, ux = s.vx - this.vel.x, uz = s.vz - this.vel.z, along = v => clamp(v, -3, 3); this.d += along(dx * sn - dz * c); this.lat += clamp(dx * c + dz * sn, -.6, .6); this.v = Math.max(0, this.v + clamp(ux * sn - uz * c, -9, 7)); this.vlat += clamp(ux * c + uz * sn, -5, 5); this.twistV += clamp(s.w - this.yawRate, -2.4, 2.4) * 1.3; if (this.impact > .45) this.wide = Math.max(this.wide, .5), this.wideTo = this.lat; }
  apply(model) { Vehicle.prototype.apply.call(this, model); }
}
Rival.prototype._hit = Vehicle.prototype._hit; // same knocks, dents and damage as the player's car

/** A field of rivals for an event: count drivers spread between quick and beatable. cars = [{id, spec, livery}] to pick from. */
export function makeField({ world, route, profile, count, cars, difficulty = 1, seed = 1 }) {
  const out = []; for (let i = 0; i < count; i++) { const c = cars[(i * 3 + seed) % cars.length] || {}; out.push(new Rival({ world, route, profile, ...c, name: NAMES[(i * 2 + seed) % NAMES.length], skill: (.93 - .14 * i / Math.max(1, count - 1)) * difficulty, seed: seed * 31 + i + 1 })); } return out;
}
