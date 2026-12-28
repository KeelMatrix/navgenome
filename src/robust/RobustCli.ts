import { createDefaultRobustConfig, environmentSeeds, validateRobustConfig } from './RobustConfig';
import { COURSE_IDS } from '../environments/Course';
import type { BuiltinCourseId, Difficulty, RobustExperimentConfig } from './types';

export interface RobustCliOptions { config: RobustExperimentConfig; output: string; championOutput: string; help: boolean }
export const ROBUST_HELP = `NavGenome — reproducible multi-environment evolution

Usage:
  npm.cmd run robust-train -- --seed 42 --generations 12 --population 40 --difficulty medium --output results/robust-training.json

Options:
  --seed                Evolution seed, 0–4294967295 (42)
  --population          Candidates per generation, 2–200 (40)
  --generations         Completed generations, 1–1000 (12)
  --families            Comma-separated fixed training courses (open-field,slalom)
                        Choose 1–${COURSE_IDS.length - 1}: ${COURSE_IDS.join(',')}
  --difficulty          Procedural geometry: easy | medium | hard (medium)
  --procedural-count    Procedural training layouts, 0–16 (2)
  --validation-count    Held-out layouts, 4–32 (4; all but one procedural)
  --steps               Fixed-step episode budget, 60–18000 (1500)
  --battery               Battery capacity in simulation energy units, 0.1–10000 (100)
  --mutation-rate       Per-weight mutation probability, 0–1 (0.12)
  --mutation-sigma      Gaussian mutation standard deviation, 0–2 (0.25)
  --max-evaluations     Hard cap including validation/baselines, 1–1000000 (100000)
  --output              Scientific report JSON (results/robust-training.json)
  --champion-output     Browser-compatible controller JSON (results/robust-champion.json)
  --help                Show this help

Sequential CPU execution; no browser, GPU, worker pool, or background service.
Each genome faces the same suite. Selection uses 0.7 × mean + 0.3 × worst fitness.
Validation starts only after training; it never chooses the champion.
The replay course in a champion file is a default, not its complete training history.`;

export function parseRobustArguments(argv: string[]): RobustCliOptions {
  const options: RobustCliOptions = { config: createDefaultRobustConfig(), output: 'results/robust-training.json', championOutput: 'results/robust-champion.json', help: false };
  if (argv.length === 1 && argv[0] === '--help') return { ...options, help: true };
  const allowed = new Set(['seed', 'population', 'generations', 'families', 'difficulty', 'procedural-count', 'validation-count', 'steps', 'battery', 'mutation-rate', 'mutation-sigma', 'max-evaluations', 'output', 'champion-output']);
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i]; const key = flag.slice(2); const value = argv[i + 1];
    if (!flag.startsWith('--') || !allowed.has(key)) throw new Error(`Unknown argument: ${flag}. Run --help for supported options.`);
    if (value === undefined || !value.trim() || value.startsWith('--')) throw new Error(`Missing value for ${flag}.`);
    if (values.has(key)) throw new Error(`Duplicate argument: ${flag}.`);
    values.set(key, value);
  }
  const c = options.config;
  const numeric = (key: string, fallback: number) => values.has(key) ? Number(values.get(key)) : fallback;
  c.evolution.seed = numeric('seed', c.evolution.seed);
  c.evolution.populationSize = numeric('population', c.evolution.populationSize);
  c.evolution.robot.maxSteps = numeric('steps', c.evolution.robot.maxSteps);
  c.evolution.robot.batteryCapacity = numeric('battery', c.evolution.robot.batteryCapacity);
  c.evolution.mutationRate = numeric('mutation-rate', c.evolution.mutationRate);
  c.evolution.mutationSigma = numeric('mutation-sigma', c.evolution.mutationSigma);
  c.generations = numeric('generations', c.generations);
  c.proceduralCount = numeric('procedural-count', c.proceduralCount);
  c.validationCount = numeric('validation-count', c.validationCount);
  c.maxTotalEvaluations = numeric('max-evaluations', c.maxTotalEvaluations);
  if (values.has('families')) c.trainingFamilies = values.get('families')!.split(',').map(v => v.trim()) as BuiltinCourseId[];
  if (values.has('difficulty')) c.difficulty = values.get('difficulty') as Difficulty;
  c.evolution.courseId = c.trainingFamilies.includes('slalom') ? 'slalom' : c.trainingFamilies[0];
  Object.assign(c, environmentSeeds(c.evolution.seed));
  options.config = validateRobustConfig(c);
  options.output = values.get('output') ?? options.output;
  options.championOutput = values.get('champion-output') ?? options.championOutput;
  return options;
}
