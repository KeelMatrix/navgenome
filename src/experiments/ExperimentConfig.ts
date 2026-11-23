import type { ExperimentConfig, RobotConfig } from '../core/types';
export const DEFAULT_ROBOT: RobotConfig = { radius: 9, wheelbase: 20, maxWheelSpeed: 80, maxAngularSpeed: 5, lidarCount: 9, lidarRange: 150, lidarFov: Math.PI, goalSensing: true, fixedDt: 1 / 60, maxSteps: 1500, batteryCapacity: 100 };
export const DEFAULT_CONFIG: ExperimentConfig = { seed: 42, courseId: 'slalom', populationSize: 60, mutationRate: 0.12, mutationSigma: 0.25, eliteFraction: 0.1, tournamentSize: 4, crossoverRate: 0.7, hiddenSize: 14, robot: { ...DEFAULT_ROBOT } };
export function cloneConfig(config: ExperimentConfig): ExperimentConfig { return { ...config, robot: { ...config.robot } }; }
