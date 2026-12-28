import { describe, expect, it } from 'vitest';
import bundled from '../../public/examples/generalist-controller.json';
import { BenchmarkRunner, MAX_REPORT_BYTES, createBenchmarkPlan, createBenchmarkReport, finishedRow, geometryKey, parseBenchmarkReport, scenarioSession, summarizeBenchmark } from '../benchmark/Benchmark';
import { RandomController } from '../controllers/RandomController';
import { parseCompletedEpisode } from '../robust/CompletedEpisode';
import { Simulation } from '../core/Simulation';
import { createBuiltinDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import { calculateFitness } from '../evolution/Fitness';
import { parseController } from '../experiments/ExperimentStorage';

function fixture() {
  const controller = parseController(bundled);
  controller.robot.maxSteps = 120;
  return controller;
}

function finish(runner: BenchmarkRunner, chunk: number) {
  while (!runner.done) runner.advance(chunk);
  return runner.rows();
}

describe('frozen benchmark evidence', () => {
  it('keeps original inputs detached and produces exactly the same results at different chunk sizes', () => {
    const controller = fixture();
    const plan = createBenchmarkPlan(controller, 42, 'easy', 2);
    const runner = new BenchmarkRunner(plan);
    controller.genome[0]++;
    controller.robot.maxSteps++;
    expect(Object.isFrozen(plan.controller.robot)).toBe(true);
    expect(Object.isFrozen(plan.scenarios[0].environment.world.obstacles)).toBe(true);
    expect(plan.controller.robot.maxSteps).toBe(120);
    const rows = finish(runner, 1);
    expect(finish(new BenchmarkRunner(plan), 257)).toEqual(rows);
    rows[0].results.random.collisions = -1;
    expect(runner.rows()[0].results.random.collisions).toBeGreaterThanOrEqual(0);
  });

  it('replays an explicit non-default action seed against an independent random simulation', async () => {
    const plan = structuredClone(createBenchmarkPlan(fixture(), 42, 'medium', 1));
    plan.scenarios[0].randomSeed = 0;
    const runner = new BenchmarkRunner(plan);
    const report = await parseBenchmarkReport(JSON.stringify(await createBenchmarkReport(runner.plan, finish(runner, 64), 'complete')));
    const replay = scenarioSession(report.plan, 0);
    expect(replay.randomSeed).toBe(0);
    replay.step(120);
    const random = new Simulation(replay.environment.world, replay.robotConfig, new RandomController(0));
    while (!random.state.done) random.step();
    const result = random.result();
    result.fitness = calculateFitness(result);
    expect(report.rows[0].results.random).toEqual(result);
    expect(finishedRow(replay)).toEqual(report.rows[0]);
  });

  it('allows an initial arrival only at the unchanged spawn', () => {
    const robot = fixture().robot;
    const world = structuredClone(createBenchmarkPlan(fixture(), 42, 'easy', 1).scenarios[0].environment.world);
    world.goal.x = world.spawn.x;
    world.goal.y = world.spawn.y;
    const result = new Simulation(world, robot, new RandomController(0)).result();
    result.fitness = calculateFitness(result);
    expect(parseCompletedEpisode(result, world, robot)).toEqual(result);
    expect(() => parseCompletedEpisode({ ...result, steps: 1 }, world, robot)).toThrow(/initial state/);
    expect(() => parseCompletedEpisode({ ...result, distanceTraveled: 1e-9 }, world, robot)).toThrow(/initial state/);
  });

  it.each(['instant win', 'miss after arrival', 'insufficient travel', 'passed the goal'] as const)(
    'rejects %s even when fitness, summary and integrity are recomputed', async kind => {
      const runner = new BenchmarkRunner(createBenchmarkPlan(fixture(), 42, 'easy', 1));
      const rows = finish(runner, 60);
      const result = rows[0].results.random;
      const radius = runner.plan.scenarios[0].environment.world.goal.radius;
      if (kind === 'instant win') {
        Object.assign(result, { steps: 0, collisions: 0, stationarySteps: 0, checkpointsReached: 0,
          energyUsed: 0, energyRemaining: runner.plan.controller.robot.batteryCapacity,
          distanceTraveled: 0, finalDistance: 0, minDistance: 0, goalReached: true,
          terminationReason: 'goal', timeToGoal: 0 });
      } else if (kind === 'miss after arrival') {
        result.minDistance = radius;
      } else if (kind === 'passed the goal') {
        Object.assign(result, { finalDistance: radius, minDistance: radius - 1, goalReached: true,
          terminationReason: 'goal', timeToGoal: result.steps * runner.plan.controller.robot.fixedDt });
      } else {
        result.finalDistance = result.startDistance;
        result.minDistance = result.startDistance - result.distanceTraveled / 2 - 1;
      }
      result.fitness = calculateFitness(result);
      const forged = await createBenchmarkReport(runner.plan, rows, 'complete');
      const reason = kind === 'instant win' ? /initial state/ : kind === 'insufficient travel' ? /displacement/ : /first arrival/;
      await expect(parseBenchmarkReport(JSON.stringify(forged))).rejects.toThrow(reason);
    });

  it('preserves a depleted battery in every completed policy and rejects forged energy or a false ending', async () => {
    const controller = fixture();
    controller.robot.batteryCapacity = 0.1;
    const runner = new BenchmarkRunner(createBenchmarkPlan(controller, 42, 'easy', 1));
    const report = await createBenchmarkReport(runner.plan, finish(runner, 64), 'complete');
    const parsed = await parseBenchmarkReport(JSON.stringify(report));
    const session = scenarioSession(parsed.plan, 0);
    session.step(64);
    expect(finishedRow(session)).toEqual(parsed.rows[0]);
    for (const result of Object.values(parsed.rows[0].results)) {
      expect(result).toMatchObject({ terminationReason: 'battery', energyRemaining: 0, energyUsed: 0.1, goalReached: false });
      expect(result.steps).toBeLessThan(result.maxSteps);
    }
    const corrupt = structuredClone(report);
    corrupt.rows[0].results.random.terminationReason = 'step-budget';
    await expect(parseBenchmarkReport(JSON.stringify(corrupt))).rejects.toThrow(/termination/);
    corrupt.rows[0].results.random.terminationReason = 'battery';
    corrupt.rows[0].results.random.energyUsed = 0;
    await expect(parseBenchmarkReport(JSON.stringify(corrupt))).rejects.toThrow(/energy balance/);
    const impossible = structuredClone(report);
    impossible.rows[0].results.random.steps = controller.robot.maxSteps;
    await expect(parseBenchmarkReport(JSON.stringify(impossible))).rejects.toThrow(/energy balance/);
  });

  it('checks obstacle geometry independently of seed and refuses duplicate layouts', () => {
    const [a, b] = [1, 2].map(seed => instantiateEnvironment(createBuiltinDefinition('slalom', seed)));
    expect(a.definition.id).not.toBe(b.definition.id);
    expect(geometryKey(a.world)).toBe(geometryKey(b.world));
    const plan = structuredClone(createBenchmarkPlan(fixture(), 42, 'medium', 2));
    plan.scenarios[1] = { ...plan.scenarios[0], randomSeed: 12 };
    expect(() => new BenchmarkRunner(plan)).toThrow(/duplicate obstacle geometry/);
  });

  it('labels training overlap and makes no novelty claim with insufficient provenance', () => {
    const controller = fixture();
    const plan = createBenchmarkPlan(controller, 42, 'easy', 2);
    expect(plan.scenarios.every(row => row.novelty === 'outside-recorded-training-geometry')).toBe(true);
    controller.training.provenance!.environmentIds[0] = plan.scenarios[0].environment.definition.id;
    expect(createBenchmarkPlan(controller, 42, 'easy', 2).scenarios[0].novelty).toBe('recorded-training-geometry');
    controller.training.provenance!.environmentIds[0] = 'unreconstructable';
    expect(createBenchmarkPlan(controller, 42, 'easy', 2).scenarios[0].novelty).toBe('unknown');
    delete controller.training.provenance;
    expect(createBenchmarkPlan(controller, 42, 'easy', 2).scenarios[0].novelty).toBe('unknown');
  });

  it('exports a cancelled completed prefix and excludes unfinished policies from denominators', async () => {
    const runner = new BenchmarkRunner(createBenchmarkPlan(fixture(), 42, 'easy', 3));
    runner.advance(119);
    expect(runner.rows()).toHaveLength(0);
    expect(summarizeBenchmark(runner.rows()).reactive).toBeNull();
    runner.advance(1);
    runner.advance(15);
    const report = await parseBenchmarkReport(JSON.stringify(await createBenchmarkReport(runner.plan, runner.rows(), 'cancelled')));
    expect(report.purpose).toBe('exploratory');
    expect(report.plan.scenarios).toHaveLength(3);
    expect(report.rows).toHaveLength(1);
    const replay = new BenchmarkRunner(report.plan, report.rows.length);
    expect(finish(replay, 1000)).toEqual(report.rows);
    expect(report.summary.champion).toMatchObject({ environmentCount: 1, meanCompletionTime: null });
  });

  it('calculates time only among successes and distance only among failures', () => {
    const runner = new BenchmarkRunner(createBenchmarkPlan(fixture(), 42, 'easy', 2));
    const rows = finish(runner, 120);
    Object.assign(rows[0].results.champion, { goalReached: true, terminationReason: 'goal', timeToGoal: 2, collisions: 4 });
    Object.assign(rows[1].results.champion, { goalReached: false, timeToGoal: null, finalDistance: 80, minDistance: 78, collisions: 10 });
    expect(summarizeBenchmark(rows).champion).toMatchObject({
      environmentCount: 2, successes: 1, successRate: 0.5, meanCompletionTime: 2,
      meanFailureDistance: 80, meanCollisions: 7,
    });
  });

  it('rejects malformed, oversized, inconsistent, and tampered reports', async () => {
    const runner = new BenchmarkRunner(createBenchmarkPlan(fixture(), 42, 'easy', 1));
    const valid = await createBenchmarkReport(runner.plan, finish(runner, 64), 'complete');
    await expect(parseBenchmarkReport('{')).rejects.toThrow();
    await expect(parseBenchmarkReport(' '.repeat(MAX_REPORT_BYTES + 1))).rejects.toThrow(/1 MB/);
    await expect(parseBenchmarkReport('['.repeat(20) + 'null' + ']'.repeat(20))).rejects.toThrow(/depth/);
    const mutations: Array<[(report: typeof valid) => void, RegExp]> = [
      [report => { report.plan.scenarios[0].environment.world.spawn.x++; }, /geometry/],
      [report => { report.plan.controller.architecture.inputs++; }, /architecture/],
      [report => { report.summary.champion!.successes++; }, /summary/],
      [report => { report.rows[0].results.random.steps--; }, /episode/],
      [report => { report.rows[0].results.random.fitness++; }, /fitness/],
      [report => { report.plan.scenarios[0].randomSeed++; }, /integrity/],
      [report => { report.status = 'cancelled'; }, /completed layout count/],
    ];
    for (const [edit, error] of mutations) {
      const malformed = structuredClone(valid);
      edit(malformed);
      await expect(parseBenchmarkReport(JSON.stringify(malformed))).rejects.toThrow(error);
    }
  });
});
