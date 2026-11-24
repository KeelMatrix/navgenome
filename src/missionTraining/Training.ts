import { SeededRandom } from '../core/Random';
import { createGenome } from '../controllers/NeuralNetwork';
import type { RobotSnapshot } from '../core/types';
import { rankPopulation, reproduce, type ScoredGenome } from '../evolution/GeneticAlgorithm';
import { MissionRunner, withMissionController, type MissionReport, type FrozenDeployment } from '../missions/MissionRunner';
import { immutableCopy } from '../robust/Evaluation';
import { candidateFitness } from './Fitness';
import { preparedDeployments, validateTrainingPlan, type TrainingPlan } from './TrainingPlan';

export type TrainingPhase = 'ready' | 'baseline' | 'baseline-complete' | 'evolving' | 'trained' | 'evaluating' | 'evaluated' | 'cancelled';
export interface CandidateEvidence { id: string; generation: number; genome: number[]; fitness: number; cases: MissionReport[] }
export interface GenerationEvidence {
  generation: number; winnerId: string; best: number; mean: number; championId: string;
  successfulEpisodes: number; completedEpisodes: number; physicsTicks: number;
}
export interface TrainingSnapshot {
  phase: TrainingPhase; generation: number; candidates: number; episodes: number; ticks: number;
  evaluationStartTick: number | null;
  history: GenerationEvidence[]; initial: CandidateEvidence | null; champion: CandidateEvidence | null; latest: CandidateEvidence | null;
  reference: MissionReport[]; evaluation: MissionReport[];
}
export interface TrainingPreview {
  scenarioId: string; caseIndex: number; group: 'reference' | 'training' | 'evaluation';
  candidateId: string | null; objectiveIndex: number; robot: RobotSnapshot;
}

export function summarizeCases(reports: readonly MissionReport[]) {
  if (reports.some(r => r.status !== 'completed' && r.status !== 'failed')) throw new Error('Case summaries require finished episodes.');
  const successes = reports.filter(r => r.status === 'completed');
  const mean = (values: readonly number[]) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  return { completed: reports.length, successes: successes.length,
    meanCompletionSeconds: mean(successes.map(r => r.summary.elapsedSeconds)),
    meanEnergyUsed: mean(reports.map(r => r.measurements.energyUsed)), meanContacts: mean(reports.map(r => r.measurements.collisions)),
    failedObjectives: reports.filter(r => r.status === 'failed').map(r => ({
      scenarioId: r.deployment.plan.scenarioId, objectiveId: r.deployment.plan.objectives[r.summary.completedObjectives].id,
    })) };
}

interface Individual extends ScoredGenome { result: CandidateEvidence | null }
type CaseGroup = TrainingPreview['group'];
interface ActiveCase { runner: MissionRunner; group: CaseGroup; index: number }

/** The caller owns scheduling. No method advances more physics than the explicit
 * budget, and only completed training generations select parents or a champion. */
export class MissionTrainer {
  readonly plan: TrainingPlan;
  private readonly training: readonly FrozenDeployment[];
  private readonly evaluation: readonly FrozenDeployment[];
  private readonly rng: SeededRandom;
  private population: Individual[];
  private current: ActiveCase | null = null;
  private individualIndex = 0;
  private candidateCases: MissionReport[] = [];
  private evaluationStartTick: number | null = null;
  private phaseValue: TrainingPhase = 'ready';
  private generation = 1;
  private generations: GenerationEvidence[] = [];
  private initial: CandidateEvidence | null = null;
  private champion: CandidateEvidence | null = null;
  private latest: CandidateEvidence | null = null;
  private referenceReports: MissionReport[] = [];
  private evaluationReports: MissionReport[] = [];
  private candidates = 0;
  private episodes = 0;
  private ticks = 0;

  constructor(input: TrainingPlan) {
    this.plan = validateTrainingPlan(input);
    const suite = preparedDeployments(this.plan);
    this.training = suite.training; this.evaluation = suite.evaluation;
    this.rng = new SeededRandom(this.plan.settings.seed);
    this.population = Array.from({ length: this.plan.settings.populationSize }, (_, i) => ({
      id: 'g1-r' + (i + 1), genome: createGenome(this.plan.architecture, this.rng), result: null,
    }));
  }

  get phase(): TrainingPhase { return this.phaseValue; }
  get completedGenerations(): number { return this.generations.length; }
  get active(): boolean { return this.phase === 'baseline' || this.phase === 'evolving' || this.phase === 'evaluating'; }

  startBaseline() {
    if (this.phase !== 'ready') throw new Error('Start a new experiment to measure the initial generation.');
    this.phaseValue = 'baseline';
  }

  startEvolution() {
    if (this.phase !== 'baseline-complete') throw new Error('Finish the initial generation before starting evolution.');
    this.nextGeneration();
    this.phaseValue = 'evolving';
  }

  startEvaluation() {
    if (!this.champion || !['baseline-complete', 'trained', 'cancelled'].includes(this.phase)
      || this.evaluationStartTick !== null || !this.evaluation.length) throw new Error('Unfamiliar evaluation requires a selected champion and an unused evaluation suite.');
    this.evaluationStartTick = this.ticks;
    this.phaseValue = 'evaluating';
  }

  cancel() {
    if (!this.active) return;
    this.current?.runner.stop('cancelled');
    this.current = null;
    this.candidateCases = [];
    this.phaseValue = 'cancelled';
  }

  /** Includes completed ticks of a subsequently abandoned episode in work counters. */
  advance(tickBudget: number): void {
    if (!Number.isSafeInteger(tickBudget) || tickBudget < 1 || tickBudget > 16384) throw new Error('Training chunk must contain 1–16384 fixed ticks.');
    while (tickBudget > 0 && this.active) {
      const episode = this.current ??= this.openCase();
      const runner = episode.runner;
      const before = runner.steps;
      runner.advance(Math.min(tickBudget, runner.deployment.plan.maxSteps - before));
      const spent = runner.steps - before;
      this.ticks += spent;
      tickBudget -= spent;
      if (runner.status === 'running') continue;
      this.current = null;
      this.episodes++;
      this.completeCase(episode.group, runner.report());
    }
  }

  private openCase(): ActiveCase {
    let group: CaseGroup = 'training';
    let index = this.candidateCases.length;
    if (this.phase === 'evaluating') { group = 'evaluation'; index = this.evaluationReports.length; }
    else if (this.referenceReports.length < this.training.length) { group = 'reference'; index = this.referenceReports.length; }
    const base = (group === 'evaluation' ? this.evaluation : this.training)[index];
    if (group === 'reference') return { group, index, runner: new MissionRunner(base) };
    const genome = group === 'evaluation' ? this.champion!.genome : this.population[this.individualIndex].genome;
    const deployment = withMissionController(base, { kind: 'neural', genome, trainedRobot: this.plan.robot,
      architecture: this.plan.architecture, policySeed: this.plan.settings.policySeed });
    return { group, index, runner: new MissionRunner(deployment) };
  }

  private completeCase(group: CaseGroup, raw: MissionReport) {
    // Evidence leaves the runner via snapshots, so freeze all selected results.
    raw.events.forEach(Object.freeze);
    Object.freeze(raw.events);
    Object.freeze(raw.actions);
    Object.freeze(raw.summary);
    Object.freeze(raw.measurements);
    const report = Object.freeze(raw);
    if (group === 'reference') { this.referenceReports.push(report); return; }
    if (group === 'evaluation') {
      this.evaluationReports.push(report);
      if (this.evaluationReports.length === this.evaluation.length) this.phaseValue = 'evaluated';
      return;
    }
    this.candidateCases.push(report);
    if (this.candidateCases.length < this.training.length) return;
    const individual = this.population[this.individualIndex];
    Object.freeze(this.candidateCases);
    const evidence: CandidateEvidence = Object.freeze({ id: individual.id, generation: this.generation,
      genome: immutableCopy(individual.genome), fitness: candidateFitness(this.candidateCases), cases: this.candidateCases });
    individual.result = evidence;
    this.latest = evidence;
    this.candidateCases = [];
    this.candidates++;
    this.individualIndex++;
    if (this.individualIndex < this.population.length) return;
    this.selectGeneration();
    if (this.generation === 1) this.phaseValue = 'baseline-complete';
    else if (this.generation === this.plan.settings.generations) this.phaseValue = 'trained';
    else this.nextGeneration();
  }

  private selectGeneration() {
    const ranked = rankPopulation(this.population);
    const best = ranked[0].result!;
    if (!this.initial) this.initial = best;
    if (!this.champion || best.fitness > this.champion.fitness) this.champion = best;
    const cases = ranked.flatMap(i => i.result!.cases);
    this.generations.push(Object.freeze({ generation: this.generation, winnerId: best.id, best: best.fitness,
      mean: ranked.reduce((sum, i) => sum + i.result!.fitness, 0) / ranked.length, championId: this.champion.id,
      successfulEpisodes: cases.filter(c => c.status === 'completed').length, completedEpisodes: cases.length,
      physicsTicks: cases.reduce((s, c) => s + c.measurements.steps, 0) }));
  }

  private nextGeneration() {
    this.population = reproduce(this.population, this.plan.settings, this.rng, ++this.generation);
    this.individualIndex = 0;
  }

  snapshot(): TrainingSnapshot {
    return { phase: this.phase, generation: this.generation, candidates: this.candidates, episodes: this.episodes, ticks: this.ticks,
      evaluationStartTick: this.evaluationStartTick,
      history: this.generations.slice(), initial: this.initial, champion: this.champion, latest: this.latest,
      reference: this.referenceReports.slice(), evaluation: this.evaluationReports.slice() };
  }

  preview(): TrainingPreview | null {
    if (!this.current) return null;
    const { runner, group, index } = this.current;
    return { scenarioId: runner.deployment.plan.scenarioId, caseIndex: index, group,
      candidateId: group === 'reference' ? null : group === 'evaluation' ? this.champion!.id : this.population[this.individualIndex].id,
      objectiveIndex: runner.progress.index, robot: runner.snapshot() };
  }
}
