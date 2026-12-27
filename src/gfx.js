// Renderer, sky, sun + shadows, fog and post effects. Low and medium draw straight to the screen at full sharpness, with the colours finished inside each material; high goes through the effects chain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ScenePass } from './aopass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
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
// One look for both ways of drawing: film-like curve, then a little more colour and contrast.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  vec3 c = pow( AgXToneMapping( color ), vec3( .4545 ) ); c = max( mix( vec3( dot( c, vec3( .299, .587, .114 ) ) ), c, 1.28 ), 0. ); c = mix( c, c * c * ( 3. - 2. * c ), .55 ); return c * ( c * ( c * .305306 + .682171 ) + .012523 ); }`);
// Drawing straight to the screen: one (hardware-smoothed) shadow lookup per pixel instead of five.
{ const C = THREE.ShaderChunk, a = '\t\t\t\tvec2 texelSize = vec2( 1.0 ) / shadowMapSize;\n\t\t\t\tvec2 radius = shadowRadius * texelSize;', i = C.shadowmap_pars_fragment.indexOf('float getShadow( sampler2DShadow'), j = C.shadowmap_pars_fragment.indexOf(a, i), k = C.shadowmap_pars_fragment.indexOf(') * 0.2;', j);
  if (i > 0 && j > i && k > j) C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.slice(0, j) + '#ifdef TONE_MAPPING\nshadow = texture( shadowMap, shadowCoord.xyz );\n#else\n' + C.shadowmap_pars_fragment.slice(j, k + 8) + '\n#endif\n' + C.shadowmap_pars_fragment.slice(k + 8); else console.warn('shadow shader changed: using the slower one'); }
const Grade = { uniforms: { tDiffuse: { value: null }, uBoost: { value: 0 }, uTime: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uBoost,uTime; varying vec2 vUv; void main(){ vec2 d=vUv-vec2(.5,.45); float r=dot(d,d); vec3 c=vec3(0.); float k=uBoost*.05*r*4.; for(int i=0;i<6;i++) c+=texture2D(tDiffuse,vUv-d*k*float(i)/6.).rgb; c/=6.;
    c*=1.-.25*r; float g=fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453); gl_FragColor=vec4(c+(g-.5)*.004,1.); }` };
/** The haze colour as the eye gets to see it (materials mix fog in after their own tone mapping when they draw to the screen). */
function seen(hex, exposure) {
  const c = new THREE.Color(hex), m = (M, v) => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]); let v = [c.r, c.g, c.b].map(x => x * exposure);
  v = m([[.6274, .3293, .0433], [.0691, .9195, .0113], [.0164, .088, .8956]], v); v = m([[.856627, .0951212, .0482516], [.137319, .761242, .101439], [.111898, .0767994, .811302]], v).map(x => Math.min(1, Math.max(0, (Math.log2(Math.max(x, 1e-10)) + 12.47393) / 16.5)));
  v = v.map(x => { const a = x * x, b = a * a; return 15.5 * b * a - 40.14 * b * x + 31.96 * b - 6.868 * a * x + .4298 * a + .1191 * x - .00232; }); v = m([[1.1271, -.110607, -.0164939], [-.14133, 1.157824, -.0164939], [-.14133, -.110607, 1.251936]], v).map(x => Math.max(0, x) ** 2.2);
  v = m([[1.6605, -.5876, -.0728], [-.1246, 1.1329, -.0083], [-.0182, -.1006, 1.1187]], v).map(x => Math.min(1, Math.max(0, x)) ** .4545); const l = v[0] * .299 + v[1] * .587 + v[2] * .114; v = v.map(x => { x = Math.max(0, l + (x - l) * 1.28); return x + (x * x * (3 - 2 * x) - x) * .55; }); return new THREE.Color().setRGB(...v, THREE.SRGBColorSpace);
}

export class Gfx {
  constructor(canvas, quality = 'high') {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.CustomToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(62, 1, .25, 14000);
    const s = this.sun = new THREE.DirectionalLight('#fff', 3); s.castShadow = true; s.shadow.bias = -.0004; s.shadow.normalBias = .05; this.scene.add(s, s.target);
    // The sky is drawn last, only where nothing covers it.
    this.sky = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, 3, -1, 1, -1, 3, 1]), 3)), new THREE.ShaderMaterial({ uniforms: { tS: { value: null }, uI: { value: new THREE.Matrix4() }, uC: { value: new THREE.Matrix4() } }, depthWrite: false, depthFunc: THREE.LessEqualDepth,
      vertexShader: 'uniform mat4 uI,uC; varying vec3 vD; void main(){ vec4 p=uI*vec4(position.xy,1.,1.); vD=(uC*vec4(p.xyz/p.w,0.)).xyz; gl_Position=vec4(position.xy,1.,1.); }',
      fragmentShader: 'uniform sampler2D tS; varying vec3 vD; void main(){ vec3 d=normalize(vD); gl_FragColor=vec4(texture2D(tS,vec2(atan(d.z,d.x)*.15915494+.5,asin(clamp(d.y,-1.,1.))*.31830989+.5)).rgb,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }' }));
    this.sky.frustumCulled = false; this.sky.renderOrder = 9; this.sky.matrixAutoUpdate = false; this.scene.add(this.sky); this.sky.onBeforeRender = (_r, _s, cam) => { const u = this.sky.material.uniforms; u.uI.value.copy(cam.projectionMatrixInverse); u.uC.value.copy(cam.matrixWorld); this.sky.material.uniformsNeedUpdate = true; };
    this.sunDir = new THREE.Vector3(.5, .6, .3).normalize(); this.scene.fog = new THREE.FogExp2('#b9cde0', .0002); this.setQuality(quality); addEventListener('resize', () => this.resize());
  }
  setQuality(q) {
    this.quality = q; const Q = { low: [1.1, 1024, 0, 0, 90], medium: [1.5, 2048, 0, 0, 110], high: [2, 3072, 1, 1, 130] }[q]; this.Q = Q; const s = this.sun.shadow; s.mapSize.set(Q[1], Q[1]); s.map?.dispose(); s.map = null; const d = Q[4] / 2; Object.assign(s.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 420 }); s.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, Q[0])); this.composer?.dispose();
    for (const p of this.composer?.passes || []) p.dispose?.(); this.composer = null; this._fog(); if (q !== 'high') { this.resize(); return; }
    const c = this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })); c.addPass(new ScenePass(this.scene, this.camera, { samples: 4, ao: !!Q[3] }));
    if (Q[2]) c.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), .16, .5, 1.05)); c.addPass(new OutputPass()); this.grade = new ShaderPass(Grade); c.addPass(this.grade); this.resize();
  }
  /** .8..1: share of the normal render resolution (kept up to date by main.js so the frame rate holds). */
  setScale(k) { this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.Q[0]) * k); this.resize(); }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false); if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); } this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  async setWeather(name) {
    const W = WEATHER[name]; this.weather = name; const t = await loadSky(name); this.sunDir.fromArray(W.dir); // where the sun is in the photo, so light, shadows and sky agree
    t.mapping = THREE.EquirectangularReflectionMapping; const pm = new THREE.PMREMGenerator(this.renderer); this.env?.dispose(); this.env = pm.fromEquirectangular(t); pm.dispose(); this.sky.material.uniforms.tS.value?.dispose(); this.sky.material.uniforms.tS.value = t; this.scene.environment = this.env.texture; this.scene.environmentIntensity = W.env; this.sun.color.set(W.sun); this.sun.intensity = W.int; this.renderer.toneMappingExposure = W.exp; this.scene.fog.density = W.dens * .75; this._fog();
  }
  _fog() { const W = WEATHER[this.weather]; if (!W) return; if (this.composer) this.scene.fog.color.set(W.fog); else this.scene.fog.color.copy(seen(W.fog, W.exp)); }
  focus(p) { // shadow box follows p, snapped to texels so edges don't crawl
    const s = this.sun, d = this.Q[4], tx = d / this.Q[1], z = this.sunDir, x = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), z).normalize(), y = new THREE.Vector3().crossVectors(z, x), a = Math.round(p.dot(x) / tx) * tx, b = Math.round(p.dot(y) / tx) * tx; s.target.position.copy(x).multiplyScalar(a).addScaledVector(y, b).addScaledVector(z, p.dot(z)); s.position.copy(s.target.position).addScaledVector(z, 200); s.target.updateMatrixWorld(); s.updateMatrixWorld();
  }
  render(t = 0, boost = 0) { this.renderer.info.reset(); if (!this.composer) { this.renderer.setRenderTarget(null); this.renderer.render(this.scene, this.camera); return; } this.grade.uniforms.uTime.value = t % 10; this.grade.uniforms.uBoost.value = boost; this.composer.render(); }
}
