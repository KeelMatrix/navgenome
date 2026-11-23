import { describe, expect, it } from 'vitest';
import { createBuiltinDefinition, createProceduralDefinition, DEFAULT_GENERATION_PARAMETERS, instantiateEnvironment } from '../environments/ProceduralCourse';
import { isSegmentClear, validateReachability } from '../environments/Reachability';
import type { Difficulty } from '../robust/types';
import { createReferenceRoute } from '../transfer/ReferenceRoute';

describe('observer reference routes', () => {
  it.each(['easy', 'medium', 'hard'] as Difficulty[])('returns deterministic safe shortcuts with exact endpoints for %s layouts', difficulty => {
    for (const seed of [1, 42, 99]) {
      const environment = instantiateEnvironment(createProceduralDefinition(seed, difficulty));
      const route = createReferenceRoute(environment);
      expect(route).toEqual(createReferenceRoute(environment));
      expect(route.reachable).toBe(true);
      expect(route.path[0]).toEqual({ x: environment.world.spawn.x, y: environment.world.spawn.y });
      expect(route.path.at(-1)).toEqual({ x: environment.world.goal.x, y: environment.world.goal.y });
      let measured = 0;
      for (let index = 1; index < route.path.length; index++) {
        const from = route.path[index - 1]!;
        const to = route.path[index]!;
        expect(isSegmentClear(environment.world, from, to, route.clearanceRadius)).toBe(true);
        measured += Math.hypot(to.x - from.x, to.y - from.y);
      }
      expect(route.length).toBe(measured);
      const raw = validateReachability(environment.world, DEFAULT_GENERATION_PARAMETERS);
      expect(route.path.length).toBeLessThanOrEqual(raw.path.length);
      const rawLength = raw.path.reduce((sum, point, index) => index === 0 ? sum : sum + Math.hypot(point.x - raw.path[index - 1]!.x, point.y - raw.path[index - 1]!.y), 0);
      expect(route.length).toBeLessThanOrEqual(rawLength + 1e-8);
    }
  });

  it('uses exact procedural clearance parameters and leaves world unchanged', () => {
    const environment = instantiateEnvironment(createProceduralDefinition(42, 'medium', { robotRadius: 11, safetyMargin: 6, gridSize: 10 }));
    const before = structuredClone(environment);
    const route = createReferenceRoute(environment);
    expect(route.robotRadius).toBe(11);
    expect(route.safetyMargin).toBe(6);
    expect(route.clearanceRadius).toBe(17);
    expect(environment).toEqual(before);
    route.path[0]!.x = -100;
    expect(environment).toEqual(before);
    expect(createReferenceRoute(environment).path[0]!.x).toBe(environment.world.spawn.x);
  });

  it('uses default clearance for fixed courses and direct open-field length', () => {
    const environment = instantiateEnvironment(createBuiltinDefinition('open-field', 42));
    const route = createReferenceRoute(environment);
    expect(route.robotRadius).toBe(DEFAULT_GENERATION_PARAMETERS.robotRadius);
    expect(route.safetyMargin).toBe(DEFAULT_GENERATION_PARAMETERS.safetyMargin);
    expect(route.path).toHaveLength(2);
    expect(route.length).toBe(Math.hypot(environment.world.goal.x - environment.world.spawn.x, environment.world.goal.y - environment.world.spawn.y));
  });

  it('draws the actual certified footprint for a wide robot on a built-in course', () => {
    const course = createBuiltinDefinition('open-field', 42);
    const large = instantiateEnvironment(course, 17);
    expect(large.world).toEqual(instantiateEnvironment(course).world);
    expect(createReferenceRoute(large)).toMatchObject({ reachable: true, robotRadius: 17, clearanceRadius: 21 });
  });

  it('reports failed validation with no fabricated route or length', () => {
    const environment = instantiateEnvironment(createBuiltinDefinition('open-field', 42));
    environment.world.obstacles.push({ kind: 'rect', x: 400, y: 0, width: 10, height: environment.world.height });
    const route = createReferenceRoute(environment);
    expect(route.reachable).toBe(false);
    expect(route.path).toEqual([]);
    expect(route.length).toBe(0);
    expect(route.reason).toContain('No safe grid route');
    expect(route.clearanceRadius).toBe(13);
  });
});
