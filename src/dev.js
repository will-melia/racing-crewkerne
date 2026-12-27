// Free camera for checking scenery. dev.html?x=&z=&h=(m above ground)&yaw=(deg, 0=north 90=east)&pitch=&w=sunny|golden|overcast&q=high&only=terrain,roads
import * as THREE from 'three';
import { World } from './world/world.js'; import { Chunks } from './world/chunks.js'; import { Terrain } from './world/terrain.js'; import { Roads } from './world/roads.js'; import { Gfx } from './gfx.js'; import { texturesReady } from './world/materials.js';
const P = new URLSearchParams(location.search), num = (k, d) => P.has(k) ? +P.get(k) : d, only = P.get('only')?.split(',');
const gfx = new Gfx(document.getElementById('c'), P.get('q') || 'high'); await gfx.setWeather(P.get('w') || 'sunny'); const world = await World.load();
const ter = new Terrain(gfx.scene, world), prov = [ter, new Roads(world)];
for (const [f, n] of [['./world/roadpaint.js', 'RoadPaint'], ['./world/buildings.js', 'Buildings'], ['./world/nature.js', 'Nature'], ['./world/bowdens.js', 'Bowdens'], ['./world/props.js', 'Props']]) { if (only && !only.includes(n.toLowerCase())) continue; try { const m = await import(/* @vite-ignore */ f); prov.push(n === 'RoadPaint' ? new m[n](world) : new m[n](gfx.scene, world, gfx)); } catch (e) { console.warn('no ' + n, e.message); } }
const ch = new Chunks(gfx.scene, world, prov, { far: num('far', 900) }); let x = num('x', 0), z = num('z', 0); const cam = gfx.camera;
const look = (X, Z, h, yaw, pitch = 0) => { x = X; z = Z; cam.position.set(X, world.heightAt(X, Z) + h, Z); cam.rotation.set(pitch * Math.PI / 180, -yaw * Math.PI / 180, 0, 'YXZ'); };
look(x, z, num('h', 2), num('yaw', 0), num('pitch', 0)); await ch.warm(x, z); await texturesReady(); ter.setCut(x, z, ch.far - 380); let t = 0;
const frame = () => { t += .016; const f = new THREE.Vector3(); cam.getWorldDirection(f); gfx.focus(cam.position.clone().addScaledVector(f, 35)); for (const p of prov) p.animate?.(t, .016, cam); gfx.render(t); }; for (let i = 0; i < 3; i++) frame();
window.dev = { world, ch, gfx, look, frame, THREE }; window.READY = true; const loop = () => { frame(); if (P.has('live')) requestAnimationFrame(loop); }; loop();
