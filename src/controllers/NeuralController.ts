import type { NetworkArchitecture, RobotAction, RobotController, RobotObservation, ScannerGeometry } from '../core/types';
import { forward, genomeSize, observationVector } from './NeuralNetwork';

export class NeuralController implements RobotController {
  private readonly genome: number[];
  private readonly architecture: NetworkArchitecture;

  constructor(genome: number[], architecture: NetworkArchitecture) {
    if (genome.length !== genomeSize(architecture) || !genome.every(Number.isFinite)) throw new Error('Invalid neural controller genome');
    this.genome = [...genome];
    this.architecture = { ...architecture };
  }

  reset(scanner: ScannerGeometry): void {
    if (this.architecture.inputs !== scanner.lidarCount + 4) throw new Error('Neural controller inputs do not match the configured scanner.');
  }
  act(observation: RobotObservation): RobotAction {
    // Output 0 drives the right wheel and output 1 drives the left wheel.
    const [rightWheel, leftWheel] = forward(this.genome, this.architecture, observationVector(observation));
    return { leftWheel, rightWheel };
  }
}
