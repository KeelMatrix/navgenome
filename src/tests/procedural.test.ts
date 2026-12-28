import { describe, expect, it } from 'vitest';
import type { World } from '../core/types';
import type { Difficulty, EnvironmentDefinition } from '../robust/types';
import { DEFAULT_CONFIG } from '../experiments/ExperimentConfig';
import { validateConfig } from '../experiments/ExperimentStorage';
import { createDefaultRobustConfig, validateRobustConfig } from '../robust/RobustConfig';
import { COURSE_IDS, getCourse } from '../environments/Course';
import { createBuiltinDefinition, createProceduralDefinition, DEFAULT_GENERATION_PARAMETERS, DIFFICULTY_GEOMETRY, GENERATOR_VERSION, instantiateEnvironment, parseEnvironmentDefinition } from '../environments/ProceduralCourse';
import { isSegmentClear, validateReachability, validateWorldGeometry } from '../environments/Reachability';

function room(): World {
  return { id: 'room', name: 'Test', description: 'Test room', width: 240, height: 200, spawn: { x: 30, y: 100, heading: 0 }, goal: { x: 210, y: 100, radius: 10 }, obstacles: [], checkpoints: [] };
}
const options = { robotRadius: 5, safetyMargin: 2, gridSize: 10 };

describe('environment identity and schema', () => {
  it('round-trips canonical metadata to identical geometry', () => {
    const definition = createProceduralDefinition(42, 'medium');
    const parsed = parseEnvironmentDefinition(JSON.parse(JSON.stringify(definition)));
    expect(parsed).toEqual(definition);
    expect(instantiateEnvironment(parsed)).toEqual(instantiateEnvironment(definition));
    expect(parsed.generatorVersion).toBe(GENERATOR_VERSION);
  });

  it('includes every generation parameter in identity', () => {
    const base = createProceduralDefinition(42, 'medium');
    for (const [key, value] of Object.entries(DEFAULT_GENERATION_PARAMETERS)) {
      const changed = createProceduralDefinition(42, 'medium', { [key]: value + 1 });
      expect(changed.id).not.toBe(base.id);
    }
    expect(createProceduralDefinition(43, 'medium').id).not.toBe(base.id);
    expect(createProceduralDefinition(42, 'hard').id).not.toBe(base.id);
    expect(Object.isFrozen(DIFFICULTY_GEOMETRY.medium)).toBe(true);
    expect(Object.isFrozen(DIFFICULTY_GEOMETRY.medium.radiusRange)).toBe(true);
  });

  it('rejects spoofed identities, extra fields, versions, families and missing parameters', () => {
    const definition = createProceduralDefinition(42, 'medium');
    for (const invalid of [null, [], { ...definition, id: 'spoofed' }, { ...definition, generatorVersion: 'slalom-v2' }, { ...definition, family: 'maze' }, { ...definition, difficulty: 'extreme' }, { ...definition, extra: true }, { ...definition, parameters: { width: 960 } }]) expect(() => parseEnvironmentDefinition(invalid)).toThrow();
    const builtin = createBuiltinDefinition('slalom', 42);
    expect(() => parseEnvironmentDefinition({ ...builtin, generatorVersion: 'builtin-v2' })).toThrow();
    expect(() => parseEnvironmentDefinition({ ...builtin, id: createBuiltinDefinition('maze', 42).id })).toThrow();
  });

  it('rejects malformed numeric ranges instead of coercing them', () => {
    for (const seed of [-1, 0.5, NaN, Infinity, 0x100000000]) expect(() => createProceduralDefinition(seed, 'easy')).toThrow();
    for (const parameters of [{ width: 0 }, { height: 100 }, { robotRadius: 0 }, { safetyMargin: -1 }, { gridSize: 0 }, { maxAttempts: 0 }, { maxAttempts: 65 }, { height: Infinity }, { width: 960.5 }]) expect(() => createProceduralDefinition(42, 'medium', parameters)).toThrow();
    const definition = createProceduralDefinition(42, 'medium');
    expect(() => parseEnvironmentDefinition({ ...definition, seed: '42' })).toThrow();
  });

  it.each(COURSE_IDS)('preserves exact original %s geometry and seed semantics', family => {
    expect(validateConfig({ ...DEFAULT_CONFIG, courseId: family }).courseId).toBe(family);
    const config = createDefaultRobustConfig();
    config.trainingFamilies = [family];
    config.evolution.courseId = family;
    expect(validateRobustConfig(config).trainingFamilies).toEqual([family]);
    const instance = instantiateEnvironment(createBuiltinDefinition(family, 17));
    expect(instance.world).toEqual(getCourse(family, 17));
    expect(instance.reachable).toBe(true);
    expect(instance.clearanceRadius).toBe(13);
  });
});

describe('procedural geometry', () => {
  it('varies obstacles, not merely spawn pose, with environment seed', () => {
    const first = instantiateEnvironment(createProceduralDefinition(42, 'medium'));
    const second = instantiateEnvironment(createProceduralDefinition(43, 'medium'));
    expect(first.world.obstacles).not.toEqual(second.world.obstacles);
    expect(first).toEqual(instantiateEnvironment(createProceduralDefinition(42, 'medium')));
  });

  it.each(['easy', 'medium', 'hard'] as Difficulty[])('validates safe geometry and connected paths across 30 %s seeds', difficulty => {
    for (let seed = 0; seed < 30; seed++) {
      const instance = instantiateEnvironment(createProceduralDefinition(seed, difficulty));
      const world = instance.world;
      expect(instance.attempts).toBeGreaterThanOrEqual(1);
      expect(instance.attempts).toBeLessThanOrEqual(DEFAULT_GENERATION_PARAMETERS.maxAttempts);
      expect(validateWorldGeometry(world, instance.clearanceRadius)).toEqual([]);
      const validation = validateReachability(world, DEFAULT_GENERATION_PARAMETERS);
      expect(validation.reachable).toBe(true);
      expect(validation.path[0]).toEqual({ x: world.spawn.x, y: world.spawn.y });
      expect(validation.path.at(-1)).toEqual({ x: world.goal.x, y: world.goal.y });
      for (let index = 1; index < validation.path.length; index++) expect(isSegmentClear(world, validation.path[index - 1]!, validation.path[index]!, instance.clearanceRadius)).toBe(true);
    }
  });

  it('difficulty changes obstacle counts, corridor widths, and radius ranges', () => {
    let previousCount = 0;
    let previousCorridor = Infinity;
    for (const difficulty of ['easy', 'medium', 'hard'] as Difficulty[]) {
      const { world } = instantiateEnvironment(createProceduralDefinition(4, difficulty));
      const band = DIFFICULTY_GEOMETRY[difficulty];
      const circles = world.obstacles.filter(obstacle => obstacle.kind === 'circle');
      const walls = world.obstacles.filter(obstacle => obstacle.kind === 'rect');
      expect(circles).toHaveLength(band.islands);
      expect(circles.length).toBeGreaterThan(previousCount);
      const corridor = world.height - walls[0]!.height - walls[1]!.height;
      expect(corridor).toBeLessThan(previousCorridor);
      for (const circle of circles) {
        expect(circle.radius).toBeGreaterThanOrEqual(band.radiusRange[0]!);
        expect(circle.radius).toBeLessThanOrEqual(band.radiusRange[1]!);
      }
      previousCount = circles.length;
      previousCorridor = corridor;
    }
  });

  it('fails deterministically after its exact bounded attempt budget', () => {
    const definition = createProceduralDefinition(7, 'hard', { width: 480, height: 320, robotRadius: 30, safetyMargin: 30, maxAttempts: 2 });
    let first = '';
    try { instantiateEnvironment(definition); } catch (error) { first = (error as Error).message; }
    expect(first).toContain('exhausted 2 generation attempts');
    expect(() => instantiateEnvironment(definition)).toThrow(first);
  });

  it('does not mutate definitions while constructing instances', () => {
    const definition = createProceduralDefinition(42, 'medium');
    const original = JSON.parse(JSON.stringify(definition)) as EnvironmentDefinition;
    const instance = instantiateEnvironment(definition);
    instance.world.obstacles.length = 0;
    expect(definition).toEqual(original);
    expect(instantiateEnvironment(definition).world.obstacles.length).toBeGreaterThan(0);
  });
});

describe('conservative reachability', () => {
  it('validates direct routes and rejects blocked goals or invalid geometry', () => {
    const world = room();
    expect(validateReachability(world, options).reachable).toBe(true);
    world.obstacles.push({ kind: 'circle', x: 210, y: 100, radius: 8 });
    expect(validateReachability(world, options).reason).toContain('Goal');
    world.obstacles = [{ kind: 'rect', x: 230, y: 20, width: 40, height: 20 }];
    expect(validateWorldGeometry(world, 7).join()).toContain('outside boundaries');
    world.obstacles = [{ kind: 'circle', x: 100, y: 100, radius: -1 }];
    expect(validateWorldGeometry(world, 7).join()).toContain('invalid radius');
  });

  it('finds a detour and verifies every path segment against inflated obstacles', () => {
    const world = room();
    world.obstacles.push({ kind: 'rect', x: 100, y: 40, width: 30, height: 100 });
    const result = validateReachability(world, options);
    expect(result.reachable).toBe(true);
    expect(result.path.length).toBeGreaterThan(2);
    for (let index = 1; index < result.path.length; index++) expect(isSegmentClear(world, result.path[index - 1]!, result.path[index]!, 7)).toBe(true);
  });

  it('rejects a thin full-height barrier even when grid nodes lie on either side', () => {
    const world = room();
    world.obstacles.push({ kind: 'rect', x: 114, y: 0, width: 1, height: 200 });
    expect(validateReachability(world, { ...options, gridSize: 40 }).reachable).toBe(false);
  });

  it('accounts for safety margin and does not cut corners between diagonal free nodes', () => {
    const world = room();
    world.obstacles = [{ kind: 'rect', x: 100, y: 0, width: 20, height: 93 }, { kind: 'rect', x: 100, y: 107, width: 20, height: 93 }];
    expect(validateReachability(world, { robotRadius: 5, safetyMargin: 0, gridSize: 5 }).reachable).toBe(true);
    expect(validateReachability(world, { robotRadius: 5, safetyMargin: 3, gridSize: 5 }).reachable).toBe(false);
    expect(isSegmentClear(world, { x: 90, y: 90 }, { x: 130, y: 110 }, 5)).toBe(false);
  });

  it('bounds grid allocation and rejects invalid reachability settings', () => {
    expect(validateReachability(room(), { ...options, gridSize: 0.01 }).reason).toContain('exceeds');
    expect(validateReachability(room(), { ...options, maxCells: 5 }).reason).toContain('exceeds');
    expect(validateReachability(room(), { ...options, safetyMargin: -1 }).reachable).toBe(false);
  });
});
