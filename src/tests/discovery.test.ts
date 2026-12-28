import { expect, test } from 'vitest';
import { RandomController } from '../controllers/RandomController';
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
    for (const driver of [new ReactiveController(), new RandomController(DISCOVERY.seed)]) {
      const sim = new Simulation(world, DISCOVERY.robot, driver);
      while (!sim.state.done) sim.step();
      const success = driver instanceof ReactiveController && course === DISCOVERY.courseId;
      expect(sim.state.goalReached).toBe(success);
      expect(sim.state.steps).toBe(success ? 831 : 1500);
    }
  }
});
