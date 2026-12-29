// Runs one event. main.js builds it, feeds it dt, and draws; everything else (rules, rivals, gantries, scores) happens here.
//
//   const finder = new RouteFinder(world), route = finder.event(ev);
//   const race = new Race({ world, scene, event: ev, route, player: vehicle,
//     cars: CARS.map((c, i) => ({ id: c.id, spec: save.spec(c, {}), livery: i })),   // what rivals may drive
//     makeCar: (id, livery) => model,          // buildCar(...) result {group, body, wheels}; optional
//     best: { time, lap, splits: [s...], drift },   // from save.best(ev.id)
//     chunks,                                 // streamed scenery; with it the course gets solid edges (course.js). line: false hides the arrows on the road
//     difficulty: 1, crowd: 1, on: (type, data) => {} });
//   race.update(dt, { t, camera })             // before player.update is fine; moves rivals, checks rules
//   if (race.hold) input = NO_INPUT            // intro, countdown
//   if (race.flyover(camera, dt)) skip chase cam   ·  race.skipIntro()  ·  race.resetPlayer()  ·  race.dispose()
//   race.state: 'intro' | 'count' | 'racing' | 'finished'   race.hud: plain object for the HUD (same shape from Roam)   race.rivals: Rival[] (with .model)
// While a race exists world.closed is a Set of the edge ids it uses (roads that should have no parked cars or traffic).
// Events sent to on(type, data):
//   count {n:3|2|1} · go · checkpoint {i,n,time,delta} · lap {lap,laps,time,best} · finallap · finish <results> · wrongway <bool> · offroute {left} | null · reset · position {pos,of,up}
//   drift {points,mult} · driftlost · note <pace note> · caught · catching <0..1> · hit {k} (straw bales, gantries, rivals) · wrecked {rival, points} (rammed out of the race for a few seconds; points go on the drift score)
// results: { event, type, place, of, time, best, laps, splits, medal: 'gold'|'silver'|'bronze'|'', reward, drift, table:[{name,time,you,gap}], newBest }
//
//   const roam = new Roam({ world, player, every, mode: 'free' | 'every', on });   roam.update(dt, { t }) · roam.hud · roam.resetPlayer()
// Events: street {name, done, total, part} · part2 · alldone · reset
import { Vector3 } from 'three';
import { makeField, pace } from './ai.js';
import { RaceScenery } from './scenery.js';
import { Course } from './course.js';
import { wireDamage } from '../car/damage.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), PAY = { gold: 1, silver: .6, bronze: .35, '': .1 };
const HUD = () => ({ mode: 'race', title: '', time: 0, lapTime: 0, lap: 1, laps: 1, best: 0, last: 0, pos: 0, of: 0, progress: 0, drift: 0, live: 0, mult: 1, remain: 0, cp: 0, cps: 0, note: null, wrong: false, off: 0, route: null, s: 0, checkpoints: [], rivals: [], guide: null, target: null, count: null, gap: null, limit: 0, held: false });

export class Race {
  constructor({ world, scene, chunks = null, line = true, event, route, player, cars = [{ id: '', spec: {} }], makeCar = null, best = null, difficulty = 1, crowd = 1, on = () => {}, seed = Date.now() % 97 }) {
    Object.assign(this, { world, scene, event, route, player, best, on, state: 'intro', t: 0, clock: 0, lap: 1, laps: route.closed ? event.laps || 1 : 1, lapT0: 0, lapTimes: [], splits: [], cp: 0, passed: 0, drift: 0, _off: 0, _wrong: 0, _lost: 0, _live: 0, caught: 0, catchT: 0, intro: 7 });
    world.closed = new Set(route.pts.map(q => q.edge.id)); // roads closed for the race: scenery with parked cars may want to know
    this.cps = route.checkpoints(event.type === 'drift' ? 700 : 620); this.goal = event.type === 'chase' ? 0 : event.cars || 0; const profile = this.profile = pace(route); player.repair?.();
    this.scenery = scene ? new RaceScenery({ scene, world, route, checkpoints: this.cps, event, crowd }) : null;
    if (scene && chunks) { this.course = new Course({ scene, world, chunks, route, posts: this.scenery.posts }); this.course.profile = profile; this.course.showLine(line); } player.course = this.course || null;
    this.rivals = makeField({ world, route, profile, count: event.cars || 0, cars, difficulty: event.type === 'chase' ? .93 * difficulty : difficulty, seed });
    const S = route.startS, wide = route.at(S).hw >= 2.6, slot = i => ({ d: S - 5 - i * (wide ? 6.5 : 8), lat: wide ? (i & 1 ? 1 : -1) * Math.min(1.35, route.at(S - 5 - i * 6.5).hw - 1.15) : 0 });
    this.rivals.forEach((r, i) => { const g = event.type === 'chase' ? { d: S + 55, lat: 0 } : slot(i); r.place(g.d, g.lat); r.stopGap = i * 7; if (makeCar && scene) { r.model = makeCar(r.id, r.livery, r); if (r.model) { scene.add(r.model.group); r.apply(r.model); wireDamage(r, () => r.model); } } });
    const g = slot(event.type === 'chase' ? 0 : this.rivals.length); this.me = { d: g.d, lat: g.lat, v: 0, me: true }; this.place(g.d, g.lat); this.cars = [...this.rivals, this.me]; this.total = route.raceLen * this.laps; this._cam = { look: new Vector3() }; this._p = {}; this._l = {};
    const D = event.type === 'drift', T = event.targets || {}; this.driftGoal = D ? T.gold : Math.round(this.total / 1000 * 900 / 100) * 100; this.hud = Object.assign(HUD(), { mode: event.type, title: event.name, laps: this.laps, of: event.type === 'chase' ? 0 : this.rivals.length + 1, pos: this.rivals.length + 1, best: best?.lap || (route.closed ? 0 : best?.time) || 0, remain: this.driftGoal, cps: this.cps.length, route, checkpoints: this.cps, rivals: this.rivals, target: D ? null : { gold: T.gold, silver: T.silver, bronze: T.bronze } }); this._rank();
  }
  get hold() { return this.state === 'intro' || this.state === 'count'; }
  place(d, lat = 0) { const p = this.route.at(d, {}); this.player.reset(p.x + Math.cos(p.yaw) * lat, p.z + Math.sin(p.yaw) * lat, p.yaw, p.y + .5); }
  skipIntro() { if (this.state === 'intro') this.intro = 0; }

  update(dt, { t = this.t, camera = null } = {}) {
    dt = Math.min(dt, .1); this.t += dt; const p = this.player, R = this.route, h = this.hud, focus = camera?.position || p.pos;
    if (this.state === 'intro') { this.intro -= dt; if (this.intro <= 0) { this.state = 'count'; this.cd = 3.4; } }
    else if (this.state === 'count') { const a = Math.ceil(this.cd - .4); this.cd -= dt; const b = Math.ceil(this.cd - .4); if (b !== a && b > 0) { h.count = b; this.on('count', { n: b }); } if (h.count === null && b > 0) { h.count = b; this.on('count', { n: b }); } if (this.cd <= .4) { this.state = 'racing'; h.count = 0; this.clock = this.lapT0 = 0; this.on('go'); } }
    else if (this.state === 'racing') { this.clock += dt; if (this.clock > 1.2) h.count = null; }
    this._progress(dt); const go = !this.hold; this.me.v = Math.max(0, p.speed);
    for (const r of this.rivals) { r.update(dt, { go, cars: this.cars, player: this.me, focus }); if (Math.abs(r.pos.x - p.pos.x) + Math.abs(r.pos.z - p.pos.z) < 14 && p.collideWith) { const k = p.collideWith(r); if (k > 0) { r.takeHit(); if (k > .06) this.on('hit', { k, rival: r }); if (r.damage >= 1 && r.wreck()) { this.drift += 500; p.nitro = Math.min(1, p.nitro + .35); this.on('wrecked', { rival: r, points: 500 }); } } }
      if (!r.finished && r.d - R.startS >= this.total) { r.finished = this.state === 'finished' ? this.clockAll() : this.clock; } if (r.model) { r.apply(r.model); const b = r.brake > .15; if (b !== r._bl) { r._bl = b; r.model.setLights?.({ brake: b }); } } }
    if (this.scenery) { const k = this.scenery.collide(p); if (k > .04) this.on('hit', { k }); this.scenery.update(t, dt, focus); } this.course?.update(focus, Math.max(0, p.speed), this.me.d);
    if (this.state === 'racing') { this._drift(); this._rules(dt); this._rank(); if (this.event.type === 'chase') this._chase(dt); } else if (this.state === 'finished') this.after += dt;
    h.time = this.clock; h.lapTime = this.clock - this.lapT0; h.lap = Math.min(this.laps, this.lap); h.held = this.hold; h.s = this.me.d; h.progress = clamp((this.me.d - R.startS) / this.total, 0, 1); h.cp = this.cp; h.drift = Math.round(this.drift); h.remain = Math.max(0, Math.round(this.driftGoal - this.drift - (this._live || 0)));
    const n = go ? R.nextNote(this.me.d, clamp(p.speed * 3.4, 55, 170)) : null; if (n && n.note !== this._note) { this._note = n.note; this.on('note', n.note); } h.note = n;
  }
  clockAll() { return this.clock + this.after; }

  // ---- where is the player on the route? Only the stretch up to the next checkpoint counts, so nothing can be skipped ---------
  _progress(dt) {
    const R = this.route, p = this.player.pos, m = this.me, L = R.length, l = R.locate(p.x, p.z, m.d, 40, 90, this._l); let ok = l.d < l.hw + 9; this.d2r = l.d;
    if (!ok && (this._scan = (this._scan || 0) - dt) < 0) { this._scan = .3; const next = this._gate(), a = Math.max(0, m.d), q = R.locate(p.x, p.z, m.d, 0, clamp(next - a + 20, 30, L * .9), {}); if (q.d < q.hw + 6) { Object.assign(l, q); ok = true; } }
    if (ok) { let d = l.s - R.norm(m.d); if (R.closed) d -= L * Math.round(d / L); m.d += d; m.lat = l.lat; this.safe = m.d; }
    this.onRoute = ok; this.dir = l.yaw;
  }
  _gate() { const R = this.route, k = this.cp < this.cps.length ? this.cps[this.cp] : R.finishS; return (this.lap - 1) * (R.closed ? R.length : 0) + k; } // race distance of the next checkpoint or the line

  _rules(dt) {
    const m = this.me, p = this.player, h = this.hud, gate = this._gate();
    if (m.d >= gate && this.onRoute) { if (this.cp < this.cps.length) { const i = this.cp++, k = this.splits.length; this.splits.push(this.clock); const b = this.best?.splits?.[k]; this.scenery?.passed(i); this.on('checkpoint', { i: i + 1, n: this.cps.length, time: this.clock, delta: b ? this.clock - b : null }); } else this._lap(); if (this.state !== 'racing') return; }
    const v = Math.hypot(p.vel.x, p.vel.z), along = Math.cos(wrap(Math.atan2(p.vel.x, -p.vel.z) - this.dir)); this._wrong = this.onRoute && v > 5 && along < -.45 ? this._wrong + dt : Math.max(0, this._wrong - dt * 3); const w = this._wrong > 1.1; if (w !== h.wrong) { h.wrong = w; this.on('wrongway', w); } if (this._wrong > 1.6) this._wrong = 1.6;
    if (!this.onRoute && this.d2r > 15) { this._off += dt; h.off = Math.max(0, Math.ceil(5 - this._off)); const c = Math.ceil(5 - this._off); if (this._off > 1 && c !== this._offN) { this._offN = c; this.on('offroute', { left: c }); } if (this._off > 5) this.resetPlayer(); } else if (this._off) { if (this._off > 1) this.on('offroute', null); this._off = 0; h.off = 0; }
  }
  _lap() {
    const time = this.clock - this.lapT0, h = this.hud; this.lapTimes.push(time); this.lapT0 = this.clock; const best = this.route.closed && (!h.best || time < h.best); if (best) h.best = time; h.last = time; if (this.lap >= this.laps) return this.finish(); this.lap++; this.cp = 0; this.scenery?.fresh(); this.splits.push(this.clock);
    this.on('lap', { lap: this.lap, laps: this.laps, time, best }); if (this.lap === this.laps) this.on('finallap');
  }
  _rank() { if (this.event.type === 'chase' || !this.rivals.length) { this.hud.pos = 0; return; } const m = this.me; let pos = 1, ahead = null, behind = null; for (const r of this.rivals) { if (r.d > m.d || r.finished) { pos++; if (!r.finished && (!ahead || r.d < ahead.d)) ahead = r; } else if (!behind || r.d > behind.d) behind = r; } const h = this.hud; if (pos !== h.pos && this.clock > 3) this.on('position', { pos, of: h.of, up: pos < h.pos }); h.pos = pos;
    const q = ahead || behind; h.gap = q && this.clock > 4 ? { name: q.name, t: (m.d - q.d) / Math.max(8, ahead ? m.v : q.v) } : null; }
  /** Vehicle keeps the live drift; here it is banked, or lost when it ends against a wall. */
  _drift() { const p = this.player, h = this.hud; if (p.drifting) { if (this._live === 0) this._imp = p.impactId; if (p.impactId !== this._imp && p.impact > .3) this._bad = true; this._live = this._bad ? 0 : p.driftScore; h.live = Math.round(this._live); h.mult = p.driftMult; if (!this.onRoute) h.live = this._live = 0; }
    else { if (this._bad) this.on('driftlost'); else if (this._live > 60) { this.drift += Math.round(this._live); this.on('drift', { points: Math.round(this._live), mult: h.mult }); } this._bad = false; this._live = h.live = 0; h.mult = 1; } }
  _chase(dt) { const r = this.rivals[0], m = this.me, gap = r.d - m.d, close = gap < 11 && gap > -8; this.catchT = clamp(this.catchT + (close ? dt : -dt * .5), 0, 2.5); const q = this.catchT / 2.5; if (close) this.on('catching', q); this.hud.gap = { name: r.name, m: Math.round(gap), hold: q }; r.skill = gap > 220 ? .72 : gap > 110 ? .8 : gap > 45 ? .87 : gap > 20 ? .91 : .95; if (q >= 1 && !this.caught) { this.caught = this.clock; this.on('caught'); this.finish(); } else if (r.finished || r.d > this.route.finishS) this.finish(); }

  finish() {
    if (this.state === 'finished') return; const E = this.event, T = E.targets || {}, h = this.hud; if (this._live > 60) this.drift += this._live; this.state = 'finished'; this.after = 0; h.note = null; h.wrong = false; const time = this.clock; let place = 0, medal = '';
    const by = (v, up) => ['gold', 'silver', 'bronze'].find(k => up ? v >= T[k] : v <= T[k]) || '';
    if (E.type === 'drift') medal = by(this.drift, true); else if (E.type === 'chase') medal = this.caught ? by(this.caught, false) || 'bronze' : ''; else { place = 1 + this.rivals.filter(r => r.finished).length; medal = E.type === 'circuit' && this.rivals.length ? ['gold', 'silver', 'bronze'][place - 1] || '' : by(time, false); }
    const v = Math.max(8, this.total / time), table = this.rivals.map(r => ({ name: r.name, time: r.finished || time + Math.max(.1, (this.total - (r.d - this.route.startS)) / (v * .97)), you: false })); table.push({ name: 'You', time, you: true }); table.sort((a, b) => a.time - b.time || (a.you ? 1 : -1)); table.forEach(q => { q.gap = q.time - table[0].time; });
    const better = E.type === 'drift' ? this.drift > (this.best?.drift || 0) : E.type === 'chase' ? this.caught && this.caught < (this.best?.time || 1e9) : time < (this.best?.time || 1e9), bonus = E.type !== 'drift' && this.drift >= this.driftGoal ? 400 : 0;
    this.results = { event: E, type: E.type, place, of: this.rivals.length + 1, time: this.caught || time, caught: !!this.caught, best: this.lapTimes.length ? Math.min(...this.lapTimes) : time, laps: this.lapTimes, splits: this.splits, medal, reward: Math.round((E.reward || 0) * PAY[medal] / 10) * 10 + bonus, bonus, drift: Math.round(this.drift), table: E.type === 'chase' || !this.rivals.length ? [] : table, newBest: !!better }; this.on('finish', this.results);
  }
  /** Back on the route, facing the right way, a little before where it went wrong. */
  resetPlayer() { const d = Math.max(this.route.closed ? -1e9 : 6, (this.safe ?? this.me.d) - 4), lat = this.cars.some(c => c !== this.me && Math.abs(c.d - d) < 7) ? Math.sign(-this.rivals.find(c => Math.abs(c.d - d) < 7).lat || 1) * Math.max(0, this.route.at(d).hw - 1.2) : 0; this.me.d = d; this.place(d, lat); this._off = this._wrong = 0; this.hud.off = 0; this.on('reset'); }

  /** Intro shot: sweeps down over the road ahead to the grid, along the cars and round behind the player. Stays above the route, so never inside a house. */
  flyover(camera, dt = .016) {
    if (this.state !== 'intro' && !(this.state === 'count' && this.cd > 3)) return false; const R = this.route, q = clamp(1 - this.intro / 7, 0, 1), S = R.startS, d = this.me.d, c = this._cam.look, W = this.world; let a, y, side, la, ly;
    if (q < .55) { const u = sm(q / .55); a = S + 95 - u * 86; y = 17 - u * 14.6; side = Math.sin(u * 3) * 1.2; la = S - 6; ly = .9; } else { const u = sm((q - .55) / .45); a = S + 9 + (d - 5.4 - S - 9) * u; y = 2.4 - .5 * u + Math.sin(u * Math.PI) * 2.2; side = Math.sin(u * Math.PI) * 1.4 + this.me.lat * u; la = S - 6 + (d + 9 - S + 6) * u; ly = .9 + .1 * u; }
    const p = R.at(a, this._p), x = p.x + Math.cos(p.yaw) * side, z = p.z + Math.sin(p.yaw) * side; camera.position.set(x, W.heightAt(x, z) + y, z); const l = R.at(la, {}), t = c.set(l.x + Math.cos(l.yaw) * this.me.lat * q, W.heightAt(l.x, l.z) + ly, l.z + Math.sin(l.yaw) * this.me.lat * q); camera.lookAt(t); return true;
  }
  dispose() { this.world.closed = null; this.player.course = null; this.course?.dispose(); this.scenery?.dispose(); for (const r of this.rivals) if (r.model) { this.scene.remove(r.model.group); r.model.dispose?.(); } this.rivals.length = 0; }
}

/** Free Drive and Every Street: no clock, no rivals, just the map. */
export class Roam {
  constructor({ world, player, every = null, mode = 'free', on = () => {} }) { Object.assign(this, { world, player, every: mode === 'every' ? every : null, mode, on, state: 'racing', hold: false, t: 0, rivals: [], drift: 0, _live: 0, _g: 0, _n: 0 }); player.repair?.(); this.hud = Object.assign(HUD(), { mode, title: mode === 'every' ? 'Every Street' : 'Free Drive', every: this.every }); if (this.every) this._part = this.every.part; this._look(true); }
  update(dt) {
    dt = Math.min(dt, .1); this.t += dt; const p = this.player, h = this.hud; h.time = this.t; Race.prototype._drift.call(this); h.drift = Math.round(this.drift);
    if (!this.every) return; for (const s of this.every.update(p.pos.x, p.pos.z)) { const c = this.every.count(s.part); this.on('street', { name: s.name, done: c.done, total: c.total, part: s.part }); if (c.done === c.total) this.on(s.part === 1 ? 'part2' : 'alldone'); this._g = this._n = 0; }
    this._n -= dt; this._g -= dt; this._look(false);
  }
  get onRoute() { return true; } get impactId() { return this.player.impactId; }
  _look(now) { const e = this.every, h = this.hud, p = this.player.pos; if (!e) return; if (now || this._n <= 0) { this._n = .35; h.target = e.nearest(p.x, p.z); h.count2 = e.count(e.part); h.part = e.part; } else if (h.target) h.target.d = Math.hypot(h.target.x - p.x, h.target.z - p.z); if (now || this._g <= 0) { this._g = 1.6; h.guide = e.guide(p.x, p.z); } }
  resetPlayer() { this.player.resetToRoad?.(); this.on('reset'); }
  flyover() { return false; } skipIntro() {} dispose() {}
}
