import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { EvaluationResult, ExperimentConfig, RobotController } from '../src/core/types';
import { Simulation } from '../src/core/Simulation';
import { NeuralController } from '../src/controllers/NeuralController';
import { RandomController } from '../src/controllers/RandomController';
import { ReactiveController } from '../src/controllers/ReactiveController';
import { COURSES, getCourse } from '../src/environments/Course';
import { DEFAULT_CONFIG } from '../src/experiments/ExperimentConfig';
import { EvolutionRunner } from '../src/evolution/EvolutionRunner';
import { ENGINE_VERSION } from '../src/robust/CompletedEpisode';
import { calculateFitness } from '../src/evolution/Fitness';

const usage = 'Usage: npx tsx scripts/benchmark.ts [--course slalom] [--seed 42] [--population 60] [--generations 30] [--steps 1500] [--out results/benchmark.json]';

function options(): Map<string, string> {
  const values = new Map<string, string>();
  const args = process.argv.slice(2);
  const allowed = new Set(['course', 'seed', 'population', 'generations', 'steps', 'out']);
  for (let index = 0; index < args.length; index += 2) {
    if (args[index] === '--help') { console.log(usage); process.exit(0); }
    const name = args[index].replace(/^--/, '');
    if (!args[index].startsWith('--') || !allowed.has(name) || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error(usage);
    values.set(name, args[index + 1]);
  }
  return values;
}

function integer(values: Map<string, string>, name: string, fallback: number, min: number, max: number): number {
  const value = Number(values.get(name) ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`--${name} must be an integer between ${min} and ${max}.`);
  return value;
}

function train(config: ExperimentConfig, generations: number): { runner: EvolutionRunner; wallMs: number } {
  const runner = new EvolutionRunner(config);
  const started = performance.now();
  // Single global ticks stop at the exact requested generation boundary,
  // including generations where every robot succeeds before its time budget.
  while (runner.generation <= generations) runner.tick();
  return { runner, wallMs: performance.now() - started };
}

function deterministicDigest(runner: EvolutionRunner): string {
  const history = runner.history.map(({ durationMs: _durationMs, evaluationsPerSecond: _evaluationsPerSecond, stepsPerSecond: _stepsPerSecond, ...stats }) => stats);
  return createHash('sha256').update(JSON.stringify({ history, champion: runner.champion, population: runner.population,
    rngState: runner.rng.getState(), totalEvaluations: runner.totalEvaluations, totalSteps: runner.totalSteps })).digest('hex');
}

function evaluate(config: ExperimentConfig, courseId: string, controller: RobotController): EvaluationResult {
  const simulation = new Simulation(getCourse(courseId, config.seed), config.robot, controller);
  while (!simulation.state.done) simulation.step();
  const result = simulation.result();
  result.fitness = calculateFitness(result);
  return result;
}

async function main(): Promise<void> {
  const values = options();
  const courseId = values.get('course') ?? DEFAULT_CONFIG.courseId;
  if (!COURSES.some(course => course.id === courseId)) throw new Error(`Unknown course ${courseId}. Valid courses: ${COURSES.map(course => course.id).join(', ')}.`);
  const generations = integer(values, 'generations', 30, 1, 1000);
  const config: ExperimentConfig = {
    ...DEFAULT_CONFIG, courseId, seed: integer(values, 'seed', DEFAULT_CONFIG.seed, 0, 0xffffffff),
    populationSize: integer(values, 'population', DEFAULT_CONFIG.populationSize, 1, 1000),
    robot: { ...DEFAULT_CONFIG.robot, maxSteps: integer(values, 'steps', DEFAULT_CONFIG.robot.maxSteps, 1, 100_000) },
  };
  const firstRun = train(config, generations);
  const repeatRun = train(config, generations);
  const digest = deterministicDigest(firstRun.runner);
  const repeatDigest = deterministicDigest(repeatRun.runner);
  if (digest !== repeatDigest) throw new Error('Determinism check failed: same configuration and seed produced different results.');

  const runner = firstRun.runner;
  const champion = runner.champion!;
  const replay = evaluate(config, config.courseId, new NeuralController(champion.genome, runner.architecture));
  if (JSON.stringify(replay) !== JSON.stringify(champion.result)) throw new Error('Champion replay differs from its original evaluation.');

  const randomSeeds = Array.from({ length: 5 }, (_, index) => (config.seed + index) >>> 0);
  const courses = COURSES.map(course => {
    const random = randomSeeds.map(seed => ({ seed, result: evaluate(config, course.id, new RandomController(seed)) }));
    return {
      courseId: course.id, isTrainingCourse: course.id === config.courseId,
      champion: evaluate(config, course.id, new NeuralController(champion.genome, runner.architecture)),
      reactive: evaluate(config, course.id, new ReactiveController()), random,
      randomMeanFitness: random.reduce((sum, entry) => sum + entry.result.fitness, 0) / random.length,
      randomSuccessRate: random.filter(entry => entry.result.goalReached).length / random.length,
    };
  });
  const first = runner.history[0];
  const last = runner.history[runner.history.length - 1];
  const activeEvaluationMs = runner.history.reduce((sum, generation) => sum + generation.durationMs, 0);
  const report = {
    schemaVersion: 2, engine: ENGINE_VERSION, config, architecture: runner.architecture, generations,
    determinism: { verified: true, sha256: digest, repeatSha256: repeatDigest, excludes: ['wall-clock timing and throughput'] },
    championReplayMatches: true, champion,
    training: { firstBest: first.best, finalBest: last.best, firstSuccessRate: first.successRate, finalSuccessRate: last.successRate,
      evaluations: runner.totalEvaluations, physicalSteps: runner.totalSteps, wallMs: firstRun.wallMs, repeatWallMs: repeatRun.wallMs,
      activeEvaluationMs, evaluationsPerSecond: runner.totalEvaluations * 1000 / firstRun.wallMs,
      physicalStepsPerSecond: runner.totalSteps * 1000 / firstRun.wallMs, history: runner.history },
    comparisons: courses,
    notes: ['All controllers use the same physical parameters, spawn, geometry, sensors, and episode budget.',
      'Random baseline uses five recorded action seeds; reactive and trained neural policies are deterministic.',
      'Transfer evaluations reuse the training-course champion without adaptation. A single course per transfer is not a generalization guarantee.',
      'Success rates are fractions in [0, 1]. Timing measures this machine and varies between runs.',
      'Generation duration records active evaluation computation; overall wall time also includes genetic operations.'],
  };
  const output = resolve(values.get('out') ?? 'results/benchmark.json');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ output, generations, courseId, seed: config.seed, deterministic: true, championReplayMatches: true,
    firstBest: first.best, finalBest: last.best, firstSuccessRate: first.successRate, finalSuccessRate: last.successRate,
    championGeneration: champion.generation, championSuccess: champion.result.goalReached, championTime: champion.result.timeToGoal,
    evaluations: runner.totalEvaluations, physicalSteps: runner.totalSteps, wallMs: firstRun.wallMs,
    evaluationsPerSecond: report.training.evaluationsPerSecond, physicalStepsPerSecond: report.training.physicalStepsPerSecond,
    comparisons: courses.map(course => ({ courseId: course.courseId, championSuccess: course.champion.goalReached, championFitness: course.champion.fitness,
      reactiveSuccess: course.reactive.goalReached, reactiveFitness: course.reactive.fitness, randomMeanFitness: course.randomMeanFitness, randomSuccessRate: course.randomSuccessRate })) }, null, 2));
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
