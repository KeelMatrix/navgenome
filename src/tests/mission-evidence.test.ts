import { describe, expect, it } from 'vitest';
import { STARTERS } from '../garage/Blueprint';
import { compareEvidenceVersions, compareMissionDesigns, diagnoseMissionReplay, missionComparisonFile, missionRecordGroup, parseMissionReport, replayMission, validateMissionReport } from '../missions/Evidence';
import { MissionRunner, freezeDeployment } from '../missions/MissionRunner';
import { createMissionPlan } from '../missions/Plan';

function supplyRun() {
  const plan = createMissionPlan('supply-run');
  return new MissionRunner(freezeDeployment(plan, plan.recommended)).finish();
}
describe('mission evidence', () => {
  it('keeps otherwise identical archived measurements outside current controlled groups', () => {
    const current = supplyRun();
    const archived = validateMissionReport({ ...current, coreEngine: 'navgenome-fixed-step-v2' });
    expect(compareEvidenceVersions(archived, archived).status).toBe('historical');
    expect(compareEvidenceVersions(current, current).status).toBe('current');
    const file = missionComparisonFile(archived, current);
    expect(file.comparison.versions.status).toBe('incompatible');
    expect(file.comparison.differences).toContain('Evidence format, physics engine or mission rules differ.');
    expect(missionRecordGroup(current)).not.toBe(missionRecordGroup(archived));
    for (const fields of [{ format: 'other' }, { version: 2 }, { engineVersion: 2 }]) {
      const different = Object.assign(structuredClone(current), fields);
      expect(compareEvidenceVersions(current, different).status).toBe('incompatible');
      expect(diagnoseMissionReplay(current, different).comparison).toBe('incompatible');
    }
    const changed = structuredClone(current);
    changed.deployment.plan.energyLimit = 20;
    expect(missionRecordGroup(changed)).not.toBe(missionRecordGroup(current));
    expect(compareMissionDesigns(changed, current).differences).toContain('Mission budget or constraints differ.');
  });
  it('validates frozen reports and exactly reproduces all transitions for natural success and failure', () => {
    const power = createMissionPlan('power-outage');
    const failed = new MissionRunner(freezeDeployment(power, STARTERS[1])).finish();
    expect(failed.reason).toBe('battery');
    for (const report of [supplyRun(), failed]) {
      const recorded = parseMissionReport(JSON.stringify(report));
      const replay = replayMission(recorded);
      expect(replay.comparison).toBe('exact');
      expect(replay.recomputed).not.toBe(replay.recorded);
      expect(replay.recomputed.events).toEqual(report.events);
    }
  });

  it('reproduces bounded wheel inputs, departures and zero-tick interrupted launches', () => {
    const plan = createMissionPlan('first-response');
    const runner = new MissionRunner(freezeDeployment(plan, plan.recommended, { kind: 'manual', policySeed: 0 }));
    runner.advance(12, { leftWheel: 0.2, rightWheel: 0.6 });
    runner.advance(9, { leftWheel: -0.45, rightWheel: -0.7 });
    runner.stop('cancelled');
    const practice = runner.report();
    expect(practice.actions).toHaveLength(21);
    expect(practice.summary.score).toBeNull();
    expect(replayMission(practice).comparison).toBe('exact');
    expect(() => validateMissionReport({ ...practice, actions: practice.actions.slice(1) })).toThrow(/action/);
    expect(() => validateMissionReport({ ...practice, actions: practice.actions.map(() => ({ leftWheel: Infinity, rightWheel: 0 })) })).toThrow(/wheel/);
    const interrupted = new MissionRunner(freezeDeployment(plan, plan.recommended));
    interrupted.stop('interrupted');
    expect(replayMission(interrupted.report()).comparison).toBe('exact');
  });

  it('separates bounded continuous drift, event-tick mismatch and incompatible deployments', () => {
    const original = supplyRun();
    const copy = structuredClone(original);
    copy.measurements.x += 1e-8;
    expect(replayMission(copy).comparison).toBe('within-roundoff');
    const differentScore = { ...copy, summary: { ...copy.summary, score: copy.summary.score! - 1 } };
    expect(diagnoseMissionReplay(original, differentScore)).toMatchObject({ comparison: 'mismatch', differences: ['campaign score', 'x'] });
    copy.events[0].tick--;
    expect(replayMission(copy).comparison).toBe('mismatch');
    copy.measurements.x += 1;
    expect(diagnoseMissionReplay(original, copy).differences).toContain('x');
    copy.deployment.controller.policySeed++;
    expect(diagnoseMissionReplay(original, copy).comparison).toBe('incompatible');
  });

  it('rejects inconsistent summaries, bad graphs, duplicated or missing events, invalid IDs and impossible terminal states', () => {
    const report = supplyRun();
    const corruptions = [
      (c: typeof report) => { c.summary.score = 5000; },
      (c: typeof report) => { c.events[1].objectiveId = 'unknown'; },
      (c: typeof report) => { c.events[0].kind = 'deliver'; },
      (c: typeof report) => { c.events[1].tick = c.events[0].tick; },
      (c: typeof report) => { c.events.pop(); },
      (c: typeof report) => { c.events.push(c.events[0]); },
      (c: typeof report) => { c.reason = 'step-budget'; },
      (c: typeof report) => { c.measurements.energyUsed = 5000; },
      (c: typeof report) => { c.deployment.plan.maxSteps = 50_000_000; },
      (c: typeof report) => { c.deployment.plan.objectives[0].dependsOn = 'deliver'; },
      (c: typeof report) => { c.deployment.robot.radius++; },
      (c: typeof report) => { c.deployment.mode = 'practice'; },
    ];
    for (const corrupt of corruptions) {
      const copy = structuredClone(report);
      corrupt(copy);
      expect(() => parseMissionReport(JSON.stringify(copy))).toThrow();
    }
    expect(() => parseMissionReport(' '.repeat(512 * 1024 + 1))).toThrow(/512/);
    expect(() => parseMissionReport('{')).toThrow(/JSON/);
  });

  it('lists actual hardware differences and independently identifies confounded comparisons', () => {
    const plan = createMissionPlan('power-outage');
    const light = new MissionRunner(freezeDeployment(plan, STARTERS[1])).finish();
    const longhaul = new MissionRunner(freezeDeployment(plan, plan.recommended)).finish();
    const comparison = compareMissionDesigns(light, longhaul);
    expect(comparison.differences).toEqual([]);
    expect(comparison.parts).toContainEqual({ part: 'battery', before: 'light', after: 'extended' });
    expect(compareMissionDesigns(light, supplyRun()).differences).toEqual([
      'Scenario geometry or objective rules differ.', 'Mission budget or constraints differ.',
    ]);
  });
});
