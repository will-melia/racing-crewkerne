// Smashable scenery: a stretch of fence, a gate or a small wall that lives inside a merged mesh, plus the flying bits when it goes.
//   const ref = panel(first, count, { ax, az, bx, bz, y, h, color, kind });   // first/count = vertex range in the merged geometry
//   c.addSegment(ax, az, bx, bz, 'fence', topY, ref);                         // physics calls ref.hit(vx, vz) once and marks the collider dead
//   ...build the BufferGeometry, then for every ref: ref.geo = geometry;      // so the broken stretch can be folded away
import * as THREE from 'three';

const N = 160, G = 9.81, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();

/** Planks, rails and stones in the air. One pool for the whole game; create it once and call update(dt) every frame. */
export class Debris {
  constructor(scene, world) {
    this.world = world; this.bits = []; this.next = 0;
    const m = this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: .85 }), N); m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    M.makeScale(0, 0, 0); for (let i = 0; i < N; i++) { m.setMatrixAt(i, M); m.setColorAt(i, C.set('#ffffff')); this.bits.push({ life: 0 }); } scene.add(m); Debris.main = this;
  }
  /** One flying box: centre, size [x,y,z], heading, velocity, colour. */
  add(x, y, z, size, yaw, vx, vy, vz, color, life = 4) {
    const i = this.next; this.next = (i + 1) % N; const r = Math.random; Object.assign(this.bits[i], { x, y, z, size, yaw, p: 0, q: 0, vx, vy, vz, wy: (r() - .5) * 9, wp: (r() - .5) * 13, wq: (r() - .5) * 13, life, g: this.world.heightAt(x, z) }); this.mesh.setColorAt(i, C.set(color)); this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    let any = false; for (let i = 0; i < N; i++) { const b = this.bits[i]; if (b.life <= 0) continue; any = true; b.life -= dt; b.vy -= G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const lo = b.g + Math.min(...b.size) / 2;
      if (b.y < lo) { b.y = lo; b.vy = Math.abs(b.vy) > 1.5 ? -b.vy * .3 : 0; b.vx *= .55; b.vz *= .55; b.wy *= .5; b.wp *= .35; b.wq *= .35; b.g = this.world.heightAt(b.x, b.z); } b.yaw += b.wy * dt; b.p += b.wp * dt; b.q += b.wq * dt; const k = b.life > .5 ? 1 : Math.max(0, b.life * 2);
      M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.p, b.yaw, b.q)), S.set(...b.size).multiplyScalar(k)); this.mesh.setMatrixAt(i, M); } if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const b of this.bits) b.life = Math.min(b.life, .01); }
}

/** kind: 'rail' post and rail · 'panel' close boards · 'gate' · 'metal' field gate · 'wall' loose stones · 'hedge' twigs */
export function panel(first, count, { ax, az, bx, bz, y, h = 1.1, color = '#8d7a5e', kind = 'rail', onBreak = null }) {
  return { soft: kind === 'hedge', geo: null, first, count, broken: false, hit(vx = 0, vz = 0) {
    if (this.broken) return; this.broken = true; const g = this.geo; onBreak?.();
    if (g) { const p = g.attributes.position, x = p.getX(first), z = p.getZ(first); for (let i = first; i < first + count; i++) p.setXYZ(i, x, y - 3, z); p.addUpdateRange(first * 3, count * 3); p.needsUpdate = true; }
    const D = Debris.main; if (!D) return; const L = Math.hypot(bx - ax, bz - az) || 1, yaw = -Math.atan2(bz - az, bx - ax), v = Math.hypot(vx, vz), n = { rail: 5, panel: 7, gate: 6, metal: 4, wall: 10, hedge: 8 }[kind] || 5, r = Math.random;
    for (let i = 0; i < n; i++) { const t = (i + .5) / n, u = kind === 'rail' || kind === 'metal' ? .5 : t, size = kind === 'wall' ? [.2 + r() * .2, .12 + r() * .12, .18 + r() * .14] : kind === 'hedge' ? [.25 + r() * .3, .03, .03] : kind === 'panel' ? [.14, h * (.5 + r() * .5), .025] : [L * (.35 + r() * .5), .1, .035];
      D.add(ax + (bx - ax) * u, y + h * (kind === 'rail' || kind === 'metal' ? (i + 1) / (n + 1) : .3 + r() * .6), az + (bz - az) * u, size, yaw + (r() - .5) * .5, vx * (.5 + r() * .5) + (r() - .5) * 3, 1 + v * .09 + r() * 2.5, vz * (.5 + r() * .5) + (r() - .5) * 3, color); }
  } };
}
