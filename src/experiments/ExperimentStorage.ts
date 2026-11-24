import type { Champion, ExperimentConfig, GenerationStats, NetworkArchitecture, RobotConfig } from '../core/types';
import { DEFAULT_CONFIG, cloneConfig } from './ExperimentConfig';

export interface ControllerFile {
  format: 'navgenome-controller'; version: 2; architecture: NetworkArchitecture; robot: RobotConfig;
  genome: number[]; training: { courseId: string; seed: number; generation: number; fitness: number;
    provenance?: { kind: 'multi-environment'; environmentIds: string[]; aggregateFitness: number; reportHash: string; primaryCourseRole: 'replay-default' } };
}
export interface ExperimentFile {
  format: 'navgenome-experiment'; version: 2; configuration: ExperimentConfig; generation: number;
  history: GenerationStats[]; champion: ControllerFile | null;
  continuation: 'champion-only';
}
const STORAGE_KEY = 'navgenome.experiment.v2';
const COURSE_IDS = ['open-field', 'slalom', 'narrow-passages', 'maze'];
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object.');
  return value as Record<string, unknown>;
}
function numeric(value: unknown, label: string, min: number, max: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new Error(`Invalid ${label}; expected ${integer ? 'integer' : 'number'} from ${min} to ${max}.`);
  return value;
}
export function validateRobot(value: unknown): RobotConfig {
  const r = record(value);
  if (typeof r.goalSensing !== 'boolean') throw new Error('Invalid goal sensor setting.');
  return {
    radius: numeric(r.radius, 'radius', 2, 30), wheelbase: numeric(r.wheelbase, 'wheelbase', 4, 100),
    maxWheelSpeed: numeric(r.maxWheelSpeed, 'wheel speed', 1, 500), maxAngularSpeed: numeric(r.maxAngularSpeed, 'angular speed', 0.1, 20),
    lidarCount: numeric(r.lidarCount, 'ray count', 1, 31, true), lidarRange: numeric(r.lidarRange, 'sensor range', 10, 1200),
    lidarFov: numeric(r.lidarFov, 'sensor field of view', 0.01, Math.PI * 2), goalSensing: r.goalSensing,
    batteryCapacity: numeric(r.batteryCapacity, 'battery capacity', 0.1, 10000),
    fixedDt: numeric(r.fixedDt, 'physics timestep', 1 / 240, 1 / 15), maxSteps: numeric(r.maxSteps, 'episode steps', 60, 18000, true),
  };
}
export function validateConfig(value: unknown): ExperimentConfig {
  const c = record(value);
  if (typeof c.courseId !== 'string' || !COURSE_IDS.includes(c.courseId)) throw new Error('Unknown training course.');
  return {
    seed: numeric(c.seed, 'seed', 0, 4294967295, true), courseId: c.courseId,
    populationSize: numeric(c.populationSize, 'population size', 20, 200, true),
    mutationRate: numeric(c.mutationRate, 'mutation rate', 0, 1), mutationSigma: numeric(c.mutationSigma, 'mutation strength', 0, 2),
    eliteFraction: numeric(c.eliteFraction, 'elite fraction', 0.01, 0.5), tournamentSize: numeric(c.tournamentSize, 'tournament size', 2, 20, true),
    crossoverRate: numeric(c.crossoverRate, 'crossover probability', 0, 1), hiddenSize: numeric(c.hiddenSize, 'hidden size', 2, 64, true), robot: validateRobot(c.robot),
  };
}
export function controllerFile(champion: Champion, config: ExperimentConfig): ControllerFile {
  return { format: 'navgenome-controller', version: 2,
    architecture: { inputs: config.robot.lidarCount + 4, hidden: config.hiddenSize, outputs: 2 }, robot: { ...config.robot },
    genome: [...champion.genome], training: { courseId: config.courseId, seed: config.seed, generation: champion.generation, fitness: champion.result.fitness } };
}
export function parseController(value: unknown): ControllerFile {
  const c = record(value);
  if (c.format === 'navgenome-mission-controller') throw new Error('Open this controller in Mission training to inspect its mission suite, replay a case or deploy its trained robot.');
  if (c.format !== 'navgenome-controller' || c.version !== 2) throw new Error('Unsupported controller format or version.');
  const a = record(c.architecture);
  const robot = validateRobot(c.robot);
  const architecture: NetworkArchitecture = { inputs: numeric(a.inputs, 'network inputs', 5, 35, true), hidden: numeric(a.hidden, 'hidden size', 2, 64, true), outputs: 2 };
  if (a.outputs !== 2 || architecture.inputs !== robot.lidarCount + 4) throw new Error('Controller architecture does not match its sensors.');
  const expected = (architecture.inputs + 1) * architecture.hidden + (architecture.hidden + 1) * 2;
  if (!Array.isArray(c.genome) || c.genome.length !== expected) throw new Error(`Invalid genome dimension; expected ${expected} weights.`);
  const genome = c.genome.map(v => numeric(v, 'genome weight', -10, 10));
  const t = record(c.training);
  if (typeof t.courseId !== 'string' || !COURSE_IDS.includes(t.courseId)) throw new Error('Unknown controller training course.');
  let provenance: ControllerFile['training']['provenance'];
  if (t.provenance !== undefined) {
    const p = record(t.provenance);
    if (p.kind !== 'multi-environment' || p.primaryCourseRole !== 'replay-default' || !Array.isArray(p.environmentIds) || p.environmentIds.length < 2 || p.environmentIds.length > 32 || p.environmentIds.some(id => typeof id !== 'string' || id.length < 1 || id.length > 512) || new Set(p.environmentIds).size !== p.environmentIds.length || typeof p.reportHash !== 'string' || !/^[a-f0-9]{64}$/.test(p.reportHash)) throw new Error('Invalid multi-environment training provenance.');
    provenance = { kind: 'multi-environment', environmentIds: [...p.environmentIds] as string[], aggregateFitness: numeric(p.aggregateFitness, 'aggregate fitness', -1e9, 1e9), reportHash: p.reportHash, primaryCourseRole: 'replay-default' };
    if (provenance.aggregateFitness !== t.fitness) throw new Error('Aggregate fitness does not match controller provenance.');
  }
  return { format: 'navgenome-controller', version: 2, architecture, robot, genome,
    training: { courseId: t.courseId, seed: numeric(t.seed, 'seed', 0, 4294967295, true), generation: numeric(t.generation, 'generation', 1, 1e9, true), fitness: numeric(t.fitness, 'fitness', -1e9, 1e9), ...(provenance ? { provenance } : {}) } };
}
function parseStats(value: unknown): GenerationStats {
  const s = record(value);
  const score = (key: string) => numeric(s[key], key, -1e9, 1e9);
  const positive = (key: string) => numeric(s[key], key, 0, 1e15);
  return { generation: numeric(s.generation, 'generation', 1, 1e9, true), best: score('best'), mean: score('mean'), median: score('median'), worst: score('worst'),
    successRate: numeric(s.successRate, 'success rate', 0, 1), championTime: s.championTime === null ? null : positive('championTime'),
    averageCollisions: positive('averageCollisions'), evaluated: numeric(s.evaluated, 'evaluated count', 1, 200, true), durationMs: positive('durationMs'), evaluationsPerSecond: positive('evaluationsPerSecond'), stepsPerSecond: positive('stepsPerSecond') };
}
export function parseExperiment(value: unknown): ExperimentFile {
  const e = record(value);
  if (e.format !== 'navgenome-experiment' || e.version !== 2 || e.continuation !== 'champion-only') throw new Error('Unsupported experiment format or version.');
  if (!Array.isArray(e.history) || e.history.length > 1000) throw new Error('Invalid history: maximum 1,000 generations.');
  const configuration = validateConfig(e.configuration);
  const champion = e.champion === null ? null : parseController(e.champion);
  if (champion && (champion.training.courseId !== configuration.courseId || champion.training.seed !== configuration.seed || champion.architecture.hidden !== configuration.hiddenSize || JSON.stringify(champion.robot) !== JSON.stringify(configuration.robot))) throw new Error('Champion metadata does not match experiment configuration.');
  return { format: 'navgenome-experiment', version: 2, configuration, generation: numeric(e.generation, 'generation', 1, 1e9, true), history: e.history.map(parseStats), champion, continuation: 'champion-only' };
}
export function parseImport(json: string): ControllerFile | ExperimentFile {
  if (json.length > 5_000_000) throw new Error('File exceeds 5 MB limit.');
  const data: unknown = JSON.parse(json);
  const { format } = record(data);
  return format === 'navgenome-controller' || format === 'navgenome-mission-controller' ? parseController(data) : parseExperiment(data);
}
export function experimentFile(config: ExperimentConfig, generation: number, history: GenerationStats[], champion: Champion | null): ExperimentFile {
  return { format: 'navgenome-experiment', version: 2, configuration: cloneConfig(config), generation, history: history.slice(-1000), champion: champion ? controllerFile(champion, config) : null, continuation: 'champion-only' };
}
export function saveLocal(experiment: ExperimentFile): void { localStorage.setItem(STORAGE_KEY, JSON.stringify(experiment)); }
export function loadLocal(): ExperimentFile | null {
  const value = localStorage.getItem(STORAGE_KEY);
  if (value !== null) return parseExperiment(JSON.parse(value));
  if (localStorage.getItem('navgenome.experiment.v1') !== null) throw new Error('The saved experiment uses version 1. This engine requires version 2 with a finite battery. The original save is still in this browser.');
  return null;
}
export function safeInitialConfig(): ExperimentConfig { return cloneConfig(DEFAULT_CONFIG); }
export function downloadJson(value: unknown, filename: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
