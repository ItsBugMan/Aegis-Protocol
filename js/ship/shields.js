import * as THREE from 'three';

export const FACINGS = ['fore', 'stbd', 'aft', 'port'];
export const FACING_NAME = { fore: 'FORE', stbd: 'STARBOARD', aft: 'AFT', port: 'PORT' };

/**
 * Four directional shield facings. Damage to a facing is reduced by SHD-driven mitigation;
 * anything that gets through an empty facing hits the hull. Each facing regenerates after
 * `delay` seconds without being hit, scaled by the SHD multiplier. SHD overcharge = full barrier.
 */
export class ShieldSystem {
  constructor(cfg) {
    this.cfg = cfg; this.max = { ...cfg.max }; this.val = {}; this.since = {};
    this.reset();
  }
  reset() { for (const f of FACINGS) { this.val[f] = this.max[f]; this.since[f] = 99; } }
  /** Facing hit for a point in ship-local space (forward -Z, starboard +X). */
  static facingFor(local) {
    const a = Math.atan2(local.x, -local.z);
    if (Math.abs(a) <= Math.PI / 4) return 'fore';
    if (Math.abs(a) >= (3 * Math.PI) / 4) return 'aft';
    return a > 0 ? 'stbd' : 'port';
  }
  frac(f) { return this.val[f] / this.max[f]; }
  minFrac() { let m = 1; for (const f of FACINGS) m = Math.min(m, this.frac(f)); return m; }
  absorb(facing, dmg, mitigation, barrier) {
    this.since[facing] = 0;
    if (barrier) return { facing, shieldDmg: dmg, hullDmg: 0, barrier: true, broke: false };
    const eff = dmg * (1 - mitigation);
    const v = this.val[facing];
    if (v >= eff) { this.val[facing] = v - eff; return { facing, shieldDmg: eff, hullDmg: 0, barrier: false, broke: false }; }
    this.val[facing] = 0;
    const leftover = (eff - v) / (1 - mitigation);   // mitigation only protects the shield portion
    return { facing, shieldDmg: v, hullDmg: leftover, barrier: false, broke: v > 0 };
  }
  /** Spread `amount` evenly over all facings (capped). */
  add(amount) { for (const f of FACINGS) this.val[f] = Math.min(this.max[f], this.val[f] + amount / 4); }
  /** Pull up to `amount` out of all facings; returns what was taken. Interrupts regen. */
  drain(amount) {
    let got = 0;
    for (const f of FACINGS) { const take = Math.min(this.val[f], amount / 4); this.val[f] -= take; got += take; this.since[f] = 0; }
    return got;
  }
  restore(frac) { for (const f of FACINGS) this.val[f] = Math.min(this.max[f], this.val[f] + this.max[f] * frac); }
  update(dt, shdMul) {
    for (const f of FACINGS) {
      this.since[f] += dt;
      if (this.since[f] > this.cfg.delay) this.val[f] = Math.min(this.max[f], this.val[f] + this.cfg.regen * shdMul * dt);
    }
  }
}

/** Ellipsoid shield bubble with up to 4 impact flashes + overcharge barrier glow. */
export function makeShieldBubble(bubbleCfg, color) {
  const hits = [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, 9));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uStrength: { value: 0 }, uHits: { value: hits },
      uColor: { value: new THREE.Color(color[0], color[1], color[2]) },
    },
    vertexShader: `varying vec3 vN; varying vec3 vW; varying vec3 vP;
      void main(){ vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz;
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uTime; uniform float uStrength; uniform vec3 uColor; uniform vec4 uHits[4];
      varying vec3 vN; varying vec3 vW; varying vec3 vP;
      void main(){
        vec3 v=normalize(cameraPosition-vW); float f=pow(1.0-abs(dot(vN,v)),2.2);
        float hex=abs(sin(vP.x*9.0+uTime*1.5)*sin(vP.y*9.0)*sin(vP.z*9.0-uTime));
        float band=smoothstep(0.92,1.0,sin(vP.z*3.0-uTime*4.0));
        float a=(f*0.85+hex*f*0.35+band*0.25+0.025)*uStrength;
        vec3 p=normalize(vP);
        for(int i=0;i<4;i++){
          float age=uHits[i].w;
          if(age<1.0){
            float d=distance(p,uHits[i].xyz);
            float ring=smoothstep(0.08,0.0,abs(d-age*0.7))*(1.0-age);
            float core=smoothstep(0.5,0.0,d)*(1.0-age)*(1.0-age);
            a+=ring*1.2+core*(0.6+hex*0.8);
          }
        }
        gl_FragColor=vec4(uColor,a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
  m.scale.fromArray(bubbleCfg.scale); m.position.fromArray(bubbleCfg.offset); m.renderOrder = 5;
  m.userData.hitIdx = 0;
  return m;
}
