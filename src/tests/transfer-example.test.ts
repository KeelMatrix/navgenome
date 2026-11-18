import { describe, expect, it } from 'vitest';
import example from '../../public/examples/generalist-controller.json';
import { createProceduralDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import { parseController } from '../experiments/ExperimentStorage';
import { TransferSession } from '../transfer/TransferSession';

describe('bundled generalist example', () => {
  it.each([
    { seed: 582326639, success: true, fitness: 1135.2312813096346 },
    { seed: 1681882769, success: false, fitness: 14.850356502341668 },
  ])('reproduces the recorded champion outcome on seed $seed', ({ seed, success, fitness }) => {
    const controller = parseController(example);
    const environment = instantiateEnvironment(createProceduralDefinition(seed, 'medium', { robotRadius: controller.robot.radius }));
    const session = new TransferSession(environment, controller);
    while (!session.done) session.step(120);
    const champion = session.snapshot().find(policy => policy.id === 'champion')!;
    expect(champion.result.goalReached).toBe(success);
    expect(champion.result.fitness).toBe(fitness);
    expect(controller.training.provenance?.reportHash).toBe('fe348abb22f63f00de99ee004a1e7ea7076cbb51f15f60745e23964e52d21a29');
    expect(session.report().complete).toBe(true);
  });
});
