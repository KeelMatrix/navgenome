import type { RobotConfig, Vec2, World } from '../core/types';

/** Distance along a unit ray to the closest boundary or obstacle surface. */
export function raycast(world: World, origin: Vec2, angle: number, maxRange: number): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let closest = maxRange;
  // The origin is inside the world, so the positive edge distances are exits.
  if (dx > 1e-12) closest = Math.min(closest, (world.width - origin.x) / dx);
  else if (dx < -1e-12) closest = Math.min(closest, -origin.x / dx);
  if (dy > 1e-12) closest = Math.min(closest, (world.height - origin.y) / dy);
  else if (dy < -1e-12) closest = Math.min(closest, -origin.y / dy);

  for (const obstacle of world.obstacles) {
    if (obstacle.kind === 'circle') {
      const ox = origin.x - obstacle.x;
      const oy = origin.y - obstacle.y;
      const c = ox * ox + oy * oy - obstacle.radius * obstacle.radius;
      if (c <= 0) { closest = 0; continue; }
      const projection = ox * dx + oy * dy;
      const discriminant = projection * projection - c;
      if (discriminant < 0) continue;
      const distance = -projection - Math.sqrt(discriminant);
      if (distance >= 0) closest = Math.min(closest, distance);
    } else {
      let near = 0;
      let far = closest;
      if (Math.abs(dx) < 1e-12) {
        if (origin.x < obstacle.x || origin.x > obstacle.x + obstacle.width) continue;
      } else {
        const t1 = (obstacle.x - origin.x) / dx;
        const t2 = (obstacle.x + obstacle.width - origin.x) / dx;
        near = Math.max(near, Math.min(t1, t2));
        far = Math.min(far, Math.max(t1, t2));
      }
      if (Math.abs(dy) < 1e-12) {
        if (origin.y < obstacle.y || origin.y > obstacle.y + obstacle.height) continue;
      } else {
        const t1 = (obstacle.y - origin.y) / dy;
        const t2 = (obstacle.y + obstacle.height - origin.y) / dy;
        near = Math.max(near, Math.min(t1, t2));
        far = Math.min(far, Math.max(t1, t2));
      }
      if (near <= far && far >= 0) closest = Math.min(closest, near);
    }
  }
  return Math.max(0, Math.min(maxRange, closest));
}

/** Partial fans include both edges. A full turn samples each direction once and includes forward. */
export function lidarRayAngle(heading: number, count: number, fov: number, index: number): number {
  if (count === 1) return heading;
  if (fov === 2 * Math.PI) return heading + (index - Math.floor(count / 2)) * fov / count;
  return heading + (index / (count - 1) - 0.5) * fov;
}

export function lidarRayAngles(heading: number, count: number, fov: number): number[] {
  return Array.from({ length: count }, (_, index) => lidarRayAngle(heading, count, fov, index));
}

export function senseLidar(world: World, state: Vec2 & { heading: number }, config: RobotConfig): number[] {
  return lidarRayAngles(state.heading, config.lidarCount, config.lidarFov).map(angle => raycast(world, state, angle, config.lidarRange) / config.lidarRange);
}
