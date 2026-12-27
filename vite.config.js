import { defineConfig } from 'vite';
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 2000 }, server: { hmr: false }, resolve: { dedupe: ['three'] },
  optimizeDeps: { include: ['three', 'three/addons/postprocessing/EffectComposer.js', 'three/addons/postprocessing/UnrealBloomPass.js', 'three/addons/postprocessing/OutputPass.js', 'three/addons/postprocessing/ShaderPass.js', 'three/addons/postprocessing/Pass.js', 'three/addons/postprocessing/FXAAPass.js', 'three/addons/utils/BufferGeometryUtils.js'] } });
