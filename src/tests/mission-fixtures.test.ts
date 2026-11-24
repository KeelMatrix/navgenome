import { expect, it } from 'vitest';
import measured from '../../docs/fixtures/mission-outcomes.json';
import { BENCHMARK_ROUNDOFF_LIMIT } from '../benchmark/ReplayDiagnostic';
import { validateBlueprint } from '../garage/Blueprint';
import { createMissionPlan, MISSION_IDS, type MissionId } from '../missions/Plan';
import { freezeDeployment, MissionRunner } from '../missions/MissionRunner';

it('contains a successful autonomous reference for every assignment', () => {
  expect(measured.cases.filter(c => c.recommended && c.status === 'completed').map(c => c.assignment)).toEqual(MISSION_IDS);
});

it.each(measured.cases)('reproduces $assignment with $blueprint.name and $blueprint.battery battery', recorded => {
  const plan = createMissionPlan(recorded.assignment as MissionId, recorded.seed ?? 42);
  expect(plan.scenarioId).toBe(recorded.scenarioId);
  if (recorded.recommended) expect(plan.recommended).toEqual(recorded.blueprint);
  const attempt = new MissionRunner(freezeDeployment(plan, validateBlueprint(recorded.blueprint))).finish();
  expect(attempt.engineVersion).toBe(measured.engineVersion);
  expect(attempt.coreEngine).toBe(measured.coreEngine);
  expect(attempt.deployment.controller.kind).toBe(measured.controller);
  expect(attempt.status).toBe(recorded.status);
  expect(attempt.reason).toBe(recorded.reason);
  expect(attempt.events).toEqual(recorded.events);
  expect(attempt.summary).toEqual(recorded.summary);
  for (const field of ['steps', 'collisions', 'dwellTicks'] as const) {
    expect(attempt.measurements[field]).toBe(recorded.measurements[field]);
  }
  // Different supported JS engines can round trigonometry differently.
  // Use the existing absolute drift ceiling only for continuous observations.
  for (const field of ['x', 'y', 'heading', 'distanceTraveled', 'energyUsed', 'energyRemaining'] as const) {
    expect(Math.abs(attempt.measurements[field] - recorded.measurements[field])).toBeLessThanOrEqual(BENCHMARK_ROUNDOFF_LIMIT);
  }
});
