export interface Vec2 { x: number; y: number }
export type Obstacle = { kind: 'rect'; x: number; y: number; width: number; height: number } | { kind: 'circle'; x: number; y: number; radius: number };
export interface World { id: string; name: string; description: string; width: number; height: number; spawn: Vec2 & { heading: number }; goal: Vec2 & { radius: number }; obstacles: Obstacle[]; checkpoints: (Vec2 & { radius: number })[] }
export interface RobotConfig { radius: number; wheelbase: number; maxWheelSpeed: number; maxAngularSpeed: number; lidarCount: number; lidarRange: number; lidarFov: number; goalSensing: boolean; fixedDt: number; maxSteps: number; batteryCapacity: number }
export interface RobotObservation { lidar: number[]; goalDistance: number; goalBearing: number; linearVelocity: number; angularVelocity: number }
export interface RobotAction { leftWheel: number; rightWheel: number }
export type ScannerGeometry = Readonly<Pick<RobotConfig, 'lidarCount' | 'lidarFov'>>;
export interface RobotController { reset(scanner: ScannerGeometry): void; act(observation: RobotObservation): RobotAction }
export interface EpisodeEnergy {
  energyRemaining: number;
  energyUsed: number;
  terminationReason: 'goal' | 'battery' | 'step-budget' | null;
}
export interface RobotState extends Vec2, EpisodeEnergy { id: string; heading: number; leftWheel: number; rightWheel: number; linearVelocity: number; angularVelocity: number; steps: number; collisions: number; distanceTraveled: number; startGoalDistance: number; minGoalDistance: number; goalDistance: number; goalReached: boolean; stationarySteps: number; checkpointsReached: number; done: boolean }
export interface EvaluationResult extends EpisodeEnergy { goalReached: boolean; timeToGoal: number | null; finalDistance: number; minDistance: number; startDistance: number; collisions: number; distanceTraveled: number; steps: number; maxSteps: number; stationarySteps: number; checkpointsReached: number; totalCheckpoints: number; fitness: number }
export interface NetworkArchitecture { inputs: number; hidden: number; outputs: 2 }
export interface Individual { id: string; genome: number[]; result: EvaluationResult | null }
export interface GenerationStats { generation: number; best: number; mean: number; median: number; worst: number; successRate: number; championTime: number | null; averageCollisions: number; evaluated: number; durationMs: number; evaluationsPerSecond: number; stepsPerSecond: number }
export interface Champion { id: string; genome: number[]; result: EvaluationResult; generation: number }
export interface ExperimentConfig { seed: number; courseId: string; populationSize: number; mutationRate: number; mutationSigma: number; eliteFraction: number; tournamentSize: number; crossoverRate: number; hiddenSize: number; robot: RobotConfig }
export interface RobotSnapshot { state: RobotState; observation: RobotObservation; fitness: number; trail: Vec2[] }
export interface EvolutionSnapshot { generation: number; episodeStep: number; evaluated: number; populationSize: number; robots: RobotSnapshot[]; history: GenerationStats[]; champion: Champion | null; totalEvaluations: number; totalSteps: number }
