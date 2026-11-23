import { describe, expect, it, vi } from 'vitest';
import type { EvaluationResult, ExperimentConfig, Individual } from '../core/types';
import { SeededRandom } from '../core/Random';
import { Simulation } from '../core/Simulation';
import { NeuralController } from '../controllers/NeuralController';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { calculateFitness } from '../evolution/Fitness';
import { crossoverGenomes, MAX_WEIGHT, mutateGenome, reproduce, selectTournament } from '../evolution/GeneticAlgorithm';
import { EvolutionRunner, MAX_SNAPSHOT_TRAIL } from '../evolution/EvolutionRunner';
import { generationMetrics } from '../analytics/Metrics';

const result = (changes: Partial<EvaluationResult> = {}): EvaluationResult => ({
  terminationReason: 'step-budget', energyUsed: 10, energyRemaining: 90, goalReached: false, timeToGoal: null, finalDistance: 50, minDistance: 50, startDistance: 100,
  collisions: 0, distanceTraveled: 50, steps: 100, maxSteps: 200, stationarySteps: 0,
  checkpointsReached: 0, totalCheckpoints: 0, fitness: 0, ...changes,
});
const individual = (id: string, fitness: number, genome = [1, 2, 3, 4]): Individual => ({ id, genome, result: result({ fitness }) });
const shortConfig = (seed = 42): ExperimentConfig => ({
  ...DEFAULT_CONFIG, seed, courseId: 'open-field', populationSize: 8, hiddenSize: 5,
  robot: { ...DEFAULT_CONFIG.robot, maxSteps: 90 },
});
const geneticConfig = { mutationRate: 0.5, mutationSigma: 0.2, eliteFraction: 0.25, tournamentSize: 3, crossoverRate: 0.8 };

describe('centralized navigation fitness', () => {
  it('makes even a penalized success outrank the best shaped failure', () => {
    const success = calculateFitness(result({ goalReached: true, finalDistance: 0, minDistance: 0, collisions: 100, stationarySteps: 100, steps: 200, timeToGoal: 3.3 }));
    const failure = calculateFitness(result({ finalDistance: 0, minDistance: 0, checkpointsReached: 4, totalCheckpoints: 4 }));
    expect(success).toBeGreaterThan(failure);
  });

  it('penalizes collisions, excess path length, and standing or spinning in place', () => {
    const moving = calculateFitness(result());
    expect(calculateFitness(result({ collisions: 20 }))).toBeLessThan(moving);
    expect(calculateFitness(result({ distanceTraveled: 400 }))).toBeLessThan(moving);
    expect(calculateFitness(result({ stationarySteps: 50 }))).toBeLessThan(moving);
    expect(calculateFitness(result({ finalDistance: 100, minDistance: 100, distanceTraveled: 0, stationarySteps: 100 }))).toBeLessThan(0);
  });

  it('weights retained progress above a brief approach followed by retreat', () => {
    expect(calculateFitness(result({ finalDistance: 20, minDistance: 20 })))
      .toBeGreaterThan(calculateFitness(result({ finalDistance: 100, minDistance: 20 })));
  });

  it('returns a finite worst score for invalid measurement values', () => {
    for (const value of [NaN, Infinity, -Infinity, -1]) expect(calculateFitness(result({ finalDistance: value }))).toBe(-1000);
    expect(Number.isFinite(calculateFitness(result({ startDistance: 0, finalDistance: 0, minDistance: 0, steps: 0 })))).toBe(true);
  });
});

describe('genetic operators', () => {
  it('tournament returns the best of the actual sampled parents', () => {
    const population = [individual('weak', 1), individual('middle', 4), individual('best', 10)];
    const rng = new SeededRandom(1);
    vi.spyOn(rng, 'int').mockReturnValueOnce(0).mockReturnValueOnce(2).mockReturnValueOnce(1);
    expect(selectTournament(population, 3, rng)).toBe(population[2]);
    expect(() => selectTournament([], 3, rng)).toThrow();
  });

  it('uniform crossover inherits each locus from a parent without mutating either', () => {
    const a = Array.from({ length: 40 }, (_, index) => index);
    const b = a.map(value => -value - 1);
    const crossed = crossoverGenomes(a, b, 1, new SeededRandom(3));
    crossed.forEach((gene, index) => expect([a[index], b[index]]).toContain(gene));
    expect(crossed.some((gene, index) => gene === a[index])).toBe(true);
    expect(crossed.some((gene, index) => gene === b[index])).toBe(true);
    expect(a[1]).toBe(1);
    expect(b[1]).toBe(-2);
    const clone = crossoverGenomes(a, b, 0, new SeededRandom(1));
    expect(clone).toEqual(a);
    expect(clone).not.toBe(a);
    expect(() => crossoverGenomes(a, [], 1, new SeededRandom(1))).toThrow();
  });

  it('Gaussian mutation changes genes, stays finite and bounded, and reproduces from a seed', () => {
    const genome = Array(100).fill(0) as number[];
    const mutated = mutateGenome(genome, 1, 40, new SeededRandom(12));
    expect(mutated.some(gene => gene !== 0)).toBe(true);
    expect(mutated.every(gene => Number.isFinite(gene) && Math.abs(gene) <= MAX_WEIGHT)).toBe(true);
    expect(mutated).toEqual(mutateGenome(genome, 1, 40, new SeededRandom(12)));
    expect(mutateGenome(genome, 0, 40, new SeededRandom(12))).toEqual(genome);
    expect(genome.every(gene => gene === 0)).toBe(true);
  });

  it('preserves elite genome unchanged while reproducing the exact population size', () => {
    const population = [individual('a', 2, [1, 1, 1]), individual('b', 9, [2, 2, 2]), individual('c', 1, [3, 3, 3]), individual('d', 4, [4, 4, 4])];
    const next = reproduce(population, { ...geneticConfig, mutationRate: 1 }, new SeededRandom(21), 2);
    expect(next).toHaveLength(population.length);
    expect(next[0].genome).toEqual(population[1].genome);
    expect(next[0].genome).not.toBe(population[1].genome);
    expect(next.every(candidate => candidate.result === null)).toBe(true);
    expect(new Set(next.map(candidate => candidate.id)).size).toBe(population.length);
  });

  it('keeps at least one elite when the requested elite fraction is zero', () => {
    const population = [individual('a', 1), individual('b', 9, [-2, 0, 2, 1])];
    expect(reproduce(population, { ...geneticConfig, eliteFraction: 0, mutationRate: 1 }, new SeededRandom(2), 2)[0].genome).toEqual(population[1].genome);
  });
});

describe('generation metrics', () => {
  it('calculates statistics from evaluation results', () => {
    const population = [individual('a', 1), individual('b', 2), individual('c', 4), individual('d', 9)];
    population[3].result = result({ fitness: 9, goalReached: true, timeToGoal: 2, collisions: 8 });
    const stats = generationMetrics(population, 3, 100, 400);
    expect(stats).toMatchObject({ generation: 3, best: 9, worst: 1, median: 3, mean: 4, successRate: 0.25, championTime: 2, averageCollisions: 2, evaluated: 4, durationMs: 100, evaluationsPerSecond: 40, stepsPerSecond: 4000 });
  });
});

describe('real multi-generation evolution', () => {
  it('scores completed battery-limited episodes and starts the next generation with full charge', () => {
    const config = shortConfig();
    config.robot.batteryCapacity = .1;
    const runner = new EvolutionRunner(config);
    while (runner.generation === 1) runner.tick();
    expect(runner.champion?.result).toMatchObject({ goalReached: false, terminationReason: 'battery', energyRemaining: 0, energyUsed: .1 });
    expect(runner.totalSteps).toBeLessThan(config.robot.maxSteps * config.populationSize);
    expect(runner.snapshot().robots.every(r => r.state.steps === 0 && r.state.energyUsed === 0 && r.state.energyRemaining === .1)).toBe(true);
  });

  it('evaluates real independent robots, records finite statistics, and preserves the champion', () => {
    const runner = new EvolutionRunner(shortConfig());
    expect(new Set(runner.population.map(candidate => candidate.genome.join(','))).size).toBe(8);
    expect(new Set(runner.simulations.map(simulation => simulation.state)).size).toBe(8);
    runner.tick(90);
    expect(runner.generation).toBe(2);
    expect(runner.history).toHaveLength(1);
    expect(runner.totalEvaluations).toBe(8);
    expect(runner.totalSteps).toBe(720);
    const elite = runner.champion!.genome.slice();
    expect(runner.population[0].genome).toEqual(elite);
    runner.tick(180);
    expect(runner.generation).toBe(4);
    expect(runner.history).toHaveLength(3);
    expect(runner.population).toHaveLength(8);
    expect(runner.totalEvaluations).toBe(24);
    for (const stats of runner.history) {
      expect(stats.evaluated).toBe(8);
      for (const key of ['best', 'mean', 'median', 'worst', 'successRate', 'evaluationsPerSecond', 'stepsPerSecond'] as const) expect(Number.isFinite(stats[key])).toBe(true);
    }
    expect(runner.champion!.result.fitness).toBe(Math.max(...runner.history.map(stats => stats.best)));
    const replay = new Simulation(runner.world, runner.config.robot, new NeuralController(runner.champion!.genome, runner.architecture));
    while (!replay.state.done) replay.step();
    expect(calculateFitness(replay.result())).toBe(runner.champion!.result.fitness);
  });

  it('reproduces genomes, physical outcomes, and fitness for two seeded multi-generation runs', () => {
    const a = new EvolutionRunner(shortConfig(87));
    const b = new EvolutionRunner(shortConfig(87));
    a.tick(270);
    for (let tick = 0; tick < 270; tick++) b.tick();
    expect(a.population).toEqual(b.population);
    expect(a.champion).toEqual(b.champion);
    expect(a.rng.getState()).toBe(b.rng.getState());
    expect(a.history.map(({ durationMs: _durationMs, evaluationsPerSecond: _eps, stepsPerSecond: _sps, ...stats }) => stats))
      .toEqual(b.history.map(({ durationMs: _durationMs, evaluationsPerSecond: _eps, stepsPerSecond: _sps, ...stats }) => stats));
    expect(a.snapshot().robots).toEqual(b.snapshot().robots);
  });

  it('returns detached snapshots with bounded trails and copies configuration', () => {
    const config = shortConfig();
    const runner = new EvolutionRunner(config);
    config.robot.maxSteps = 1;
    runner.tick(10);
    const snapshot = runner.snapshot();
    snapshot.robots[0].state.x = -999;
    snapshot.robots[0].observation.lidar[0] = -999;
    expect(runner.simulations[0].state.x).not.toBe(-999);
    expect(runner.simulations[0].observation.lidar[0]).not.toBe(-999);
    expect(runner.config.robot.maxSteps).toBe(90);
    expect(snapshot.robots.every(robot => robot.trail.length <= MAX_SNAPSHOT_TRAIL)).toBe(true);
    expect(() => structuredClone(snapshot)).not.toThrow();
  });

  it('excludes pause time from evaluation throughput and counts physical robot steps', () => {
    let timestamp = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => ++timestamp);
    try {
      const config = shortConfig();
      config.robot.maxSteps = 2;
      const runner = new EvolutionRunner(config);
      runner.tick();
      timestamp += 60_000;
      runner.tick();
      expect(runner.history[0].durationMs).toBe(2);
      expect(runner.totalSteps).toBe(16);
      expect(runner.history[0].stepsPerSecond).toBe(8000);
    } finally {
      clock.mockRestore();
    }
  });
});
