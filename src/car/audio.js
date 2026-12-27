// All sound is made here: engine loops are built from individual cylinder firings at several revs and cross-faded, the rest is shaped noise.
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sat = v => clamp(v, 0, 1), lerp = (a, b, t) => a + (b - a) * t, R = Math.random, rand = (a, b) => a + R() * (b - a);
const LAYERS = [1100, 2000, 3200, 4700, 6600]; // rpm of each engine loop

export class Audio {
  constructor() { Object.assign(this, { ctx: null, vol: .8, muted: false, st: {}, others: [], birdT: 2, t: 0 }); }
  /** Call from a key press / tap. Safe to call again and again. */
  unlock() {
    if (!this.ctx) { const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return; try { this.ctx = new AC({ latencyHint: 'interactive' }); this._build(); } catch (e) { console.warn('audio off:', e.message); this.ctx = null; return; } }
    if (this.ctx.state !== 'running') this.ctx.resume?.()?.catch?.(() => {});
  }
  mute(on = !this.muted) { this.muted = on; this._vol(); return on; }
  setVolume(v) { this.vol = sat(v); this._vol(); }
  /** Pause menu: fades the car out, menu clicks still work. */
  pause(on) { this.paused = on; if (this.ctx) this.car.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, .06); }
  _vol() { if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.vol ** 1.5, this.ctx.currentTime, .03); }

  // ---- making the sounds -------------------------------------------------------------------------------
  _buf(sec, f, ch = 1) { const sr = this.ctx.sampleRate, n = Math.max(1, Math.round(sec * sr)), b = this.ctx.createBuffer(ch, n, sr); for (let c = 0; c < ch; c++) f(b.getChannelData(c), sr, c); return b; }
  /** One seamless loop: a 4-cylinder boxer-ish turbo engine, each firing rings the exhaust. */
  _engine(rpm, seed) {
    const sr = this.ctx.sampleRate, cyc = Math.round(1.1 * rpm / 120), N = Math.round(cyc * 120 / rpm * sr), out = new Float32Array(N); let q = seed; const rnd = () => (q = q * 16807 % 2147483647) / 2147483647, hi = sat((rpm - 1000) / 6000);
    const modes = [[82, 1, 26], [163, .85, 34], [247, .6, 42], [395, .5, 60], [610, .34, 85], [930, .24 + .12 * hi, 120], [1480, .12 + .14 * hi, 190], [2350, .05 + .1 * hi, 300], [3600, .02 + .06 * hi, 420]], len = Math.min(N, Math.round(sr * .06)), ring = new Float32Array(len);
    for (let i = 0; i < len; i++) { const t = i / sr; let v = 0; for (const [f, a, d] of modes) v += a * Math.sin(6.2832 * f * t) * Math.exp(-d * t); ring[i] = v * (1 - Math.exp(-t * 2600)); }
    const cyl = [1, .82, .94, .74], off = [0, .035, -.012, .05]; for (let c = 0; c < cyc; c++) for (let k = 0; k < 4; k++) { const at = Math.floor((c + (k + off[k] * (1 - hi * .5)) / 4 + (rnd() - .5) * .006) / cyc * N) + N, amp = cyl[k] * (1 + (rnd() - .5) * .16), nl = Math.round(sr * lerp(.012, .004, hi)); let lp = 0; for (let i = 0; i < len; i++) { let v = ring[i] * amp; if (i < nl) { lp += ((rnd() * 2 - 1) - lp) * .45; v += lp * .8 * amp * (1 - i / nl); } out[(at + i) % N] += v; } }
    let pk = 0; for (let i = 0; i < N; i++) { out[i] = Math.tanh(out[i] * .85); pk = Math.max(pk, Math.abs(out[i])); } const b = this.ctx.createBuffer(1, N, sr), d = b.getChannelData(0); for (let i = 0; i < N; i++) d[i] = out[i] / pk * .9; return b;
  }
  /** Loop without a click: what comes after the end is faded into the start. */
  _seam(sec, gen) { return this._buf(sec, (d, sr) => { const n = d.length, f = Math.min(n >> 2, sr * .1 | 0), w = new Float32Array(n + f); gen(w, sr); for (let i = 0; i < n; i++) { const t = i / f; d[i] = t < 1 ? w[i] * Math.sqrt(t) + w[n + i] * Math.sqrt(1 - t) : w[i]; } }); }
  _noise(sec, kind) { return this._seam(sec, d => { let a = 0, b = 0, c = 0; for (let i = 0; i < d.length; i++) { const w = R() * 2 - 1; if (kind === 'white') d[i] = w; else if (kind === 'brown') { a = (a + .025 * w) / 1.025; d[i] = a * 3.4; } else { a = .997 * a + w * .03; b = .96 * b + w * .09; c = .6 * c + w * .3; d[i] = (a * 2.4 + b + c * .5) * .5; } } }); }
  _loop(buf, dest, gain = 0, rate = 1) { const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g).connect(dest); s.start(0, R() * buf.duration); return { s, g: g.gain, r: s.playbackRate }; }
  _filt(type, f, q, dest) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(dest); return n; }
  _gain(v, dest) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(dest); return g; }

  _build() {
    const c = this.ctx, cp = c.createDynamicsCompressor(); cp.threshold.value = -15; cp.ratio.value = 5; cp.attack.value = .004; cp.release.value = .16; cp.connect(c.destination); this.master = this._gain(this.muted ? 0 : this.vol ** 1.5, cp); this.car = this._gain(1, this.master); this.uiBus = this._gain(.55, this.master);
    this.white = this._noise(2.3, 'white'); this.pink = this._noise(3.1, 'pink'); this.brown = this._noise(3.7, 'brown');
    // engine: loops -> drive -> load-dependent low-pass
    const sh = c.createWaveShaper(), cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; cv[i] = Math.tanh(x * 1.9 + .12) - Math.tanh(.12); } sh.curve = cv; this.eOut = this._gain(.5, this.car); this.eLP = this._filt('lowpass', 1200, .6, this.eOut); this.eBody = this._filt('peaking', 210, .9, this.eLP); this.eBody.gain.value = 4; sh.connect(this.eBody); this.eIn = this._gain(.8, sh); this.eBufs = LAYERS.map((r, i) => this._engine(r, 77 + i * 991)); this.eng = this.eBufs.map(b => this._loop(b, this.eIn));
    this.intake = this._loop(this.pink, this._filt('bandpass', 900, .8, this.car));
    // turbo: a thin whistle, two partials
    this.whB = this._gain(0, this.car); this.wh = [1, 1.51].map((m, i) => { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 3000; o.connect(this._gain(i ? .3 : 1, this.whB)); o.start(); return { o, m }; });
    // electric motor: a whine that climbs with speed
    this.evB = this._gain(0, this._filt('lowpass', 3400, .5, this.car)); this.ev = [[1, .5], [2.01, .3], [3.98, .12]].map(([m, a]) => { const o = c.createOscillator(); o.type = 'triangle'; o.connect(this._gain(a, this.evB)); o.start(); return { o, m }; });
    // tyres and road. squeal = stick-slip saw through throat-like resonances
    const sq = this._seam(2.6, (d, sr) => { let ph = 0, f = 1, n1 = 0; for (let i = 0; i < d.length; i++) { n1 += (R() * 2 - 1 - n1) * .002; f = 1 + n1 * 1.1 + .02 * Math.sin(i / sr * 6.2832 * (5 / 2.6)); ph += 780 * f / sr; const x = ph % 1; d[i] = ((2 * x - 1) * .4 + Math.sin(ph * 6.2832 * 2.02) * .35 + (R() * 2 - 1) * .22) * (.75 + n1 * 5); } });
    this.sqF = this._filt('bandpass', 950, 1.6, this.car); this.sq = this._loop(sq, this.sqF); this.scrub = this._loop(this.pink, this._filt('bandpass', 620, .8, this.car));
    this.roll = this._loop(this.brown, this._filt('lowpass', 420, .4, this.car)); this.hiss = this._loop(this.pink, this._filt('bandpass', 1500, .5, this.car));
    const st = this._buf(3.3, (d, sr) => { for (let k = 0; k < 330; k++) { const o = R() * d.length | 0, f = rand(1100, 5200), a = R() ** 3 * .9 + .05, dc = rand(180, 520); for (let i = 0; i < 1400; i++) { const t = i / sr; d[(o + i) % d.length] += a * Math.sin(6.2832 * f * t) * Math.exp(-dc * t) + a * .5 * (R() * 2 - 1) * Math.exp(-dc * 2.4 * t); } } });
    this.stones = this._loop(st, this._filt('highpass', 700, .4, this.car)); this.rumble = this._loop(this.brown, this._filt('lowpass', 190, 1.1, this.car)); this.grass = this._loop(this.pink, this._filt('bandpass', 2600, .5, this.car));
    this.wind = this._loop(this.pink, this.windF = this._filt('bandpass', 700, .45, this.car)); this.rustle = this._loop(this.white, this._filt('bandpass', 4200, .7, this.car)); this.scrape = this._loop(this.pink, this._filt('bandpass', 1900, 2.2, this.car)); this.jet = this._loop(this.white, this.jetF = this._filt('bandpass', 1300, .7, this.car)); this.air = this._loop(this.pink, this._filt('lowpass', 900, .3, this.car));
  }

  // ---- one-shots -----------------------------------------------------------------------------------------
  _burst(buf, type, f0, f1, q, g, len, dest = this.car, delay = 0) { const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(), e = c.createGain(), f = c.createBiquadFilter(); s.buffer = buf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + len); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + .004); e.gain.exponentialRampToValueAtTime(.0008, t + len); s.connect(f).connect(e).connect(dest); s.start(t, R() * (buf.duration - .1)); s.stop(t + len + .02); }
  _tone(f0, f1, g, len, type = 'sine', dest = this.car, delay = 0, att = .004) { const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), e = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(.0006, t + len); o.connect(e).connect(dest); o.start(t); o.stop(t + len + .02); }
  _pop(k = 1) { this._burst(this.white, 'lowpass', 2600, 240, .8, .55 * k, .09); this._tone(190, 55, .5 * k, .1, 'triangle'); if (R() < .4) this._burst(this.white, 'bandpass', 1500, 500, 1, .25 * k, .05, this.car, rand(.04, .09)); }
  _blow(k) { this._burst(this.white, 'bandpass', 5200, 1700, .9, .2 * k, .34); if (k > .7) for (let i = 0; i < 4; i++) this._burst(this.pink, 'bandpass', 1500 - i * 170, 800, 2.5, .2 * k * (1 - i * .18), .05, this.car, .06 + i * .058); }
  _crash(k, kind) {
    if (kind === 'hedge') { this._burst(this.white, 'bandpass', 3800, 1500, .6, .3 + .4 * k, .3); this._tone(120, 50, .3 * k, .14); return; } if (kind === 'prop') { this._tone(rand(260, 420), 120, .3, .12, 'triangle'); this._burst(this.white, 'bandpass', 2400, 900, 1, .4, .12); return; }
    this._tone(125, 34, .5 + .6 * k, .16 + .16 * k); this._burst(this.white, 'lowpass', 3000 + 3500 * k, 260, .5, .35 + .6 * k, .14 + .3 * k); for (let i = 0; i < 4; i++) { const f = rand(420, 2600); this._tone(f, f * .94, .07 + .1 * k, rand(.1, .4), 'triangle', this.car, rand(0, .03)); } if (k > .5) for (let i = 0; i < 6; i++) { const f = rand(2800, 6500); this._tone(f, f, .035 * k, rand(.04, .13), 'sine', this.car, rand(.05, .5)); }
  }
  _bird() {
    const pan = this.ctx.createStereoPanner?.() || this._gain(1, this.master); if (pan.pan) pan.pan.value = rand(-.9, .9); const g = this._gain(rand(.012, .04), this.master); pan.connect(g); const kind = R(), base = rand(2600, 4400), n = kind < .4 ? 3 + (R() * 4 | 0) : kind < .75 ? 2 : 8 + (R() * 8 | 0); let t = 0;
    for (let i = 0; i < n; i++) { const len = kind < .4 ? rand(.07, .16) : kind < .75 ? .24 : .045, a = kind < .75 ? base * rand(.8, 1.3) : base * (1 + .25 * (i % 2)); this._tone(a, a * (kind < .4 ? rand(.72, 1.4) : kind < .75 ? .86 : 1.18), .8, len, 'sine', pan, t, .012); t += len + (kind < .75 ? rand(.03, .11) : .012); } setTimeout(() => { pan.disconnect(); g.disconnect(); }, (t + 1) * 1000);
  }
  /** click back select count go checkpoint finish fail nitro drift record */
  ui(name) {
    if (!this.ctx) return; const u = this.uiBus, T = (f, d = 0, l = .3, g = .35, ty = 'sine') => { this._tone(f, f, g, l, ty, u, d); this._tone(f * 2, f * 2, g * .22, l * .6, 'sine', u, d); };
    ({ click: () => T(880, 0, .06, .2, 'triangle'), hover: () => T(1300, 0, .035, .07), back: () => T(520, 0, .09, .2, 'triangle'), select: () => { T(660, 0, .09, .25); T(990, .06, .14, .25); }, count: () => T(523, 0, .26, .5, 'triangle'), go: () => { T(1046, 0, .75, .5, 'triangle'); T(1318, 0, .75, .25); }, checkpoint: () => { T(784, 0, .22); T(1175, .09, .5); }, finish: () => [523, 659, 784, 1046, 1318].forEach((f, i) => T(f, i * .11, i === 4 ? 1.1 : .3, .4)), record: () => [784, 988, 1175, 1568].forEach((f, i) => T(f, i * .08, .5, .33)), fail: () => { T(330, 0, .3, .35, 'triangle'); T(247, .2, .6, .35, 'triangle'); }, nitro: () => this._burst(this.white, 'bandpass', 700, 4200, .8, .5, .5, u), drift: () => { T(932, 0, .1, .2); T(1397, .06, .2, .2); } }[name] || (() => T(800, 0, .08, .2)))();
  }

  // ---- every frame ----------------------------------------------------------------------------------------
  update(dt, v, { others = [] } = {}) {
    const c = this.ctx; if (!c || c.state !== 'running' || !v || this.paused) return; const t = c.currentTime, S = this.st, set = (p, x, k = .035) => p.setTargetAtTime(x, t, k); this.t += dt;
    const sp = Math.hypot(v.vel.x, v.vel.z), rpm = 800 + sat(v.rpm) * 6900, thr = v.throttle, load = S.load = lerp(S.load ?? 0, thr * (v.shift > 0 ? .25 : 1), 1 - Math.exp(-16 * dt));
    // engine: equal-power blend of the two nearest loops, re-pitched
    let i = 0; while (i < LAYERS.length - 2 && rpm > LAYERS[i + 1]) i++; const x = sat((Math.log(rpm) - Math.log(LAYERS[i])) / (Math.log(LAYERS[i + 1]) - Math.log(LAYERS[i]))); const wob = 1 + (rpm < 1300 ? Math.sin(this.t * 7.1) * .012 : 0); this.eng.forEach((e, k) => { set(e.g, k === i ? Math.cos(x * 1.5708) : k === i + 1 ? Math.sin(x * 1.5708) : 0, .02); set(e.r, clamp(rpm / LAYERS[k] * wob, .35, 2.4), .02); });
    const r = v.rpm; set(this.eIn.gain, lerp(.45, 1.15, load), .03); set(this.eLP.frequency, lerp(480 + 900 * r, 2100 + 5200 * r, load), .04); set(this.eOut.gain, lerp(.2, .41, load) * lerp(.8, 1.1, r) * (v.shift > 0 ? .7 : 1) * (v.electric ? 0 : 1), .02); set(this.intake.g, v.electric ? 0 : load * r * r * .16);
    set(this.evB.gain, v.electric ? (.05 + .17 * load) * sat(sp / 2 + load) : 0, .05); if (v.electric) for (const w of this.ev) set(w.o.frequency, (95 + sp * 26 + 60 * load) * w.m, .04);
    const b = v.boost * sat(r * 1.6); set(this.whB.gain, v.electric ? 0 : b * b * .013, .05); for (const w of this.wh) set(w.o.frequency, (1900 + 3100 * b + 800 * r) * w.m, .06);
    if (S.thr > .6 && thr < .3 && S.boost > .5) { this._blow(S.boost); S.boost = 0; } S.thr = thr > .6 ? thr : Math.max(thr, (S.thr || 0) - dt * 4); S.boost = Math.max(v.boost, (S.boost || 0) - dt * 2);
    if (v.gear !== S.gear) { if (S.gear !== undefined && v.gear > 0) { this._burst(this.white, 'bandpass', 1900, 700, 1.4, .13, .05); this._tone(150, 70, .14, .06); } S.gear = v.gear; } if (v.popId !== S.pop) { if (S.pop !== undefined) this._pop(rand(.45, .95)); S.pop = v.popId; }
    // tyres
    let tar = 0, loose = 0, stone = 0, grs = 0, n = 0; for (const w of v.wheels) { if (!w.contact || v.airborne) continue; n++; if (w.surf === 'asphalt' || w.surf === 'paving' || w.surf === 'pavement') tar = Math.max(tar, w.slip); else if (w.surf === 'grass' || w.surf === 'soil') grs += .25; else loose += .25; if (w.surf === 'gravel') stone += .25; else if (w.surf === 'dirt') stone += .14; } const slip = Math.max(...v.wheels.map(w => w.contact ? w.slip : 0)), q = sat(sp / 28), sk = sat((tar - .32) * 1.6) * sat(sp / 7 + v.wheelspin * .5);
    set(this.sq.g, sk * sk * .3, .05); set(this.sq.r, lerp(.72, 1.08, sat(sp / 35)) * (1 + Math.abs(v.slipAngle) * .12), .08); set(this.sqF.frequency, lerp(750, 1250, sat(sp / 35)), .1); set(this.scrub.g, sk * .32, .05);
    set(this.roll.g, n ? (.1 + .42 * q) * sat(sp / 4) : 0); set(this.hiss.g, n ? q * q * .1 * (1 - loose - grs) : 0); set(this.stones.g, stone * (q * .5 + slip * .5) * sat(sp / 3), .05); set(this.stones.r, lerp(.75, 1.35, q), .1); set(this.rumble.g, (loose * .95 + grs * .8) * sat(sp / 16) * 1.2, .05); set(this.grass.g, (grs * .3 + loose * .13) * (q + slip * .5), .06);
    set(this.wind.g, sat(sp / 65) ** 2 * .42, .1); set(this.windF.frequency, 450 + sp * 14, .15); if (v.nitroOn && !S.nit) this._burst(this.white, 'bandpass', 500, 3800, .7, .4, .4); S.nit = v.nitroOn; set(this.jet.g, v.nitroOn ? .24 : 0, v.nitroOn ? .05 : .14); set(this.jetF.frequency, 1000 + 1200 * r, .1);
    // knocks
    const k = v.contact, on = k.t < .06; set(this.rustle.g, on && k.kind === 'hedge' ? .1 + .3 * sat(sp / 25) : 0, .04); set(this.scrape.g, on && (k.kind === 'wall' || k.kind === 'car') && k.speed > 2 ? .2 + .35 * sat(k.speed / 25) : 0, .03);
    if (v.impactId !== S.imp) { if (S.imp !== undefined && this.t - (S.hitT || 0) > .09) { this._crash(v.impact, k.t < .1 ? k.kind : 'wall'); S.hitT = this.t; } S.imp = v.impactId; } if (v.landing > .15 && !(S.land > .15)) { this._tone(95, 38, .3 + v.landing * .6, .2); this._burst(this.brown, 'lowpass', 700, 150, .5, .5 * v.landing + .15, .2); } S.land = v.landing;
    // countryside
    const calm = sat(1 - sp / 9); set(this.air.g, .012 + .03 * calm, .5); if ((this.birdT -= dt) < 0) { this.birdT = rand(1.2, 4.5); if (calm > .1 && v.throttle < .4) this._bird(); }
    // the nearest rivals
    const near = others.filter(o => o && o !== v).map(o => ({ o, d: Math.hypot(o.pos.x - v.pos.x, o.pos.z - v.pos.z) })).filter(a => a.d < 140).sort((a, b) => a.d - b.d).slice(0, 3); while (this.others.length < near.length) { const p = c.createStereoPanner?.() || c.createGain(); p.connect(this.car); const f = this._filt('lowpass', 2500, .5, p), lo = this._loop(this.eBufs[1], f), hi = this._loop(this.eBufs[3], f), sq = this._loop(this.sq.s.buffer, f); this.others.push({ p, f, lo, hi, sq, r: 0 }); }
    this.others.forEach((a, j) => { const e = near[j]; if (!e) { set(a.lo.g, 0); set(a.hi.g, 0); set(a.sq.g, 0); return; } const { o, d } = e, dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z, g = .5 / (1 + (d / 9) ** 1.5), rp = 800 + sat(o.rpm) * 6900, m = sat((rp - 1800) / 3200), rel = ((o.vel.x - v.vel.x) * dx + (o.vel.z - v.vel.z) * dz) / Math.max(d, 1), dop = clamp(340 / (340 + rel), .8, 1.25);
      set(a.lo.g, g * Math.cos(m * 1.57)); set(a.hi.g, g * Math.sin(m * 1.57)); set(a.lo.r, clamp(rp / LAYERS[1] * dop, .4, 2.5)); set(a.hi.r, clamp(rp / LAYERS[3] * dop, .4, 2)); set(a.f.frequency, (900 + 4500 * o.throttle) / (1 + d / 60)); if (a.p.pan) set(a.p.pan, clamp((dx * Math.cos(v.yaw) + dz * Math.sin(v.yaw)) / Math.max(d, 4), -.85, .85)); set(a.sq.g, g * .35 * (SURFSQ[o.surf] || 0) * sat((Math.max(...o.wheels.map(w => w.slip)) - .4) * 1.6)); });
  }
}
const SURFSQ = { asphalt: 1, paving: 1, pavement: 1 };
