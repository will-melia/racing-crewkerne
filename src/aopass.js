// Draws the scene with MSAA + depth, then darkens creases and contact points (ambient occlusion), half-res and depth-aware blurred.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const VS = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
export class ScenePass extends Pass {
  constructor(scene, camera, { samples = 4, ao = true } = {}) {
    super(); Object.assign(this, { scene, camera, ao }); this.needsSwap = true;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.aoRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.u = { tDepth: { value: this.rt.depthTexture }, uP: { value: new THREE.Matrix4() }, uI: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() } };
    this.aoQ = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `
      uniform sampler2D tDepth; uniform mat4 uP,uI; uniform vec2 uRes; varying vec2 vUv;
      vec3 vp(vec2 uv){ vec4 p=uI*vec4(vec3(uv,texture2D(tDepth,uv).x)*2.-1.,1.); return p.xyz/p.w; }
      void main(){ float d=texture2D(tDepth,vUv).x; if(d>.99999){gl_FragColor=vec4(1.);return;} vec3 P=vp(vUv); if(-P.z>140.){gl_FragColor=vec4(1.);return;}
        vec2 e=1./uRes; vec3 dx1=vp(vUv+vec2(e.x,0.))-P,dx2=P-vp(vUv-vec2(e.x,0.)),dy1=vp(vUv+vec2(0.,e.y))-P,dy2=P-vp(vUv-vec2(0.,e.y));
        vec3 N=normalize(cross(abs(dx1.z)<abs(dx2.z)?dx1:dx2,abs(dy1.z)<abs(dy2.z)?dy1:dy2));
        float a=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831, o=0., R=.9; float sr=clamp(R*uP[1][1]/-P.z*.5,.004,.16);
        for(int i=0;i<14;i++){ float f=(float(i)+.5)/14.; float an=a+float(i)*2.399963; vec2 q=vUv+vec2(cos(an)*uRes.y/uRes.x,sin(an))*sr*f; vec3 v=vp(q)-P; float l2=dot(v,v), l=sqrt(l2); o+=max(0.,dot(v,N)/(l+1e-4)-.09)*smoothstep(R*2.2,R*.3,l); }
        gl_FragColor=vec4(vec3(clamp(1.-o/14.*2.3,0.,1.)),1.); }` }));
    this.mixQ = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tC: { value: this.rt.texture }, tAO: { value: this.aoRT.texture }, tDepth: this.u.tDepth, uRes: this.u.uRes, uOn: { value: ao ? 1 : 0 } }, vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `
      uniform sampler2D tC,tAO,tDepth; uniform vec2 uRes; uniform float uOn; varying vec2 vUv; float lz(float d){return 1./(1.00001-d);}
      void main(){ vec4 c=texture2D(tC,vUv); if(uOn>.5){ float d0=lz(texture2D(tDepth,vUv).x),s=0.,w=0.; for(int j=-2;j<2;j++)for(int i=-2;i<2;i++){ vec2 q=vUv+(vec2(float(i),float(j))+.5)/uRes; float k=max(.001,1.-abs(lz(texture2D(tDepth,q).x)-d0)/d0*12.); s+=texture2D(tAO,q).r*k; w+=k; } c.rgb*=mix(.0,1.,s/w*.9+.1); } gl_FragColor=c; }` }));
  }
  setSize(w, h) { this.rt.setSize(w, h); const a = Math.max(1, w >> 1), b = Math.max(1, h >> 1); this.aoRT.setSize(a, b); this.u.uRes.value.set(a, b); }
  render(r, write) {
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.camera);
    if (this.ao) { this.u.uP.value.copy(this.camera.projectionMatrix); this.u.uI.value.copy(this.camera.projectionMatrixInverse); r.setRenderTarget(this.aoRT); this.aoQ.render(r); }
    r.setRenderTarget(this.renderToScreen ? null : write); this.mixQ.render(r);
  }
  dispose() { this.rt.depthTexture.dispose(); this.rt.dispose(); this.aoRT.dispose(); this.aoQ.dispose(); this.mixQ.dispose(); }
}
