// Renderer, sky, sun + shadows, fog and post effects.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ScenePass } from './aopass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const WEATHER = {
  sunny: { dir: [.5546, .742, .3767], sun: '#fff1d6', int: 4.2, env: .5, exp: 1.05, fog: '#b9cde0', dens: .00016 },
  golden: { dir: [.7588, .3429, .5538], sun: '#ffc98a', int: 3.6, env: .6, exp: 1.25, fog: '#d9c3a6', dens: .00022 },
  overcast: { dir: [.8009, .3926, .4521], sun: '#e6ecf2', int: .9, env: .95, exp: 1.2, fog: '#bcc3c8', dens: .00042 },
};
/** High-range sky from two plain images (tools/build_sky.py): colour x 2^(6 gain). */
async function loadSky(name) {
  const px = async f => { const r = await fetch(`./tex/sky_${name}${f}`); if (!r.ok) throw new Error('sky image missing'); const i = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }), c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
  const [C, G] = await Promise.all([px('.webp'), px('_gain.png')]), w = C.width, h = C.height, W = G.width, H = G.height, s = w / W, out = new Uint16Array(w * h * 4), half = THREE.DataUtils.toHalfFloat, one = half(1), lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }), at = (x, y) => G.data[(y * W + x) * 4] / 255;
  for (let y = 0, o = 0; y < h; y++) { const fy = Math.min(H - 1, Math.max(0, (y + .5) / s - .5)), y0 = fy | 0, y1 = Math.min(H - 1, y0 + 1), v = fy - y0; for (let x = 0; x < w; x++, o += 4) { const fx = Math.min(W - 1, Math.max(0, (x + .5) / s - .5)), x0 = fx | 0, x1 = Math.min(W - 1, x0 + 1), u = fx - x0, g = (at(x0, y0) * (1 - u) + at(x1, y0) * u) * (1 - v) + (at(x0, y1) * (1 - u) + at(x1, y1) * u) * v, k = g ? 2 ** (g * 6) : 1; out[o] = half(lin[C.data[o]] * k); out[o + 1] = half(lin[C.data[o + 1]] * k); out[o + 2] = half(lin[C.data[o + 2]] * k); out[o + 3] = one; } }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = true; t.needsUpdate = true; return t;
}
const Grade = { uniforms: { tDiffuse: { value: null }, uBoost: { value: 0 }, uTime: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uBoost,uTime; varying vec2 vUv; void main(){ vec2 d=vUv-vec2(.5,.45); float r=dot(d,d); vec3 c=vec3(0.); float k=uBoost*.05*r*4.; for(int i=0;i<6;i++) c+=texture2D(tDiffuse,vUv-d*k*float(i)/6.).rgb; c/=6.;
    c=mix(vec3(dot(c,vec3(.299,.587,.114))),c,1.22); c=c*c*(3.-2.*c)*.45+c*.55; c*=1.-.55*r; float g=fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453); gl_FragColor=vec4(c+(g-.5)*.012,1.); }` };

export class Gfx {
  constructor(canvas, quality = 'high') {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.AgXToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(62, 1, .25, 14000);
    const s = this.sun = new THREE.DirectionalLight('#fff', 3); s.castShadow = true; s.shadow.bias = -.0004; s.shadow.normalBias = .05; this.scene.add(s, s.target);
    this.sunDir = new THREE.Vector3(.5, .6, .3).normalize(); this.scene.fog = new THREE.FogExp2('#b9cde0', .0002); this.setQuality(quality); addEventListener('resize', () => this.resize());
  }
  setQuality(q) {
    this.quality = q; const Q = { low: [1, 1024, 0, 0, 90], medium: [1.25, 2048, 1, 0, 110], high: [1.75, 3072, 1, 1, 130] }[q]; this.Q = Q; const s = this.sun.shadow; s.mapSize.set(Q[1], Q[1]); s.map?.dispose(); s.map = null; const d = Q[4] / 2; Object.assign(s.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 420 }); s.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, Q[0])); this.composer?.dispose();
    for (const p of this.composer?.passes || []) p.dispose?.();
    const c = this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })); c.addPass(new ScenePass(this.scene, this.camera, { samples: q === 'high' ? 4 : 0, ao: !!Q[3] }));
    if (Q[2]) c.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), .16, .5, 1.05)); c.addPass(new OutputPass()); this.grade = new ShaderPass(Grade); c.addPass(this.grade); if (q !== 'high') c.addPass(new FXAAPass()); this.resize();
  }
  /** 0.5..1: share of the normal render resolution (kept up to date by main.js so the frame rate holds). */
  setScale(k) { this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.Q[0]) * k); this.resize(); }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  async setWeather(name) {
    const W = WEATHER[name]; this.weather = name; const t = await loadSky(name); this.sunDir.fromArray(W.dir); // where the sun is in the photo, so light, shadows and sky agree
    t.mapping = THREE.EquirectangularReflectionMapping; const pm = new THREE.PMREMGenerator(this.renderer); this.env?.dispose(); this.env = pm.fromEquirectangular(t); pm.dispose(); this.scene.background?.dispose?.(); this.scene.background = t; this.scene.environment = this.env.texture; this.scene.environmentIntensity = W.env; this.sun.color.set(W.sun); this.sun.intensity = W.int; this.renderer.toneMappingExposure = W.exp; this.scene.fog.color.set(W.fog); this.scene.fog.density = W.dens;
  }
  focus(p) { // shadow box follows p, snapped to texels so edges don't crawl
    const s = this.sun, d = this.Q[4], tx = d / this.Q[1], z = this.sunDir, x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize(), y = new THREE.Vector3().crossVectors(z, x), a = Math.round(p.dot(x) / tx) * tx, b = Math.round(p.dot(y) / tx) * tx; s.target.position.copy(x).multiplyScalar(a).addScaledVector(y, b).addScaledVector(z, p.dot(z)); s.position.copy(s.target.position).addScaledVector(z, 200); s.target.updateMatrixWorld(); s.updateMatrixWorld();
  }
  render(t = 0, boost = 0) { this.renderer.info.reset(); this.grade.uniforms.uTime.value = t % 10; this.grade.uniforms.uBoost.value = boost; this.composer.render(); }
}
