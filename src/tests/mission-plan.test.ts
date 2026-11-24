import { describe, expect, it, vi } from 'vitest';
import { SeededRandom } from '../core/Random';
import { deriveDesign } from '../garage/Blueprint';
import { checkMissionClearance, createMissionPlan, FLOODPLAIN_ATTEMPTS, MISSION_IDS, validateMissionPlan, type MissionId } from '../missions/Plan';

describe('versioned rescue assignments', () => {
  it.each(MISSION_IDS)('%s has ordered, reachable objective regions for its recommendation', id => {
    const plan = createMissionPlan(id);
    expect(validateMissionPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    expect(plan.objectives.map(o => o.dependsOn)).toEqual([null, ...plan.objectives.slice(0, -1).map(o => o.id)]);
    expect(checkMissionClearance(plan, deriveDesign(plan.recommended).robot.radius).reachable).toBe(true);
    expect(plan.world.goal).toEqual(plan.objectives[0].region);
  });

  it('retains the same gate geometry when a chassis cannot fit', () => {
    const plan = createMissionPlan('narrow-passage');
    const geometry = JSON.stringify(plan.world);
    expect(checkMissionClearance(plan, 9).reachable).toBe(true);
    expect(checkMissionClearance(plan, 13).reachable).toBe(false);
    expect(checkMissionClearance(plan, 17).reason).toContain('smaller chassis');
    expect(JSON.stringify(plan.world)).toBe(geometry);
  });

  it.each([['survey-sweep', 1], ['supply-run', 0], ['supply-run', 1], ['power-outage', 1]] as [MissionId, number][])(
    'checks the whole %s objective region at stage %i', (id, index) => {
      const plan = structuredClone(createMissionPlan(id));
      const { region, label } = plan.objectives[index]!;
      plan.world.obstacles.push({ kind: 'circle', x: region.x, y: region.y + region.radius + 7, radius: 2 });
      const result = checkMissionClearance(plan, 9);
      expect(result.reachable).toBe(false);
      expect(result.reason).toContain(label);
    });

  it('checks the leg between clear pickup and delivery sites', () => {
    const plan = structuredClone(createMissionPlan('supply-run'));
    plan.world.obstacles.push({ kind: 'rect', x: 450, y: 0, width: 10, height: plan.world.height });
    expect(checkMissionClearance(plan, 9)).toMatchObject({ reachable: false, reason: expect.stringContaining('Deliver') });
  });

  it('rejects conflicting geometry, budgets, dependencies and package references before deployment', () => {
    const plan = createMissionPlan('supply-run');
    for (const mutate of [
      (p: typeof plan) => p.world.obstacles.pop(),
      (p: typeof plan) => { p.maxSteps = 9e8; },
      (p: typeof plan) => { p.objectives[0].dependsOn = p.objectives[1].id; },
      (p: typeof plan) => { p.objectives[1].packageId = 'unknown'; },
      (p: typeof plan) => { p.objectives[1].region.x = NaN; },
      (p: typeof plan) => { p.objectives.length = 1e6; },
    ]) {
      const edited = structuredClone(plan);
      mutate(edited);
      expect(() => validateMissionPlan(edited)).toThrow();
    }
  });
});

describe('bounded floodplain generation', () => {
  it.each([0, 1, 42, 0xffffffff])('repeats frozen geometry, identity and reachable legs for seed %s', seed => {
    const first = createMissionPlan('unfamiliar-territory', seed);
    const again = createMissionPlan('unfamiliar-territory', seed);
    expect(first).toEqual(again);
    expect(first.seed).toBe(seed);
    expect(checkMissionClearance(first, 17).reachable).toBe(true);
  });
  it('changes obstacle geometry and objectives with the seed', () => {
    const a = createMissionPlan('unfamiliar-territory', 0);
    const b = createMissionPlan('unfamiliar-territory', 0xffffffff);
    expect(a.scenarioId).not.toEqual(b.scenarioId);
    expect(a.world.obstacles).not.toEqual(b.world.obstacles);
    expect(a.objectives).not.toEqual(b.objectives);
  });
  it('repairs exhausted generation with the known clear layout in bounded work', () => {
    // Put a debris island directly on the radio in every candidate.
    const random = vi.spyOn(SeededRandom.prototype, 'int').mockImplementation(max => max === 120 ? 70 : 0);
    try {
      const plan = createMissionPlan('unfamiliar-territory', 0);
      expect(random.mock.calls.filter(([max]) => max === 120)).toHaveLength(FLOODPLAIN_ATTEMPTS);
      expect(checkMissionClearance(plan, 17).reachable).toBe(true);
      expect(plan.objectives[0].region.x).toBe(365);
    } finally { random.mockRestore(); }
  });
  it.each([-1, 1.2, NaN, 0x100000000])('rejects out-of-range seed %s', seed => {
    expect(() => createMissionPlan('unfamiliar-territory', seed)).toThrow('seed');
  });
});
