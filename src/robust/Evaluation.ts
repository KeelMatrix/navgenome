import type { NetworkArchitecture, RobotConfig, RobotController } from '../core/types';
import { Simulation } from '../core/Simulation';
import { NeuralController } from '../controllers/NeuralController';
import { calculateFitness } from '../evolution/Fitness';
import { validateRobot } from '../experiments/ExperimentStorage';
import type { AggregateEvaluation, EnvironmentEvaluation, EnvironmentInstance, EvaluationStatistics } from './types';

export const MAX_EVALUATION_ENVIRONMENTS = 32;

/** Freeze a detached copy so neither callers nor controller factories change a suite. */
export function immutableCopy<T>(value: T): T {
  const copy = structuredClone(value);
  const freeze = (item: unknown): void => {
    if (item !== null && typeof item === 'object') {
      for (const nested of Object.values(item)) freeze(nested);
      Object.freeze(item);
    }
  };
  freeze(copy);
  return copy;
}

export function validateEvaluationSuite(suite: readonly EnvironmentInstance[], robot: RobotConfig): void {
  if (suite.length < 1 || suite.length > MAX_EVALUATION_ENVIRONMENTS) throw new RangeError(`Evaluation suite must contain 1–${MAX_EVALUATION_ENVIRONMENTS} environments.`);
  const ids = new Set<string>();
  for (const environment of suite) {
    const id = environment.definition.id;
    if (!id || ids.has(id)) throw new Error('Evaluation environments must have nonempty unique identities.');
    ids.add(id);
    if (!environment.reachable || !Number.isFinite(environment.clearanceRadius) || environment.clearanceRadius < robot.radius) throw new Error(`Environment ${id} lacks a reachable route with the configured robot clearance.`);
    if (environment.definition.kind === 'procedural' && environment.definition.parameters.robotRadius !== robot.radius) throw new Error(`Environment ${id} was generated for a different robot radius.`);
  }
}

function checkedResults(results: readonly EnvironmentEvaluation[]): EnvironmentEvaluation[] {
  if (results.length < 1 || results.length > MAX_EVALUATION_ENVIRONMENTS) throw new RangeError(`Expected 1–${MAX_EVALUATION_ENVIRONMENTS} environment results.`);
  const ids = new Set<string>();
  for (const entry of results) {
    if (!entry.environmentId || ids.has(entry.environmentId)) throw new Error('Environment results must have unique nonempty identities.');
    ids.add(entry.environmentId);
    const result = entry.result;
    const nonnegative = [result.finalDistance, result.minDistance, result.startDistance, result.collisions, result.distanceTraveled,
      result.steps, result.maxSteps, result.stationarySteps, result.checkpointsReached, result.totalCheckpoints, result.energyRemaining, result.energyUsed];
    if (!Number.isFinite(result.fitness) || nonnegative.some(value => !Number.isFinite(value) || value < 0)) throw new Error(`Nonfinite or invalid evaluation for ${entry.environmentId}.`);
    const counters = [result.collisions, result.steps, result.maxSteps, result.stationarySteps, result.checkpointsReached, result.totalCheckpoints];
    if (typeof result.goalReached !== 'boolean' || counters.some(value => !Number.isInteger(value))
      || result.maxSteps < 1 || result.steps > result.maxSteps || result.collisions > result.steps || result.stationarySteps > result.steps
      || result.checkpointsReached > result.totalCheckpoints) throw new Error(`Inconsistent episode counters for ${entry.environmentId}.`);
    if (result.minDistance > Math.min(result.startDistance, result.finalDistance)) throw new Error(`Inconsistent minimum distance for ${entry.environmentId}.`);
    if (result.goalReached ? result.timeToGoal === null || !Number.isFinite(result.timeToGoal) || result.timeToGoal < 0 : result.timeToGoal !== null) throw new Error(`Invalid completion time for ${entry.environmentId}.`);
    if (result.terminationReason !== (result.goalReached ? 'goal' : result.energyRemaining === 0 ? 'battery' : 'step-budget')
      || (result.terminationReason === 'step-budget' && result.steps !== result.maxSteps)) throw new Error('Evaluation requires a completed episode with a consistent termination reason.');
    if (entry.controllerSeed !== undefined && (!Number.isInteger(entry.controllerSeed) || entry.controllerSeed < 0 || entry.controllerSeed > 0xffffffff)) throw new Error('Invalid controller seed.');
  }
  return results.map(entry => ({ ...entry, result: { ...entry.result } }));
}

/** Summary terms are episode-weighted, with null for empty successful/failed groups. */
export function summarizeEvaluations(results: readonly EnvironmentEvaluation[]): EvaluationStatistics {
  return summarizeEpisodes(checkedResults(results));
}

/** Caller has already checked each single-trial suite. Counts refer to episodes. */
export function summarizeEpisodes(checked: readonly EnvironmentEvaluation[]): EvaluationStatistics {
  if (!checked.length) throw new Error('Cannot summarize zero episodes.');
  const scores = checked.map(entry => entry.result.fitness).sort((a, b) => a - b);
  const successful = checked.filter(entry => entry.result.goalReached);
  const failed = checked.filter(entry => !entry.result.goalReached);
  const middle = Math.floor(scores.length / 2);
  const stats: EvaluationStatistics = {
    environmentCount: checked.length, successes: successful.length, successRate: successful.length / checked.length,
    meanFitness: scores.reduce((sum, score) => sum + score / checked.length, 0), worstFitness: scores[0],
    medianFitness: scores.length % 2 ? scores[middle] : scores[middle - 1] / 2 + scores[middle] / 2,
    meanCompletionTime: successful.length ? successful.reduce((sum, entry) => sum + entry.result.timeToGoal! / successful.length, 0) : null,
    meanCollisions: checked.reduce((sum, entry) => sum + entry.result.collisions / checked.length, 0),
    meanFailureDistance: failed.length ? failed.reduce((sum, entry) => sum + entry.result.finalDistance / failed.length, 0) : null,
  };
  if (Object.values(stats).some(value => value !== null && !Number.isFinite(value))) throw new Error('Evaluation statistics overflowed.');
  return stats;
}

/** Robust objective: 70% mean episode fitness + 30% worst episode fitness. */
export function aggregateEvaluation(results: readonly EnvironmentEvaluation[]): AggregateEvaluation {
  const checked = checkedResults(results);
  const stats = summarizeEvaluations(checked);
  const fitness = 0.7 * stats.meanFitness + 0.3 * stats.worstFitness;
  if (!Number.isFinite(fitness)) throw new Error('Aggregate fitness must be finite.');
  return { fitness, meanFitness: stats.meanFitness, worstFitness: stats.worstFitness, medianFitness: stats.medianFitness,
    successRate: stats.successRate, results: checked };
}

/** Run independent real episodes, always using the same suite order and budget. */
export function evaluateController(
  suite: readonly EnvironmentInstance[], robot: RobotConfig,
  factory: (environment: EnvironmentInstance, index: number) => RobotController,
): EnvironmentEvaluation[] {
  const settings = immutableCopy(validateRobot(robot));
  validateEvaluationSuite(suite, settings);
  const immutableSuite = immutableCopy(suite);
  return immutableSuite.map((environment, index) => {
    const simulation = new Simulation(environment.world, settings, factory(environment, index), `evaluation-${index + 1}`);
    while (!simulation.state.done) simulation.step();
    const result = simulation.result();
    result.fitness = calculateFitness(result);
    const entry = { environmentId: environment.definition.id, result };
    checkedResults([entry]);
    return entry;
  });
}

export function evaluateGenome(genome: readonly number[], architecture: NetworkArchitecture, suite: readonly EnvironmentInstance[], robot: RobotConfig): AggregateEvaluation {
  if (architecture.inputs !== robot.lidarCount + 4) throw new Error('Network architecture does not match the configured sensor inputs.');
  return aggregateEvaluation(evaluateController(suite, robot, () => new NeuralController([...genome], architecture)));
}
