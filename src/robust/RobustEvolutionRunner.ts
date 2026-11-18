import type { ExperimentConfig, NetworkArchitecture } from '../core/types';
import { SeededRandom } from '../core/Random';
import { createGenome, genomeSize } from '../controllers/NeuralNetwork';
import { cloneConfig } from '../experiments/ExperimentConfig';
import { validateConfig } from '../experiments/ExperimentStorage';
import { rankPopulation, reproduce } from '../evolution/GeneticAlgorithm';
import { evaluateGenome, immutableCopy, validateEvaluationSuite } from './Evaluation';
import type { EnvironmentInstance, RobustChampion, RobustGenerationStats, RobustIndividual } from './types';

export const MAX_ROBUST_HISTORY = 1000;
export const DEFAULT_MAX_TOTAL_EVALUATIONS = 100_000;
export const MAX_TOTAL_EVALUATIONS = 1_000_000;

export class RobustEvolutionRunner {
  readonly config: ExperimentConfig;
  readonly trainingSuite: EnvironmentInstance[];
  readonly architecture: NetworkArchitecture;
  readonly maxTotalEvaluations: number;
  readonly rng: SeededRandom;
  population: RobustIndividual[];
  history: RobustGenerationStats[] = [];
  champion: RobustChampion | null = null;
  generation = 1;
  totalEvaluations = 0;
  totalSteps = 0;

  constructor(config: ExperimentConfig, trainingSuite: readonly EnvironmentInstance[], options: { maxTotalEvaluations?: number } = {}) {
    // Existing validation supplies the robot and genetic limits; robust headless
    // smoke tests additionally allow populations below the browser slider's 20.
    if (!Number.isInteger(config.populationSize) || config.populationSize < 1 || config.populationSize > 200) throw new RangeError('Robust population size must be an integer between 1 and 200.');
    validateConfig({ ...config, populationSize: Math.max(20, config.populationSize) });
    this.config = immutableCopy(cloneConfig(config));
    validateEvaluationSuite(trainingSuite, this.config.robot);
    this.trainingSuite = immutableCopy([...trainingSuite]);
    this.maxTotalEvaluations = options.maxTotalEvaluations ?? DEFAULT_MAX_TOTAL_EVALUATIONS;
    if (!Number.isInteger(this.maxTotalEvaluations) || this.maxTotalEvaluations < 1 || this.maxTotalEvaluations > MAX_TOTAL_EVALUATIONS) throw new RangeError(`Maximum total evaluations must be between 1 and ${MAX_TOTAL_EVALUATIONS}.`);
    if (this.config.populationSize * this.trainingSuite.length > this.maxTotalEvaluations) throw new RangeError('Evaluation budget cannot cover one complete generation.');
    this.rng = new SeededRandom(this.config.seed);
    this.architecture = immutableCopy({ inputs: this.config.robot.lidarCount + 4, hidden: this.config.hiddenSize, outputs: 2 as const });
    this.population = Array.from({ length: this.config.populationSize }, (_, index) => ({
      id: `g1-r${index + 1}`, genome: createGenome(this.architecture, this.rng), result: null,
    }));
  }

  /** Evaluate one complete generation. Validation data never enters this method. */
  runGeneration(): RobustGenerationStats {
    const episodes = this.population.length * this.trainingSuite.length;
    if (this.totalEvaluations + episodes > this.maxTotalEvaluations) throw new RangeError('Maximum total evaluation budget would be exceeded; generation was not started.');
    if (this.population.length !== this.config.populationSize || this.population.some(candidate => candidate.genome.length !== genomeSize(this.architecture) || candidate.genome.some(gene => !Number.isFinite(gene)))) throw new Error('Population contains an invalid candidate genome.');
    const stepsBefore = this.totalSteps;
    for (const candidate of this.population) {
      candidate.result = evaluateGenome(candidate.genome, this.architecture, this.trainingSuite, this.config.robot);
      this.totalEvaluations += candidate.result.results.length;
      this.totalSteps += candidate.result.results.reduce((sum, entry) => sum + entry.result.steps, 0);
    }
    const ranked = rankPopulation(this.population);
    const best = ranked[0];
    const middle = Math.floor(ranked.length / 2);
    const stats: RobustGenerationStats = {
      generation: this.generation, best: best.result!.fitness,
      mean: ranked.reduce((sum, candidate) => sum + candidate.result!.fitness / ranked.length, 0),
      median: ranked.length % 2 ? ranked[middle].result!.fitness : (ranked[middle - 1].result!.fitness + ranked[middle].result!.fitness) / 2,
      worst: ranked[ranked.length - 1].result!.fitness,
      meanSuccessRate: ranked.reduce((sum, candidate) => sum + candidate.result!.successRate / ranked.length, 0),
      evaluatedCandidates: ranked.length, evaluatedEpisodes: episodes, physicalSteps: this.totalSteps - stepsBefore,
    };
    if (!this.champion || best.result!.fitness > this.champion.evaluation.fitness) {
      this.champion = immutableCopy({ id: best.id, genome: best.genome, architecture: this.architecture,
        robot: this.config.robot, generation: this.generation, evaluation: best.result! });
    }
    this.history.push(immutableCopy(stats));
    if (this.history.length > MAX_ROBUST_HISTORY) this.history.splice(0, this.history.length - MAX_ROBUST_HISTORY);
    this.generation++;
    this.population = reproduce(this.population, this.config, this.rng, this.generation);
    return { ...stats };
  }
}
