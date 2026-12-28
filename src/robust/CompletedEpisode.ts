import type { EvaluationResult, RobotConfig, World } from '../core/types';
import { energyRate } from '../core/Energy';
import { calculateFitness } from '../evolution/Fitness';

export const ENGINE_VERSION = 'navgenome-fixed-step-v4';
export type RecordedEngine = typeof ENGINE_VERSION | 'navgenome-fixed-step-v2';
export function isRecordedEngine(value: unknown): value is RecordedEngine {
  return value === ENGINE_VERSION || value === 'navgenome-fixed-step-v2';
}

function number(value: unknown, label: string, max: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max || (integer && !Number.isInteger(value))) {
    throw new Error('Invalid episode ' + label + '.');
  }
  return value;
}

/** Both portable report formats admit only complete episodes on the stated world and robot. */
export function parseCompletedEpisode(value: unknown, world: World, robot: RobotConfig): EvaluationResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an episode result.');
  const raw = value as Record<string, unknown>;
  const steps = number(raw.steps, 'steps', robot.maxSteps, true);
  if (raw.maxSteps !== robot.maxSteps) throw new Error('Invalid episode budget.');
  if (raw.totalCheckpoints !== world.checkpoints.length) throw new Error('Invalid episode checkpoint count.');
  const diagonal = Math.hypot(world.width, world.height);
  const finalDistance = number(raw.finalDistance, 'final distance', diagonal);
  const startDistance = number(raw.startDistance, 'start distance', diagonal);
  const minDistance = number(raw.minDistance, 'minimum distance', diagonal);
  if (Math.abs(startDistance - Math.hypot(world.goal.x - world.spawn.x, world.goal.y - world.spawn.y)) > 1e-9
    || minDistance > Math.min(startDistance, finalDistance)) throw new Error('Invalid episode distances.');
  const goalReached = finalDistance <= world.goal.radius;
  const timeToGoal = goalReached ? steps * robot.fixedDt : null;
  const energyRemaining = number(raw.energyRemaining, 'remaining energy', robot.batteryCapacity);
  const energyUsed = number(raw.energyUsed, 'consumed energy', robot.batteryCapacity);
  const terminationReason = goalReached ? 'goal' : energyRemaining === 0 ? 'battery' : steps === robot.maxSteps ? 'step-budget' : null;
  if (!terminationReason || raw.terminationReason !== terminationReason || raw.goalReached !== goalReached || raw.timeToGoal !== timeToGoal) {
    throw new Error('Inconsistent episode termination or completion time.');
  }
  // Repeated subtractions can accumulate at most one capacity-sized rounding unit per step.
  const slack = Number.EPSILON * robot.batteryCapacity * (steps + 1) * 2;
  const elapsed = steps * robot.fixedDt;
  const idleRate = energyRate(robot, 0, 0);
  const idleDrawBeforeLastStep = Math.max(0, steps - 1) * robot.fixedDt * idleRate;
  if (idleDrawBeforeLastStep > robot.batteryCapacity + slack
    || energyUsed !== robot.batteryCapacity - energyRemaining
    || energyUsed < Math.min(robot.batteryCapacity, elapsed * idleRate) - slack
    || energyUsed > elapsed * energyRate(robot, 1, 1) + slack) throw new Error('Invalid episode energy balance.');
  if (typeof raw.fitness !== 'number' || !Number.isFinite(raw.fitness)) throw new Error('Invalid episode fitness.');
  const result: EvaluationResult = {
    goalReached, timeToGoal, finalDistance, minDistance, startDistance, terminationReason, energyRemaining, energyUsed,
    collisions: number(raw.collisions, 'collisions', steps, true),
    distanceTraveled: number(raw.distanceTraveled, 'travel distance', robot.maxWheelSpeed * elapsed + 1e-7),
    steps, maxSteps: robot.maxSteps, stationarySteps: number(raw.stationarySteps, 'stationary steps', steps, true),
    checkpointsReached: number(raw.checkpointsReached, 'checkpoints reached', world.checkpoints.length, true),
    totalCheckpoints: world.checkpoints.length, fitness: raw.fitness,
  };
  if (Object.keys(raw).length !== Object.keys(result).length) throw new Error('Unexpected episode result fields.');
  if (Math.abs(calculateFitness(result) - result.fitness) > 1e-9) throw new Error('Episode fitness does not match the shared fitness function.');
  return result;
}
