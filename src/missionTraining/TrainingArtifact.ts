import { genomeSize } from '../controllers/NeuralNetwork';
import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { validateMissionReport } from '../missions/Evidence';
import { withMissionController, type MissionController, type MissionReport } from '../missions/MissionRunner';
import { ENGINE_VERSION } from '../robust/CompletedEpisode';
import { immutableCopy } from '../robust/Evaluation';
import { candidateFitness } from './Fitness';
import { MAX_EVALUATION_CASES, MAX_TRAINING_CASES, preparedDeployments, validateTrainingPlan, type TrainingPlan } from './TrainingPlan';
import type { TrainingSnapshot } from './Training';

export const MAX_TRAINING_ARTIFACT_BYTES = 384 * 1024;
const selectionRule = 'best-complete-training-generation-v1' as const;
export type EvaluationUse = 'held-out' | 'exploratory';
export type CaseGroup = 'initial' | 'champion' | 'reference' | 'evaluation';
export interface ReplaySelection { group: CaseGroup; index: number }
type CaseRecord = Omit<MissionReport, 'deployment' | 'actions'> & { scenarioId: string };
type Candidate = NonNullable<TrainingSnapshot['champion']>;
export type CandidateRecord = Omit<Candidate, 'cases'> & { cases: CaseRecord[] };
export interface TrainingArtifact {
  format: 'navgenome-mission-controller';
  version: 1;
  coreEngine: typeof ENGINE_VERSION;
  selectionRule: typeof selectionRule;
  continuation: 'champion-only';
  plan: TrainingPlan;
  history: TrainingSnapshot['history'];
  counts: { candidates: number; episodes: number; ticks: number; evaluationStartTick: number | null };
  phase: TrainingSnapshot['phase'];
  initial: CandidateRecord;
  champion: CandidateRecord;
  reference: CaseRecord[];
  evaluation: CaseRecord[];
  evaluationUse: EvaluationUse;
}

// Receipts share the frozen suite and selected genome. They cannot embed another controller file.
function compact(report: MissionReport, base: TrainingPlan, suiteCase: TrainingPlan['training'][number], controller: MissionController): CaseRecord {
  const { deployment, actions, ...raw } = report;
  if (!suiteCase || actions.length || deployment.mode !== 'autonomous'
    || canonical(deployment.blueprint) !== canonical(base.blueprint) || canonical(deployment.robot) !== canonical(base.robot)
    || canonical(deployment.plan) !== canonical(suiteCase) || canonical(deployment.controller) !== canonical(controller)) {
    throw new Error('Selected training evidence belongs to a different scenario, blueprint or policy.');
  }
  return { ...raw, scenarioId: report.deployment.plan.scenarioId };
}
function compactCandidate(candidate: Candidate, plan: TrainingPlan): CandidateRecord {
  return { ...candidate, cases: candidate.cases.map((r, i) => compact(r, plan, plan.training[i], policy(plan, candidate.genome))) };
}

export function makeTrainingArtifact(plan: TrainingPlan, snapshot: TrainingSnapshot, evaluationUse: EvaluationUse = 'held-out'): TrainingArtifact {
  if (!snapshot.initial || !snapshot.champion) throw new Error('Finish the initial population before retaining a controller.');
  return validateTrainingArtifact({
    format: 'navgenome-mission-controller', version: 1, coreEngine: ENGINE_VERSION, selectionRule, continuation: 'champion-only',
    plan, phase: snapshot.phase, counts: { candidates: snapshot.candidates, episodes: snapshot.episodes, ticks: snapshot.ticks,
      evaluationStartTick: snapshot.evaluationStartTick },
    history: snapshot.history, initial: compactCandidate(snapshot.initial, plan), champion: compactCandidate(snapshot.champion, plan),
    reference: snapshot.reference.map((r, i) => compact(r, plan, plan.training[i], { kind:'reactive', policySeed:plan.settings.policySeed })),
    evaluation: snapshot.evaluation.map((r, i) => compact(r, plan, plan.evaluation[i], policy(plan, snapshot.champion!.genome))), evaluationUse,
  });
}

export function trainingCaseCount(file: TrainingArtifact, group: CaseGroup): number {
  return group === 'reference' || group === 'evaluation' ? file[group].length : file[group].cases.length;
}
function policy(plan: TrainingPlan, genome: number[]): Extract<MissionController, {kind:'neural'}> {
  return { kind: 'neural', trainedRobot: plan.robot, architecture: plan.architecture, genome, policySeed: plan.settings.policySeed };
}
export function artifactReport(file: TrainingArtifact, group: CaseGroup, index: number): MissionReport {
  if (!Number.isInteger(index) || index < 0 || index >= trainingCaseCount(file, group)) throw new Error('Select a completed case from this artifact.');
  const prepared = preparedDeployments(file.plan);
  const suite = group === 'evaluation' ? prepared.evaluation : prepared.training;
  const record = group === 'reference' || group === 'evaluation' ? file[group][index] : file[group].cases[index];
  const { scenarioId, ...raw } = record;
  if (scenarioId !== suite[index].plan.scenarioId) throw new Error('Case identity differs from its position in the frozen suite.');
  const controller: MissionController = group === 'reference' ? { kind: 'reactive', policySeed: file.plan.settings.policySeed }
    : policy(file.plan, group === 'initial' ? file.initial.genome : file.champion.genome);
  return validateMissionReport({ ...raw, actions: [], deployment: withMissionController(suite[index]!, controller) });
}

const trustedArtifacts = new WeakSet<TrainingArtifact>();
const bad = (where: string): never => { throw new Error('Invalid mission-trained controller ' + where + '.'); };
function finite(value: number): boolean { return typeof value === 'number' && Number.isFinite(value); }
function integer(value: number, low: number, high: number): boolean { return Number.isSafeInteger(value) && value >= low && value <= high; }
function fields(value: unknown, names: string): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = names.split(' ');
  return Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}
function validId(value: string, generation: number, population: number): boolean {
  if (typeof value !== 'string' || value.length > 24) return false;
  const match = /^g([1-9]\d*)-r([1-9]\d*)$/.exec(value);
  return !!match && Number(match[1]) === generation && integer(Number(match[2]), 1, population);
}

/** Validates the claims in an imported artifact. Replaying selection and cases is a separate operation. */
export function validateTrainingArtifact(value: unknown): TrainingArtifact {
  if (!value || typeof value !== 'object') return bad('format');
  const f = value as TrainingArtifact;
  if (trustedArtifacts.has(f)) return f;
  if (!fields(f, 'format version coreEngine selectionRule continuation plan history counts phase initial champion reference evaluation evaluationUse')
    || f.format !== 'navgenome-mission-controller' || f.version !== 1 || f.coreEngine !== ENGINE_VERSION
    || f.selectionRule !== selectionRule || f.continuation !== 'champion-only'
    || !['held-out', 'exploratory'].includes(f.evaluationUse)) return bad('format, engine or selection rule');
  // Reject nested deployments and oversized lists before regenerating a suite or checking clearance.
  for (const group of ['initial', 'champion', 'reference', 'evaluation'] as const) {
    const rows = group === 'initial' || group === 'champion' ? f[group]?.cases : f[group];
    const limit = group === 'evaluation' ? MAX_EVALUATION_CASES : MAX_TRAINING_CASES;
    if (!Array.isArray(rows) || rows.length > limit) return bad('case counts');
    for (const receipt of rows) {
      if (!fields(receipt, 'format version engineVersion coreEngine status reason events measurements summary scenarioId')
        || receipt.coreEngine !== ENGINE_VERSION) return bad('case receipt');
    }
  }
  const plan = validateTrainingPlan(f.plan);
  const { generations, populationSize: population } = plan.settings;
  const trainingCount = plan.training.length;
  if (!Array.isArray(f.history) || !integer(f.history.length, 1, generations)) return bad('generation history');
  const done = f.history.length;
  if (!['baseline-complete', 'evolving', 'trained', 'evaluating', 'evaluated', 'cancelled'].includes(f.phase)) return bad('phase');
  if (!Array.isArray(f.reference) || f.reference.length !== trainingCount || !Array.isArray(f.evaluation)
    || f.evaluation.length > plan.evaluation.length) return bad('case counts');
  if (!fields(f.counts, 'candidates episodes ticks evaluationStartTick')
    || !integer(f.counts.candidates, done * population, Math.min(plan.maxCandidates, (done + 1) * population - 1))
    || !integer(f.counts.episodes, (f.counts.candidates + 1) * trainingCount + f.evaluation.length,
      Math.min(plan.maxEpisodes, (f.counts.candidates + 2) * trainingCount + f.evaluation.length - 1))
    || !integer(f.counts.ticks, f.counts.episodes, plan.maxTicks)) return bad('work counts');
  const visible: TrainingArtifact = { ...f, plan };
  let best = -Infinity, selectedId = '', selectedGeneration = 0;
  let generationTicks = 0;
  for (const [i, h] of f.history.entries()) {
    if (!fields(h, 'generation winnerId best mean championId successfulEpisodes completedEpisodes physicsTicks')
      || h.generation !== i + 1 || !validId(h.winnerId, h.generation, population) || !finite(h.best) || !finite(h.mean)
      || h.best > 1e9 || h.mean < 0 || h.mean > h.best + 1e-9 || h.completedEpisodes !== population * trainingCount
      || !integer(h.successfulEpisodes, 0, h.completedEpisodes)
      || !integer(h.physicsTicks, h.completedEpisodes, population * plan.training.reduce((sum, mission) => sum + mission.maxSteps, 0))) return bad('generation measurements');
    if (h.best > best) { best = h.best; selectedId = h.winnerId; selectedGeneration = h.generation; }
    if (h.championId !== selectedId) return bad('selection history');
    generationTicks += h.physicsTicks;
  }
  for (const group of ['initial', 'champion'] as const) {
    const c = f[group];
    if (!fields(c, 'id generation genome fitness cases')
      || c.id !== (group === 'initial' ? f.history[0].winnerId : selectedId)
      || c.generation !== (group === 'initial' ? 1 : selectedGeneration)
      || c.fitness !== (group === 'initial' ? f.history[0].best : best)
      || !Array.isArray(c.genome) || c.genome.length !== genomeSize(plan.architecture)
      || !c.genome.every(v => finite(v) && Math.abs(v) <= 10)
      || !Array.isArray(c.cases) || c.cases.length !== trainingCount) return bad(group + ' candidate');
  }
  let referenceTicks = 0, evaluationTicks = 0;
  for (const group of ['initial', 'champion', 'reference', 'evaluation'] as const) {
    const cases: MissionReport[] = [];
    for (let i = 0; i < trainingCaseCount(visible, group); i++) {
      const report = artifactReport(visible, group, i);
      if (report.status !== 'completed' && report.status !== 'failed') return bad('unfinished case ranked as measured');
      cases.push(report);
      if (group === 'reference') referenceTicks += report.measurements.steps;
      if (group === 'evaluation') evaluationTicks += report.measurements.steps;
    }
    if ((group === 'initial' || group === 'champion') && candidateFitness(cases) !== f[group].fitness) return bad('recomputed candidate fitness');
  }
  if (f.champion.generation === 1 && canonical(f.initial) !== canonical(f.champion)) return bad('baseline champion');
  const evalStart = f.counts.evaluationStartTick;
  const trainingTicks = evalStart ?? f.counts.ticks;
  if (evalStart !== null && (!plan.evaluation.length || !integer(evalStart, generationTicks + referenceTicks, f.counts.ticks - evaluationTicks)
    || !['evaluating','evaluated','cancelled'].includes(f.phase))) return bad('evaluation start tick');
  if ((['evaluated','evaluating'].includes(f.phase) || f.evaluation.length > 0) && evalStart === null) return bad('missing evaluation boundary');
  if (evalStart !== null) {
    const next = plan.evaluation[f.evaluation.length];
    const extraTicks = f.counts.ticks - evalStart - evaluationTicks;
    if ((f.phase === 'evaluated') !== !next || !integer(extraTicks, 0, next ? next.maxSteps - 1 : 0)) return bad('evaluation prefix');
  }
  if (f.phase === 'trained' && done !== generations || f.phase === 'evolving' && done >= generations
    || f.phase === 'baseline-complete' && done !== 1) return bad('completed generation count');
  const extraTrainingTicks = trainingTicks - generationTicks - referenceTicks;
  if (done === generations || f.phase === 'baseline-complete') {
    if (extraTrainingTicks !== 0 || f.counts.candidates !== done * population
      || f.counts.episodes !== (f.counts.candidates + 1) * trainingCount + f.evaluation.length) return bad('final work counts');
  } else {
    const extraCandidates = f.counts.candidates - done * population;
    const prefixCases = f.counts.episodes - (f.counts.candidates + 1) * trainingCount - f.evaluation.length;
    const fullSuiteTicks = plan.training.reduce((sum, mission) => sum + mission.maxSteps, 0);
    const prefixTicks = plan.training.slice(0, prefixCases).reduce((sum, mission) => sum + mission.maxSteps, 0);
    const maxTicks = extraCandidates * fullSuiteTicks + prefixTicks + plan.training[prefixCases].maxSteps - 1;
    if (!integer(extraTrainingTicks, extraCandidates * trainingCount + prefixCases, maxTicks)) return bad('training prefix');
  }
  const { plan: _validatedPlan, ...payload } = visible;
  const file = Object.freeze({ ...immutableCopy(payload), plan });
  trustedArtifacts.add(file);
  return file;
}

export function parseTrainingArtifact(raw: string): TrainingArtifact {
  if (raw.length > MAX_TRAINING_ARTIFACT_BYTES || new TextEncoder().encode(raw).length > MAX_TRAINING_ARTIFACT_BYTES) throw new Error('Mission-trained controller exceeds 384 KiB.');
  return validateTrainingArtifact(JSON.parse(raw));
}

/** An exported deployment carries the evidence needed to recover the selected policy's provenance. */
export function missionTrainedPolicy(value: TrainingArtifact): Extract<MissionController, {kind:'neural'}> {
  const training = validateTrainingArtifact(value);
  return { ...policy(training.plan, training.champion.genome), training };
}
