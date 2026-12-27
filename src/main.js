// Crewkerne Rally: boots the world, then runs menu <-> race / free roam. Rules live in race/, driving in car/, scenery in world/.
import * as THREE from 'three';
import { World } from './world/world.js';
import { Chunks } from './world/chunks.js';
import { Terrain } from './world/terrain.js';
import { Roads } from './world/roads.js';
import { RoadPaint } from './world/roadpaint.js';
import { Buildings } from './world/buildings.js';
import { Nature } from './world/nature.js';
import { Props } from './world/props.js';
import { Bowdens, groundAt } from './world/bowdens.js';
import { Debris } from './world/breakables.js';
import { wireDamage } from './car/damage.js';
import { texturesReady } from './world/materials.js';
import { Gfx } from './gfx.js';
import { Vehicle } from './car/physics.js';
import { ChaseCam } from './car/camera.js';
import { Input } from './car/input.js';
import { Effects } from './car/effects.js';
import { Audio } from './car/audio.js';
import { CARS, LIVERIES, buildCar } from './car/models.js';
import { RouteFinder, EVENTS } from './race/routes.js';
import { Race, Roam } from './race/race.js';
import { EveryStreet } from './race/everystreet.js';
import { MapPainter } from './ui/map.js';
import { Hud } from './ui/hud.js';
import { Menu } from './ui/menu.js';
import { save } from './ui/save.js';

const Q = new URLSearchParams(location.search), $ = id => document.getElementById(id), S = save.d.settings;
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false }, HOLD = { ...IDLE, handbrake: true };
const HOME = { x: -344, z: 646, yaw: 0 };                          // Barn Close, just short of number 49
const YARD = { concrete: 'pavement', sand: 'dirt', gravel: 'gravel', dirt: 'dirt' };
const VIEW = { low: { near: 130, far: 520 }, medium: { near: 180, far: 640 }, high: { near: 330, far: 900 } };

let world, gfx, chunks, terrain, providers, finder, every, maps, cam, hud, menu, fx, model, car, race = null;
let props, debris;
let paused = false, screen = '', t = 0, busy = true, orbit = 0, shown = {}, cut = null, ending = 0;
const audio = new Audio(), input = new Input(window);

menu = new Menu(document.body, { on: {
  race: ev => startRace(ev), every: () => startRoam('every'), free: at => startRoam('free', at), resume, quit: toMenu,
  restart: () => race?.event ? startRace(race.event) : startRoam(race?.mode || 'free'),
  screen: s => { screen = s; }, car: (c, preview) => setCar(c, preview), setting: applySetting, sound: n => audio.ui(n),
} });
const step = (p, text) => { menu.loading(p, text); return new Promise(r => setTimeout(r)); };

async function boot() {
  await step(.02, 'Unfolding the map');
  // Integrated graphics chips get lighter defaults the first time; the setting stays the player's own after that.
  const probe = document.createElement('canvas').getContext('webgl2'), info = probe?.getExtension('WEBGL_debug_renderer_info'), gpu = info ? probe.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  if (!probe) { menu.loading(0, 'This game needs WebGL 2. Please try an up-to-date browser.'); return; }
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  if (!save.d.seen.gpu) { if (/intel|mali|adreno|swiftshader|llvmpipe/i.test(gpu)) S.quality = /iris|arc|xe/i.test(gpu) ? 'medium' : 'low'; save.d.seen.gpu = 1; save.put(); }
  if (Q.get('q')) S.quality = Q.get('q');
  gfx = new Gfx($('c'), S.quality);
  const sky = gfx.setWeather(S.weather === 'auto' ? 'sunny' : S.weather);
  world = await World.load('./data/', p => menu.loading(.05 + p * .3, 'Laying out 739 km of real roads'));
  world.special = (x, z) => YARD[groundAt(x, z)]; await sky; await step(.38, 'Raising the hills');
  terrain = new Terrain(gfx.scene, world); providers = [terrain, new Roads(world), new RoadPaint(world)];
  await step(.45, 'Building Crewkerne in hamstone'); providers.push(new Buildings(gfx.scene, world, gfx));
  await step(.52, 'Planting the hedgerows'); providers.push(new Nature(gfx.scene, world, gfx));
  await step(.6, 'Putting up the signposts'); providers.push(new Bowdens(gfx.scene, world, gfx), props = new Props(gfx.scene, world, gfx)); debris = new Debris(gfx.scene, world);
  chunks = new Chunks(gfx.scene, world, providers, VIEW[S.quality]);
  finder = new RouteFinder(world); every = new EveryStreet(world, finder, save.d.every); maps = new MapPainter(world);
  cam = new ChaseCam(gfx.camera, world, chunks); fx = new Effects(gfx.scene, world, gfx);
  hud = new Hud(document.body, { world, maps, units: S.units, on: { pause, camera: () => cam.next(), reset: () => race?.resetPlayer() } }); hud.opts.notes = S.notes; hud.opts.sign = S.sign; hud.show(false);
  await step(.66, 'Rolling out the car'); setCar(save.car()); car.resetToRoad(HOME.x, HOME.z, HOME.yaw); place(car.pos.x, car.pos.z, car.yaw);
  await chunks.warm(HOME.x, HOME.z, p => menu.loading(.68 + p * .3, 'Dressing Barn Close')); await texturesReady();
  gfx.focus(car.pos); cam.snap(car); gfx.renderer.compile(gfx.scene, gfx.camera);
  menu.attach({ world, finder, every, maps, cars: CARS, liveries: LIVERIES, events: EVENTS });
  busy = false; applySetting('volume', S.volume); input.setEnabled(false); menu.show('main'); last = performance.now(); requestAnimationFrame(loop); window.READY = true;
}

function setCar(c) {
  const id = CARS.some(q => q.id === c?.id) ? c.id : CARS[0].id, livery = c?.livery ?? 0, up = c?.up || {}, k = JSON.stringify([id, livery, up]); if (shown.k === k) return;
  if (shown.id !== id || shown.livery !== livery) { if (model) { gfx.scene.remove(model.group); model.dispose(); } model = buildCar(id, { livery, number: 7, quality: S.quality === 'low' ? 'low' : 'high' }); gfx.scene.add(model.group); if (S.quality !== 'high') model.group.traverse(o => { if (o.castShadow && o.material.customProgramCacheKey?.() === 'car-uber') o.castShadow = false; }); }
  const old = car?.pos.clone(), yaw = car?.yaw; car = new Vehicle(world, chunks, { ...save.spec(CARS.find(q => q.id === id), up), dims: model.dims }); wireDamage(car, () => model); if (old) place(old.x, old.z, yaw); shown = { k, id, livery };
}
function place(x, z, yaw) { car.reset(x, z, yaw); car.update(1 / 60, HOLD); car.apply(model); }

function applySetting(k, v) {
  if (k === 'volume') audio.setVolume(v); else if (k === 'units') hud.setUnits(v); else if (k === 'notes' || k === 'sign') hud.opts[k] = v;
  else if (k === 'quality') { gfx.setQuality(v); Object.assign(chunks, VIEW[v]); scale = 1; }
  else if (k === 'weather') gfx.setWeather(v === 'auto' ? race?.event?.weather || 'sunny' : v);
}
const weather = async name => { const w = S.weather === 'auto' ? name || 'sunny' : S.weather; if (gfx.weather !== w) await gfx.setWeather(w); };

async function go(make, text) { // shared by races and roaming: tear down, build, stream the scenery in, then hand over the controls
  if (busy) return; busy = true; ending = 0; audio.pause(true); hud.show(false); race?.dispose(); race = null; world.closed = null; fx.clear(); await step(0, text);
  try { await make(); debris.clear(); model.repair?.(); props.refreshCars(chunks); await chunks.warm(car.pos.x, car.pos.z, p => menu.loading(.1 + p * .85, text)); await texturesReady(); car.apply(model); cam.snap(car); terrain.setCut(0, 0, 0); cut = null; gfx.renderer.compile(gfx.scene, gfx.camera); }
  finally { busy = false; }
  menu.hide(); hud.show(true); input.setEnabled(true); input.clear(); paused = false; audio.pause(false); last = performance.now();
}
const startRace = ev => ev.type === 'everystreet' ? startRoam('every') : go(async () => {
  await weather(ev.weather); setCar(save.car());
  race = new Race({ world, scene: gfx.scene, event: ev, route: finder.event(ev), player: car, best: save.best(ev.id), difficulty: S.difficulty, crowd: S.quality === 'low' ? .4 : 1,
    cars: CARS.map((c, i) => ({ id: c.id, spec: save.spec(c, {}), livery: i })), makeCar: (id, livery) => buildCar(id, { livery, number: 11 + livery * 7, quality: 'low' }), on: raceEvent });
}, ev.name);
const startRoam = (mode, at) => go(async () => {
  await weather('sunny'); setCar(save.car()); if (at) { car.reset(at.x, at.z, 0); car.resetToRoad(at.x, at.z); } else if (mode === 'every' || !race) car.resetToRoad(car.pos.x, car.pos.z);
  race = new Roam({ world, player: car, every, mode, on: raceEvent }); car.endlessNitro = true;
}, mode === 'every' ? 'Every street in Crewkerne' : 'Free drive');

function raceEvent(type, d) {
  hud.event(type, d);
  const beep = { count: 'count', go: 'go', checkpoint: 'checkpoint', lap: 'checkpoint', street: 'checkpoint', finish: 'finish' }[type]; if (beep) audio.ui(beep);
  if (type === 'finish') { save.record(d); ending = 3.2; race.result = d; }
  if (type === 'street') save.street(every);
}
function pause() { if (paused || busy || !race || menu.visible) return; paused = true; audio.pause(true); input.setEnabled(false); menu.pause({ title: race.event?.name || (race.mode === 'every' ? 'Every Street' : 'Free Drive'), race: !!race.event }); }
function resume() { menu.hide(); paused = false; audio.pause(false); input.setEnabled(true); last = performance.now(); }
async function toMenu() { hud.show(false); race?.dispose(); race = null; world.closed = null; fx.clear(); paused = false; ending = 0; input.setEnabled(false); audio.pause(true); setCar(save.car()); car.resetToRoad(car.pos.x, car.pos.z); car.apply(model); menu.show('main'); }

input.on('gesture', () => { audio.unlock(); if (!race || paused) audio.pause(true); }); input.on('camera', () => !menu.visible && cam.next()); input.on('reset', () => !menu.visible && !race?.hold && race?.resetPlayer()); input.on('mute', () => audio.mute());
input.on('pause', () => { if (!menu.visible) pause(); }); input.on('accept', () => { if (!menu.visible) race?.skipIntro?.(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); save.flush(); } });

// ---- frame -------------------------------------------------------------------------------------------
let last = 0, scale = 1, slow = 0, fast = 0, avg = 16.7; const ahead = { x: 0, z: 0 };
function resolution(ms) { // hold the frame rate by easing the render resolution a little; the picture must stay sharp
  avg += (ms - avg) * .05; slow = avg > 21 ? slow + 1 : 0; fast = avg < 14.5 ? fast + 1 : 0; const s0 = scale;
  if (slow > 40) { scale = Math.max(S.quality === 'high' ? .7 : .8, scale - .05); slow = 0; } else if (fast > 240) { scale = Math.min(1, scale + .05); fast = 0; }
  if (scale !== s0) { gfx.setScale(scale); avg = 17; }
}
function simulate(dt, inp) {
  car.update(dt, race.hold || ending ? HOLD : inp); for (const l of props.loose || []) if (Math.abs(l.s.x - car.pos.x) + Math.abs(l.s.z - car.pos.z) < 14) car.collideWith(l); debris.update(dt); race.update(dt, { t, camera: gfx.camera }); car.apply(model); input.feel(car);
  model.setLights({ brake: car.brake > .1, reverse: car.gear < 0, head: gfx.weather !== 'sunny' }); dirty = Math.min(1, Math.max(0, dirty + (/dirt|soil|gravel/.test(car.surf) ? .012 : -.0012) * dt * Math.min(1, Math.abs(car.speed) / 15))); if (Math.abs(dirty - dirtShown) > .02) model.setDirt(dirtShown = dirty);
  for (const r of race.rivals) if (Math.hypot(r.pos.x - car.pos.x, r.pos.z - car.pos.z) < 90) fx.emitFor(r, .6, dt);
}
let dirty = 0, dirtShown = -1;
function menuCamera(dt) { // slow turntable; closer in the garage
  orbit += dt * .16; const g = screen === 'garage', L = model.dims?.length || 4.3, r = g ? L + 1.2 : L + 3.2, a = orbit + 2.5, p = car.pos, c = gfx.camera, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r; c.position.set(x, Math.max(world.heightAt(x, z) + .7, p.y + (g ? 1.35 : 1.5)), z);
  c.lookAt(p.x, p.y + (g ? .35 : .9), p.z); const f = g ? 44 : 50; if (c.fov !== f) { c.fov = f; c.updateProjectionMatrix(); }
}
function frame(dt, inp) {
  t += dt;
  if (race && !paused) { simulate(dt, inp); if (!race.flyover(gfx.camera, dt)) cam.update(dt, car, { lookBack: inp.lookBack }); fx.update(dt, car, gfx.camera); audio.update(dt, car, { others: race.rivals }); hud.update(dt, { car, race });
    if (ending && (ending -= dt) <= 0) { ending = 0; paused = true; audio.pause(true); input.setEnabled(false); hud.show(false); menu.results(race.result); } }
  else if (!race) menuCamera(dt);
  menu.pos = { x: car.pos.x, z: car.pos.z, yaw: car.yaw };
  const c = gfx.camera.position, fly = race?.state === 'intro'; ahead.x = fly ? c.x : car.pos.x + car.vel.x * 1.6; ahead.z = fly ? c.z : car.pos.z + car.vel.z * 1.6; chunks.update(ahead.x, ahead.z, race?.hold ? 8 : 3.5);
  if (!chunks.pending) cut = { x: ahead.x, z: ahead.z }; if (cut) terrain.setCut(cut.x, cut.z, Math.max(0, chunks.far - 375));
  for (const p of providers) p.animate?.(t, dt, gfx.camera);
  gfx.focus(race ? car.pos : car.pos); gfx.render(t, car.nitroOn && race ? 1 : 0);
}
function loop(now) {
  requestAnimationFrame(loop); if (busy || window.MANUAL) return; const ms = now - last; last = now; if (ms > 0 && ms < 200 && !document.hidden) resolution(ms);
  frame(Math.min(.05, ms / 1000), menu.visible ? IDLE : input.get(Math.min(.05, ms / 1000)));
}
// Handles for automated tests (tools/play.mjs).
window.game = { THREE, get world() { return world; }, get gfx() { return gfx; }, get chunks() { return chunks; }, get car() { return car; }, get race() { return race; }, get scale() { return scale; }, get avg() { return avg; }, get cam() { return cam; }, EVENTS, startRace, startRoam, toMenu, menu, frame, save, input, get finder() { return finder; }, get every() { return every; } };
boot().catch(e => { console.error(e); menu.loading(0, 'Something went wrong while loading: ' + e.message); });
