// Photo-scanned materials. AVG holds each scan's mean linear colour, so `tint` gives the exact real-world colour asked for.
import * as THREE from 'three';
const AVG = { ashlar: [.5623, .3795, .2162], asphalt: [.1121, .1103, .0983], bark: [.2457, .1948, .1512], brick: [.1551, .0999, .0827], claytile: [.3102, .0868, .027], dirt: [.1919, .0995, .0506], grass2: [.0814, .0492, .0085], grass: [.3193, .2361, .106], gravel: [.2985, .2242, .1511], hamstone: [.4354, .3162, .1908], leaves: [.0705, .0468, .0196], render: [.4976, .4927, .454], slate: [.294, .2526, .192], soil: [.0982, .0518, .0213], stone: [.1875, .1379, .0759], thatch: [.0952, .0858, .0724] };
const loader = new THREE.TextureLoader(), cache = new Map();
export const setAniso = n => { aniso = n; }; let aniso = 8;
/** tex('hamstone','diff'|'nor'|'arm') - shared, tiling texture. arm = R ao, G roughness, B metalness. */
export function tex(name, map = 'diff') {
  const k = name + '_' + map; let t = cache.get(k); if (t) return t;
  t = loader.load(`./tex/${k}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (map === 'diff') t.colorSpace = THREE.SRGBColorSpace; cache.set(k, t); return t;
}
export const avg = name => AVG[name];
/** Multiplier that turns the scan's average colour into `hex` (sRGB). */
export function tint(name, hex) { const c = new THREE.Color(hex), a = AVG[name]; return new THREE.Color(c.r / a[0], c.g / a[1], c.b / a[2]); }
/** Standard PBR material from a scan. opts: {color:'#hex' target average colour, normal:1, ...MeshStandardMaterial params} */
export function pbr(name, { color, normal = 1, ...o } = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex(name), normalMap: tex(name, 'nor'), roughnessMap: tex(name, 'arm'), roughness: 1, metalness: 0, normalScale: new THREE.Vector2(normal, normal), ...o });
  if (color) m.color.copy(tint(name, color)); return m;
}
export const texturesReady = () => Promise.all([...cache.values()].map(t => t.image?.complete ? 0 : new Promise(r => { const q = () => t.image?.complete ? r() : setTimeout(q, 40); q(); })));
