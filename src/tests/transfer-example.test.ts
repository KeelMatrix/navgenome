import { describe, expect, it } from 'vitest';
import example from '../../public/examples/generalist-controller.json';
import { createProceduralDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import { parseController } from '../experiments/ExperimentStorage';
import { TransferSession } from '../transfer/TransferSession';

describe('bundled generalist example', () => {
  it.each([
    { seed: 582326639, end: 'goal', steps: 1114, energyUsed: 30.94338259140099, fitness: 1135.2312813096346 },
    { seed: 1681882769, end: 'step-budget', steps: 1500, energyUsed: 39.74034152245417, fitness: 14.850356502341668 },
  ])('reproduces the recorded champion outcome on seed $seed', ({ seed, end, steps, energyUsed, fitness }) => {
    const controller = parseController(example);
    const environment = instantiateEnvironment(createProceduralDefinition(seed, 'medium', { robotRadius: controller.robot.radius }));
    const session = new TransferSession(environment, controller);
    while (!session.done) session.step(120);
    const champion = session.snapshot().find(policy => policy.id === 'champion')!;
    expect(champion.result).toMatchObject({ goalReached: end === 'goal', terminationReason: end, steps });
    expect(champion.result.energyUsed).toBeCloseTo(energyUsed, 8);
    expect(champion.result.fitness).toBe(fitness);
    expect(controller.training.provenance?.reportHash).toBe('fe348abb22f63f00de99ee004a1e7ea7076cbb51f15f60745e23964e52d21a29');
    expect(session.report().complete).toBe(true);
  });
});
