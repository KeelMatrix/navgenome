import { normalizeAngle } from '../core/Physics';
import type { RobotConfig, RobotObservation, RobotState, World } from '../core/types';

export function senseGoal(world: World, state: RobotState, config: RobotConfig): Pick<RobotObservation, 'goalDistance' | 'goalBearing'> {
  if (!config.goalSensing) return { goalDistance: 0, goalBearing: 0 };
  const dx = world.goal.x - state.x;
  const dy = world.goal.y - state.y;
  return {
    goalDistance: Math.min(1, Math.hypot(dx, dy) / Math.hypot(world.width, world.height)),
    goalBearing: normalizeAngle(Math.atan2(dy, dx) - state.heading) / Math.PI,
  };
}
