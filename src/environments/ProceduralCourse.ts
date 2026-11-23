import { SeededRandom } from '../core/Random';
import type { Obstacle, World } from '../core/types';
import type { BuiltinCourseId, Difficulty, EnvironmentDefinition, EnvironmentInstance, GenerationParameters } from '../robust/types';
import { getCourse } from './Course';
import { validateReachability } from './Reachability';

export const GENERATOR_VERSION = 'slalom-v1' as const;
export const DEFAULT_GENERATION_PARAMETERS: Readonly<GenerationParameters> = Object.freeze({ width: 960, height: 600, robotRadius: 9, safetyMargin: 4, gridSize: 12, maxAttempts: 32 });
function geometryBand(islands: number, corridorFraction: number, radiusRange: [number, number], offsetFraction: [number, number]) {
  return Object.freeze({ islands, corridorFraction, radiusRange: Object.freeze(radiusRange), offsetFraction: Object.freeze(offsetFraction) });
}
export const DIFFICULTY_GEOMETRY = Object.freeze({
  easy: geometryBand(3, 0.78, [28, 42], [0.15, 0.24]),
  medium: geometryBand(4, 0.60, [38, 54], [0.10, 0.18]),
  hard: geometryBand(5, 0.42, [48, 65], [0.24, 0.32]),
});

const families: BuiltinCourseId[] = ['open-field', 'slalom', 'narrow-passages', 'maze'];
const difficulties: Difficulty[] = ['easy', 'medium', 'hard'];
function object(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object`);
  return value as Record<string, unknown>;
}
function keys(record: Record<string, unknown>, allowed: string[], name: string): void {
  if (Object.keys(record).some(key => !allowed.includes(key)) || allowed.some(key => !Object.hasOwn(record, key))) throw new Error(`${name} has missing or unknown fields`);
}
function number(value: unknown, name: string, min: number, max: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new Error(`${name} must be ${integer ? 'an integer' : 'a finite number'} between ${min} and ${max}`);
  return value;
}
function validateSeed(seed: unknown): number { return number(seed, 'Environment seed', 0, 0xffffffff, true); }
function validateParameters(value: unknown): GenerationParameters {
  const p = object(value, 'Generation parameters');
  keys(p, ['width', 'height', 'robotRadius', 'safetyMargin', 'gridSize', 'maxAttempts'], 'Generation parameters');
  const parameters = {
    width: number(p.width, 'World width', 480, 1920, true), height: number(p.height, 'World height', 320, 1200, true),
    robotRadius: number(p.robotRadius, 'Robot radius', 2, 30), safetyMargin: number(p.safetyMargin, 'Safety margin', 0, 30),
    gridSize: number(p.gridSize, 'Grid size', 4, 64), maxAttempts: number(p.maxAttempts, 'Generation attempts', 1, 64, true),
  };
  if ((Math.floor(parameters.width / parameters.gridSize) + 1) * (Math.floor(parameters.height / parameters.gridSize) + 1) > 200_000) throw new Error('Generation grid exceeds 200000 cells');
  return parameters;
}
function proceduralId(seed: number, difficulty: Difficulty, p: GenerationParameters): string {
  return `${GENERATOR_VERSION}:slalom:${difficulty}:${seed}:w${p.width}:h${p.height}:r${p.robotRadius}:m${p.safetyMargin}:g${p.gridSize}:a${p.maxAttempts}`;
}

export function createBuiltinDefinition(family: BuiltinCourseId, seed: number): EnvironmentDefinition {
  if (!families.includes(family)) throw new Error(`Unsupported built-in family: ${family}`);
  validateSeed(seed);
  return { kind: 'builtin', id: `builtin-v1:${family}:${seed}`, family, seed, generatorVersion: 'builtin-v1' };
}

export function createProceduralDefinition(seed: number, difficulty: Difficulty, parameters: Partial<GenerationParameters> = {}): EnvironmentDefinition {
  validateSeed(seed);
  if (!difficulties.includes(difficulty)) throw new Error(`Unsupported procedural difficulty: ${difficulty}`);
  const p = validateParameters({ ...DEFAULT_GENERATION_PARAMETERS, ...parameters });
  return { kind: 'procedural', id: proceduralId(seed, difficulty, p), family: 'slalom', seed, difficulty, generatorVersion: GENERATOR_VERSION, parameters: p };
}

/** Reject alternate identities, future versions, unknown fields, and invalid ranges. */
export function parseEnvironmentDefinition(value: unknown): EnvironmentDefinition {
  const source = object(value, 'Environment definition');
  if (source.kind === 'builtin') {
    keys(source, ['kind', 'id', 'family', 'seed', 'generatorVersion'], 'Built-in environment definition');
    if (source.generatorVersion !== 'builtin-v1') throw new Error('Unsupported built-in generator version');
    const definition = createBuiltinDefinition(source.family as BuiltinCourseId, validateSeed(source.seed));
    if (source.id !== definition.id) throw new Error('Environment identity does not match its definition');
    return definition;
  }
  if (source.kind === 'procedural') {
    keys(source, ['kind', 'id', 'family', 'seed', 'difficulty', 'generatorVersion', 'parameters'], 'Procedural environment definition');
    if (source.family !== 'slalom' || source.generatorVersion !== GENERATOR_VERSION) throw new Error('Unsupported procedural family or generator version');
    const definition = createProceduralDefinition(validateSeed(source.seed), source.difficulty as Difficulty, validateParameters(source.parameters));
    if (source.id !== definition.id) throw new Error('Environment identity does not match its definition');
    return definition;
  }
  throw new Error('Environment kind must be builtin or procedural');
}

function generateCandidate(definition: Extract<EnvironmentDefinition, { kind: 'procedural' }>, rng: SeededRandom): World {
  const { width, height } = definition.parameters;
  const band = DIFFICULTY_GEOMETRY[definition.difficulty];
  const scale = Math.min(width / 960, height / 600);
  const corridorWidth = height * band.corridorFraction;
  const wallHeight = (height - corridorWidth) / 2;
  const center = height / 2;
  const sample = (low: number, high: number): number => low + (high - low) * rng.next();
  const obstacles: Obstacle[] = [
    { kind: 'rect', x: 0, y: 0, width, height: wallHeight },
    { kind: 'rect', x: 0, y: height - wallHeight, width, height: wallHeight },
  ];
  const checkpoints: World['checkpoints'] = [];
  const parity = rng.int(2) ? 1 : -1;
  for (let index = 0; index < band.islands; index++) {
    const side = (index % 2 ? -1 : 1) * parity;
    const x = width * (0.24 + index / (band.islands - 1) * 0.52) + sample(-0.018, 0.018) * width;
    const y = center + side * sample(band.offsetFraction[0]!, band.offsetFraction[1]!) * corridorWidth;
    const radius = sample(band.radiusRange[0]!, band.radiusRange[1]!) * scale;
    obstacles.push({ kind: 'circle', x, y, radius });
    checkpoints.push({ x, y: center - side * corridorWidth * 0.28, radius: Math.max(18, 42 * scale) });
  }
  return {
    id: definition.id, name: `Procedural Slalom · ${definition.difficulty} · ${definition.seed}`,
    description: `${band.islands} alternating islands; ${Math.round(corridorWidth)}-unit corridor; generator ${GENERATOR_VERSION}.`,
    width, height, spawn: { x: width * 0.085 + sample(-5, 5) * scale, y: center + sample(-12, 12) * scale, heading: sample(-0.12, 0.12) },
    goal: { x: width * 0.915, y: center + sample(-12, 12) * scale, radius: Math.max(18, 26 * scale) }, obstacles, checkpoints,
  };
}

export function instantiateEnvironment(value: EnvironmentDefinition, builtinRobotRadius = DEFAULT_GENERATION_PARAMETERS.robotRadius): EnvironmentInstance {
  const definition = parseEnvironmentDefinition(value);
  if (definition.kind === 'builtin') {
    const world = getCourse(definition.family, definition.seed);
    const robotRadius = number(builtinRobotRadius, 'Robot radius', 2, 30);
    const options = { ...DEFAULT_GENERATION_PARAMETERS, robotRadius };
    const validation = validateReachability(world, options);
    if (!validation.reachable) throw new Error(`Built-in ${definition.id} failed clearance for robot radius ${robotRadius}: ${validation.reason}`);
    return { definition, world, attempts: 1, clearanceRadius: robotRadius + options.safetyMargin, reachable: true };
  }
  const rng = new SeededRandom(definition.seed);
  let lastReason = '';
  for (let attempt = 1; attempt <= definition.parameters.maxAttempts; attempt++) {
    const world = generateCandidate(definition, rng);
    const validation = validateReachability(world, definition.parameters);
    if (validation.reachable) return { definition, world, attempts: attempt, clearanceRadius: definition.parameters.robotRadius + definition.parameters.safetyMargin, reachable: true };
    lastReason = validation.reason;
  }
  throw new Error(`Procedural ${definition.id} exhausted ${definition.parameters.maxAttempts} generation attempts: ${lastReason}`);
}
