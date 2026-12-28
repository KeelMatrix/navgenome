import { geometryKey } from '../environments/Geometry';
import { SeededRandom } from '../core/Random';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { validateRobot } from '../experiments/ExperimentStorage';
import { createBuiltinDefinition, createProceduralDefinition, DEFAULT_GENERATION_PARAMETERS, instantiateEnvironment } from '../environments/ProceduralCourse';
import type { BuiltinCourseId, Difficulty, EnvironmentInstance, RobustExperimentConfig } from './types';

export const MAX_TOTAL_EVALUATIONS = 1_000_000;
export const BUILTIN_FAMILIES: BuiltinCourseId[] = ['open-field', 'slalom', 'narrow-passages', 'maze'];
function object(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}
function number(value: unknown, label: string, min: number, max: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new Error(`${label} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}.`);
  return value;
}
/** Separate deterministic namespaces; environment creation never consumes GA randomness. */
export function environmentSeeds(evolutionSeed: number): { environmentSeed: number; validationSeed: number } {
  return { environmentSeed: (evolutionSeed ^ 0x243f6a88) >>> 0, validationSeed: (evolutionSeed ^ 0xb7e15162) >>> 0 };
}
export function createDefaultRobustConfig(): RobustExperimentConfig {
  return { evolution: { ...DEFAULT_CONFIG, populationSize: 40, robot: { ...DEFAULT_CONFIG.robot } }, generations: 12,
    difficulty: 'medium', trainingFamilies: ['open-field', 'slalom'], proceduralCount: 2, validationCount: 4,
    ...environmentSeeds(DEFAULT_CONFIG.seed), generator: { ...DEFAULT_GENERATION_PARAMETERS }, maxTotalEvaluations: 100_000 };
}
export const RANDOM_TRIALS = 5;
export const ASSESSMENT_RUNS = RANDOM_TRIALS + 2;
export function plannedEvaluations(config: RobustExperimentConfig): number {
  return config.generations * config.evolution.populationSize * (config.trainingFamilies.length + config.proceduralCount) + config.validationCount * ASSESSMENT_RUNS;
}
export function validateRobustConfig(value: unknown): RobustExperimentConfig {
  const c = object(value, 'Robust configuration'); const e = object(c.evolution, 'Evolution configuration');
  if (!Array.isArray(c.trainingFamilies) || c.trainingFamilies.length < 1 || c.trainingFamilies.length > 3 || c.trainingFamilies.some(v => !BUILTIN_FAMILIES.includes(v as BuiltinCourseId)) || new Set(c.trainingFamilies).size !== c.trainingFamilies.length) throw new Error('Training families must contain 1–3 distinct built-in course IDs, leaving a held-out family.');
  if (!['easy', 'medium', 'hard'].includes(c.difficulty as string)) throw new Error('Difficulty must be easy, medium, or hard.');
  if (!c.trainingFamilies.includes(e.courseId)) throw new Error('Primary replay course must be one of the built-in training families.');
  const g = object(c.generator, 'Generator parameters');
  const robot = validateRobot(e.robot);
  const config: RobustExperimentConfig = {
    evolution: { seed: number(e.seed, 'Evolution seed', 0, 0xffffffff, true), courseId: e.courseId as BuiltinCourseId,
      populationSize: number(e.populationSize, 'Population size', 2, 200, true), hiddenSize: number(e.hiddenSize, 'Hidden size', 2, 64, true),
      mutationRate: number(e.mutationRate, 'Mutation rate', 0, 1), mutationSigma: number(e.mutationSigma, 'Mutation sigma', 0, 2),
      eliteFraction: number(e.eliteFraction, 'Elite fraction', 0.01, 0.5), tournamentSize: number(e.tournamentSize, 'Tournament size', 2, 20, true),
      crossoverRate: number(e.crossoverRate, 'Crossover probability', 0, 1), robot },
    generations: number(c.generations, 'Generation count', 1, 1000, true), difficulty: c.difficulty as Difficulty,
    trainingFamilies: [...c.trainingFamilies] as BuiltinCourseId[], proceduralCount: number(c.proceduralCount, 'Procedural environment count', 0, 16, true),
    validationCount: number(c.validationCount, 'Validation environment count', 4, 32, true),
    environmentSeed: number(c.environmentSeed, 'Training environment seed', 0, 0xffffffff, true), validationSeed: number(c.validationSeed, 'Validation environment seed', 0, 0xffffffff, true),
    generator: { width: number(g.width, 'World width', 480, 1920), height: number(g.height, 'World height', 320, 1200),
      robotRadius: number(g.robotRadius, 'Generator robot radius', 2, 30), safetyMargin: number(g.safetyMargin, 'Safety margin', 0, 30),
      gridSize: number(g.gridSize, 'Reachability grid size', 4, 40), maxAttempts: number(g.maxAttempts, 'Generation attempt budget', 1, 64, true) },
    maxTotalEvaluations: number(c.maxTotalEvaluations, 'Maximum total evaluations', 1, MAX_TOTAL_EVALUATIONS, true),
  };
  if (config.environmentSeed === config.validationSeed) throw new Error('Training and validation environment seeds must be independent.');
  if (config.generator.robotRadius !== robot.radius) throw new Error('Generator clearance must use the configured robot collision radius.');
  if (config.trainingFamilies.length + config.proceduralCount < 2 || config.trainingFamilies.length + config.proceduralCount > 20) throw new Error('Training suite must contain 2–20 environments.');
  if (config.proceduralCount && config.trainingFamilies.length === 3 && !config.trainingFamilies.includes('slalom')) {
    throw new Error('Procedural Slalom also counts as training. Leave another held-out family.');
  }
  const planned = plannedEvaluations(config);
  if (planned > config.maxTotalEvaluations) throw new Error(`Requested ${planned} episodes exceeds --max-evaluations ${config.maxTotalEvaluations}. Reduce population, generations, or suite size.`);
  // Ask the generator's own validator to check its complete parameter contract.
  createProceduralDefinition(config.environmentSeed, config.difficulty, config.generator);
  return config;
}

export function createEnvironmentSuites(input: RobustExperimentConfig): { training: EnvironmentInstance[]; validation: EnvironmentInstance[] } {
  const config = validateRobustConfig(input);
  const trainRng = new SeededRandom(config.environmentSeed), validRng = new SeededRandom(config.validationSeed);
  const usedSeeds = new Set<number>();
  function nextSeed(rng: SeededRandom): number {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const seed = Math.floor(rng.next() * 0x1_0000_0000);
      if (!usedSeeds.has(seed)) { usedSeeds.add(seed); return seed; }
    }
    throw new Error('Could not derive independent environment seeds within the attempt budget.');
  }
  const robotRadius = config.evolution.robot.radius;
  const training = config.trainingFamilies.map(family => instantiateEnvironment(createBuiltinDefinition(family, nextSeed(trainRng)), robotRadius));
  for (let i = 0; i < config.proceduralCount; i++) training.push(instantiateEnvironment(createProceduralDefinition(nextSeed(trainRng), config.difficulty, config.generator)));
  const validation: EnvironmentInstance[] = [];
  for (let i = 0; i < config.validationCount - 1; i++) validation.push(instantiateEnvironment(createProceduralDefinition(nextSeed(validRng), config.difficulty, config.generator)));
  const heldOut = (['narrow-passages', 'maze', 'slalom', 'open-field'] as BuiltinCourseId[]).find(family => !config.trainingFamilies.includes(family) && !(family === 'slalom' && config.proceduralCount > 0))!;
  validation.push(instantiateEnvironment(createBuiltinDefinition(heldOut, nextSeed(validRng)), robotRadius));
  const layouts = [...training, ...validation];
  if (new Set(layouts.map(env => geometryKey(env.world))).size !== layouts.length) {
    throw new Error('Duplicate obstacle geometry in training or validation. Choose another suite seed.');
  }
  return { training, validation };
}
