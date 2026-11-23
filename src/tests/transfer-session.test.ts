import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/Simulation';
import { SeededRandom } from '../core/Random';
import { NeuralController } from '../controllers/NeuralController';
import { createGenome } from '../controllers/NeuralNetwork';
import { RandomController } from '../controllers/RandomController';
import { ReactiveController } from '../controllers/ReactiveController';
import { createBuiltinDefinition, createProceduralDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import { calculateFitness } from '../evolution/Fitness';
import { DEFAULT_ROBOT } from '../experiments/ExperimentConfig';
import type { ControllerFile } from '../experiments/ExperimentStorage';
import { TransferSession } from '../transfer/TransferSession';

function controllerFile(maxSteps = 60): ControllerFile {
  const architecture = { inputs: 13, hidden: 2, outputs: 2 as const };
  return { format: 'navgenome-controller', version: 2, architecture, robot: { ...DEFAULT_ROBOT, maxSteps },
    genome: createGenome(architecture, new SeededRandom(123)), training: { courseId: 'slalom', seed: 123, generation: 2, fitness: 0,
      provenance: { kind: 'multi-environment', environmentIds: ['training-a', 'training-b'], aggregateFitness: 0, reportHash: 'a'.repeat(64), primaryCourseRole: 'replay-default' } } };
}
const environment = () => instantiateEnvironment(createProceduralDefinition(42, 'medium'));

describe('incremental transfer comparisons', () => {
  it('matches three independently executed real simulation episodes exactly', () => {
    const instance = environment();
    const controller = controllerFile();
    const session = new TransferSession(instance, controller);
    session.step(60);
    const policies = {
      champion: new NeuralController(controller.genome, controller.architecture), reactive: new ReactiveController(), random: new RandomController(session.randomSeed),
    };
    for (const snapshot of session.snapshot()) {
      const simulation = new Simulation(instance.world, controller.robot, policies[snapshot.id], snapshot.id);
      while (!simulation.state.done) simulation.step();
      const result = simulation.result();
      result.fitness = calculateFitness(result);
      expect(snapshot.robot.state).toEqual(simulation.state);
      expect(snapshot.robot.observation).toEqual(simulation.observation);
      expect(snapshot.robot.trail).toEqual(simulation.trail);
      expect(snapshot.result).toEqual(result);
      expect(snapshot.robot.fitness).toBe(result.fitness);
    }
    expect(session.done).toBe(true);
    expect(session.steps).toBe(60);
  });

  it('produces identical results regardless of rendering-sized step chunks', () => {
    const first = new TransferSession(environment(), controllerFile(120));
    const second = new TransferSession(environment(), controllerFile(120));
    first.step(120);
    second.step(0);
    second.step(13);
    second.step(47);
    second.step(25);
    second.step(35);
    expect(second.snapshot()).toEqual(first.snapshot());
    expect(second.report()).toEqual(first.report());
    second.step(1000);
    expect(second.steps).toBe(120);
    expect(second.snapshot()).toEqual(first.snapshot());
  });

  it('uses the champion settings for all policies and keeps snapshots aligned', () => {
    const controller = controllerFile();
    controller.robot.lidarCount = 3;
    controller.architecture.inputs = 7;
    controller.genome = createGenome(controller.architecture, new SeededRandom(9));
    controller.robot.fixedDt = 1 / 30;
    const session = new TransferSession(environment(), controller, { ...DEFAULT_ROBOT, maxSteps: 1000 });
    session.step(25);
    expect(session.robotConfig).toEqual(controller.robot);
    for (const snapshot of session.snapshot()) {
      expect(snapshot.robot.state.id).toBe(snapshot.id);
      expect(snapshot.robot.state.steps).toBe(25);
      expect(snapshot.result.maxSteps).toBe(60);
      expect(snapshot.robot.observation.lidar).toHaveLength(3);
    }
  });

  it('labels a paused prefix and a battery-limited completion accurately', () => {
    const session = new TransferSession(environment(), null, { ...DEFAULT_ROBOT, batteryCapacity: 0.1 });
    expect(session.report().results.every(({ complete, result }) => !complete && result.terminationReason === null)).toBe(true);
    session.step(60);
    expect(session.report().complete).toBe(true);
    for (const row of session.outcomes()) {
      expect(row.result).toMatchObject({ terminationReason: 'battery', energyUsed: 0.1, energyRemaining: 0 });
      expect(row.diagnosis).toContain('Battery depleted');
      expect(row.result.steps).toBeLessThan(DEFAULT_ROBOT.maxSteps);
    }
  });

  it('includes only baseline policies without a champion and honors fallback settings', () => {
    const robot = { ...DEFAULT_ROBOT, maxSteps: 90 };
    const session = new TransferSession(environment(), null, robot);
    expect(session.snapshot().map(snapshot => snapshot.id)).toEqual(['reactive', 'random']);
    expect(session.robotConfig).toEqual(robot);
    expect(session.report().controller).toBeNull();
    session.step(1000);
    expect(session.done).toBe(true);
    expect(session.steps).toBe(90);
  });

  it('keeps goal-completed policies stationary while other episodes continue', () => {
    const instance = instantiateEnvironment(createBuiltinDefinition('open-field', 42));
    const session = new TransferSession(instance, null);
    session.step(1000);
    const reached = session.snapshot().find(policy => policy.id === 'reactive')!;
    expect(reached.result.goalReached).toBe(true);
    expect(reached.diagnosis).toContain('Goal reached');
    expect(session.done).toBe(false);
    session.step(500);
    expect(session.snapshot().find(policy => policy.id === 'reactive')).toEqual(reached);
    expect(session.done).toBe(true);
    expect(session.steps).toBe(DEFAULT_ROBOT.maxSteps);
  });

  it('labels partial reports and provisional scores explicitly', () => {
    const session = new TransferSession(environment(), controllerFile());
    session.step(10);
    const partial = session.report();
    expect(partial.format).toBe('navgenome-transfer-comparison');
    expect(partial.version).toBe(2);
    expect(partial.engine).toBe('navgenome-fixed-step-v2');
    expect(partial.complete).toBe(false);
    expect(partial.steps).toBe(10);
    for (const result of partial.results) {
      expect(result.complete).toBe(false);
      expect(result.diagnosis).toContain('In progress');
      expect(result.diagnosis).toContain('provisional');
      expect(result.result.steps).toBe(10);
    }
    session.step(50);
    const final = session.report();
    expect(final.complete).toBe(true);
    expect(final.results.every(result => result.complete)).toBe(true);
    expect(final.results.every(result => result.diagnosis.includes('Step budget exhausted'))).toBe(true);
    expect(partial.complete).toBe(false);
    expect(partial.results[0]!.result.steps).toBe(10);
  });

  it('detaches constructor inputs, snapshots, exports, and complete provenance', () => {
    const sourceEnvironment = environment();
    const sourceController = controllerFile();
    const session = new TransferSession(sourceEnvironment, sourceController);
    const reference = new TransferSession(environment(), controllerFile());
    sourceEnvironment.world.obstacles.length = 0;
    sourceController.genome.fill(0);
    sourceController.robot.maxSteps = 18000;
    sourceController.training.provenance!.environmentIds[0] = 'changed';
    session.step(20);
    reference.step(20);
    expect(session.snapshot()).toEqual(reference.snapshot());
    const snapshot = session.snapshot();
    snapshot[0]!.robot.state.x = -999;
    snapshot[0]!.robot.observation.lidar.fill(0);
    snapshot[0]!.robot.trail.length = 0;
    snapshot[0]!.result.fitness = 999999;
    const report = session.report();
    report.environment.world.obstacles.length = 0;
    report.robotConfig.radius = 30;
    report.controller!.genome.fill(0);
    report.controller!.training.provenance!.environmentIds.length = 0;
    report.results[0]!.result.steps = 999;
    expect(session.snapshot()).toEqual(reference.snapshot());
    expect(session.report()).toEqual(reference.report());
    expect(Object.isFrozen(session.environment.world.obstacles)).toBe(true);
    expect(Object.isFrozen(session.robotConfig)).toBe(true);
    expect(session.report().controller!.training.provenance!.environmentIds).toEqual(['training-a', 'training-b']);
  });

  it('uses a reproducible random seed independent from controller weights or rendering', () => {
    const session = new TransferSession(environment(), controllerFile());
    expect(session.randomSeed).toBe((42 ^ 0x54524e53) >>> 0);
    expect(new TransferSession(environment(), null).randomSeed).toBe(session.randomSeed);
    expect(new TransferSession(instantiateEnvironment(createProceduralDefinition(43, 'medium')), null).randomSeed).not.toBe(session.randomSeed);
  });

  it('rejects invalid increments without advancing any policy', () => {
    const session = new TransferSession(environment(), null);
    for (const count of [-1, 0.5, NaN, Infinity, 1001]) expect(() => session.step(count)).toThrow('between 0 and 1000');
    expect(session.steps).toBe(0);
    expect(session.snapshot().every(policy => policy.robot.state.steps === 0)).toBe(true);
    session.step();
    expect(session.steps).toBe(1);
  });

  it('rejects mismatched world identity, invalid controllers, and unsupported robot clearance', () => {
    const modified = environment();
    modified.world.spawn.x += 1;
    expect(() => new TransferSession(modified, null)).toThrow('does not match');
    const invalid = controllerFile();
    invalid.genome.pop();
    expect(() => new TransferSession(environment(), invalid)).toThrow('dimension');
    expect(() => new TransferSession(environment(), null, { ...DEFAULT_ROBOT, radius: 10 })).toThrow('different robot radius');
    expect(() => new TransferSession(environment(), null, { ...DEFAULT_ROBOT, maxSteps: 0 })).toThrow('episode steps');
  });
});
