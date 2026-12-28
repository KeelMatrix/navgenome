import { describe, expect, it } from 'vitest';
import example from '../../public/examples/generalist-controller.json';
import { createProceduralDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import { parseController } from '../experiments/ExperimentStorage';
import { ENGINE_VERSION } from '../robust/CompletedEpisode';
import { TransferSession } from '../transfer/TransferSession';

describe('bundled generalist example', () => {
  it.each([
    { seed: 582326639, end: 'goal', steps: 1114, contacts: 0, energyUsed: 30.943382591401047, fitness: 1135.2312813096348 },
    { seed: 1681882769, end: 'step-budget', steps: 1500, contacts: 1200, energyUsed: 39.7403415224542, fitness: 14.850356502342152 },
  ])('reproduces the v4 measurement of the recorded weights on seed $seed', ({ seed, end, steps, contacts, energyUsed, fitness }) => {
    expect(ENGINE_VERSION).toBe('navgenome-fixed-step-v4');
    const controller = parseController(example);
    const environment = instantiateEnvironment(createProceduralDefinition(seed, 'medium', { robotRadius: controller.robot.radius }));
    const session = new TransferSession(environment, controller);
    while (!session.done) session.step(120);
    const champion = session.snapshot().find(policy => policy.id === 'champion')!;
    expect(champion.result).toMatchObject({ goalReached: end === 'goal', terminationReason: end, steps,
      collisions: contacts, energyUsed, fitness });
    expect(controller.training.provenance?.reportHash).toBe('9cfff60b030cd6ade1d0da18f041a3b8e7e80ff256bfac9c57897ee46873474c');
    expect(session.report().complete).toBe(true);
  });
});
