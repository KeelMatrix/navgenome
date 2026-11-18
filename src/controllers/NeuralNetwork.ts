import { SeededRandom } from '../core/Random';
import type { NetworkArchitecture, RobotObservation } from '../core/types';

function validateArchitecture(architecture: NetworkArchitecture): void {
  if (!Number.isInteger(architecture.inputs) || architecture.inputs < 1 || !Number.isInteger(architecture.hidden) || architecture.hidden < 1 || architecture.outputs !== 2) throw new Error('Network requires positive input/hidden sizes and two outputs');
}

/** Hidden rows (input weights then bias), followed by output rows (hidden weights then bias). */
export function genomeSize(architecture: NetworkArchitecture): number {
  validateArchitecture(architecture);
  return (architecture.inputs + 1) * architecture.hidden + (architecture.hidden + 1) * architecture.outputs;
}

export function createGenome(architecture: NetworkArchitecture, rng: SeededRandom): number[] {
  const genome = new Array<number>(genomeSize(architecture));
  let index = 0;
  const hiddenScale = Math.sqrt(2 / (architecture.inputs + architecture.hidden));
  const outputScale = Math.sqrt(2 / (architecture.hidden + architecture.outputs));
  for (let hidden = 0; hidden < architecture.hidden; hidden++) {
    for (let input = 0; input < architecture.inputs; input++) genome[index++] = rng.gaussian() * hiddenScale;
    genome[index++] = rng.gaussian() * 0.1;
  }
  for (let output = 0; output < architecture.outputs; output++) {
    for (let hidden = 0; hidden < architecture.hidden; hidden++) genome[index++] = rng.gaussian() * outputScale;
    genome[index++] = rng.gaussian() * 0.1;
  }
  return genome;
}

export function forward(genome: readonly number[], architecture: NetworkArchitecture, inputs: readonly number[]): [number, number] {
  if (genome.length !== genomeSize(architecture)) throw new Error('Genome length does not match network architecture');
  if (inputs.length !== architecture.inputs) throw new Error('Observation length does not match network inputs');
  const hidden = new Array<number>(architecture.hidden);
  let index = 0;
  for (let neuron = 0; neuron < architecture.hidden; neuron++) {
    let activation = 0;
    for (let input = 0; input < architecture.inputs; input++) activation += genome[index++]! * inputs[input]!;
    hidden[neuron] = Math.tanh(activation + genome[index++]!);
  }
  const output: [number, number] = [0, 0];
  for (let neuron = 0; neuron < architecture.outputs; neuron++) {
    let activation = 0;
    for (let input = 0; input < architecture.hidden; input++) activation += genome[index++]! * hidden[input]!;
    output[neuron] = Math.tanh(activation + genome[index++]!);
  }
  return output;
}

export function observationVector(observation: RobotObservation): number[] {
  return [...observation.lidar, observation.goalDistance, observation.goalBearing, observation.linearVelocity, observation.angularVelocity];
}
