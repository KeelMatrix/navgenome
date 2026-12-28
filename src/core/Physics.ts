import { collides } from './Collision';
import type { RobotAction, RobotConfig, RobotState, World } from './types';

export const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
export function normalizeAngle(angle: number): number {
  return ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
}

/** Canvas coordinates: x right, y down, positive heading turns clockwise. */
export function integratePhysics(state: RobotState, action: RobotAction, world: World, config: RobotConfig): void {
  const left = clamp(Number.isFinite(action.leftWheel) ? action.leftWheel : 0, -1, 1);
  const right = clamp(Number.isFinite(action.rightWheel) ? action.rightWheel : 0, -1, 1);
  const leftSpeed = left * config.maxWheelSpeed;
  const rightSpeed = right * config.maxWheelSpeed;
  const velocity = (leftSpeed + rightSpeed) / 2;
  const angular = clamp((leftSpeed - rightSpeed) / config.wheelbase, -config.maxAngularSpeed, config.maxAngularSpeed);
  // The robot disk cannot cross a thin wall between these samples: travel per
  // sample is less than half its radius, including at large configured speeds.
  const subdivisions = Math.max(1, Math.ceil(Math.abs(velocity * config.fixedDt) / (config.radius * 0.4)), Math.ceil(Math.abs(angular * config.fixedDt) / 0.12));
  const dt = config.fixedDt / subdivisions;
  // Half-angle form of the circular arc. Subtracting nearly equal sine/cosine
  // values and dividing by a tiny yaw rate amplified runtime rounding errors.
  const halfTurn = angular * dt / 2;
  const chord = velocity * dt * (halfTurn === 0 ? 1 : Math.sin(halfTurn) / halfTurn);
  let blocked = false;
  let distance = 0;
  for (let part = 0; part < subdivisions; part++) {
    const heading = state.heading + angular * dt;
    const midpoint = state.heading + halfTurn;
    const dx = chord * Math.cos(midpoint);
    const dy = chord * Math.sin(midpoint);
    const next = { x: state.x + dx, y: state.y + dy };
    if (!collides(world, next, config.radius)) {
      state.x = next.x;
      state.y = next.y;
      distance += Math.hypot(dx, dy);
    } else {
      blocked = true;
    }
    // A disk may still turn while touching an obstacle, allowing it to escape.
    state.heading = normalizeAngle(heading);
  }
  state.leftWheel = left;
  state.rightWheel = right;
  state.linearVelocity = Math.sign(velocity) * distance / config.fixedDt;
  state.angularVelocity = angular;
  state.distanceTraveled += distance;
  if (blocked) state.collisions += 1;
  if (distance < 0.01) state.stationarySteps += 1;
}
