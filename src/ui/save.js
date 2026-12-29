// Everything remembered between visits, in localStorage (works without it too). Every car is free: there is no money.
//   import { save } from './save.js'
//   save.d                       the data (below) · save.put(patch?) writes it (debounced) · save.flush()
//   save.best(id) -> {time, lap, splits, drift, medal} | null    save.record(results) keeps bests, medals and wins (results from Race.finish)
//   save.car() -> {id, livery, up}   save.pick(id) your car from now on   save.livery(id, i) its colour   save.slot(id)
//   save.spec(CARS entry) -> spec for new Vehicle(...)
//   save.street(every)           after Roam's 'street' event
const KEY = 'crewkerne-rally-1', FIRST = 'charger', DEF = () => ({ v: 1, free: 1, car: FIRST, cars: {}, best: {}, every: null, settings: { quality: matchMedia?.('(pointer: coarse)').matches ? 'medium' : 'high', weather: 'auto', volume: .8, music: .5, units: 'mph', difficulty: 1, line: true, notes: true, sign: true }, seen: {}, stats: { races: 0, wins: 0 } });
const RANK = { '': 0, bronze: 1, silver: 2, gold: 3 };

class Save {
  constructor() { this.d = DEF(); try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o?.v === 1) this.d = this.old({ ...this.d, free: 0, ...o, settings: { ...this.d.settings, ...o.settings }, stats: { ...this.d.stats, ...o.stats } }); } catch { /* private mode or damaged data: start fresh */ } globalThis.addEventListener?.('pagehide', () => this.flush()); }
  /** Saves from when cars cost money: keeps times, medals, streets and colours, and moves the player to the Charger once. */
  old(d) { d.cars ||= {}; d.best ||= {}; d.seen ||= {}; if (!d.free) { for (const [id, c] of Object.entries(d.owned || {})) d.cars[id] = { livery: c?.livery | 0 }; d.car = FIRST; d.free = 1; } delete d.owned; delete d.credits; return d; }
  put(p) { if (p) Object.assign(this.d, p); clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 400); }
  flush() { clearTimeout(this._t); try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* full or blocked */ } }
  wipe() { this.d = DEF(); this.flush(); }
  best(id) { return this.d.best[id] || null; }
  record(r) { const id = r.event.id, o = this.d.best[id] || {}, low = (a, b) => !a ? b : Math.min(a, b), done = r.type !== 'chase' || r.caught; if (r.newBest) { o.time = r.type === 'drift' ? o.time : r.time; o.splits = r.splits; } if (done && r.type !== 'drift') o.time = low(o.time, r.time); if (r.laps?.length) o.lap = low(o.lap, r.best); o.drift = Math.max(o.drift || 0, r.drift); if (RANK[r.medal] > RANK[o.medal || '']) o.medal = r.medal; if (r.place && done) o.place = low(o.place, r.place); this.d.best[id] = o; this.d.stats.races++; if (r.place === 1 || r.medal === 'gold') this.d.stats.wins++; this.put(); }
  medals() { const n = { gold: 0, silver: 0, bronze: 0 }; for (const b of Object.values(this.d.best)) if (b.medal) n[b.medal]++; return n; }
  slot(id) { return { livery: this.d.cars[id]?.livery || 0, up: {} }; }
  car() { return { id: this.d.car, ...this.slot(this.d.car) }; }
  pick(id) { if (id !== this.d.car) this.put({ car: id }); }
  livery(id, i) { (this.d.cars[id] ||= {}).livery = i; this.put(); }
  /** A street ticked off in Every Street. */
  street(every) { this.d.every = every.save(); this.put(); }
  /** CARS entry (ratings 0..100, topSpeed mph) -> what Vehicle expects. Weight ratings become kilograms. Add dims from the built model yourself. */
  spec(car = {}) { const n = (v, d) => v ?? d, w = n(car.weight, 40); return { id: car.id, drive: car.drive || 'AWD', power: n(car.power, 70), grip: n(car.grip, 75), accel: n(car.accel, 75), handling: n(car.handling, 75), topSpeed: n(car.topSpeed, 125), weight: w <= 100 ? Math.round(950 + w * 7) : w, nitro: 1, electric: !!car.electric }; }
}
export const save = new Save();
