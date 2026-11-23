import { ENGINE_VERSION } from '../robust/CompletedEpisode';
import { Simulation } from '../core/Simulation';
import type { EvaluationResult, RobotConfig, RobotSnapshot } from '../core/types';
import { NeuralController } from '../controllers/NeuralController';
import { RandomController } from '../controllers/RandomController';
import { ReactiveController } from '../controllers/ReactiveController';
import { instantiateEnvironment } from '../environments/ProceduralCourse';
import { calculateFitness } from '../evolution/Fitness';
import { DEFAULT_ROBOT } from '../experiments/ExperimentConfig';
import { parseController, validateRobot, type ControllerFile } from '../experiments/ExperimentStorage';
import { immutableCopy, validateEvaluationSuite } from '../robust/Evaluation';
import type { EnvironmentInstance } from '../robust/types';

export type PolicyId = 'champion' | 'reactive' | 'random';
export interface TransferPolicySnapshot {
  id: PolicyId;
  label: string;
  robot: RobotSnapshot;
  result: EvaluationResult;
  diagnosis: string;
}
export interface TransferComparisonReport {
  format: 'navgenome-transfer-comparison';
  version: 2;
  engine: typeof ENGINE_VERSION;
  environment: EnvironmentInstance;
  robotConfig: RobotConfig;
  randomSeed: number;
  controller: ControllerFile | null;
  complete: boolean;
  steps: number;
  results: { id: PolicyId; label: string; complete: boolean; result: EvaluationResult; diagnosis: string }[];
}

/** ASCII TRNS: a separate deterministic domain from the environment and GA seeds. */
const RANDOM_SEED_DOMAIN = 0x54524e53;
interface PolicyEpisode { id: PolicyId; label: string; simulation: Simulation }

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false;
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index] && sameJsonValue(leftRecord[key], rightRecord[key]));
}

function measuredDiagnosis(result: EvaluationResult, complete: boolean): string {
  if (result.goalReached) return `Goal reached in ${result.timeToGoal!.toFixed(2)} s; ${result.collisions} collision steps and ${result.stationarySteps} stationary steps.`;
  if (!complete) return `In progress: ${result.steps}/${result.maxSteps} steps, ${result.collisions} collision steps, ${result.stationarySteps} stationary steps. Score is provisional.`;
  const exhausted = result.terminationReason === 'battery' ? 'Battery depleted' : 'Step budget exhausted';
  return `${exhausted}. The goal remains ${result.finalDistance.toFixed(1)} units away. ${result.collisions} collision steps and ${result.stationarySteps} stationary steps.`;
}

/** Independent episodes share one world and fixed-step budget; robots do not collide with each other. */
export class TransferSession {
  readonly environment: EnvironmentInstance;
  readonly robotConfig: RobotConfig;
  readonly randomSeed: number;
  private readonly controller: ControllerFile | null;
  private readonly episodes: PolicyEpisode[];
  private logicalSteps = 0;

  constructor(environment: EnvironmentInstance, controller: ControllerFile | null, fallbackRobot: RobotConfig = DEFAULT_ROBOT, actionSeed?: number) {
    this.controller = controller === null ? null : immutableCopy(parseController(controller));
    this.robotConfig = immutableCopy(validateRobot(this.controller?.robot ?? fallbackRobot));
    const reconstructed = instantiateEnvironment(environment.definition, this.robotConfig.radius);
    if (!sameJsonValue(environment, reconstructed)) throw new Error('Transfer environment geometry or metadata does not match its reproducible definition and robot clearance.');
    this.environment = immutableCopy(reconstructed);
    validateEvaluationSuite([this.environment], this.robotConfig);
    if (actionSeed !== undefined && (!Number.isInteger(actionSeed) || actionSeed < 0 || actionSeed > 0xffffffff)) {
      throw new Error('Random action seed must be an unsigned 32-bit integer.');
    }
    this.randomSeed = actionSeed ?? ((this.environment.definition.seed ^ RANDOM_SEED_DOMAIN) >>> 0);
    this.episodes = [];
    if (this.controller) {
      this.episodes.push({ id: 'champion', label: 'Champion', simulation: new Simulation(this.environment.world, this.robotConfig, new NeuralController(this.controller.genome, this.controller.architecture), 'champion') });
    }
    this.episodes.push(
      { id: 'reactive', label: 'Reactive baseline', simulation: new Simulation(this.environment.world, this.robotConfig, new ReactiveController(), 'reactive') },
      { id: 'random', label: 'Random baseline', simulation: new Simulation(this.environment.world, this.robotConfig, new RandomController(this.randomSeed), 'random') },
    );
  }

  get done(): boolean { return this.episodes.every(episode => episode.simulation.state.done); }
  get steps(): number { return this.logicalSteps; }

  /** Counts are logical ticks, each advancing every unfinished policy exactly once. */
  step(count = 1): void {
    if (!Number.isInteger(count) || count < 0 || count > 1000) throw new RangeError('Transfer step count must be an integer between 0 and 1000.');
    for (let tick = 0; tick < count && !this.done; tick++) {
      for (const episode of this.episodes) if (!episode.simulation.state.done) episode.simulation.step();
      this.logicalSteps++;
    }
  }

  snapshot(): TransferPolicySnapshot[] {
    return this.episodes.map(({ id, label, simulation }) => {
      const result = simulation.result();
      result.fitness = calculateFitness(result);
      return {
        id, label, result, diagnosis: measuredDiagnosis(result, simulation.state.done),
        robot: { state: { ...simulation.state }, observation: { ...simulation.observation, lidar: [...simulation.observation.lidar] }, fitness: result.fitness, trail: simulation.trail.map(point => ({ ...point })) },
      };
    });
  }

  outcomes(): TransferComparisonReport['results'] {
    return this.episodes.map(({ id, label, simulation }) => {
      const result = simulation.result();
      result.fitness = calculateFitness(result);
      return { id, label, complete: simulation.state.done, result, diagnosis: measuredDiagnosis(result, simulation.state.done) };
    });
  }

  /** Results describe the current observations; incomplete comparisons are explicit. */
  report(): TransferComparisonReport {
    return {
      format: 'navgenome-transfer-comparison', version: 2, engine: ENGINE_VERSION,
      environment: structuredClone(this.environment), robotConfig: { ...this.robotConfig }, randomSeed: this.randomSeed,
      controller: this.controller ? structuredClone(this.controller) : null,
      complete: this.done, steps: this.steps,
      results: this.outcomes(),
    };
  }
}
