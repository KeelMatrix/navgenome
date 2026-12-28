import type { Champion, EvolutionSnapshot, ExperimentConfig, GenerationStats, Individual, NetworkArchitecture, World } from '../core/types';
import { SeededRandom } from '../core/Random';
import { Simulation } from '../core/Simulation';
import { NeuralController } from '../controllers/NeuralController';
import { createGenome } from '../controllers/NeuralNetwork';
import { getCourse } from '../environments/Course';
import { validateReachability } from '../environments/Reachability';
import { cloneConfig } from '../experiments/ExperimentConfig';
import { generationMetrics } from '../analytics/Metrics';
import { calculateFitness } from './Fitness';
import { rankPopulation, reproduce } from './GeneticAlgorithm';

export const MAX_HISTORY = 1000;
export const MAX_SNAPSHOT_TRAIL = 128;
const now = (): number => typeof performance !== 'undefined' ? performance.now() : Date.now();

function copyChampion(champion: Champion | null): Champion | null {
  return champion ? { ...champion, genome: champion.genome.slice(), result: { ...champion.result } } : null;
}

export class EvolutionRunner {
  readonly config: ExperimentConfig;
  readonly world: World;
  readonly architecture: NetworkArchitecture;
  readonly rng: SeededRandom;
  population: Individual[];
  simulations: Simulation[] = [];
  history: GenerationStats[] = [];
  champion: Champion | null = null;
  generation = 1;
  episodeStep = 0;
  totalEvaluations = 0;
  totalSteps = 0;
  private generationDurationMs = 0;
  private generationSteps = 0;

  constructor(config: ExperimentConfig, founder?: readonly number[]) {
    this.config = cloneConfig(config);
    if (!Number.isInteger(config.populationSize) || config.populationSize < 1 || config.populationSize > 1000) throw new RangeError('Population size must be an integer between 1 and 1000.');
    if (!Number.isInteger(config.hiddenSize) || config.hiddenSize < 1 || config.hiddenSize > 128) throw new RangeError('Hidden size must be an integer between 1 and 128.');
    if (!Number.isFinite(config.seed)) throw new RangeError('Seed must be finite.');
    if (!Number.isInteger(config.tournamentSize) || config.tournamentSize < 1) throw new RangeError('Tournament size must be a positive integer.');
    for (const key of ['mutationRate', 'eliteFraction', 'crossoverRate'] as const) {
      if (!Number.isFinite(config[key]) || config[key] < 0 || config[key] > 1) throw new RangeError(`${key} must be between 0 and 1.`);
    }
    if (!Number.isFinite(config.mutationSigma) || config.mutationSigma < 0) throw new RangeError('Mutation sigma must be nonnegative.');
    this.rng = new SeededRandom(config.seed);
    this.world = getCourse(config.courseId, config.seed);
    const clearance = validateReachability(this.world, { robotRadius: this.config.robot.radius, safetyMargin: 0, gridSize: 10 });
    if (!clearance.reachable) throw new Error(`Course clearance for radius ${this.config.robot.radius}: ${clearance.reason}.`);
    this.architecture = { inputs: config.robot.lidarCount + 4, hidden: config.hiddenSize, outputs: 2 };
    this.population = Array.from({ length: config.populationSize }, (_, index) => ({
      id: `g1-r${index + 1}`, genome: createGenome(this.architecture, this.rng), result: null,
    }));
    if (founder) this.population[0]!.genome = [...founder];
    this.startGeneration();
  }

  private startGeneration(): void {
    this.episodeStep = 0;
    this.generationSteps = 0;
    this.generationDurationMs = 0;
    // Each robot has its own controller and physics state; all share the same
    // immutable scenario and spawn, with no robot-to-robot interactions.
    this.simulations = this.population.map(individual => new Simulation(
      this.world, this.config.robot, new NeuralController(individual.genome, this.architecture), individual.id,
    ));
  }

  /** Advance every active robot by `steps` fixed physics timesteps. */
  tick(steps = 1): void {
    if (!Number.isInteger(steps) || steps < 0) throw new RangeError('Tick count must be a nonnegative integer.');
    for (let step = 0; step < steps; step++) {
      const started = now();
      for (let index = 0; index < this.simulations.length; index++) {
        const simulation = this.simulations[index];
        if (!simulation.state.done) {
          simulation.step();
          this.totalSteps++;
          this.generationSteps++;
        }
        if (simulation.state.done && this.population[index].result === null) {
          const result = simulation.result();
          result.fitness = calculateFitness(result);
          this.population[index].result = result;
          this.totalEvaluations++;
        }
      }
      this.episodeStep++;
      // Count active evaluation time only: pausing or waiting for a render must
      // not lower the reported simulation throughput.
      this.generationDurationMs += Math.max(0, now() - started);
      if (this.population.every(individual => individual.result !== null)) this.finishGeneration();
    }
  }

  private finishGeneration(): void {
    const stats = generationMetrics(this.population, this.generation, this.generationDurationMs, this.generationSteps);
    this.history.push(stats);
    if (this.history.length > MAX_HISTORY) this.history.splice(0, this.history.length - MAX_HISTORY);
    const best = rankPopulation(this.population)[0];
    if (!this.champion || best.result!.fitness > this.champion.result.fitness) {
      this.champion = { id: best.id, genome: best.genome.slice(), result: { ...best.result! }, generation: this.generation };
    }
    this.generation++;
    this.population = reproduce(this.population, this.config, this.rng, this.generation);
    this.startGeneration();
  }

  /** Return detached, structured-clone-safe data for a worker or renderer. */
  snapshot(): EvolutionSnapshot {
    return {
      generation: this.generation, episodeStep: this.episodeStep,
      evaluated: this.population.filter(individual => individual.result !== null).length,
      populationSize: this.population.length, history: this.history.map(stats => ({ ...stats })),
      champion: copyChampion(this.champion), totalEvaluations: this.totalEvaluations, totalSteps: this.totalSteps,
      robots: this.simulations.map((simulation, index) => {
        const result = this.population[index].result ?? simulation.result();
        const trail = simulation.trail;
        const stride = Math.max(1, Math.ceil(trail.length / MAX_SNAPSHOT_TRAIL));
        return {
          state: { ...simulation.state }, observation: { ...simulation.observation, lidar: simulation.observation.lidar.slice() },
          fitness: result.fitness || calculateFitness(result),
          trail: trail.filter((_, point) => point % stride === 0).slice(-MAX_SNAPSHOT_TRAIL).map(point => ({ ...point })),
        };
      }),
    };
  }
}
