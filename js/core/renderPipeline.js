import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Q } from './quality.js';

/** Vignette + subtle film grain + slight chromatic fringe at the edges, applied after tone mapping. */
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.035 }, uVignette: { value: 0.38 }, uHit: { value: 0 }, uHeat: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uGrain; uniform float uVignette; uniform float uHit; uniform float uHeat; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime*61.0) * 43758.5453); }
    void main(){
      vec2 uv = vUv + vec2(sin(vUv.y * 70.0 + uTime * 25.0), cos(vUv.x * 55.0 + uTime * 19.0)) * 0.0018 * uHeat;   // heat shimmer
      vec2 d = uv - 0.5; float r = dot(d, d);
      float ca = 0.0025 * r * 4.0 + uHit * 0.006;
      vec3 c = vec3(texture2D(tDiffuse, uv + d*ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d*ca).b);
      c = mix(c, c * vec3(1.25, 0.8, 0.6) + vec3(0.12, 0.04, 0.0), uHeat * (0.25 + 0.75 * smoothstep(0.05, 0.5, r)));
      c *= 1.0 - uVignette * smoothstep(0.08, 0.55, r);
      c += (rnd(vUv) - 0.5) * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/**
 * Replaces NaN / Inf pixels and clamps extreme HDR values before bloom.
 * One bad pixel (e.g. a GPU-specific lighting edge case) is otherwise smeared by the bloom mip chain
 * into flickering black rectangles.
 */
function sanitizeMaterial(webgl2) {
  return new THREE.ShaderMaterial({
    name: 'SanitizeShader',
    glslVersion: webgl2 ? THREE.GLSL3 : null,
    uniforms: { tDiffuse: { value: null } },
    vertexShader: webgl2
      ? 'out vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }'
      : 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: webgl2
      ? `uniform sampler2D tDiffuse; in vec2 vUv; out vec4 outColor;
        void main(){ vec4 c=texture(tDiffuse,vUv);
          if(any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb=vec3(0.0);
          outColor=vec4(clamp(c.rgb,0.0,48.0),1.0); }`
      : `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){ vec4 c=texture2D(tDiffuse,vUv); gl_FragColor=vec4(clamp(c.rgb,0.0,48.0),1.0); }`,
    depthTest: false, depthWrite: false,
  });
}

/**
 * Renderer setup + post-processing: HDR scene → bloom → tone mapping / sRGB (OutputPass) → finish (vignette, grain).
 * On LOW quality it renders straight to the screen.
 */
export class RenderPipeline {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.bloom && Q.msaa > 0, powerPreference: 'high-performance', stencil: false });
    this.pixelRatio = Math.min(devicePixelRatio, Q.pixelRatio);
    r.setPixelRatio(this.pixelRatio);
    r.setSize(innerWidth, innerHeight, false);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    if (Q.shadows) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; }
    this.composer = null;
  }
  /**
   * Two scenes share the frame: `farScene` (star, planets, sky — true-scale distances, its own depth range)
   * renders first, then the depth buffer is cleared and the main scene (ships, stations, effects) draws over it.
   */
  init(scene, camera, farScene = null, farCamera = null) {
    this.scene = scene; this.camera = camera; this.farScene = farScene; this.farCamera = farCamera;
    if (!Q.bloom) return;
    const r = this.renderer, w = innerWidth, h = innerHeight;
    const rt = new THREE.WebGLRenderTarget(w * this.pixelRatio, h * this.pixelRatio, {
      type: THREE.HalfFloatType, samples: r.capabilities.isWebGL2 ? Q.msaa : 0,
    });
    const c = this.composer = new EffectComposer(r, rt);
    c.setPixelRatio(this.pixelRatio);
    if (farScene) {
      c.addPass(new RenderPass(farScene, farCamera));
      const main = new RenderPass(scene, camera); main.clear = false; main.clearDepth = true; c.addPass(main);
    } else c.addPass(new RenderPass(scene, camera));
    c.addPass(new ShaderPass(sanitizeMaterial(r.capabilities.isWebGL2)));
    // threshold > 1 keeps lit hull paint out of the bloom; only emissive/HDR sources (engines, weapons, windows, sun) glow
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w * Q.bloomScale, h * Q.bloomScale), 0.62, 0.5, 1.0);
    c.addPass(this.bloom);
    c.addPass(new OutputPass());
    this.finish = new ShaderPass(FinishShader);
    this.finish.uniforms.uGrain.value = Q.grain ? 0.03 : 0;
    c.addPass(this.finish);
  }
  setPixelRatio(pr) {
    this.pixelRatio = pr; this.renderer.setPixelRatio(pr);
    if (this.composer) this.composer.setPixelRatio(pr);
    this.resize();
  }
  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    if (this.composer) {
      this.composer.setSize(innerWidth, innerHeight);
      this.bloom.resolution.set(innerWidth * Q.bloomScale, innerHeight * Q.bloomScale);
    }
  }
  /** Hit flash strength 0..1 (adds chromatic aberration for a moment). */
  setHit(v) { if (this.finish) this.finish.uniforms.uHit.value = v; }
  /** Re-entry heating 0..1: warm edge glow and heat shimmer. */
  setHeat(v) { if (this.finish) this.finish.uniforms.uHeat.value = v; }
  render(time) {
    if (this.composer) { this.finish.uniforms.uTime.value = time % 100; this.composer.render(); }
    else if (this.farScene) {
      const r = this.renderer; r.autoClear = false; r.clear();
      r.render(this.farScene, this.farCamera); r.clearDepth(); r.render(this.scene, this.camera);
      r.autoClear = true;
    } else this.renderer.render(this.scene, this.camera);
  }
}
