import type { NetworkArchitecture, RobotAction, RobotController, RobotObservation } from '../core/types';
import { forward, genomeSize, observationVector } from './NeuralNetwork';

export class NeuralController implements RobotController {
  private readonly genome: number[];
  private readonly architecture: NetworkArchitecture;

  constructor(genome: number[], architecture: NetworkArchitecture) {
    if (genome.length !== genomeSize(architecture) || !genome.every(Number.isFinite)) throw new Error('Invalid neural controller genome');
    this.genome = [...genome];
    this.architecture = { ...architecture };
  }

  reset(): void { /* This feedforward policy has no recurrent state. */ }
  act(observation: RobotObservation): RobotAction {
    const [leftWheel, rightWheel] = forward(this.genome, this.architecture, observationVector(observation));
    return { leftWheel, rightWheel };
  }
}
