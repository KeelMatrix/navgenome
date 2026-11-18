import type { EvaluationResult } from '../core/types';

const clamp = (value: number, min = 0, max = 1): number => Math.min(max, Math.max(min, value));

/**
 * All terms are normalized by episode budget or initial goal distance.
 * Success is always worth at least 780, while a failed attempt scores at most
 * 650. Final progress carries more weight than temporary proximity; distance
 * traveled never earns points. Idling, collisions, and excess travel cost points.
 * A corrupted measurement gets the worst valid score, never NaN or Infinity.
 */
export function calculateFitness(result: EvaluationResult): number {
  const measurements = [result.finalDistance, result.minDistance, result.startDistance,
    result.collisions, result.distanceTraveled, result.steps, result.maxSteps,
    result.stationarySteps, result.checkpointsReached, result.totalCheckpoints];
  if (measurements.some(value => !Number.isFinite(value) || value < 0) || result.maxSteps <= 0) return -1000;

  const distanceScale = Math.max(result.startDistance, 1);
  const steps = Math.max(result.steps, 1);
  const finalProgress = clamp((result.startDistance - result.finalDistance) / distanceScale, -1, 1);
  const closestProgress = clamp((result.startDistance - result.minDistance) / distanceScale);
  const checkpoints = result.totalCheckpoints > 0 ? clamp(result.checkpointsReached / result.totalCheckpoints) : 0;
  const collisions = clamp(result.collisions / steps);
  const idle = clamp(result.stationarySteps / steps);
  const excessTravel = clamp(result.distanceTraveled / distanceScale - 1, 0, 4);

  if (result.goalReached) {
    const speed = 1 - clamp(result.steps / result.maxSteps);
    const efficiency = clamp(result.startDistance / Math.max(result.distanceTraveled, distanceScale));
    return 1000 + 200 * speed + 100 * efficiency - 120 * collisions - 100 * idle;
  }
  return 400 * finalProgress + 100 * closestProgress + 150 * checkpoints
    - 120 * collisions - 100 * idle - 20 * excessTravel;
}
