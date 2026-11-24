import { describe, expect, it } from 'vitest';
import { genomeSize } from '../controllers/NeuralNetwork';
import { ReactiveController } from '../controllers/ReactiveController';
import { energyRate } from '../core/Energy';
import { Simulation } from '../core/Simulation';
import type { RobotController, World } from '../core/types';
import { DEFAULT_ROBOT } from '../experiments/ExperimentConfig';
import { deriveDesign, STARTERS } from '../garage/Blueprint';
import { MissionObjectives } from '../missions/MissionObjectives';
import { freezeDeployment, MissionRunner, missionStartingEnergy, validateDeployment, type MissionController } from '../missions/MissionRunner';
import { createMissionPlan, type MissionObjective } from '../missions/Plan';

const world: World = { id: 'fixture', name: 'Test', description: '', width: 500, height: 500,
  spawn: { x: 100, y: 100, heading: 0 }, goal: { x: 400, y: 100, radius: 2 }, obstacles: [], checkpoints: [] };

function stage(id: string, x: number, kind: MissionObjective['kind'] = 'reach'): MissionObjective {
  return { id, label: id, kind, region: { x, y: 100, radius: 1 }, dependsOn: null,
    maxSpeed: kind === 'inspect' ? 2 : null, dwellTicks: kind === 'inspect' ? 3 : 1,
    packageId: kind === 'pickup' || kind === 'deliver' ? 'kit' : null };
}

const straight: RobotController = { reset() {}, act: () => ({ leftWheel: 1, rightWheel: 1 }) };
const sample = new Simulation(world, DEFAULT_ROBOT, straight).state;
const first = () => createMissionPlan('first-response');

describe('mission objective boundary', () => {
  it('keeps the real pose, charge, time and policy memory across an intermediate target', () => {
    const robot = { ...DEFAULT_ROBOT, fixedDt: 0.025 };
    const goals = new MissionObjectives([stage('first', 102), stage('second', 104)]);
    let resets = 0;
    let calls = 0;
    const policy: RobotController = { reset() { resets++; calls = 0; },
      act() { calls++; return { leftWheel: 1, rightWheel: 1 }; } };
    const sim = new Simulation(world, robot, policy, 'test', { objectives: goals, initialEnergy: 5 });
    sim.step();
    const chargePerTick = energyRate(robot, 1, 1) * robot.fixedDt;
    expect(sim.state).toMatchObject({ x: 102, heading: 0, linearVelocity: 80, steps: 1, done: false, goalReached: false, goalDistance: 2 });
    expect(sim.observation.goalDistance).toBeCloseTo(2 / Math.hypot(world.width, world.height), 14);
    expect(sim.state.energyRemaining).toBeCloseTo(5 - chargePerTick, 12);
    sim.step();
    sim.step();
    expect({ resets, calls }).toEqual({ resets: 1, calls: 2 });
    expect(sim.state).toMatchObject({ x: 104, steps: 2, collisions: 0, distanceTraveled: 4, done: true });
    expect(sim.state.energyUsed).toBeCloseTo(2 * chargePerTick, 12);
    expect(goals.progress.events.map(event => [event.tick, event.kind])).toEqual([[1, 'reach'], [2, 'reach'], [2, 'complete']]);
  });

  it('charges the final tick, resolves final success first, then battery, then time', () => {
    const run = (stages: MissionObjective[], charge: number) => {
      const goals = new MissionObjectives(stages);
      const sim = new Simulation(world, { ...DEFAULT_ROBOT, maxSteps: 1 }, straight, 'test', { objectives: goals, initialEnergy: charge });
      sim.step();
      return { reason: sim.result().terminationReason, energy: sim.state.energyRemaining, progress: goals.progress.index };
    };
    expect(run([stage('end', 101)], .0001)).toEqual({ reason: 'goal', energy: 0, progress: 1 });
    expect(run([stage('intermediate', 101), stage('end', 200)], .0001)).toEqual({ reason: 'battery', energy: 0, progress: 1 });
    expect(run([stage('end', 200)], 10)).toMatchObject({ reason: 'step-budget', progress: 0 });
  });

  it('resets consecutive inspection ticks on leaving the region and on excessive forward or reverse speed', () => {
    const objectives = new MissionObjectives([stage('scan', 100, 'inspect')]);
    let tick = 0;
    const observe = (x: number, speed: number) => objectives.afterTick({ ...sample, x, linearVelocity: speed, steps: ++tick });
    observe(100, 0); observe(100, 1); observe(110, 0);
    expect(objectives.progress.dwellTicks).toBe(0);
    observe(100, 0); observe(100, 3);
    expect(objectives.progress.dwellTicks).toBe(0);
    observe(100, 0); observe(100, -3);
    expect(objectives.progress.dwellTicks).toBe(0);
    expect(observe(100, 2)).toBe(false); expect(observe(100, 2)).toBe(false);
    expect(observe(100, 2)).toBe(true); expect(observe(100, 0)).toBe(true);
    expect(objectives.progress.events).toEqual([{ tick: 10, kind: 'inspect', objectiveId: 'scan' }, { tick: 10, kind: 'complete', objectiveId: null }]);
  });

  it('collects once, carries one identified package until delivery, and never awards a future objective early', () => {
    const stages = [stage('depot', 140, 'pickup'), stage('hospital', 280, 'deliver')];
    const objectives = new MissionObjectives(stages);
    const observe = (x: number, steps: number) => objectives.afterTick({ ...sample, x, steps });
    expect(observe(280, 1)).toBe(false);
    expect(objectives.progress).toMatchObject({ index: 0, cargo: null });
    observe(140, 2); observe(140, 3);
    expect(objectives.progress).toMatchObject({ index: 1, cargo: 'kit', events: [{ kind: 'pickup', tick: 2 }] });
    expect(observe(280, 4)).toBe(true); observe(280, 5);
    expect(objectives.progress).toMatchObject({ index: 2, cargo: null, events: [{ tick: 2, kind: 'pickup' }, { tick: 4, kind: 'deliver' }, { tick: 4, kind: 'complete' }] });

    const full = new MissionObjectives([stages[0], { ...stages[0], id: 'second', packageId: 'blanket' }]);
    full.afterTick({ ...sample, x: 140, steps: 1 }); full.afterTick({ ...sample, x: 140, steps: 2 });
    expect(full.progress).toMatchObject({ index: 1, cargo: 'kit' });
    const wrong = new MissionObjectives([stages[0], { ...stages[1], packageId: 'blanket' }]);
    wrong.afterTick({ ...sample, x: 140, steps: 1 }); wrong.afterTick({ ...sample, x: 280, steps: 2 });
    expect(wrong.progress).toMatchObject({ index: 1, cargo: 'kit' });
  });
});

describe('frozen mission deployment and evidence', () => {
  it('detaches draft, trained weights, architecture and geometry; rejects incompatible hardware and substituted robot settings', () => {
    const plan = structuredClone(first());
    const draft = { ...STARTERS[0] };
    const { robot } = deriveDesign(draft);
    const architecture = { inputs: robot.lidarCount + 4, hidden: 2, outputs: 2 as const };
    const policy: MissionController = { kind: 'neural', policySeed: 0, architecture, trainedRobot: robot, genome: Array(genomeSize(architecture)).fill(0) };
    const frozen = freezeDeployment(plan, draft, policy);
    draft.name = 'Changed'; plan.world.spawn.x = 1; policy.genome[0] = 5;
    expect(frozen.blueprint.name).toBe(STARTERS[0].name);
    expect(frozen.plan.world.spawn.x).toBe(first().world.spawn.x);
    expect(Object.isFrozen(frozen.plan.world.spawn)).toBe(true);
    expect(frozen.controller.kind === 'neural' && frozen.controller.genome[0]).toBe(0);
    const fresh = first();
    expect(() => freezeDeployment(fresh, { ...draft, rays: 5 }, policy)).toThrow(/scanner/);
    expect(() => freezeDeployment(fresh, { ...draft, motor: 'eco' }, policy)).toThrow(/trained on/);
    expect(() => validateDeployment({ ...frozen, robot: { ...frozen.robot, maxWheelSpeed: 500 } })).toThrow(/differs/);
    expect(() => validateDeployment({ ...frozen, mode: 'practice' })).toThrow(/differs/);
  });

  it('reaches the beginner beacon using sensor-only reactive control at any render chunk size', () => {
    const plan = first();
    const deployment = freezeDeployment(plan, plan.recommended);
    const expected = new MissionRunner(deployment).finish();
    expect(expected.status).toBe('completed');
    expect(expected.measurements.distanceTraveled).toBeGreaterThan(100);
    expect(expected.measurements.collisions).toBe(0);
    expect(expected.summary.score).toBeGreaterThanOrEqual(1000);
    const runner = new MissionRunner(deployment);
    for (let i = 0; runner.status === 'running'; i++) runner.advance([1, 17, 2, 61][i % 4]);
    expect(runner.report()).toEqual(expected);
    expect(() => new MissionRunner(deployment).advance(1, { leftWheel: 0, rightWheel: 0 })).toThrow(/manual/);
  });

  it('preserves scenario identity across robot changes and separates energy limits from battery capacity', () => {
    const plan = createMissionPlan('power-outage');
    const heavy = freezeDeployment(plan, plan.recommended);
    const light = freezeDeployment(plan, { ...plan.recommended, battery: 'light' });
    expect(heavy.plan).toEqual(light.plan);
    expect(heavy.robot).toEqual(deriveDesign(heavy.blueprint).robot);
    expect(missionStartingEnergy(heavy)).toBe(27);
    expect(missionStartingEnergy(light)).toBe(18);
    const success = new MissionRunner(heavy).finish();
    const failure = new MissionRunner(light).finish();
    expect(success.status).toBe('completed');
    expect(failure).toMatchObject({ status: 'failed', reason: 'battery', measurements: { energyRemaining: 0 } });
    expect(success.summary.score!).toBeGreaterThan(failure.summary.score!);
  });

  it('records one bounded command per Practice tick and gives a completed Practice drive no campaign score', () => {
    const plan = first();
    const runner = new MissionRunner(freezeDeployment(plan, plan.recommended, { kind: 'manual', policySeed: 0 }));
    const reactive = new ReactiveController();
    reactive.reset(runner.deployment.robot);
    expect(() => runner.advance(plan.maxSteps + 1)).toThrow(/budget/);
    expect(() => runner.advance(1, { leftWheel: NaN, rightWheel: 0 })).toThrow(/wheels/);
    while (runner.status === 'running') runner.advance(1, reactive.act(runner.snapshot().observation));
    const practice = runner.report();
    expect(practice).toMatchObject({ status: 'completed', summary: { score: null, completedObjectives: 1 } });
    expect(practice.actions).toHaveLength(practice.measurements.steps);
    const replay = new MissionRunner(practice.deployment);
    for (const action of practice.actions) replay.advance(1, action);
    expect(replay.report()).toEqual(practice);
  });

  it.each(['cancelled', 'interrupted'] as const)('ends %s attempts without measuring failure or accepting late ticks', reason => {
    const plan = first();
    const deployment = freezeDeployment(plan, plan.recommended);
    const runner = new MissionRunner(deployment);
    runner.advance(13);
    runner.stop(reason); runner.advance(400); runner.stop('cancelled');
    expect(runner.report()).toMatchObject({ reason, status: reason, measurements: { steps: 13 }, summary: { score: null } });
    expect(new MissionRunner(deployment).finish().status).toBe('completed');
  });
});
