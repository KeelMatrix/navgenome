import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { performance } from 'node:perf_hooks';
import { DEFAULT_CONFIG, cloneConfig } from '../src/experiments/ExperimentConfig';
import { experimentFile, parseImport, validateConfig } from '../src/experiments/ExperimentStorage';
import { EvolutionRunner } from '../src/evolution/EvolutionRunner';
import { Simulation } from '../src/core/Simulation';
import { NeuralController } from '../src/controllers/NeuralController';
import { getCourse } from '../src/environments/Course';
import { ENGINE_VERSION } from '../src/robust/CompletedEpisode';
import { calculateFitness } from '../src/evolution/Fitness';

const HELP = `NavGenome — headless evolutionary experiments

  npm run experiment -- --course slalom --seed 42 --population 60 --generations 30 --output results/slalom.json
  npm run experiment -- --controller results/slalom.json --course maze --seed 77

Options:
  --course          open-field | slalom | narrow-passages | maze (default slalom)
  --seed            Unsigned 32-bit integer (default 42)
  --population      20–200 candidates (default 60)
  --generations     1–100000 completed generations (default 30)
  --steps           60–18000 physics steps per episode (default 1500)
  --mutation-rate   Per-weight Gaussian mutation probability (default 0.12)
  --mutation-sigma  Gaussian standard deviation (default 0.25)
  --output          Experiment JSON path (default results/experiment.json)
  --controller      Replay an exported controller or experiment instead of training
  --help            Show usage

Same engine, physics, sensors, network, and fitness as the browser.
JSON preserves metrics and champion; it is not a resumable population checkpoint.`;

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help')) { console.log(HELP); return; }
  const allowed = new Set(['course', 'seed', 'population', 'generations', 'steps', 'mutation-rate', 'mutation-sigma', 'output', 'controller']);
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || !allowed.has(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Invalid argument: ${argv[i]}. Use --help.`);
    if (key in args) throw new Error(`Duplicate argument: --${key}`);
    args[key] = argv[i + 1];
  }
  const config = cloneConfig(DEFAULT_CONFIG);
  if (args.course) config.courseId = args.course;
  if (args.seed) config.seed = Number(args.seed);
  if (args.population) config.populationSize = Number(args.population);
  if (args.steps) config.robot.maxSteps = Number(args.steps);
  if (args['mutation-rate']) config.mutationRate = Number(args['mutation-rate']);
  if (args['mutation-sigma']) config.mutationSigma = Number(args['mutation-sigma']);
  validateConfig(config);
  if (args.controller) {
    const data = parseImport(await readFile(resolve(args.controller), 'utf8'));
    const controller = data.format === 'navgenome-controller' ? data : data.champion;
    if (!controller) throw new Error('Experiment contains no champion.');
    const courseId = args.course ?? controller.training.courseId;
    const seed = args.seed ? Number(args.seed) : controller.training.seed;
    const robot = { ...controller.robot, maxSteps: args.steps ? config.robot.maxSteps : controller.robot.maxSteps };
    const simulation = new Simulation(getCourse(courseId, seed), robot, new NeuralController(controller.genome, controller.architecture));
    while (!simulation.state.done) simulation.step();
    const result = simulation.result(); result.fitness = calculateFitness(result);
    console.log(JSON.stringify({ mode: 'controller-evaluation', engine: ENGINE_VERSION, courseId, seed, robot, training: controller.training, result }, null, 2));
    return;
  }
  const generations = args.generations ? Number(args.generations) : 30;
  if (!Number.isInteger(generations) || generations < 1 || generations > 100000) throw new Error('Generations must be an integer between 1 and 100000.');
  const runner = new EvolutionRunner(config);
  const started = performance.now();
  let lastPrinted = 0;
  while (runner.generation <= generations) {
    runner.tick(1);
    const completed = runner.generation - 1;
    if (completed !== lastPrinted && (completed === 1 || completed % 10 === 0 || completed === generations)) {
      const stats = runner.history.at(-1)!;
      console.log(`Generation ${completed}: best ${stats.best.toFixed(2)}, mean ${stats.mean.toFixed(2)}, success ${(stats.successRate * 100).toFixed(1)}%`);
      lastPrinted = completed;
    }
  }
  if (!runner.champion) throw new Error('No champion was produced.');
  const replay = new Simulation(runner.world, config.robot, new NeuralController(runner.champion.genome, runner.architecture));
  while (!replay.state.done) replay.step();
  const replayResult = replay.result(); replayResult.fitness = calculateFitness(replayResult);
  if (!isDeepStrictEqual(replayResult, runner.champion.result)) throw new Error('Champion replay measurements differ from training.');
  const output = resolve(args.output ?? 'results/experiment.json');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(experimentFile(config, runner.generation, runner.history, runner.champion), null, 2)}\n`, 'utf8');
  const seconds = (performance.now() - started) / 1000;
  console.log(JSON.stringify({ output, generations, evaluations: runner.totalEvaluations, physicsSteps: runner.totalSteps, wallSeconds: Number(seconds.toFixed(3)), evaluationsPerSecond: Number((runner.totalEvaluations / seconds).toFixed(1)), champion: { generation: runner.champion.generation, result: replayResult }, replayVerified: true }, null, 2));
}
main().catch((error: unknown) => { console.error(`NavGenome: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
