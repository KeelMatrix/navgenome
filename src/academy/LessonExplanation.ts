import type { AcademyOutcome } from './Academy';
import { measuredDifference } from '../missions/RunExplanation';

export function lessonExplanation(outcome: AcademyOutcome) {
  const [first, second, third] = outcome.reports;
  const shape = first.deployment.blueprint;
  switch (outcome.activity) {
    case 'fit': case 'gate-challenge':
      return { comparison: 'This ' + shape.chassis + ' body is ' + first.deployment.robot.radius * 2 + ' units across. The opening is 24 units wide. With the ' + shape.motor + ' motor, the robot used ' + first.measurements.energyUsed.toFixed(3) + ' energy units.',
        next:'Keep the chassis and try a different motor to compare time and energy on this route.' };
    case 'scan':
      return { comparison:measuredDifference(first, second, 'The ' + second.deployment.blueprint.fov + '° fan', 'The ' + shape.fov + '° reference'),
        next:'Try another scanner angle with the same driver and compare the delivery and energy used.' };
    case 'power':
      return { comparison:measuredDifference(first, second, 'The ' + second.deployment.blueprint.motor + ' motor', 'The ' + shape.motor + ' reference'),
        next:'Try the other motor setting. Compare how long each robot takes to finish all three inspection holds.' };
    case 'mutation':
      return { comparison:measuredDifference(second, third, 'The offspring', 'Its selected parent'),
        next:'Change the mutation seed and compare the new offspring with the same parent on this field.' };
    case 'generalization':
      return { comparison:measuredDifference(first, second, 'The robot on the published evaluation field', 'The same driver on the training field'),
        next:'Choose another published field to test these same weights on a different route.' };
    case 'energy-challenge':
      return { comparison:'The run used ' + first.measurements.energyUsed.toFixed(3) + ' of the 24 energy units allowed for a qualifying completion.',
        next:'Change the battery and retry the same relay and return trip.' };
    case 'survey-challenge':
      return { comparison:'The robot completed ' + first.events.filter(e => e.kind === 'inspect').length + ' of the three inspection holds using ' + first.measurements.energyUsed.toFixed(3) + ' energy units. The challenge allows 20.',
        next:'Change the motor while keeping the other parts, then compare the inspection holds and energy.' };
  }
}
