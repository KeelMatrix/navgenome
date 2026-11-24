import type { MissionReport } from '../missions/MissionRunner';
import { missionStartingEnergy } from '../missions/MissionRunner';

export const MISSION_TRAINING_FITNESS_VERSION = 1;
const unitFraction = (value: number) => Math.max(0, Math.min(1, value));

/** A terminal position is compared to this stage's nominal start, not to an
 * earlier goal or a cumulative minimum. Loops, wheel effort and trail length
 * cannot accumulate shaping credit. Only uninterrupted current dwell counts. */
export function missionTrainingFitness(report: MissionReport): number {
  const { status, deployment, measurements, summary } = report;
  if (status !== 'completed' && status !== 'failed') throw new Error('Fitness requires a terminal measured mission.');
  const { plan } = deployment;
  if (status === 'completed') {
    return 1000 + 50 * unitFraction(measurements.energyRemaining / missionStartingEnergy(deployment))
      + 50 * unitFraction(1 - measurements.steps / plan.maxSteps);
  }
  const completed = summary.completedObjectives;
  const active = plan.objectives[completed];
  if (!active) throw new Error('Failed mission must have an unfinished objective.');
  const origin = completed === 0 ? plan.world.spawn : plan.objectives[completed - 1].region;
  const target = active.region;
  const initialGap = Math.max(1, Math.hypot(origin.x - target.x, origin.y - target.y) - target.radius);
  const remainingGap = Math.max(0, Math.hypot(measurements.x - target.x, measurements.y - target.y) - target.radius);
  const approach = unitFraction(1 - remainingGap / initialGap);
  const dwell = active.kind === 'inspect' ? unitFraction(measurements.dwellTicks / active.dwellTicks) : 0;
  return 800 * (completed + 0.8 * approach + 0.15 * dwell) / plan.objectives.length;
}

/** One more completed mission always outranks any difference of mean shaping
 * or efficiency on the same suite. Strict ties keep the earliest candidate. */
export function candidateFitness(cases: readonly MissionReport[]): number {
  if (!cases.length) throw new Error('Candidates need at least one completed case.');
  return 2000 * cases.filter(c => c.status === 'completed').length
    + cases.reduce((sum, c) => sum + missionTrainingFitness(c), 0) / cases.length;
}
