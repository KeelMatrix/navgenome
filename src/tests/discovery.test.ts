import { expect, test } from 'vitest';
import { actionSeed, RandomController } from '../controllers/RandomController';
import { ReactiveController } from '../controllers/ReactiveController';
import { Simulation } from '../core/Simulation';
import { Discovery, DISCOVERY, GENERATIONS, TEST_COURSE } from '../evolution/Discovery';
import { getCourse } from '../environments/Course';

test('six real generations improve on Slalom and replay the unchanged champion on different geometry', () => {
  const demo = new Discovery();
  demo.phase = 'training';
  demo.replay(true);
  expect(demo.phase).toBe('training');
  demo.advance(GENERATIONS * DISCOVERY.robot.maxSteps + DISCOVERY.robot.maxSteps);
  expect(demo.runner.totalEvaluations).toBe(144);
  expect(demo.runner.history.map(row => row.successRate)).toEqual([0,0,0,0,0,1/24]);
  expect(demo.done).toBe(true);
  expect(demo.trials[0].result().finalDistance).toBeCloseTo(640.554, 2);
  const champion = structuredClone(demo.runner.champion);
  expect(demo.trials[1].result()).toMatchObject({ goalReached: true, steps: 857, collisions: 0 });
  expect(demo.trials[1].result().finalDistance).toEqual(champion!.result.finalDistance);
  demo.replay(true);
  expect(demo.field.obstacles).not.toEqual(demo.runner.world.obstacles);
  demo.advance(1500);
  expect(demo.trials[0].result()).toMatchObject({ goalReached: false, steps: 1500 });
  expect(Math.round(demo.trials[0].result().finalDistance)).toBe(808);
  demo.replay(false);
  demo.advance(1500);
  expect(demo.runner.champion).toEqual(champion);
  expect(demo.runner.totalEvaluations).toBe(144);
  expect(demo.trials[1].result().steps).toBe(857);
}, 15000);

test('reference drivers get identical geometry, sensor settings and budgets', () => {
  for (const course of [DISCOVERY.courseId, TEST_COURSE]) {
    const world = getCourse(course, DISCOVERY.seed);
    for (const driver of [new ReactiveController(), new RandomController(actionSeed(DISCOVERY.seed))]) {
      const sim = new Simulation(world, DISCOVERY.robot, driver);
      while (!sim.state.done) sim.step();
      const success = driver instanceof ReactiveController && course === DISCOVERY.courseId;
      expect(sim.state.goalReached).toBe(success);
      expect(sim.state.steps).toBe(success ? 831 : 1500);
    }
  }
});

test('retraining keeps the original frozen and compares both on the chosen course', () => {
  const original = new Discovery();
  original.advance(11000);
  original.replay(true, 'maze');
  original.advance(1500);
  const before = structuredClone(original.runner.champion);
  const next = original.challenge(0.3);
  expect(next.runner.config).toMatchObject({ seed: 7, populationSize: 24, mutationRate: 0.3, courseId: 'maze' });
  expect(next.runner.population[0].genome).toEqual(before!.genome);
  next.advance(11000);
  expect(next.trials[0].result()).toEqual(original.trials[0].result());
  expect(next.baseline).toEqual(before);
  expect(next.challenge(0.04).baseline).toEqual(before);
}, 15000);

test('action draws are independent of pose and repeatable by trial', () => {
  const seeds = Array.from({length:5}, (_, trial) => actionSeed(7, trial));
  expect(new Set([7, ...seeds]).size).toBe(6);
  expect(new RandomController(seeds[0]).act()).not.toEqual(new RandomController(7).act());
});
