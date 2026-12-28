import { describe, expect, it } from 'vitest';
import { collides } from '../core/Collision';
import { energyRate } from '../core/Energy';
import { normalizeAngle } from '../core/Physics';
import { SeededRandom } from '../core/Random';
import { Simulation } from '../core/Simulation';
import type { NetworkArchitecture, RobotAction, RobotController, RobotObservation, World } from '../core/types';
import { NeuralController } from '../controllers/NeuralController';
import { createGenome, forward, genomeSize, observationVector } from '../controllers/NeuralNetwork';
import { RandomController } from '../controllers/RandomController';
import { ReactiveController } from '../controllers/ReactiveController';
import { COURSES, getCourse } from '../environments/Course';
import { DEFAULT_ROBOT } from '../experiments/ExperimentConfig';
import { lidarRayAngles, raycast, senseLidar } from '../sensors/LidarSensor';
import { drawWorld } from '../rendering/drawWorld';

const emptyWorld = (): World => ({ id: 'test', name: 'Test', description: 'Deterministic fixture', width: 1000, height: 600, spawn: { x: 100, y: 300, heading: 0 }, goal: { x: 900, y: 300, radius: 20 }, obstacles: [], checkpoints: [] });
const constant = (action: RobotAction): RobotController => ({ reset() {}, act: () => action });
const straight = () => constant({ leftWheel: 1, rightWheel: 1 });
const architecture: NetworkArchitecture = { inputs: 13, hidden: 14, outputs: 2 };

describe('seeded randomness', () => {
  it('replays both uniform and Gaussian samples after restoring state', () => {
    const rng = new SeededRandom(123);
    const state = rng.getState();
    const expected = [rng.next(), rng.gaussian(), rng.int(10), rng.gaussian()];
    rng.setState(state);
    expect([rng.next(), rng.gaussian(), rng.int(10), rng.gaussian()]).toEqual(expected);
    expect(new SeededRandom(123).next()).toEqual(new SeededRandom(123).next());
  });

  it('keeps integers in bounds and rejects invalid bounds/state', () => {
    const rng = new SeededRandom(0);
    for (let n = 0; n < 1000; n++) {
      const value = rng.int(7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(7);
    }
    expect(() => rng.int(0)).toThrow();
    expect(() => rng.setState(-1)).toThrow();
  });
});

describe('differential drive and episodes', () => {
  it('moves straight at configured velocity for equal wheels', () => {
    const sim = new Simulation(emptyWorld(), DEFAULT_ROBOT, straight());
    for (let n = 0; n < 60; n++) sim.step();
    expect(sim.state.x).toBeCloseTo(180, 8);
    expect(sim.state.y).toBeCloseTo(300, 8);
    expect(sim.state.heading).toBeCloseTo(0, 10);
    expect(sim.state.distanceTraveled).toBeCloseTo(80, 8);
    expect(sim.observation.linearVelocity).toBeCloseTo(1);
  });

  it('turns counterclockwise with right wheel faster and stays in place for opposite wheels', () => {
    const sim = new Simulation(emptyWorld(), DEFAULT_ROBOT, constant({ leftWheel: -0.5, rightWheel: 0.5 }));
    sim.step();
    expect(sim.state.heading).toBeCloseTo(-4 / 60);
    expect(sim.state.x).toBe(100);
    expect(sim.state.y).toBe(300);
    expect(sim.state.stationarySteps).toBe(1);
  });

  it('integrates a curved path and supports reverse movement', () => {
    const sim = new Simulation(emptyWorld(), DEFAULT_ROBOT, constant({ leftWheel: 0, rightWheel: 0.5 }));
    for (let n = 0; n < 30; n++) sim.step();
    expect(sim.state.heading).toBeCloseTo(-1);
    expect(sim.state.x).toBeCloseTo(100 + 10 * Math.sin(1));
    expect(sim.state.y).toBeCloseTo(300 - 10 * (1 - Math.cos(1)));
    const reverse = new Simulation(emptyWorld(), DEFAULT_ROBOT, constant({ leftWheel: -1, rightWheel: -1 }));
    reverse.step();
    expect(reverse.state.x).toBeLessThan(100);
    expect(reverse.observation.linearVelocity).toBeCloseTo(-1);
  });

  it('keeps zero wheels stationary and respects exact episode limit', () => {
    const sim = new Simulation(emptyWorld(), { ...DEFAULT_ROBOT, maxSteps: 5 }, constant({ leftWheel: 0, rightWheel: 0 }));
    for (let n = 0; n < 9; n++) sim.step();
    expect(sim.state.x).toBe(100);
    expect(sim.state.steps).toBe(5);
    expect(sim.state.stationarySteps).toBe(5);
    expect(sim.state.done).toBe(true);
    expect(sim.result().timeToGoal).toBeNull();
  });

  it('blocks a thin wall even when a single timestep crosses it', () => {
    const world = emptyWorld();
    world.obstacles.push({ kind: 'rect', x: 200, y: 250, width: 1, height: 100 });
    const sim = new Simulation(world, { ...DEFAULT_ROBOT, maxWheelSpeed: 18000 }, straight());
    sim.step();
    expect(sim.state.x).toBeGreaterThan(180);
    expect(sim.state.x).toBeLessThanOrEqual(191);
    expect(sim.state.collisions).toBe(1);
    expect(collides(world, sim.state, DEFAULT_ROBOT.radius)).toBe(false);
  });

  it('blocks boundaries and circular obstacles', () => {
    const world = emptyWorld();
    world.obstacles.push({ kind: 'circle', x: 200, y: 300, radius: 25 });
    const sim = new Simulation(world, DEFAULT_ROBOT, straight());
    for (let n = 0; n < 150; n++) sim.step();
    expect(sim.state.x).toBeLessThanOrEqual(166);
    expect(sim.state.collisions).toBeGreaterThan(0);
    const boundary = new Simulation(emptyWorld(), DEFAULT_ROBOT, constant({ leftWheel: -1, rightWheel: -1 }));
    for (let n = 0; n < 150; n++) boundary.step();
    expect(boundary.state.x).toBeGreaterThanOrEqual(DEFAULT_ROBOT.radius);
    expect(boundary.state.collisions).toBeGreaterThan(0);
  });

  it('terminates at the goal and reports actual simulated completion time', () => {
    const world = emptyWorld();
    world.goal.x = 180;
    world.checkpoints.push({ x: 130, y: 300, radius: 10 });
    const sim = new Simulation(world, DEFAULT_ROBOT, straight());
    for (let n = 0; n < 200; n++) sim.step();
    expect(sim.state.goalReached).toBe(true);
    expect(sim.state.steps).toBeLessThan(60);
    expect(sim.result().timeToGoal).toBe(sim.state.steps / 60);
    expect(sim.result().checkpointsReached).toBe(1);
  });

  it('normalizes goal feedback and can disable it', () => {
    const world = emptyWorld();
    world.goal = { x: 100, y: 500, radius: 20 };
    const sim = new Simulation(world, DEFAULT_ROBOT, straight());
    expect(sim.observation.goalBearing).toBeCloseTo(0.5);
    expect(sim.observation.goalDistance).toBeCloseTo(200 / Math.hypot(1000, 600));
    const disabled = new Simulation(world, { ...DEFAULT_ROBOT, goalSensing: false }, straight());
    expect(disabled.observation.goalBearing).toBe(0);
    expect(disabled.observation.goalDistance).toBe(0);
    expect(normalizeAngle(9 * Math.PI)).toBeCloseTo(-Math.PI);
  });

  it('neutralizes nonfinite wheel outputs and clamps oversized commands', () => {
    const stopped = new Simulation(emptyWorld(), DEFAULT_ROBOT, constant({ leftWheel: NaN, rightWheel: Infinity }));
    stopped.step();
    expect(stopped.state.x).toBe(100);
    const fast = new Simulation(emptyWorld(), DEFAULT_ROBOT, constant({ leftWheel: 50, rightWheel: 50 }));
    fast.step();
    expect(fast.state.linearVelocity).toBeCloseTo(DEFAULT_ROBOT.maxWheelSpeed);
  });

  it('exposes only normalized observations to controllers, never geometry or robot state', () => {
    let received: RobotObservation | undefined;
    const controller: RobotController = { reset() {}, act(observation) { received = observation; return { leftWheel: 0, rightWheel: 0 }; } };
    const sim = new Simulation(getCourse('slalom'), DEFAULT_ROBOT, controller);
    sim.step();
    expect(Object.keys(received!).sort()).toEqual(['angularVelocity', 'goalBearing', 'goalDistance', 'lidar', 'linearVelocity']);
    expect(received).not.toBe(sim.state);
    expect(received!.lidar).toHaveLength(DEFAULT_ROBOT.lidarCount);
    received!.lidar.fill(0);
    expect(sim.observation.lidar.some(value => value > 0)).toBe(true);
  });

  it('keeps every sensor value in range throughout a turning/collision episode', () => {
    const sim = new Simulation(getCourse('maze', 99), { ...DEFAULT_ROBOT, maxSteps: 500 }, new RandomController(99));
    while (!sim.state.done) {
      sim.step();
      const observation = sim.observation;
      expect(observation.lidar.every(value => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
      expect(observation.goalDistance).toBeGreaterThanOrEqual(0);
      expect(observation.goalDistance).toBeLessThanOrEqual(1);
      expect(Math.abs(observation.goalBearing)).toBeLessThanOrEqual(1);
      expect(Math.abs(observation.linearVelocity)).toBeLessThanOrEqual(1);
      expect(Math.abs(observation.angularVelocity)).toBeLessThanOrEqual(1);
    }
  });

  it('counts idle steps cumulatively across movement, including spinning', () => {
    let call = 0;
    const controller: RobotController = { reset() { call = 0; }, act() { call++; return call % 2 ? { leftWheel: 0, rightWheel: 0 } : { leftWheel: 1, rightWheel: 1 }; } };
    const sim = new Simulation(emptyWorld(), DEFAULT_ROBOT, controller);
    for (let n = 0; n < 10; n++) sim.step();
    expect(sim.state.stationarySteps).toBe(5);
    expect(sim.state.steps).toBe(10);
  });
});

describe('finite simulated energy', () => {
  const robot = { ...DEFAULT_ROBOT, lidarCount: 4, lidarRange: 100, lidarFov: Math.PI, maxWheelSpeed: 50, fixedDt: .05 };
  it('charges the hand-computed electronics, scanner and absolute motor effort per simulated second', () => {
    // 0.4 + 0.012 * 4 * 1 * 1.5 = 0.472 EU/s; half average effort adds 0.5.
    expect(energyRate(robot, 0, 0)).toBeCloseTo(.472, 12);
    expect(energyRate(robot, -.25, .75)).toBeCloseTo(.972, 12);
    const sim = new Simulation(emptyWorld(), robot, constant({ leftWheel: -.25, rightWheel: .75 }));
    for (let i = 0; i < 20; i++) sim.step();
    const result = sim.result();
    expect(result.energyUsed).toBeCloseTo(.972, 10);
    expect(result.energyRemaining).toBeCloseTo(99.028, 10);
    expect(result.terminationReason).toBeNull();
    for (let render = 0; render < 100; render++) expect(sim.result()).toEqual(result);
  });

  it('charges the clamped command on a blocked step and freezes the configuration', () => {
    const world = emptyWorld();
    world.obstacles = [{ kind: 'rect', x: 109.1, y: 260, width: 10, height: 80 }];
    const draft = { ...robot };
    const blocked = new Simulation(world, draft, constant({ leftWheel: 2, rightWheel: 2 }));
    draft.maxWheelSpeed = 500;
    draft.batteryCapacity = 999;
    blocked.step();
    expect(blocked.state.collisions).toBe(1);
    expect(blocked.state.distanceTraveled).toBe(0);
    expect(blocked.result().energyUsed).toBeCloseTo(1.472 * .05, 12);
    expect(blocked.config.batteryCapacity).toBe(100);
  });

  it('clamps to empty on the last step and honors goal, battery, then budget ordering', () => {
    const config = { ...robot, batteryCapacity: .1, maxSteps: 2 };
    const world = emptyWorld();
    const run = () => {
      const sim = new Simulation(world, config, straight());
      for (let i = 0; i < 6; i++) sim.step();
      return sim.result();
    };
    expect(run()).toMatchObject({ terminationReason: 'battery', energyUsed: .1, energyRemaining: 0, steps: 2, timeToGoal: null });
    world.goal = { x: 105, y: 300, radius: .1 };
    expect(run()).toMatchObject({ terminationReason: 'goal', energyRemaining: 0, steps: 2, timeToGoal: .1 });
    world.goal.x = 100;
    expect(run()).toMatchObject({ terminationReason: 'goal', energyUsed: 0, steps: 0 });
    world.goal.x = 900;
    config.batteryCapacity = 10;
    expect(run()).toMatchObject({ terminationReason: 'step-budget', steps: 2 });
    config.batteryCapacity = NaN;
    expect(run).toThrow(/battery/i);
  });

  it('changes angular velocity with wheel separation at the same wheel effort', () => {
    const turn = (wheelbase: number) => {
      const sim = new Simulation(emptyWorld(), { ...robot, wheelbase }, constant({ leftWheel: 0, rightWheel: .5 }));
      sim.step();
      return sim.state;
    };
    expect(turn(20).angularVelocity).toBe(-1.25);
    expect(turn(10).angularVelocity).toBe(-2.5);
    expect(turn(20).energyUsed).toBe(turn(10).energyUsed);
  });
});

describe('LiDAR geometry', () => {
  it.each([
    [1, 360, [0]], [2, 90, [-45, 45]], [3, 60, [-30, 0, 30]],
    [4, 270, [-135, -45, 45, 135]], [4, 360, [-180, -90, 0, 90]],
    [3, 360, [-120, 0, 120]],
  ] as const)('samples %i rays over %i° at their physical bearings', (count, degrees, expected) => {
    const angles = lidarRayAngles(0.25, count, degrees * Math.PI / 180);
    angles.forEach((angle, i) => expect(angle).toBeCloseTo(0.25 + expected[i] * Math.PI / 180, 12));
  });

  it('draws full-circle returns at the measured world-space intersections', () => {
    const world = emptyWorld();
    const config = { ...DEFAULT_ROBOT, lidarCount: 4, lidarRange: 1200, lidarFov: 2 * Math.PI, goalSensing: false };
    const sim = new Simulation(world, config, straight());
    const points: number[][] = [];
    const ctx = new Proxy({ strokeStyle: '', createRadialGradient: () => ({ addColorStop() {} }),
      lineTo(x: number, y: number) {
        if (this.strokeStyle === '#f8866a7a' || this.strokeStyle === '#e5b9694d') points.push([x, y]);
      },
    }, { get: (target, name) => Reflect.get(target, name) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
    drawWorld(ctx, 1000, 600, world, [{ state: sim.state, observation: sim.observation, fitness: 0, trail: [] }], config,
      { x: 0, y: 0, scale: 1 }, { selectedId: sim.state.id, showSensors: true, showTrails: false, showLabels: false });
    expect(points).toHaveLength(4);
    [[0, 300], [100, 0], [1000, 300], [100, 600]].forEach(([x, y], index) => {
      expect(points[index][0]).toBeCloseTo(x, 10);
      expect(points[index][1]).toBeCloseTo(y, 10);
    });
  });

  it('finds nearest rectangle, circle, and world boundaries', () => {
    const world = emptyWorld();
    world.obstacles = [{ kind: 'rect', x: 220, y: 250, width: 20, height: 100 }, { kind: 'circle', x: 180, y: 300, radius: 20 }];
    expect(raycast(world, world.spawn, 0, 500)).toBeCloseTo(60);
    expect(raycast(world, world.spawn, Math.PI, 500)).toBeCloseTo(100);
    expect(raycast(world, world.spawn, -Math.PI / 2, 500)).toBeCloseTo(300);
    world.obstacles.pop();
    expect(raycast(world, world.spawn, 0, 500)).toBeCloseTo(120);
  });

  it('handles parallel rays, behind-ray objects, tangencies and range clipping', () => {
    const world = emptyWorld();
    world.obstacles = [{ kind: 'rect', x: 90, y: 250, width: 5, height: 100 }];
    expect(raycast(world, world.spawn, 0, 150)).toBe(150);
    expect(raycast(world, world.spawn, Math.PI / 2, 150)).toBe(150);
    world.obstacles = [{ kind: 'circle', x: 180, y: 320, radius: 20 }];
    expect(raycast(world, world.spawn, 0, 150)).toBeCloseTo(80);
  });

  it('finds oblique rectangle intersections and returns zero from inside an obstacle', () => {
    const world = emptyWorld();
    world.obstacles = [{ kind: 'rect', x: 200, y: 350, width: 100, height: 100 }];
    expect(raycast(world, world.spawn, Math.PI / 4, 500)).toBeCloseTo(Math.hypot(100, 100));
    expect(raycast(world, { x: 220, y: 370 }, Math.PI / 3, 500)).toBe(0);
    world.obstacles = [{ kind: 'circle', x: 100, y: 300, radius: 20 }];
    expect(raycast(world, world.spawn, 0, 500)).toBe(0);
  });

  it('rotates the sensor fan with the robot and normalizes distances', () => {
    const world = emptyWorld();
    const config = { ...DEFAULT_ROBOT, lidarCount: 3, lidarRange: 500 };
    expect(senseLidar(world, world.spawn, config)).toEqual([0.6, 1, 0.6]);
    const rotated = senseLidar(world, { ...world.spawn, heading: Math.PI }, config);
    expect(rotated[0]).toBeCloseTo(0.6);
    expect(rotated[1]).toBeCloseTo(0.2);
    expect(rotated[2]).toBeCloseTo(0.6);
    expect(senseLidar(world, world.spawn, { ...config, lidarCount: 1 })).toEqual([1]);
  });
});

describe('neural and baseline controllers', () => {
  it('interprets the same sample differently when forward and rear bearings change', () => {
    const policy = new ReactiveController();
    const observation = { lidar: [.1, 1, 1, 1], goalDistance: .5, goalBearing: 0, linearVelocity: .5, angularVelocity: 0 };
    policy.reset({ lidarCount: 4, lidarFov: 2 * Math.PI });
    expect(policy.act(observation)).toEqual({ leftWheel: .8, rightWheel: .8 });
    policy.reset({ lidarCount: 4, lidarFov: Math.PI / 6 });
    expect(policy.act(observation).leftWheel).toBeGreaterThan(policy.act(observation).rightWheel);
  });
  it('uses the documented genome layout and dimensions', () => {
    expect(genomeSize(architecture)).toBe(226);
    const genome = createGenome(architecture, new SeededRandom(42));
    expect(genome).toHaveLength(226);
    const inputs = new Array<number>(13).fill(0.5);
    const output = forward(genome, architecture, inputs);
    expect(output).toHaveLength(2);
    expect(output.every(value => Number.isFinite(value) && value >= -1 && value <= 1)).toBe(true);
    expect(forward(genome, architecture, inputs)).toEqual(output);
    expect(forward(JSON.parse(JSON.stringify(genome)) as number[], architecture, inputs)).toEqual(output);
    expect(() => forward(genome, architecture, [0])).toThrow();
    expect(() => new NeuralController([NaN], architecture)).toThrow();
  });

  it('rejects an incompatible neural controller before the first physics or energy step', () => {
    const original = createGenome(architecture, new SeededRandom(42));
    const policy = new NeuralController(original, architecture);
    expect(() => new Simulation(emptyWorld(), { ...DEFAULT_ROBOT, lidarCount: 5 }, policy)).toThrow(/scanner/);
    const sim = new Simulation(emptyWorld(), DEFAULT_ROBOT, policy);
    expect(sim.state.energyUsed).toBe(0);
    sim.step();
    expect(sim.state.steps).toBe(1);
  });

  it('computes known hidden/output biases correctly', () => {
    const small: NetworkArchitecture = { inputs: 1, hidden: 1, outputs: 2 };
    const outputs = forward([2, 0.5, 3, 0.2, -1, -0.3], small, [0.25]);
    expect(outputs[0]).toBeCloseTo(Math.tanh(3 * Math.tanh(1) + 0.2));
    expect(outputs[1]).toBeCloseTo(Math.tanh(-Math.tanh(1) - 0.3));
  });

  it('copies input genome and architecture so external edits cannot change a controller', () => {
    const layout = { ...architecture };
    const genome = createGenome(layout, new SeededRandom(9));
    const controller = new NeuralController(genome, layout);
    const observation = new Simulation(emptyWorld(), DEFAULT_ROBOT, straight()).observation;
    const before = controller.act(observation);
    genome.fill(0);
    layout.hidden = 1;
    expect(controller.act(observation)).toEqual(before);
  });

  it('keeps exactly lidarCount + 4 observation values in stable order', () => {
    const observation: RobotObservation = { lidar: [1, 0.5, 0], goalDistance: 0.7, goalBearing: -0.5, linearVelocity: 0.2, angularVelocity: -1 };
    expect(observationVector(observation)).toEqual([1, 0.5, 0, 0.7, -0.5, 0.2, -1]);
  });

  it('replays seeded random controllers exactly after reset', () => {
    const controller = new RandomController(7);
    const first = Array.from({ length: 60 }, () => controller.act());
    controller.reset();
    expect(Array.from({ length: 60 }, () => controller.act())).toEqual(first);
    expect(first.every(action => Math.abs(action.leftWheel) <= 1 && Math.abs(action.rightWheel) <= 1)).toBe(true);
  });

  it('reactive baseline reaches an unobstructed goal using observations alone', () => {
    const sim = new Simulation(emptyWorld(), DEFAULT_ROBOT, new ReactiveController());
    while (!sim.state.done) sim.step();
    expect(sim.state.goalReached).toBe(true);
    expect(sim.state.collisions).toBe(0);
  });

  it('reproduces an entire neural trajectory with the same seed', () => {
    const run = () => {
      const sim = new Simulation(getCourse('slalom', 123), { ...DEFAULT_ROBOT, maxSteps: 120 }, new NeuralController(createGenome(architecture, new SeededRandom(123)), architecture));
      while (!sim.state.done) sim.step();
      return { state: sim.state, result: sim.result(), trail: sim.trail };
    };
    expect(run()).toEqual(run());
  });
});

describe('course construction', () => {
  it('varies starting pose by seed, preserves geometry, and returns isolated copies', () => {
    const a = getCourse('slalom', 42);
    const b = getCourse('slalom', 43);
    expect(a.spawn).not.toEqual(b.spawn);
    expect(a.obstacles).toEqual(b.obstacles);
    a.obstacles.length = 0;
    expect(getCourse('slalom', 42).obstacles.length).toBeGreaterThan(0);
    expect(() => getCourse('missing')).toThrow();
  });

  it('keeps seeded start poses deterministic and collision-free across every course', () => {
    for (const course of COURSES) {
      for (const seed of [0, 1, 42, 99, 1024, 0xffffffff]) {
        const world = getCourse(course.id, seed);
        expect(world.spawn).toEqual(getCourse(course.id, seed).spawn);
        expect(collides(world, world.spawn, DEFAULT_ROBOT.radius)).toBe(false);
        expect(collides(world, world.goal, DEFAULT_ROBOT.radius)).toBe(false);
      }
    }
  });

  it.each(COURSES)('$name has a collision-free disk path from spawn to goal', ({ id }) => {
    const world = getCourse(id);
    const spacing = 10;
    const columns = Math.floor(world.width / spacing);
    const rows = Math.floor(world.height / spacing);
    const startX = Math.round(world.spawn.x / spacing);
    const startY = Math.round(world.spawn.y / spacing);
    const queue: [number, number][] = [[startX, startY]];
    const visited = new Set<number>([startY * columns + startX]);
    let reached = false;
    // Inflate radius by grid half-diagonal so adjacent free cells connect safely.
    const safeRadius = DEFAULT_ROBOT.radius + spacing / Math.sqrt(2);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const [x, y] = queue[cursor]!;
      if (Math.hypot(x * spacing - world.goal.x, y * spacing - world.goal.y) <= world.goal.radius) { reached = true; break; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx!;
        const ny = y + dy!;
        const key = ny * columns + nx;
        if (nx < 1 || ny < 1 || nx >= columns || ny >= rows || visited.has(key)) continue;
        visited.add(key);
        if (!collides(world, { x: nx * spacing, y: ny * spacing }, safeRadius)) queue.push([nx, ny]);
      }
    }
    expect(reached).toBe(true);
  });
});
