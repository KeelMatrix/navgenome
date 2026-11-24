import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { SeededRandom } from '../core/Random';
import type { NetworkArchitecture, RobotConfig } from '../core/types';
import type { GeneticConfig } from '../evolution/GeneticAlgorithm';
import { validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { freezeDeployment, type FrozenDeployment } from '../missions/MissionRunner';
import { createMissionPlan, validateMissionPlan, type MissionPlan } from '../missions/Plan';
import { MISSION_TRAINING_FITNESS_VERSION } from './Fitness';

export interface TrainingSettings extends GeneticConfig {
  seed: number; evaluationSeed: number; policySeed: number;
  populationSize: number; generations: number; hiddenSize: number; trainingCases: number; evaluationCases: number;
}
export const DEFAULT_TRAINING_SETTINGS: Readonly<TrainingSettings> = Object.freeze({
  seed: 42, evaluationSeed: 271828, policySeed: 0, populationSize: 8, generations: 5,
  hiddenSize: 4, mutationRate: 0.14, mutationSigma: 0.45, crossoverRate: 0.65,
  eliteFraction: 0.2, tournamentSize: 3, trainingCases: 2, evaluationCases: 3,
});
export const MAX_TRAINING_TICKS = 1_200_000;
export const MAX_TRAINING_CASES = 3;
export const MAX_EVALUATION_CASES = 5;
export interface TrainingPlan {
  version: 1; fitnessVersion: 1; blueprint: Blueprint; robot: RobotConfig; architecture: NetworkArchitecture;
  settings: TrainingSettings; training: readonly MissionPlan[]; evaluation: readonly MissionPlan[];
  maxCandidates: number; maxEpisodes: number; maxTicks: number;
}

export function missionTaskIdentity(plan: MissionPlan): string {
  const { world, objectives } = plan;
  const packages = [...new Set(objectives.map(o => o.packageId))];
  return canonical({ width: world.width, height: world.height, spawn: world.spawn,
    obstacles: world.obstacles.map(o => canonical(o)).sort(),
    objectives: objectives.map(o => ({ kind: o.kind, region: o.region, dwellTicks: o.dwellTicks,
      maxSpeed: o.maxSpeed, package: o.packageId === null ? null : packages.indexOf(o.packageId),
      dependency: o.dependsOn === null ? null : objectives.findIndex(previous => previous.id === o.dependsOn) })),
    maxSteps: plan.maxSteps, energyLimit: plan.energyLimit });
}

function checkSettings(settings: TrainingSettings, procedural: boolean): void {
  if (Object.keys(settings).some(k => !Object.hasOwn(DEFAULT_TRAINING_SETTINGS, k))) throw new Error('Unknown mission training setting.');
  for (const [key, low, high, integral] of [
    ['seed', 0, 0xffffffff, true], ['evaluationSeed', 0, 0xffffffff, true], ['policySeed', 0, 0xffffffff, true],
    ['populationSize', 2, 24, true], ['generations', 2, 12, true], ['hiddenSize', 2, 16, true],
    ['trainingCases', 1, MAX_TRAINING_CASES, true], ['evaluationCases', procedural ? 1 : 0, MAX_EVALUATION_CASES, true],
    ['mutationRate', 0, 1, false], ['mutationSigma', 0, 2, false], ['crossoverRate', 0, 1, false],
    ['eliteFraction', 0.01, 0.5, false], ['tournamentSize', 2, 12, true],
  ] as const) {
    const value = settings[key];
    if (!Number.isFinite(value) || value < low || value > high || (integral && !Number.isInteger(value))) {
      throw new Error(key + ' must be ' + (integral ? 'an integer ' : '') + 'between ' + low + ' and ' + high + '.');
    }
  }
}

interface PreparedSuite { training: readonly FrozenDeployment[]; evaluation: readonly FrozenDeployment[] }
const prepared = new WeakMap<TrainingPlan, PreparedSuite>();

export function createTrainingPlan(mission: MissionPlan, draft: Blueprint, overrides: Partial<TrainingSettings> = {}): TrainingPlan {
  const first = validateMissionPlan(mission);
  const blueprint = validateBlueprint(draft);
  const procedural = first.id === 'unfamiliar-territory';
  const settings = { ...DEFAULT_TRAINING_SETTINGS, ...overrides };
  checkSettings(settings, procedural);
  if (!procedural) { settings.trainingCases = 1; settings.evaluationCases = 0; }
  const maxCandidates = settings.populationSize * settings.generations;
  const maxEpisodes = (maxCandidates + 1) * settings.trainingCases + settings.evaluationCases;
  const maxTicks = maxEpisodes * first.maxSteps;
  if (maxTicks > MAX_TRAINING_TICKS) throw new Error('Maximum work exceeds 1,200,000 ticks. Reduce population, generations or suite size.');

  const training = [first];
  const evaluation: MissionPlan[] = [];
  const seen = new Set([missionTaskIdentity(first)]);
  function fill(suite: MissionPlan[], size: number, seed: number) {
    const rng = new SeededRandom(seed);
    // Distinct labels can regenerate identical fallback layouts. Compare the
    // physical task, with a bounded search even for a saturated generator.
    for (let i = 0; suite.length < size && i < 32; i++) {
      const next = createMissionPlan(first.id, Math.floor(rng.next() * 0x100000000));
      const key = missionTaskIdentity(next);
      if (!seen.has(key)) { seen.add(key); suite.push(next); }
    }
    if (suite.length !== size) throw new Error('Insufficient distinct mission geometries within the generation budget.');
  }
  if (procedural) {
    fill(training, settings.trainingCases, first.seed!);
    fill(evaluation, settings.evaluationCases, settings.evaluationSeed);
  }
  const reference = { kind: 'reactive' as const, policySeed: settings.policySeed };
  const bind = (p: MissionPlan) => freezeDeployment(p, blueprint, reference);
  const deployments = { training: Object.freeze(training.map(bind)), evaluation: Object.freeze(evaluation.map(bind)) };
  const robot = deployments.training[0].robot;
  const plan: TrainingPlan = Object.freeze({ version: 1, fitnessVersion: MISSION_TRAINING_FITNESS_VERSION, blueprint, robot,
    architecture: Object.freeze({ inputs: robot.lidarCount + 4, hidden: settings.hiddenSize, outputs: 2 as const }),
    settings: Object.freeze(settings), training: Object.freeze(training), evaluation: Object.freeze(evaluation), maxCandidates, maxEpisodes, maxTicks });
  prepared.set(plan, Object.freeze(deployments));
  return plan;
}

export function validateTrainingPlan(value: unknown): TrainingPlan {
  if (!value || typeof value !== 'object') throw new Error('Missing mission training plan.');
  const p = value as TrainingPlan;
  if (prepared.has(p)) return p;
  if (p.version !== 1 || p.fitnessVersion !== 1 || !Array.isArray(p.training) || p.training.length < 1 || p.training.length > MAX_TRAINING_CASES
    || !Array.isArray(p.evaluation) || p.evaluation.length > MAX_EVALUATION_CASES || !p.settings || typeof p.settings !== 'object') throw new Error('Invalid or unsupported training plan.');
  const checked = createTrainingPlan(p.training[0], p.blueprint, p.settings);
  if (canonical(checked) !== canonical(p)) throw new Error('Training plan differs from its frozen geometry, settings or budgets.');
  return checked;
}

export function preparedDeployments(plan: TrainingPlan): PreparedSuite {
  return prepared.get(validateTrainingPlan(plan))!;
}
