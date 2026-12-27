// Keyboard, gamepad and touch -> {steer, throttle, brake, handbrake, nitro, lookBack}.
// Events via on(name, fn): camera reset pause mute gesture (first key/tap: unlock audio) accept back up down left right (gamepad menu keys).
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, SOFT = 2, soft = v => Math.sign(v) * Math.abs(v) ** SOFT;
const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand', KeyQ: 'hand', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyB: 'back' };
const ACTS = { KeyC: 'camera', KeyR: 'reset', KeyP: 'pause', Escape: 'pause', KeyM: 'mute' };
const PADACT = { 3: 'camera', 8: 'reset', 9: 'pause', 0: 'accept', 1: 'back', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const CSS = `.tc{position:fixed;inset:0;z-index:20;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none;font:600 13px system-ui,sans-serif;color:#fff}
.tc>*{position:absolute;pointer-events:auto;touch-action:none;display:flex;align-items:center;justify-content:center;background:rgba(14,18,20,.34);border:1.5px solid rgba(255,255,255,.32);box-sizing:border-box}
.tc>.on{background:rgba(255,255,255,.34)}.tc .st{left:max(18px,env(safe-area-inset-left));bottom:max(22px,env(safe-area-inset-bottom));width:min(46vw,230px);height:104px;border-radius:52px}
.tc .st i{position:absolute;width:76px;height:76px;border-radius:50%;background:rgba(255,255,255,.55);left:calc(50% - 38px);top:12px}.tc .st:before{content:"‹";position:absolute;left:20px;font-size:34px;opacity:.7}.tc .st:after{content:"›";position:absolute;right:20px;font-size:34px;opacity:.7}
.tc .go{right:max(18px,env(safe-area-inset-right));bottom:max(22px,env(safe-area-inset-bottom));width:86px;height:128px;border-radius:20px}.tc .br{right:calc(max(18px,env(safe-area-inset-right)) + 98px);bottom:max(22px,env(safe-area-inset-bottom));width:78px;height:92px;border-radius:20px}
.tc .hb{right:calc(max(18px,env(safe-area-inset-right)) + 98px);bottom:calc(max(22px,env(safe-area-inset-bottom)) + 104px);width:78px;height:64px;border-radius:32px}.tc .ni{right:max(18px,env(safe-area-inset-right));bottom:calc(max(22px,env(safe-area-inset-bottom)) + 140px);width:86px;height:64px;border-radius:32px}
.tc .m{top:max(12px,env(safe-area-inset-top));width:46px;height:46px;border-radius:50%;font-size:17px}`;

export class Input {
  constructor(target = window) {
    Object.assign(this, { enabled: true, keys: new Set(), subs: {}, s: { steer: 0, throttle: 0, brake: 0 }, touch: { steer: 0, go: 0, br: 0, hb: 0, ni: 0 }, pad: null, usingPad: false, sp: 0, padBtn: [], last: 0, lookBack: false });
    target.addEventListener('keydown', e => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.metaKey || e.ctrlKey || e.altKey) return; this._emit('gesture'); this.usingPad = false; const k = KEYS[e.code];
      if (k && this.enabled) { this.keys.add(k); e.preventDefault(); } if (ACTS[e.code] && !e.repeat) this._emit(ACTS[e.code]); });
    target.addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) this.keys.delete(k); }); target.addEventListener('blur', () => this.clear()); document.addEventListener('visibilitychange', () => document.hidden && this.clear());
    for (const n of ['pointerdown', 'touchend']) target.addEventListener(n, () => this._emit('gesture'), { passive: true });
    this.isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches; if (this.isTouch) this._buildTouch();
  }
  on(name, fn) { (this.subs[name] ||= new Set()).add(fn); return () => this.subs[name].delete(fn); }
  _emit(name) { for (const f of this.subs[name] || []) f(name); }
  clear() { this.keys.clear(); Object.assign(this.touch, { steer: 0, go: 0, br: 0, hb: 0, ni: 0 }); }
  /** Turn driving controls on/off (menus). Hotkeys keep working. */
  setEnabled(on) { this.enabled = on; if (!on) { this.clear(); Object.assign(this.s, { steer: 0, throttle: 0, brake: 0 }); } if (this.ui) this.ui.style.display = on ? '' : 'none'; }

  /** Call once per frame. */
  get(dt) {
    const now = performance.now(); if (dt === undefined) dt = clamp((now - this.last) / 1000, 0, .1); this.last = now;
    const k = n => this.keys.has(n) ? 1 : 0, s = this.s, t = this.touch, p = this._pad(); if (!this.enabled) return { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false, lookBack: false };
    const to = (v, w, r) => v + clamp(w - v, -r * dt, r * dt), dir = k('right') - k('left'); // keys wind the wheel on, slower the faster you go, and it lets go quickly. SOFT turns the first part of that into very little lock: a tap is a nudge, holding is a turn
    s.steer = to(s.steer, dir, dir && dir * s.steer < 0 ? 16 : dir ? 4.5 - 1.4 * clamp(this.sp / 45, 0, 1) : 10); s.throttle = to(s.throttle, k('up'), k('up') ? 7 : 10); s.brake = to(s.brake, k('down'), k('down') ? 7 : 12);
    const pick = (...a) => a.reduce((m, v) => Math.abs(v) > Math.abs(m) ? v : m, 0); this.lookBack = !!(k('back') || p?.look);
    return { steer: clamp(pick(soft(s.steer), t.steer, p?.steer || 0), -1, 1), throttle: Math.max(s.throttle, t.go, p?.throttle || 0), brake: Math.max(s.brake, t.br, p?.brake || 0), handbrake: !!(k('hand') || t.hb || p?.hand), nitro: !!(k('nitro') || t.ni || p?.nitro), lookBack: this.lookBack };
  }

  _pad() {
    const list = navigator.getGamepads?.() || []; let g = null; for (const q of list) if (q?.connected && (!g || q.mapping === 'standard')) g = q; this.pad = g; if (!g) return null;
    const b = i => g.buttons[i]?.value || 0, dz = (v, d) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d); let x = dz(g.axes[0] || 0, .1); x = Math.sign(x) * Math.abs(x) ** 1.6; if (b(14)) x = -1; if (b(15)) x = 1;
    for (const i in PADACT) { const d = b(i) > .5; if (d && !this.padBtn[i]) { this._emit('gesture'); this._emit(PADACT[i]); } this.padBtn[i] = d; } const r = { steer: x, throttle: dz(b(7), .04), brake: dz(b(6), .04), hand: b(0) > .5 || b(5) > .5, nitro: b(2) > .5 || b(1) > .5, look: b(11) > .5 || b(4) > .5 };
    if (Math.abs(x) > .2 || r.throttle > .1 || r.brake > .1) this.usingPad = true; return r;
  }
  rumble(strong = .5, weak = strong, ms = 120) { const a = this.usingPad && this.pad?.vibrationActuator; if (a?.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }).catch(() => {}); else if (this.isTouch && strong > .3) navigator.vibrate?.(ms * .4); }
  /** Hears from the car once per frame: its speed (sets how fast the keys turn the wheel) and, for pads, knocks, landings, rough ground, slides. */
  feel(v) {
    this.sp = Math.abs(v.speed);
    if (v.impactId !== this._imp) { if (this._imp !== undefined) this.rumble(.3 + v.impact, v.impact, 160 + 200 * v.impact); this._imp = v.impactId; this._next = performance.now() + 200; }
    const now = performance.now(); if (now < (this._next || 0) || !this.usingPad) return; this._next = now + 90; const loose = v.surf !== 'asphalt' && v.surf !== 'pavement' ? Math.min(1, Math.abs(v.speed) / 25) : 0, sl = v.airborne ? 0 : Math.max(...v.wheels.map(w => w.slip)), a = Math.max(loose * .16, v.landing * .8), b = Math.max(loose * .22, sl * .22, v.nitroOn ? .3 : 0); if (a > .03 || b > .06) this.rumble(a, b, 110);
  }

  _buildTouch() {
    if (!document.getElementById('tc-css')) { const st = document.createElement('style'); st.id = 'tc-css'; st.textContent = CSS; document.head.append(st); } const ui = this.ui = document.createElement('div'); ui.className = 'tc'; const t = this.touch;
    const mk = (cls, txt, label) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; d.setAttribute('role', 'button'); d.setAttribute('aria-label', label); ui.append(d); d.addEventListener('contextmenu', e => e.preventDefault()); return d; };
    const hold = (d, k) => { const set = on => e => { e.preventDefault(); if (on) d.setPointerCapture(e.pointerId); t[k] = on ? 1 : 0; d.classList.toggle('on', on); }; d.addEventListener('pointerdown', set(true)); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) d.addEventListener(n, set(false)); };
    const st = mk('st', '', 'Steering'), kn = document.createElement('i'); st.append(kn); let id = null, x0 = 0; const mv = e => { if (e.pointerId !== id) return; const x = clamp((e.clientX - x0) / 62, -1, 1); t.steer = Math.sign(x) * Math.abs(x) ** 1.6; kn.style.transform = `translateX(${x * 62}px)`; }, up = e => { if (e.pointerId === id) { id = null; t.steer = 0; kn.style.transform = ''; } };
    st.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; st.setPointerCapture(id); const r = st.getBoundingClientRect(); x0 = r.left + r.width / 2; mv(e); }); st.addEventListener('pointermove', mv); for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, up);
    hold(mk('go', 'GO', 'Accelerate'), 'go'); hold(mk('br', 'BRAKE', 'Brake and reverse'), 'br'); hold(mk('hb', 'DRIFT', 'Handbrake'), 'hb'); hold(mk('ni', 'NITRO', 'Nitro'), 'ni');
    [['pause', 'II', 'Pause'], ['camera', '◉', 'Change camera'], ['reset', '↺', 'Back to the road']].forEach(([a, c, l], i) => { const d = mk('m', c, l); d.style.right = `calc(max(14px, env(safe-area-inset-right)) + ${i * 56}px)`; d.addEventListener('pointerdown', e => { e.preventDefault(); this._emit(a); }); }); document.body.append(ui);
  }
}
