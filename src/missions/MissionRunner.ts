import { NeuralController } from '../controllers/NeuralController';
import { genomeSize } from '../controllers/NeuralNetwork';
import { ReactiveController } from '../controllers/ReactiveController';
import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { Simulation } from '../core/Simulation';
import type { NetworkArchitecture, RobotAction, RobotConfig, RobotObservation, RobotSnapshot, RobotState } from '../core/types';
import { parseController, validateRobot, type ControllerFile } from '../experiments/ExperimentStorage';
import { validateTrainingArtifact, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { deriveDesign, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { ENGINE_VERSION, type RecordedEngine } from '../robust/CompletedEpisode';
import { immutableCopy } from '../robust/Evaluation';
import { MissionObjectives, type MissionEvent } from './MissionObjectives';
import { checkMissionClearance, validateMissionPlan, type MissionPlan } from './Plan';

export type { MissionEvent, MissionProgress } from './MissionObjectives';
export type MissionController =
  | { kind: 'reactive' | 'manual'; policySeed: number }
  | { kind: 'neural'; policySeed: number; architecture: NetworkArchitecture; genome: number[]; trainedRobot: RobotConfig; training?: TrainingArtifact };
export interface FrozenDeployment {
  plan: MissionPlan;
  blueprint: Blueprint;
  robot: RobotConfig;
  controller: MissionController;
  mode: 'autonomous' | 'practice';
}
export type MissionStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
export type TerminalStatus = Exclude<MissionStatus, 'running'>;
export type MissionReason = 'objectives' | 'battery' | 'step-budget' | 'cancelled' | 'interrupted';
export interface MissionMeasurements {
  steps: number; x: number; y: number; heading: number; energyUsed: number; energyRemaining: number;
  distanceTraveled: number; collisions: number; dwellTicks: number;
}
export interface MissionSummary {
  completedObjectives: number; totalObjectives: number; score: number | null; elapsedSeconds: number;
}
export interface MissionReport {
  format: 'navgenome-mission-attempt';
  version: 1;
  engineVersion: 1;
  coreEngine: RecordedEngine;
  deployment: FrozenDeployment;
  status: TerminalStatus;
  reason: MissionReason;
  events: MissionEvent[];
  actions: RobotAction[];
  measurements: MissionMeasurements;
  summary: MissionSummary;
}

export function missionNeuralController(file: ControllerFile): MissionController {
  const trained = parseController(file);
  return { kind: 'neural', policySeed: 0, architecture: trained.architecture, genome: trained.genome, trainedRobot: trained.robot };
}

function validatePolicy(policy: MissionController, robot: RobotConfig): MissionController {
  if (!policy || !Number.isInteger(policy.policySeed) || policy.policySeed < 0 || policy.policySeed > 0xffffffff) throw new Error('Policy seed must be an unsigned 32-bit integer.');
  if (policy.kind === 'reactive' || policy.kind === 'manual') return { kind: policy.kind, policySeed: policy.policySeed };
  if (policy.kind !== 'neural') throw new Error('Unknown mission controller.');
  const trainedRobot = validateRobot(policy.trainedRobot);
  if (policy.architecture?.inputs !== robot.lidarCount + 4 || policy.architecture.inputs !== trainedRobot.lidarCount + 4) throw new Error('Controller inputs do not match this scanner. Select the trained scanner or use reactive control.');
  // Episode duration is a mission constraint. Chassis, hardware, sensors and integration must match.
  if (canonical({ ...trainedRobot, maxSteps: robot.maxSteps }) !== canonical(robot)) throw new Error('Design differs from the robot this controller was trained on. Match its components or use reactive control.');
  const { inputs, hidden, outputs } = policy.architecture;
  if (!Number.isInteger(hidden) || hidden < 2 || hidden > 64 || outputs !== 2 || !Array.isArray(policy.genome)
    || policy.genome.length !== genomeSize(policy.architecture) || !policy.genome.every(weight => Number.isFinite(weight) && Math.abs(weight) <= 10)) throw new Error('Invalid mission controller architecture or genome.');
  const training = policy.training === undefined ? undefined : validateTrainingArtifact(policy.training);
  if (training && (canonical(training.plan.robot) !== canonical(trainedRobot) || canonical(training.plan.architecture) !== canonical(policy.architecture)
    || training.plan.settings.policySeed !== policy.policySeed || canonical(training.champion.genome) !== canonical(policy.genome))) {
    throw new Error('Mission training provenance differs from the selected genome, architecture, policy seed or trained robot.');
  }
  return { kind: 'neural', policySeed: policy.policySeed, architecture: { inputs, hidden, outputs }, genome: [...policy.genome], trainedRobot,
    ...(training ? { training } : {}) };
}

// Only factory-produced, deeply frozen plans can bypass repeat preflight on deployment.
const preflighted = new WeakSet<FrozenDeployment>();

export function freezeDeployment(plan: MissionPlan, draft: Blueprint, controller: MissionController = { kind: 'reactive', policySeed: 0 }): FrozenDeployment {
  const mission = validateMissionPlan(plan);
  const blueprint = validateBlueprint(draft);
  const { robot, cost } = deriveDesign(blueprint);
  if (cost > mission.constraints.maxDesignCost) throw new Error('Design exceeds the mission credit limit.');
  const policy = validatePolicy(controller, robot);
  const clearance = checkMissionClearance(mission, robot.radius);
  if (!clearance.reachable) throw new Error('Clearance check failed. ' + clearance.reason);
  const deployment = immutableCopy<FrozenDeployment>({ plan: mission, blueprint, robot, controller: policy, mode: policy.kind === 'manual' ? 'practice' : 'autonomous' });
  preflighted.add(deployment);
  return deployment;
}

export function validateDeployment(value: unknown): FrozenDeployment {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a frozen mission deployment.');
  const deployment = value as FrozenDeployment;
  if (preflighted.has(deployment)) return deployment;
  if (!deployment.controller) throw new Error('Missing frozen mission controller.');
  const checked = freezeDeployment(deployment.plan, deployment.blueprint, deployment.controller);
  if (canonical(checked) !== canonical(value)) throw new Error('Mission deployment differs from its validated plan, robot, controller or execution mode.');
  return checked;
}

/** Keep a suite's trusted geometry and hardware; validate and detach each new policy. */
export function withMissionController(base: FrozenDeployment, controller: MissionController): FrozenDeployment {
  const trusted = validateDeployment(base);
  const policy = immutableCopy(validatePolicy(controller, trusted.robot));
  const result: FrozenDeployment = Object.freeze({ ...trusted, controller: policy,
    mode: policy.kind === 'manual' ? 'practice' : 'autonomous' });
  preflighted.add(result);
  return result;
}

export function missionStartingEnergy({ robot, plan }: FrozenDeployment): number {
  return Math.min(robot.batteryCapacity, plan.energyLimit ?? robot.batteryCapacity);
}

/** Campaign scoring v1. Practice and abandoned attempts accrue no campaign points. */
export function summarizeMission(deployment: FrozenDeployment, status: TerminalStatus, events: readonly MissionEvent[], measured: MissionMeasurements): MissionSummary {
  const totalObjectives = deployment.plan.objectives.length;
  const completedObjectives = events.filter(event => event.kind !== 'complete').length;
  let score: number | null = null;
  if (deployment.mode === 'autonomous') {
    if (status === 'failed') score = Math.floor(800 * completedObjectives / totalObjectives);
    if (status === 'completed') {
      const chargeFraction = measured.energyRemaining / missionStartingEnergy(deployment);
      const timeFraction = 1 - measured.steps / deployment.plan.maxSteps;
      score = 1000 + Math.round(200 * chargeFraction + 100 * timeFraction + 50 / (1 + measured.collisions));
    }
  }
  return { completedObjectives, totalObjectives, score, elapsedSeconds: measured.steps * deployment.robot.fixedDt };
}

const coast: RobotAction = Object.freeze({ leftWheel: 0, rightWheel: 0 });

export interface MissionTick {
  tick: number;
  stage: number;
  dwellBefore: number;
  observation: RobotObservation;
  action: RobotAction;
  post: RobotState;
  stageAfter: number;
  dwellAfter: number;
  cargoAfter: string | null;
  events: MissionEvent[];
}

export class MissionRunner {
  readonly deployment: FrozenDeployment;
  private readonly objectives: MissionObjectives;
  private readonly simulation: Simulation;
  private readonly actions: RobotAction[] = [];
  private manualAction: RobotAction = coast;
  private departure: 'cancelled' | 'interrupted' | null = null;

  constructor(input: FrozenDeployment, private readonly observeTick?: (sample: MissionTick) => void) {
    this.deployment = validateDeployment(input);
    const { plan, robot, controller } = this.deployment;
    this.objectives = new MissionObjectives(plan.objectives);
    const policy = controller.kind === 'neural' ? new NeuralController(controller.genome, controller.architecture)
      : controller.kind === 'reactive' ? new ReactiveController()
        : { reset() {}, act: () => { this.actions.push({ ...this.manualAction }); return this.manualAction; } };
    this.simulation = new Simulation(plan.world, { ...robot, maxSteps: plan.maxSteps }, policy, 'rescue-robot',
      { objectives: this.objectives, initialEnergy: missionStartingEnergy(this.deployment) });
  }

  get status(): MissionStatus {
    if (this.departure) return this.departure;
    const { terminationReason } = this.simulation.state;
    if (terminationReason === 'goal') return 'completed';
    return terminationReason === null ? 'running' : 'failed';
  }
  get progress() { return this.objectives.progress; }
  get steps(): number { return this.simulation.state.steps; }

  advance(ticks: number, manualAction?: RobotAction): void {
    if (!Number.isSafeInteger(ticks) || ticks < 0 || ticks > this.deployment.plan.maxSteps) throw new RangeError('Tick count exceeds the mission budget.');
    if (this.status !== 'running') return;
    if (manualAction) {
      if (this.deployment.mode !== 'practice') throw new Error('Autonomous missions cannot accept manual input.');
      if (![manualAction.leftWheel, manualAction.rightWheel].every(wheel => Number.isFinite(wheel) && Math.abs(wheel) <= 1)) throw new Error('Practice wheels must be in [-1, 1].');
    }
    this.manualAction = manualAction ?? coast;
    for (let tick = 0; tick < ticks && !this.simulation.state.done; tick++) {
      if (this.observeTick) this.stepObserved(this.observeTick);
      else this.simulation.step();
    }
  }

  private stepObserved(observe: (sample: MissionTick) => void): void {
    const before = this.progress;
    const input = this.simulation.observation;
    const observation = { ...input, lidar: [...input.lidar] };
    const action = this.simulation.step()!;
    const post = { ...this.simulation.state };
    const after = this.progress;
    observe({ tick: post.steps, stage: before.index, dwellBefore: before.dwellTicks,
      observation, action: { ...action }, post, stageAfter: after.index, dwellAfter: after.dwellTicks,
      cargoAfter: after.cargo, events: after.events.slice(before.events.length) });
  }

  finish(): MissionReport {
    if (this.deployment.mode === 'practice' && this.status === 'running') throw new Error('Advance Practice using the recorded wheel commands.');
    this.advance(this.deployment.plan.maxSteps);
    return this.report();
  }

  stop(reason: 'cancelled' | 'interrupted'): void {
    if (this.status === 'running') this.departure = reason;
  }

  snapshot(): RobotSnapshot {
    const { state, trail, observation } = this.simulation;
    return { state: { ...state }, trail: trail.map(point => ({ ...point })), observation: { ...observation, lidar: [...observation.lidar] }, fitness: 0 };
  }

  report(): MissionReport {
    const status = this.status;
    if (status === 'running') throw new Error('Finish or stop the mission before exporting its evidence.');
    const { x, y, heading, steps, energyUsed, energyRemaining, distanceTraveled, collisions, terminationReason } = this.simulation.state;
    const reason = this.departure ?? (terminationReason === 'goal' ? 'objectives' : terminationReason);
    if (!reason) throw new Error('Mission outcome has no termination reason.');
    const { events, dwellTicks } = this.progress;
    const measurements = { x, y, heading, steps, energyUsed, energyRemaining, distanceTraveled, collisions, dwellTicks };
    return { format: 'navgenome-mission-attempt', version: 1, engineVersion: 1, coreEngine: ENGINE_VERSION, deployment: this.deployment,
      status, reason, events, actions: this.actions.map(action => ({ ...action })), measurements,
      summary: summarizeMission(this.deployment, status, events, measurements) };
  }
}
