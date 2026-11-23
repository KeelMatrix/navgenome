import type { RobotConfig } from './types';

/** Simulation energy units per second. Wheel efforts are the normalized commands applied by physics. */
export function energyRate(config: RobotConfig, leftWheel: number, rightWheel: number): number {
  const scanner = 0.012 * config.lidarCount * (config.lidarRange / 100) * (1 + config.lidarFov / (2 * Math.PI));
  const effort = (Math.abs(leftWheel) + Math.abs(rightWheel)) / 2;
  return 0.4 + scanner + 0.02 * config.maxWheelSpeed * effort;
}
