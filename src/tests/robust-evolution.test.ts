import { describe, expect, it } from 'vitest';
import type { EvaluationResult, ExperimentConfig, RobotController } from '../core/types';
import { SeededRandom } from '../core/Random';
import { Simulation } from '../core/Simulation';
import { NeuralController } from '../controllers/NeuralController';
import { RandomController } from '../controllers/RandomController';
import { ReactiveController } from '../controllers/ReactiveController';
import { createGenome } from '../controllers/NeuralNetwork';
import { getCourse } from '../environments/Course';
import { createProceduralDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { calculateFitness } from '../evolution/Fitness';
import { MAX_WEIGHT, rankPopulation, reproduce, selectTournament } from '../evolution/GeneticAlgorithm';
import { aggregateEvaluation, evaluateController, evaluateGenome, summarizeEvaluations } from '../robust/Evaluation';
import { RobustEvolutionRunner } from '../robust/RobustEvolutionRunner';
import type { BuiltinCourseId, EnvironmentEvaluation, EnvironmentInstance, RobustIndividual } from '../robust/types';

function environment(family: BuiltinCourseId, seed: number): EnvironmentInstance {
  return { definition: { kind: 'builtin', family, seed, id: `builtin-v1:${family}:${seed}`, generatorVersion: 'builtin-v1' },
    world: getCourse(family, seed), attempts: 1, clearanceRadius: 13, reachable: true };
}
const suite = (): EnvironmentInstance[] => [environment('open-field', 42), environment('slalom', 43)];
const config = (seed = 42): ExperimentConfig => ({ ...DEFAULT_CONFIG, seed, populationSize: 4, hiddenSize: 5, robot: { ...DEFAULT_CONFIG.robot, maxSteps: 60 } });
const episode = (fitness: number, changes: Partial<EvaluationResult> = {}): EvaluationResult => ({
  goalReached: false, timeToGoal: null, finalDistance: 100, minDistance: 100, startDistance: 100,
  collisions: 0, distanceTraveled: 0, steps: 60, maxSteps: 60, stationarySteps: 60,
  checkpointsReached: 0, totalCheckpoints: 0, energyRemaining: 98, energyUsed: 2,
  terminationReason: changes.goalReached ? 'goal' : 'step-budget', fitness, ...changes,
});
const evaluations = (...scores: number[]): EnvironmentEvaluation[] => scores.map((score, index) => ({ environmentId: `environment-${index}`, result: episode(score) }));

describe('robust aggregate objective', () => {
  it('calculates 0.7 mean + 0.3 worst and retains detached real episode results', () => {
    const results = evaluations(100, 200, -50, 150);
    const aggregate = aggregateEvaluation(results);
    expect(aggregate).toMatchObject({ fitness: 55, meanFitness: 100, worstFitness: -50, medianFitness: 125, successRate: 0 });
    expect(aggregate.results).toEqual(results);
    aggregate.results[0].result.fitness = 999;
    expect(results[0].result.fitness).toBe(100);
  });

  it('ranks a generalist over a specialist with a catastrophic failed environment', () => {
    const population: RobustIndividual[] = [
      { id: 'specialist', genome: [0, 1], result: aggregateEvaluation(evaluations(1300, -500)) },
      { id: 'generalist', genome: [1, 0], result: aggregateEvaluation(evaluations(350, 350)) },
    ];
    expect(population[0].result!.meanFitness).toBeGreaterThan(population[1].result!.meanFitness);
    expect(rankPopulation(population)[0].id).toBe('generalist');
    expect(selectTournament(population, 100, new SeededRandom(1)).id).toBe('generalist');
    const children = reproduce(population, DEFAULT_CONFIG, new SeededRandom(2), 2);
    expect(children[0].genome).toEqual(population[1].genome);
    expect(children.every(child => child.result === null)).toBe(true);
  });

  it('reports successful completion times and failed distances separately', () => {
    const results = evaluations(1100, 1000, 30);
    results[0].result = episode(1100, { goalReached: true, timeToGoal: 3, collisions: 2, stationarySteps: 0 });
    results[1].result = episode(1000, { goalReached: true, timeToGoal: 5, collisions: 1, stationarySteps: 0 });
    results[2].result = episode(30, { finalDistance: 90, minDistance: 90, collisions: 3 });
    expect(summarizeEvaluations(results)).toEqual({ environmentCount: 3, successes: 2, successRate: 2 / 3,
      meanFitness: 710, worstFitness: 30, medianFitness: 1000, meanCompletionTime: 4, meanCollisions: 2, meanFailureDistance: 90 });
    expect(summarizeEvaluations([results[0]]).meanFailureDistance).toBeNull();
    expect(summarizeEvaluations([results[2]]).meanCompletionTime).toBeNull();
  });

  it('rejects empty, duplicate, nonfinite, and inconsistent measurements', () => {
    expect(() => aggregateEvaluation([])).toThrow();
    expect(() => aggregateEvaluation([evaluations(1)[0], evaluations(2)[0]])).toThrow(/unique/);
    for (const value of [NaN, Infinity, -Infinity]) expect(() => aggregateEvaluation(evaluations(value))).toThrow(/Nonfinite/);
    const malformed = evaluations(10);
    malformed[0].result.finalDistance = NaN;
    expect(() => summarizeEvaluations(malformed)).toThrow();
    malformed[0].result = episode(10, { goalReached: true, timeToGoal: null });
    expect(() => summarizeEvaluations(malformed)).toThrow(/completion time/);
    for (const counter of ['collisions', 'stationarySteps', 'checkpointsReached', 'totalCheckpoints'] as const) {
      malformed[0].result = episode(10, { [counter]: 0.5 });
      expect(() => summarizeEvaluations(malformed)).toThrow(/counters/);
    }
    malformed[0].result = episode(10, { finalDistance: 50, minDistance: 60 });
    expect(() => summarizeEvaluations(malformed)).toThrow(/minimum distance/);
  });
});

describe('shared multi-environment evaluation', () => {
  it('matches direct simulation for every recorded environment', () => {
    const settings = config();
    const environments = suite();
    const architecture = { inputs: settings.robot.lidarCount + 4, hidden: settings.hiddenSize, outputs: 2 as const };
    const genome = createGenome(architecture, new SeededRandom(9));
    const evaluated = evaluateGenome(genome, architecture, environments, settings.robot);
    expect(evaluated.results.map(entry => entry.environmentId)).toEqual(environments.map(entry => entry.definition.id));
    for (let index = 0; index < environments.length; index++) {
      const simulation = new Simulation(environments[index].world, settings.robot, new NeuralController(genome, architecture));
      while (!simulation.state.done) simulation.step();
      const actual = simulation.result();
      actual.fitness = calculateFitness(actual);
      expect(evaluated.results[index].result).toEqual(actual);
    }
  });

  it('supplies identical immutable environments and budgets to independent controllers', () => {
    const environments = suite();
    const before = structuredClone(environments);
    const seen: string[] = [];
    const controller: RobotController = { reset() {}, act: () => ({ leftWheel: 0, rightWheel: 0 }) };
    const results = evaluateController(environments, config().robot, (entry, index) => {
      seen.push(entry.definition.id);
      expect(Object.isFrozen(entry.world)).toBe(true);
      expect(Object.isFrozen(entry.world.obstacles)).toBe(true);
      expect(entry).toEqual(environments[index]);
      return controller;
    });
    expect(seen).toEqual(environments.map(entry => entry.definition.id));
    expect(results.every(entry => entry.result.steps === 60 && entry.result.maxSteps === 60 && entry.result.fitness === -100)).toBe(true);
    expect(environments).toEqual(before);
  });

  it('rejects duplicate, empty, and unsafe suites before controller evaluation', () => {
    const environments = suite();
    const factory = () => new ReactiveController();
    expect(() => evaluateController([], config().robot, factory)).toThrow();
    expect(() => evaluateController([environments[0], environments[0]], config().robot, factory)).toThrow(/unique/);
    environments[0].clearanceRadius = 5;
    expect(() => evaluateController(environments, config().robot, factory)).toThrow(/clearance/);
    const mismatched = instantiateEnvironment(createProceduralDefinition(87, 'easy', { robotRadius: 10 }));
    expect(() => evaluateController([mismatched], config().robot, factory)).toThrow(/different robot radius/);
  });
});

describe('robust evolution integration', () => {
  it('trains across generated and fixed worlds, then evaluates an unseen procedural layout', () => {
    const training = [...suite(), instantiateEnvironment(createProceduralDefinition(1042, 'medium'))];
    const runner = new RobustEvolutionRunner(config(14), training);
    runner.runGeneration();
    runner.runGeneration();
    expect(runner.totalEvaluations).toBe(24);
    expect(runner.champion!.evaluation.results.map(entry => entry.environmentId)).toEqual(training.map(entry => entry.definition.id));
    const unseen = instantiateEnvironment(createProceduralDefinition(9001, 'medium'));
    expect(training.every(entry => entry.definition.seed !== unseen.definition.seed)).toBe(true);
    const validation = evaluateGenome(runner.champion!.genome, runner.architecture, [unseen], runner.config.robot);
    expect(validation.results[0].result.steps).toBe(60);
    expect(Number.isFinite(validation.fitness)).toBe(true);
  });

  it('evaluates the entire common suite, ranks actual aggregate results, preserves elite, and counts episode steps', () => {
    const runner = new RobustEvolutionRunner(config(), suite());
    const actual = runner.population.map(candidate => ({ ...candidate, result: evaluateGenome(candidate.genome, runner.architecture, runner.trainingSuite, runner.config.robot) }));
    const best = rankPopulation(actual)[0];
    const stats = runner.runGeneration();
    expect(stats.best).toBe(best.result.fitness);
    expect(stats.mean).toBeCloseTo(actual.reduce((sum, candidate) => sum + candidate.result.fitness, 0) / 4, 12);
    expect(stats).toMatchObject({ generation: 1, evaluatedCandidates: 4, evaluatedEpisodes: 8, physicalSteps: 480 });
    expect(runner.population[0].genome).toEqual(best.genome);
    expect(runner.champion!.evaluation).toEqual(best.result);
    expect(runner.totalEvaluations).toBe(8);
    expect(runner.totalSteps).toBe(480);
    expect(runner.generation).toBe(2);
    runner.runGeneration();
    expect(runner.population).toHaveLength(4);
    expect(runner.population.every(candidate => candidate.result === null && candidate.genome.every(weight => Number.isFinite(weight) && Math.abs(weight) <= MAX_WEIGHT))).toBe(true);
    expect(runner.totalEvaluations).toBe(16);
    expect(runner.totalSteps).toBe(960);
    expect(runner.champion!.evaluation.fitness).toBe(Math.max(...runner.history.map(generation => generation.best)));
  });

  it('reproduces two complete runs with the same genetic seed and environments', () => {
    const a = new RobustEvolutionRunner(config(7), suite());
    const b = new RobustEvolutionRunner(config(7), suite());
    for (let generation = 0; generation < 2; generation++) {
      expect(a.runGeneration()).toEqual(b.runGeneration());
    }
    expect(a.champion).toEqual(b.champion);
    expect(a.population).toEqual(b.population);
    expect(a.rng.getState()).toBe(b.rng.getState());
  });

  it('keeps an existing champion on tied aggregate fitness', () => {
    const runner = new RobustEvolutionRunner({ ...config(), mutationRate: 0, crossoverRate: 0, populationSize: 1 }, suite());
    runner.runGeneration();
    const champion = runner.champion;
    runner.runGeneration();
    expect(runner.champion).toBe(champion);
    expect(runner.champion!.generation).toBe(1);
  });

  it('isolates configuration and environment definitions from subsequent caller mutations', () => {
    const settings = config();
    const environments = suite();
    const runner = new RobustEvolutionRunner(settings, environments);
    settings.robot.maxSteps = 120;
    environments[0].world.spawn.x += 20;
    expect(runner.config.robot.maxSteps).toBe(60);
    expect(runner.trainingSuite[0].world.spawn.x).not.toBe(environments[0].world.spawn.x);
    expect(Object.isFrozen(runner.config.robot)).toBe(true);
    expect(Object.isFrozen(runner.trainingSuite[0].world.spawn)).toBe(true);
  });

  it('rejects a generation exceeding the total budget before advancing any state', () => {
    expect(() => new RobustEvolutionRunner(config(), suite(), { maxTotalEvaluations: 7 })).toThrow(/one complete generation/);
    const runner = new RobustEvolutionRunner(config(), suite(), { maxTotalEvaluations: 8 });
    runner.runGeneration();
    const champion = runner.champion;
    const population = structuredClone(runner.population);
    const rngState = runner.rng.getState();
    expect(() => runner.runGeneration()).toThrow(/budget/);
    expect(runner.totalEvaluations).toBe(8);
    expect(runner.totalSteps).toBe(480);
    expect(runner.population).toEqual(population);
    expect(runner.champion).toBe(champion);
    expect(runner.rng.getState()).toBe(rngState);
  });

  it('validates separately on unseen environments without changing the champion or genetic state', () => {
    const runner = new RobustEvolutionRunner(config(11), suite());
    runner.runGeneration();
    runner.runGeneration();
    const championBefore = structuredClone(runner.champion!);
    const stateBefore = { rng: runner.rng.getState(), episodes: runner.totalEvaluations, steps: runner.totalSteps, history: structuredClone(runner.history) };
    const unseen = [environment('slalom', 500), environment('maze', 501)];
    expect(unseen.every(entry => !runner.trainingSuite.some(training => training.definition.id === entry.definition.id))).toBe(true);
    const first = evaluateGenome(runner.champion!.genome, runner.architecture, unseen, runner.config.robot);
    expect(evaluateGenome(runner.champion!.genome, runner.architecture, unseen, runner.config.robot)).toEqual(first);
    const randomA = evaluateController(unseen, runner.config.robot, (entry, index) => new RandomController(entry.definition.seed + index));
    const randomB = evaluateController(unseen, runner.config.robot, (entry, index) => new RandomController(entry.definition.seed + index));
    expect(randomA).toEqual(randomB);
    const reactive = evaluateController(unseen, runner.config.robot, () => new ReactiveController());
    expect([...first.results, ...randomA, ...reactive].every(entry => entry.result.maxSteps === 60)).toBe(true);
    expect(runner.champion).toEqual(championBefore);
    expect({ rng: runner.rng.getState(), episodes: runner.totalEvaluations, steps: runner.totalSteps, history: runner.history }).toEqual(stateBefore);
  });
});
