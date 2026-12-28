import { createHash } from 'node:crypto';
import { canonicalScientificJson } from '../core/CanonicalJson';
export { canonicalScientificJson } from '../core/CanonicalJson';
import type { RobotConfig } from '../core/types';
import { ReactiveController } from '../controllers/ReactiveController';
import { RandomController } from '../controllers/RandomController';
import { ENGINE_VERSION, isRecordedEngine, parseCompletedEpisode, type RecordedEngine } from './CompletedEpisode';
import { parseController, type ControllerFile } from '../experiments/ExperimentStorage';
import { instantiateEnvironment, parseEnvironmentDefinition } from '../environments/ProceduralCourse';
import { aggregateEvaluation, evaluateController, evaluateGenome, summarizeEpisodes, summarizeEvaluations } from './Evaluation';
import { RANDOM_TRIALS, createEnvironmentSuites, validateRobustConfig } from './RobustConfig';
import type { RobustEvolutionRunner } from './RobustEvolutionRunner';
import type { EnvironmentEvaluation, EnvironmentInstance, EvaluationStatistics, RobustChampion, RobustExperimentConfig, RobustGenerationStats } from './types';

export interface ControllerAssessment { statistics: EvaluationStatistics; results: EnvironmentEvaluation[] }
export interface RobustAssessment {
  champion: RobustChampion;
  validation: ControllerAssessment;
  baselines: { reactive: ControllerAssessment; random: ControllerAssessment };
}
export interface RobustScientificResults {
  configuration: RobustExperimentConfig;
  generatorVersion: 'slalom-v1';
  engine: { physics: RecordedEngine; controller: 'tanh-feedforward-v1'; randomBaselineSeedDomain: 'navgenome-validation-random-v2' };
  aggregation: { formula: '0.7 * meanFitness + 0.3 * worstFitness'; meanWeight: 0.7; worstWeight: 0.3 };
  trainingEnvironments: EnvironmentInstance[];
  validationEnvironments: EnvironmentInstance[];
  selection: { criterion: 'aggregate-training-fitness'; validationExcluded: true; completedGenerations: number };
  history: RobustGenerationStats[];
  champion: RobustChampion;
  trainingStatistics: EvaluationStatistics;
  validation: ControllerAssessment;
  baselines: { reactive: ControllerAssessment; random: ControllerAssessment };
  generalization: ReturnType<typeof compareFamilies>;
  counts: {
    trainingEvaluations: number; validationEvaluations: number; baselineEvaluations: number; totalEvaluations: number;
    trainingPhysicsSteps: number; validationPhysicsSteps: number; baselinePhysicsSteps: number; totalPhysicsSteps: number;
  };
}
export interface RobustReport {
  format: 'navgenome-robust-report'; version: 3;
  scientific: RobustScientificResults;
  scientificHash: string;
  performance: { wallMs: number };
}

const clone = <T>(value: T): T => JSON.parse(canonicalScientificJson(value)) as T;
const equal = (left: unknown, right: unknown): boolean => canonicalScientificJson(left) === canonicalScientificJson(right);
const digest = (value: unknown): string => createHash('sha256').update(canonicalScientificJson(value)).digest('hex');
export function scientificResultsHash(report: Pick<RobustReport, 'scientific'>): string { return digest(report.scientific); }

/** Compare procedural Slalom only with the same generator and difficulty.
 * A built-in course from a different family is a separate transfer task. */
export function compareFamilies(training: EnvironmentInstance[], held: EnvironmentInstance[],
  train: EnvironmentEvaluation[], validation: EnvironmentEvaluation[], random: EnvironmentEvaluation[]) {
  const procedural = (env: EnvironmentInstance) => env.definition.kind === 'procedural';
  const selected = train.filter((_, i) => procedural(training[i]));
  const seen = selected.length ? summarizeEvaluations(selected) : null;
  const unseen = summarizeEvaluations(validation.filter((_, i) => procedural(held[i])));
  const families = new Set(training.map(env => env.definition.family));
  const transfer = held.flatMap((env, i) => families.has(env.definition.family) ? [] :
    [{ family: env.definition.family, environmentId: env.definition.id, result: validation[i].result }]);
  return {
    proceduralTraining: seen, proceduralEvaluation: unseen,
    matchedGap: seen ? { successRate: seen.successRate - unseen.successRate,
      meanFitness: seen.meanFitness - unseen.meanFitness } : null,
    crossFamilyTransfer: transfer,
    randomByLayout: held.map(env => {
      const trials = random.filter(row => row.environmentId === env.definition.id);
      return { environmentId: env.definition.id, actionSeeds: trials.map(row => row.controllerSeed!),
        successRate: trials.filter(row => row.result.goalReached).length / trials.length,
        meanFitness: summarizeEpisodes(trials).meanFitness };
    }),
  };
}

/** Domain-separated from both genetic randomness and environment generation. */
export function randomBaselineSeed(config: RobustExperimentConfig, environmentId: string, trial = 0): number {
  return createHash('sha256').update(`navgenome-validation-random-v2:${config.evolution.seed}:${config.validationSeed}:${environmentId}:${trial}`).digest().readUInt32LE(0);
}

function requireSplit(config: RobustExperimentConfig, training: EnvironmentInstance[], validation: EnvironmentInstance[]): void {
  if (training.length < 2 || validation.length !== config.validationCount || validation.length < 4) throw new Error('Report requires multiple training environments and the configured validation suite (at least four environments).');
  const all = [...training, ...validation];
  if (new Set(all.map(environment => environment.definition.id)).size !== all.length) throw new Error('Training and validation environment IDs must be unique and disjoint.');
  const trainingSeeds = new Set(training.map(environment => environment.definition.seed));
  if (validation.some(environment => trainingSeeds.has(environment.definition.seed))) throw new Error('Validation environment seeds must be independent of training seeds.');
  if (new Set(validation.map(environment => environment.definition.seed)).size !== validation.length) throw new Error('Validation environment seeds must be unique.');
  if (validation.filter(environment => environment.definition.kind === 'procedural').length < 3) throw new Error('Validation requires at least three unseen procedural environments.');
  const families = new Set(training.filter(environment => environment.definition.kind === 'builtin').map(environment => environment.definition.family));
  if (!validation.some(environment => environment.definition.kind === 'builtin' && !families.has(environment.definition.family))) throw new Error('Validation requires a built-in course family excluded from training.');
  if (all.some(environment => !environment.reachable)) throw new Error('All report environments must pass reachability validation.');
}

function requireCompleted(config: RobustExperimentConfig, runner: RobustEvolutionRunner): RobustChampion {
  if (!equal(config.evolution, runner.config)) throw new Error('Report configuration does not match the trained runner.');
  if (runner.generation !== config.generations + 1 || !runner.champion) throw new Error('Finish the configured training generations before assessing the champion.');
  return runner.champion;
}

/** Assessment is deliberately separate from training and accepts the already-selected champion. */
export function assessChampion(configValue: RobustExperimentConfig, runner: RobustEvolutionRunner, validationSuite: EnvironmentInstance[]): RobustAssessment {
  const config = validateRobustConfig(configValue);
  const original = requireCompleted(config, runner);
  requireSplit(config, runner.trainingSuite, validationSuite);
  const expected = createEnvironmentSuites(config);
  same(runner.trainingSuite, expected.training, 'Training suite');
  same(validationSuite, expected.validation, 'Validation suite');
  const champion = clone(original), before = digest(original);
  const validation = evaluateGenome([...champion.genome], champion.architecture, validationSuite, champion.robot).results;
  const reactive = evaluateController(validationSuite, champion.robot, () => new ReactiveController());
  const random = Array.from({ length: RANDOM_TRIALS }, (_, trial) =>
    evaluateController(validationSuite, champion.robot, environment => new RandomController(randomBaselineSeed(config, environment.definition.id, trial)))
    .map(result => ({ ...result, controllerSeed: randomBaselineSeed(config, result.environmentId, trial) }))).flat();
  if (digest(runner.champion) !== before) throw new Error('Validation mutated the training champion.');
  const assessment = (results: EnvironmentEvaluation[]): ControllerAssessment => ({ statistics: summarizeEvaluations(results), results });
  return { champion, validation: assessment(validation), baselines: { reactive: assessment(reactive), random: { results: random, statistics: summarizeEpisodes(random) } } };
}

/** Call after assessment with total elapsed wall time; this function performs no additional simulations. */
export function createRobustReport(configValue: RobustExperimentConfig, runner: RobustEvolutionRunner, validationSuite: EnvironmentInstance[], assessment: RobustAssessment, wallMs: number): RobustReport {
  const configuration = validateRobustConfig(configValue);
  const champion = requireCompleted(configuration, runner);
  requireSplit(configuration, runner.trainingSuite, validationSuite);
  if (!equal(champion, assessment.champion)) throw new Error('Training champion changed after validation; assessment no longer matches.');
  if (!Number.isFinite(wallMs) || wallMs < 0) throw new Error('Wall-clock runtime must be a finite non-negative number.');
  const trainingStatistics = summarizeEvaluations(champion.evaluation.results), validationStatistics = assessment.validation.statistics;
  const steps = (results: EnvironmentEvaluation[]) => results.reduce((sum, evaluation) => sum + evaluation.result.steps, 0);
  const validationPhysicsSteps = steps(assessment.validation.results), baselinePhysicsSteps = steps(assessment.baselines.reactive.results) + steps(assessment.baselines.random.results);
  const validationEvaluations = assessment.validation.results.length, baselineEvaluations = assessment.baselines.reactive.results.length + assessment.baselines.random.results.length;
  const scientific: RobustScientificResults = clone({
    configuration, generatorVersion: 'slalom-v1',
    engine: { physics: ENGINE_VERSION, controller: 'tanh-feedforward-v1', randomBaselineSeedDomain: 'navgenome-validation-random-v2' },
    aggregation: { formula: '0.7 * meanFitness + 0.3 * worstFitness', meanWeight: 0.7, worstWeight: 0.3 },
    trainingEnvironments: runner.trainingSuite, validationEnvironments: validationSuite,
    selection: { criterion: 'aggregate-training-fitness', validationExcluded: true, completedGenerations: configuration.generations },
    history: runner.history, champion,
    trainingStatistics, validation: assessment.validation, baselines: assessment.baselines,
    generalization: compareFamilies(runner.trainingSuite, validationSuite, champion.evaluation.results,
      assessment.validation.results, assessment.baselines.random.results),
    counts: {
      trainingEvaluations: runner.totalEvaluations, validationEvaluations, baselineEvaluations,
      totalEvaluations: runner.totalEvaluations + validationEvaluations + baselineEvaluations,
      trainingPhysicsSteps: runner.totalSteps, validationPhysicsSteps, baselinePhysicsSteps,
      totalPhysicsSteps: runner.totalSteps + validationPhysicsSteps + baselinePhysicsSteps,
    },
  } satisfies RobustScientificResults);
  return { format: 'navgenome-robust-report', version: 3, scientific, scientificHash: digest(scientific), performance: { wallMs } };
}

/** courseId is solely a browser replay default. Fitness remains the genuine aggregate training score. */
export function exportRobustChampion(report: RobustReport): ControllerFile {
  const { champion, configuration, trainingEnvironments } = report.scientific;
  if (scientificResultsHash(report) !== report.scientificHash) throw new Error('Report scientific hash mismatch.');
  return parseController({
    format: 'navgenome-controller', version: 2, architecture: champion.architecture, robot: champion.robot, genome: champion.genome,
    training: {
      courseId: configuration.evolution.courseId, seed: configuration.evolution.seed, generation: champion.generation, fitness: champion.evaluation.fitness,
      provenance: { kind: 'multi-environment', environmentIds: trainingEnvironments.map(environment => environment.definition.id), aggregateFitness: champion.evaluation.fitness, reportHash: report.scientificHash, primaryCourseRole: 'replay-default' },
    },
  });
}

const record = (value: unknown, label: string): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}; expected an object.`);
  return value as Record<string, unknown>;
};
const number = (value: unknown, label: string, min = 0, max = Number.MAX_SAFE_INTEGER, integer = false): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new Error(`Invalid ${label}.`);
  return value;
};
const keys = (value: Record<string, unknown>, expected: string[], label: string): void => {
  if (!equal(Object.keys(value).sort(), expected.sort())) throw new Error(`Unexpected or missing fields in ${label}.`);
};
const same = (left: unknown, right: unknown, label: string): void => { if (!equal(left, right)) throw new Error(`${label} does not match its underlying measurements.`); };

function parseEnvironmentInstance(value: unknown, robotRadius: number): EnvironmentInstance {
  const instance = record(value, 'environment instance');
  const regenerated = instantiateEnvironment(parseEnvironmentDefinition(instance.definition), robotRadius);
  same(instance, regenerated, 'Environment geometry or metadata');
  return regenerated;
}

function parseResults(value: unknown, environments: EnvironmentInstance[], robot: RobotConfig, config: RobustExperimentConfig, random: boolean): EnvironmentEvaluation[] {
  if (!Array.isArray(value) || value.length !== environments.length * (random ? RANDOM_TRIALS : 1)) throw new Error('Evaluation count does not match environment suite.');
  return value.map((item, index) => {
    const evaluation = record(item, 'environment evaluation');
    keys(evaluation, random ? ['environmentId', 'result', 'controllerSeed'] : ['environmentId', 'result'], 'environment evaluation');
    const environment = environments[index % environments.length]!;
    if (evaluation.environmentId !== environment.definition.id) throw new Error('Evaluation environment IDs/order do not match the declared suite.');
    const result = parseCompletedEpisode(evaluation.result, environment.world, robot);
    const parsed: EnvironmentEvaluation = { environmentId: environment.definition.id, result };
    if (random) { const seed = randomBaselineSeed(config, environment.definition.id, Math.floor(index / environments.length)); if (evaluation.controllerSeed !== seed) throw new Error('Random baseline seed does not match the independent seed domain.'); parsed.controllerSeed = seed; }
    return parsed;
  });
}

/** Validates identity/geometry round-trips, dimensions, split, measurements, aggregates, counts, and SHA-256. */
export function parseRobustReport(value: unknown): RobustReport {
  if (typeof value === 'string') { if (value.length > 20_000_000) throw new Error('Robust report exceeds 20 MB limit.'); value = JSON.parse(value) as unknown; }
  const root = record(value, 'robust report');
  keys(root, ['format', 'version', 'scientific', 'scientificHash', 'performance'], 'robust report');
  if (root.format !== 'navgenome-robust-report' || root.version !== 3) throw new Error('Unsupported robust report format or version.');
  const s = record(root.scientific, 'scientific results');
  keys(s, ['configuration', 'generatorVersion', 'engine', 'aggregation', 'trainingEnvironments', 'validationEnvironments', 'selection', 'history', 'champion', 'trainingStatistics', 'validation', 'baselines', 'generalization', 'counts'], 'scientific results');
  if (typeof root.scientificHash !== 'string' || !/^[a-f0-9]{64}$/.test(root.scientificHash) || digest(s) !== root.scientificHash) throw new Error('Report scientific hash mismatch.');
  const configuration = validateRobustConfig(s.configuration);
  same(configuration, s.configuration, 'Experiment configuration');
  same(s.generatorVersion, 'slalom-v1', 'Generator version');
  const engine = record(s.engine, 'engine configuration');
  if (!isRecordedEngine(engine.physics)) throw new Error('Unsupported recorded physics engine.');
  same(engine, { physics: engine.physics, controller: 'tanh-feedforward-v1', randomBaselineSeedDomain: 'navgenome-validation-random-v2' }, 'Engine configuration');
  same(s.aggregation, { formula: '0.7 * meanFitness + 0.3 * worstFitness', meanWeight: .7, worstWeight: .3 }, 'Aggregation definition');
  if (!Array.isArray(s.trainingEnvironments) || s.trainingEnvironments.length > 20 || !Array.isArray(s.validationEnvironments) || s.validationEnvironments.length > 32) throw new Error('Invalid environment suites.');
  const reconstruct = (value: unknown) => parseEnvironmentInstance(value, configuration.evolution.robot.radius);
  const trainingEnvironments = s.trainingEnvironments.map(reconstruct), validationEnvironments = s.validationEnvironments.map(reconstruct);
  requireSplit(configuration, trainingEnvironments, validationEnvironments);
  const configuredSuites = createEnvironmentSuites(configuration);
  same(trainingEnvironments, configuredSuites.training, 'Configured training environments');
  same(validationEnvironments, configuredSuites.validation, 'Configured validation environments');
  if (trainingEnvironments.length !== configuration.trainingFamilies.length + configuration.proceduralCount) throw new Error('Training suite size does not match configuration.');
  const declaredFamilies = trainingEnvironments.filter(environment => environment.definition.kind === 'builtin').map(environment => environment.definition.family);
  same(declaredFamilies, configuration.trainingFamilies, 'Training course families');
  const champ = record(s.champion, 'champion');
  keys(champ, ['id', 'genome', 'architecture', 'robot', 'generation', 'evaluation'], 'champion');
  if (typeof champ.id !== 'string' || champ.id.length < 1 || champ.id.length > 200) throw new Error('Invalid champion ID.');
  const controller = parseController({ format: 'navgenome-controller', version: 2, genome: champ.genome, architecture: champ.architecture, robot: champ.robot, training: { courseId: configuration.evolution.courseId, seed: configuration.evolution.seed, generation: champ.generation, fitness: 0 } });
  same(controller.robot, configuration.evolution.robot, 'Champion robot configuration');
  same(controller.architecture, { inputs: controller.robot.lidarCount + 4, hidden: configuration.evolution.hiddenSize, outputs: 2 }, 'Champion architecture');
  const championGeneration = number(champ.generation, 'champion generation', 1, configuration.generations, true);
  const evaluation = record(champ.evaluation, 'champion aggregate');
  const trainingResults = parseResults(evaluation.results, trainingEnvironments, controller.robot, configuration, false);
  const aggregate = aggregateEvaluation(trainingResults);
  same(evaluation, aggregate, 'Champion aggregate');
  const champion: RobustChampion = { id: champ.id, genome: controller.genome, architecture: controller.architecture, robot: controller.robot, generation: championGeneration, evaluation: aggregate };
  const trainingStatistics = summarizeEvaluations(trainingResults);
  same(s.trainingStatistics, trainingStatistics, 'Training statistics');
  const parseAssessment = (value: unknown, random: boolean): ControllerAssessment => {
    const a = record(value, 'controller assessment'); keys(a, ['statistics', 'results'], 'controller assessment');
    const results = parseResults(a.results, validationEnvironments, controller.robot, configuration, random), statistics = random ? summarizeEpisodes(results) : summarizeEvaluations(results);
    same(a.statistics, statistics, 'Assessment statistics'); return { results, statistics };
  };
  const validation = parseAssessment(s.validation, false), base = record(s.baselines, 'baselines');
  keys(base, ['reactive', 'random'], 'baselines');
  const baselines = { reactive: parseAssessment(base.reactive, false), random: parseAssessment(base.random, true) };
  same(s.selection, { criterion: 'aggregate-training-fitness', validationExcluded: true, completedGenerations: configuration.generations }, 'Champion selection');
  if (!Array.isArray(s.history) || s.history.length !== configuration.generations || s.history.length > 1000) throw new Error('Generation history does not match completed training.');
  const perGeneration = configuration.evolution.populationSize * trainingEnvironments.length;
  const history = s.history.map((item, index): RobustGenerationStats => {
    const h = record(item, 'generation statistics');
    keys(h, ['generation', 'best', 'mean', 'median', 'worst', 'meanSuccessRate', 'evaluatedCandidates', 'evaluatedEpisodes', 'physicalSteps'], 'generation statistics');
    const stat: RobustGenerationStats = {
      generation: number(h.generation, 'generation index', index + 1, index + 1, true), best: number(h.best, 'generation best', -1e9, 1e9), mean: number(h.mean, 'generation mean', -1e9, 1e9), median: number(h.median, 'generation median', -1e9, 1e9), worst: number(h.worst, 'generation worst', -1e9, 1e9),
      meanSuccessRate: number(h.meanSuccessRate, 'mean success rate', 0, 1), evaluatedCandidates: number(h.evaluatedCandidates, 'candidate count', configuration.evolution.populationSize, configuration.evolution.populationSize, true), evaluatedEpisodes: number(h.evaluatedEpisodes, 'episode count', perGeneration, perGeneration, true), physicalSteps: number(h.physicalSteps, 'generation physics steps', 0, perGeneration * controller.robot.maxSteps, true),
    };
    if (stat.best + 1e-8 < stat.mean || stat.mean + 1e-8 < stat.worst || stat.median > stat.best + 1e-8 || stat.median < stat.worst - 1e-8) throw new Error('Generation fitness ordering is invalid.');
    return stat;
  });
  if (Math.max(...history.map(item => item.best)) !== champion.evaluation.fitness || history[champion.generation - 1]!.best !== champion.evaluation.fitness) throw new Error('Champion does not match the best aggregate training score.');
  const generalization = compareFamilies(trainingEnvironments, validationEnvironments, trainingResults,
    validation.results, baselines.random.results);
  same(s.generalization, generalization, 'Generalization gap');
  const sumSteps = (results: EnvironmentEvaluation[]) => results.reduce((total, result) => total + result.result.steps, 0);
  const trainingEvaluations = history.reduce((total, item) => total + item.evaluatedEpisodes, 0), validationEvaluations = validation.results.length, baselineEvaluations = baselines.reactive.results.length + baselines.random.results.length;
  const trainingPhysicsSteps = history.reduce((total, item) => total + item.physicalSteps, 0), validationPhysicsSteps = sumSteps(validation.results), baselinePhysicsSteps = sumSteps(baselines.reactive.results) + sumSteps(baselines.random.results);
  const counts = { trainingEvaluations, validationEvaluations, baselineEvaluations, totalEvaluations: trainingEvaluations + validationEvaluations + baselineEvaluations, trainingPhysicsSteps, validationPhysicsSteps, baselinePhysicsSteps, totalPhysicsSteps: trainingPhysicsSteps + validationPhysicsSteps + baselinePhysicsSteps };
  if (counts.totalEvaluations > configuration.maxTotalEvaluations) throw new Error('Report evaluation count exceeds the configured limit.');
  same(s.counts, counts, 'Evaluation counts');
  const p = record(root.performance, 'performance'); keys(p, ['wallMs'], 'performance');
  const wallMs = number(p.wallMs, 'wall-clock runtime');
  const scientific: RobustScientificResults = { configuration, generatorVersion: 'slalom-v1', engine: s.engine as RobustScientificResults['engine'], aggregation: s.aggregation as RobustScientificResults['aggregation'], trainingEnvironments, validationEnvironments, selection: s.selection as RobustScientificResults['selection'], history, champion, trainingStatistics, validation, baselines, generalization, counts };
  return { format: 'navgenome-robust-report', version: 3, scientific, scientificHash: root.scientificHash, performance: { wallMs } };
}
