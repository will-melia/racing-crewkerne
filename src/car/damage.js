// Joins physics to looks: every hard knock a Vehicle reports becomes a dent in its model.
// Vehicle calls onDamage(x, y, z, nx, nz, hit, kind): world contact point, normal pointing INTO the car, strength 0..1.
// Model offers dent(lx, ly, lz, lnx, lnz, hit) in its own frame (x right, y up, z back) and repair().
export function wireDamage(vehicle, getModel) {
  vehicle.onDamage = (x, y, z, nx, nz, hit) => { const m = getModel(); if (!m?.dent) return; const sy = Math.sin(vehicle.yaw), cy = Math.cos(vehicle.yaw), dx = x - vehicle.pos.x, dz = z - vehicle.pos.z;
    m.dent(dx * cy + dz * sy, y - vehicle.pos.y, -dx * sy + dz * cy, nx * cy + nz * sy, -nx * sy + nz * cy, hit); };
}
