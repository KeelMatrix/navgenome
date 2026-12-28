import { beforeAll, describe, expect, it } from 'vitest';
import { calculateFitness } from '../evolution/Fitness';
import { Simulation } from '../core/Simulation';
import { NeuralController } from '../controllers/NeuralController';
import { RandomController } from '../controllers/RandomController';
import { ReactiveController } from '../controllers/ReactiveController';
import { getCourse } from '../environments/Course';
import { parseController } from '../experiments/ExperimentStorage';
import { evaluateController } from '../robust/Evaluation';
import { createDefaultRobustConfig, createEnvironmentSuites, validateRobustConfig } from '../robust/RobustConfig';
import { RobustEvolutionRunner } from '../robust/RobustEvolutionRunner';
import { assessChampion, canonicalScientificJson, createRobustReport, exportRobustChampion, parseRobustReport, randomBaselineSeed, scientificResultsHash, type RobustAssessment, type RobustReport } from '../robust/RobustReport';
import type { EnvironmentInstance, RobustExperimentConfig } from '../robust/types';

const copy = <T>(value: T): T => structuredClone(value);
function smokeConfig(): RobustExperimentConfig {
  const config = createDefaultRobustConfig();
  config.generations = 2; config.evolution.populationSize = 4; config.evolution.hiddenSize = 4;
  config.evolution.robot.maxSteps = 60; config.evolution.courseId = 'open-field';
  config.trainingFamilies = ['open-field']; config.proceduralCount = 1; config.validationCount = 4;
  return validateRobustConfig(config);
}
function reseal(report: RobustReport): RobustReport { report.scientificHash = scientificResultsHash(report); return report; }

describe('robust scientific reports and held-out assessment', () => {
  let config: RobustExperimentConfig;
  let runner: RobustEvolutionRunner;
  let suites: { training: EnvironmentInstance[]; validation: EnvironmentInstance[] };
  let assessment: RobustAssessment;
  let report: RobustReport;
  beforeAll(() => {
    config = smokeConfig(); suites = createEnvironmentSuites(config);
    runner = new RobustEvolutionRunner(config.evolution, suites.training);
    for (let generation = 0; generation < config.generations; generation++) runner.runGeneration();
    assessment = assessChampion(config, runner, suites.validation);
    report = createRobustReport(config, runner, suites.validation, assessment, 123.45);
  });

  it('completes a real two-generation pipeline and round-trips worlds, results, and metadata', () => {
    const parsed = parseRobustReport(JSON.stringify(report));
    expect(parsed).toEqual(report);
    expect(parsed.scientific.history).toHaveLength(2);
    expect(parsed.scientific.trainingEnvironments).toEqual(suites.training);
    expect(parsed.scientific.validationEnvironments).toEqual(suites.validation);
    expect(parsed.scientific.counts).toEqual({ trainingEvaluations: 16, validationEvaluations: 4, baselineEvaluations: 24, totalEvaluations: 44,
      trainingPhysicsSteps: 960, validationPhysicsSteps: 240, baselinePhysicsSteps: 1440, totalPhysicsSteps: 2640 });
    expect(report.scientificHash).toMatch(/^[0-9a-f]{64}$/);
    const g = report.scientific.generalization;
    expect(g.proceduralTraining?.environmentCount).toBe(1);
    expect(g.proceduralEvaluation.environmentCount).toBe(3);
    expect(g.crossFamilyTransfer.map(row => row.family)).toEqual(['narrow-passages']);
    expect(g.matchedGap?.meanFitness).toBe(g.proceduralTraining!.meanFitness - g.proceduralEvaluation.meanFitness);
    expect(g.randomByLayout.every(row => new Set(row.actionSeeds).size === 5)).toBe(true);
  });

  it('uses stable key ordering and excludes wall-clock timing from the scientific hash', () => {
    const changed = copy(report); changed.performance.wallMs = 9_876_543;
    expect(scientificResultsHash(changed)).toBe(report.scientificHash);
    expect(parseRobustReport(changed).performance.wallMs).toBe(9_876_543);
    expect(canonicalScientificJson({ second: 2, first: { b: true, a: 1 } })).toBe(canonicalScientificJson({ first: { a: 1, b: true }, second: 2 }));
    expect(() => canonicalScientificJson({ value: Infinity })).toThrow(/finite/);
  });

  it('repeats complete training and validation deterministically', () => {
    const second = new RobustEvolutionRunner(config.evolution, suites.training);
    for (let generation = 0; generation < config.generations; generation++) second.runGeneration();
    const repeated = createRobustReport(config, second, suites.validation, assessChampion(config, second, suites.validation), 999);
    expect(repeated.scientificHash).toBe(report.scientificHash);
    expect(repeated.scientific.champion).toEqual(report.scientific.champion);
    expect(repeated.scientific.validation).toEqual(report.scientific.validation);
  });

  it('excludes validation IDs and seeds from training and rejects contamination before evaluation', () => {
    const trainIds = new Set(suites.training.map(environment => environment.definition.id));
    const trainSeeds = new Set(suites.training.map(environment => environment.definition.seed));
    expect(suites.validation.every(environment => !trainIds.has(environment.definition.id) && !trainSeeds.has(environment.definition.seed))).toBe(true);
    const contaminated = copy(suites.validation); contaminated[0] = copy(suites.training[1]!);
    expect(() => assessChampion(config, runner, contaminated)).toThrow(/disjoint/);
    const reusedSeed = copy(suites.validation); reusedSeed[0]!.definition.seed = suites.training[0]!.definition.seed;
    expect(() => assessChampion(config, runner, reusedSeed)).toThrow(/independent/);
  });

  it('never updates champion weights or training state during held-out validation', () => {
    const before = canonicalScientificJson({ champion: runner.champion, population: runner.population, history: runner.history, generation: runner.generation, totalEvaluations: runner.totalEvaluations, totalSteps: runner.totalSteps });
    const detached = assessChampion(config, runner, suites.validation);
    expect(canonicalScientificJson({ champion: runner.champion, population: runner.population, history: runner.history, generation: runner.generation, totalEvaluations: runner.totalEvaluations, totalSteps: runner.totalSteps })).toBe(before);
    detached.champion.genome[0] = detached.champion.genome[0]! + .1;
    expect(detached.champion.genome).not.toEqual(runner.champion!.genome);
    expect(() => createRobustReport(config, runner, suites.validation, detached, 1)).toThrow(/changed after validation/);
  });

  it('evaluates baselines on exactly the same worlds and physics budgets', () => {
    const ids = suites.validation.map(environment => environment.definition.id);
    for (const result of [assessment.validation, assessment.baselines.reactive]) {
      expect(result.results.map(episode => episode.environmentId)).toEqual(ids);
      expect(result.results.every(episode => episode.result.maxSteps === config.evolution.robot.maxSteps)).toBe(true);
    }
    expect(assessment.baselines.reactive.results).toEqual(evaluateController(suites.validation, config.evolution.robot, () => new ReactiveController()));
    const random = evaluateController(suites.validation, config.evolution.robot, environment => new RandomController(randomBaselineSeed(config, environment.definition.id)))
      .map(result => ({ ...result, controllerSeed: randomBaselineSeed(config, result.environmentId) }));
    expect(assessment.baselines.random.results.slice(0, ids.length)).toEqual(random);
    expect(new Set(random.map(result => result.controllerSeed)).size).toBe(ids.length);
    const differentDomainInput = copy(config); differentDomainInput.evolution.seed++;
    expect(randomBaselineSeed(differentDomainInput, ids[0]!)).not.toBe(randomBaselineSeed(config, ids[0]!));
  });

  it('exports an import-compatible controller with truthful aggregate provenance and replays it', () => {
    const exported = exportRobustChampion(report), imported = parseController(JSON.parse(JSON.stringify(exported)));
    expect(imported.genome).toEqual(runner.champion!.genome);
    expect(imported.training.fitness).toBe(runner.champion!.evaluation.fitness);
    expect(imported.training.provenance).toEqual({ kind: 'multi-environment', environmentIds: suites.training.map(environment => environment.definition.id), aggregateFitness: runner.champion!.evaluation.fitness, reportHash: report.scientificHash, primaryCourseRole: 'replay-default' });
    const simulation = new Simulation(getCourse(imported.training.courseId, imported.training.seed), imported.robot, new NeuralController(imported.genome, imported.architecture));
    while (!simulation.state.done) simulation.step();
    expect(simulation.state.steps).toBeLessThanOrEqual(imported.robot.maxSteps);
    expect(Number.isFinite(simulation.result().finalDistance)).toBe(true);
  });

  it('validates battery-limited training and held-out outcomes with the same contract', () => {
    const settings = smokeConfig();
    settings.evolution.robot.radius = 17;
    settings.generator.robotRadius = 17;
    settings.evolution.robot.batteryCapacity = 0.1;
    settings.generations = 1;
    const worlds = createEnvironmentSuites(settings);
    const training = new RobustEvolutionRunner(settings.evolution, worlds.training);
    training.runGeneration();
    const measured = assessChampion(settings, training, worlds.validation);
    const evidence = createRobustReport(settings, training, worlds.validation, measured, 0);
    const verified = parseRobustReport(evidence).scientific;
    for (const episode of [...verified.champion.evaluation.results, ...verified.validation.results,
      ...verified.baselines.reactive.results, ...verified.baselines.random.results]) {
      expect(episode.result).toMatchObject({ terminationReason: 'battery', energyRemaining: 0, energyUsed: 0.1 });
      expect(episode.result.steps).toBeLessThan(episode.result.maxSteps);
    }
    const corrupt = copy(evidence);
    corrupt.scientific.baselines.reactive.results[0].result.terminationReason = 'step-budget';
    expect(() => parseRobustReport(reseal(corrupt))).toThrow(/termination/);
  });

  it('rejects incomplete training and mismatched configuration', () => {
    const unfinished = new RobustEvolutionRunner(config.evolution, suites.training);
    unfinished.runGeneration();
    expect(() => assessChampion(config, unfinished, suites.validation)).toThrow(/Finish/);
    const mismatched = copy(config); mismatched.evolution.mutationSigma += .1;
    expect(() => assessChampion(mismatched, runner, suites.validation)).toThrow(/configuration does not match/);
  });

  it('rejects an impossible held-out failure after recomputing fitness and the scientific hash', () => {
    const forged = copy(report);
    const episode = forged.scientific.validation.results[0].result;
    episode.minDistance = forged.scientific.validationEnvironments[0].world.goal.radius;
    episode.fitness = calculateFitness(episode);
    expect(() => parseRobustReport(reseal(forged))).toThrow(/first arrival/);
  });

  it('rejects tampering, invalid dimensions, and malformed numeric measurements', () => {
    const tampered = copy(report); tampered.scientific.champion.genome[0]! += .1;
    expect(() => parseRobustReport(tampered)).toThrow(/hash/);
    const dimension = copy(report); dimension.scientific.champion.genome.pop();
    expect(() => parseRobustReport(reseal(dimension))).toThrow(/dimension/);
    const architecture = copy(report); architecture.scientific.champion.architecture.inputs++;
    expect(() => parseRobustReport(reseal(architecture))).toThrow(/architecture/);
    const malformed = copy(report); malformed.scientific.validation.results[0]!.result.steps = .5;
    expect(() => parseRobustReport(reseal(malformed))).toThrow(/steps/);
  });

  it('checks geometry reconstruction, episode fitness, summary statistics, and total counts even with a recomputed hash', () => {
    const geometry = copy(report); geometry.scientific.trainingEnvironments[0]!.world.goal.x++;
    expect(() => parseRobustReport(reseal(geometry))).toThrow(/Environment geometry/);
    const fitness = copy(report); fitness.scientific.validation.results[0]!.result.fitness++;
    expect(() => parseRobustReport(reseal(fitness))).toThrow(/fitness does not match/);
    const stats = copy(report); stats.scientific.validation.statistics.meanFitness++;
    expect(() => parseRobustReport(reseal(stats))).toThrow(/Assessment statistics/);
    const altered = copy(report);
    altered.scientific.generalization.matchedGap!.successRate++;
    expect(() => parseRobustReport(reseal(altered))).toThrow(/Generalization/);
    const seeds = copy(report);
    seeds.scientific.baselines.random.results[4].controllerSeed = seeds.scientific.baselines.random.results[0].controllerSeed;
    expect(() => parseRobustReport(reseal(seeds))).toThrow(/Random baseline seed/);
    const counts = copy(report); counts.scientific.counts.totalEvaluations++;
    expect(() => parseRobustReport(reseal(counts))).toThrow(/Evaluation counts/);
    const budget = copy(report); budget.scientific.baselines.random.results[0]!.result.maxSteps++;
    expect(() => parseRobustReport(reseal(budget))).toThrow(/episode budget/);
  });
});
