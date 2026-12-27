// Everything remembered between visits, in localStorage (works without it too).
//   import { save } from './save.js'
//   save.d                       the data (below) · save.put(patch?) writes it (debounced) · save.flush()
//   save.best(id) -> {time, lap, splits, drift, medal} | null    save.record(results) -> credits earned   (results from Race.finish)
//   save.car() -> {id, livery, up}   save.owns(id)   save.buy(id, price)   save.upgrade(id, kind) -> bool   save.upCost(level)
//   save.spec(CARS entry, up?) -> spec for new Vehicle(...) with its upgrades applied (up = {} for a standard car); spec.nitro = how much longer the bottle lasts
//   save.street(every)           after Roam's 'street' event
const KEY = 'crewkerne-rally-1', DEF = () => ({ v: 1, credits: 500, car: '', owned: {}, best: {}, every: null, settings: { quality: matchMedia?.('(pointer: coarse)').matches ? 'medium' : 'high', weather: 'auto', volume: .8, music: .5, units: 'mph', difficulty: 1, notes: true, sign: true }, seen: {}, stats: { races: 0, wins: 0 } });
const PAY = { '': 0, bronze: 1, silver: 2, gold: 3 }, MAXUP = 3;
export const UPGRADES = [{ k: 'engine', n: 'Engine', d: 'More power, more top speed' }, { k: 'tyres', n: 'Tyres', d: 'Grip on every surface' }, { k: 'handling', n: 'Handling', d: 'Sharper steering, steadier slides' }, { k: 'nitro', n: 'Nitro', d: 'A bigger bottle' }];

class Save {
  constructor() { this.d = DEF(); try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o?.v === 1) this.d = { ...this.d, ...o, settings: { ...this.d.settings, ...o.settings }, stats: { ...this.d.stats, ...o.stats } }; } catch { /* private mode or damaged data: start fresh */ } globalThis.addEventListener?.('pagehide', () => this.flush()); }
  put(p) { if (p) Object.assign(this.d, p); clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 400); }
  flush() { clearTimeout(this._t); try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* full or blocked */ } }
  wipe() { this.d = DEF(); this.flush(); }
  best(id) { return this.d.best[id] || null; }
  record(r) { const id = r.event.id, o = this.d.best[id] || {}, low = (a, b) => !a ? b : Math.min(a, b), done = r.type !== 'chase' || r.caught; if (r.newBest) { o.time = r.type === 'drift' ? o.time : r.time; o.splits = r.splits; } if (done && r.type !== 'drift') o.time = low(o.time, r.time); if (r.laps?.length) o.lap = low(o.lap, r.best); o.drift = Math.max(o.drift || 0, r.drift); if (PAY[r.medal] > PAY[o.medal || '']) o.medal = r.medal; this.d.best[id] = o; this.d.credits += r.reward; this.d.stats.races++; if (r.place === 1 || r.medal === 'gold') this.d.stats.wins++; this.put(); return r.reward; }
  medals() { const n = { gold: 0, silver: 0, bronze: 0 }; for (const b of Object.values(this.d.best)) if (b.medal) n[b.medal]++; return n; }
  owns(id) { return !!this.d.owned[id]; }
  slot(id) { return this.d.owned[id] || { livery: 0, up: {} }; }
  car() { const s = this.slot(this.d.car); return { id: this.d.car, livery: s.livery, up: s.up }; }
  buy(id, price = 0) { if (this.owns(id)) return true; if (this.d.credits < price) return false; this.d.credits -= price; this.d.owned[id] = { livery: 0, up: {} }; this.put(); return true; }
  livery(id, i) { if (this.owns(id)) { this.d.owned[id].livery = i; this.put(); } }
  upCost(level) { return [1500, 3500, 8000][level] ?? null; }
  upgrade(id, k) { const o = this.d.owned[id], l = o?.up[k] || 0, c = this.upCost(l); if (!o || c === null || this.d.credits < c) return false; this.d.credits -= c; o.up[k] = l + 1; this.put(); return true; }
  /** A street ticked off in Every Street: keeps the progress and pays a little. */
  street(every, pay = 150) { this.d.every = every.save(); this.d.credits += pay; this.put(); return pay; }
  /** CARS entry (ratings 0..100, topSpeed mph) -> what Vehicle expects, with upgrades. Weight ratings become kilograms. Add dims from the built model yourself. */
  spec(car = {}, up = this.slot(car.id).up) {
    const e = up.engine || 0, t = up.tyres || 0, h = up.handling || 0, n = (v, d) => v ?? d, cap = v => Math.min(100, v), w = n(car.weight, 40);
    return { id: car.id, drive: car.drive || 'AWD', power: cap(n(car.power, 70) + 7 * e), grip: cap(n(car.grip, 75) + 7 * t), accel: cap(n(car.accel, 75) + 6 * e), handling: cap(n(car.handling, 75) + 7 * h), topSpeed: n(car.topSpeed, 125) + 4 * e, weight: w <= 100 ? Math.round(950 + w * 7) : w, nitro: 1 + .3 * (up.nitro || 0) };
  }
}
export const save = new Save(); export { MAXUP };
