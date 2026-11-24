import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { SeededRandom } from '../core/Random';
import { mutateGenome } from '../evolution/GeneticAlgorithm';
import { STARTERS, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { missionTrainedPolicy, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { validateMissionReport } from '../missions/Evidence';
import { freezeDeployment, MissionRunner, type FrozenDeployment, type MissionReport, type MissionTick } from '../missions/MissionRunner';
import { createMissionPlan, type MissionId } from '../missions/Plan';
import { ENGINE_VERSION } from '../robust/CompletedEpisode';
import { immutableCopy } from '../robust/Evaluation';

export const ACTIVITIES = [
  { id: 'fit', kind: 'lesson', title: 'Fit through the route', mission: 'narrow-passage',
    question: 'Which chassis can carry the scanner through a 24-unit opening?',
    rule: 'Choose a body that fits the gate and reach the crew. Try a different motor on the same route.' },
  { id: 'scan', kind: 'lesson', title: 'See the problem', mission: 'supply-run',
    question: 'What changes when the same nine scanner rays cover a wider angle?',
    rule: 'Watch the 90° reference, then your wider fan. Compare medical kit delivery and energy used.' },
  { id: 'power', kind: 'lesson', title: 'Power is not everything', mission: 'survey-sweep',
    question: 'Can a faster motor hold every inspection long enough?',
    rule: 'Run the eco motor, then a faster motor. Each inspection needs half a second inside the circle at 45 units per second or slower.' },
  { id: 'mutation', kind: 'lesson', title: 'What evolution changed', mission: 'unfamiliar-territory',
    question: 'How does a single seeded mutation compare with the selected parent?',
    rule: 'Run the initial winner, the selected parent and one mutated offspring on the same training field.' },
  { id: 'generalization', kind: 'lesson', title: 'Training is not generalization', mission: 'unfamiliar-territory',
    question: 'Does the same controller reach the evacuation beacon on another field?',
    rule: 'Use the same robot and weights on training field 42 and one published evaluation field. These teaching cases are exploratory.' },
  { id: 'gate-challenge', kind: 'challenge', title: 'Thread the barrier', mission: 'narrow-passage',
    question: 'Can your robot reach the crew in 600 ticks with zero contact steps?',
    rule: 'Reactive autonomous control. Reach the crew in ≤600 ticks with zero contacts on the 24-unit gate.' },
  { id: 'energy-challenge', kind: 'challenge', title: 'Reserve power', mission: 'power-outage',
    question: 'Can you return to the bay using at most 24 energy units?',
    rule: 'Reactive autonomous control. Activate the relay and return in ≤24 EU. The depot supplies at most 27 EU.' },
  { id: 'survey-challenge', kind: 'challenge', title: 'Steady survey', mission: 'survey-sweep',
    question: 'Can you complete all three inspections using at most 20 energy units?',
    rule: 'Reactive autonomous control. Inspect all three sites in order within 20 EU and the standard 1,500-tick limit.' },
] as const satisfies ReadonlyArray<{id:string; kind:'challenge'|'lesson'; title:string; mission:MissionId; question:string; rule:string}>;
export type ActivityId = typeof ACTIVITIES[number]['id'];
export function activityDefinition(id: ActivityId) {
  const activity = ACTIVITIES.find(item => item.id === id);
  if (!activity) throw new Error('Unknown Academy activity.');
  return activity;
}
export function activityKind(id: ActivityId) { return activityDefinition(id).kind; }

const MUTATION_RATE = 0.14, MUTATION_SIGMA = 0.45;
export const mutationRule = { rate: MUTATION_RATE, sigma: MUTATION_SIGMA, operator: 'mutateGenome' } as const;
export function changedWeights(parent: readonly number[], child: readonly number[]) {
  if (parent.length !== child.length) throw new Error('The networks have different parameter counts.');
  return parent.flatMap((before, index) => before === child[index] ? [] : [{ index, before, after: child[index] }]);
}
const labels: Record<ActivityId, string[]> = {
  fit: ['Chassis trial'], scan: ['90° reference fan', 'Wider test fan'], power: ['Eco reference motor', 'Faster test motor'],
  mutation: ['Initial generation winner', 'Selected parent', 'Mutated offspring'],
  generalization: ['Training field', 'Published evaluation field'],
  'gate-challenge': ['Gate trial'], 'energy-challenge': ['Energy trial'], 'survey-challenge': ['Survey trial'],
};
export interface AcademyOptions {
  design?: Blueprint; chassis?: Blueprint['chassis']; fitMotor?: Blueprint['motor']; fan?: 180 | 270 | 360; motor?: 'balanced' | 'sprint';
  example?: TrainingArtifact; mutationSeed?: number; evaluationCase?: number;
}
interface Setup {
  readonly activity: ActivityId; readonly rulesVersion: 1; readonly mutationSeed: number | null;
  readonly flights: ReadonlyArray<{ label:string; deployment:FrozenDeployment }>;
}
const preparedSetups = new WeakSet<Setup>();
export function prepareAcademy(activity: ActivityId, opts: AcademyOptions = {}): Setup {
  const def = activityDefinition(activity), plan = createMissionPlan(def.mission);
  const reactive = (design: Blueprint) => freezeDeployment(plan, validateBlueprint(design));
  let deployments: FrozenDeployment[];
  let mutationSeed: number | null = null;
  if (def.kind === 'challenge') deployments = [reactive(opts.design ?? plan.recommended)];
  else if (activity === 'fit') deployments = [reactive({ ...plan.recommended, chassis: opts.chassis ?? 'compact', motor:opts.fitMotor ?? plan.recommended.motor })];
  else if (activity === 'scan') {
    const fan = opts.fan ?? 270;
    if (![180, 270, 360].includes(fan)) throw new Error('Choose a test fan of 180°, 270° or 360°.');
    deployments = [reactive({ ...STARTERS[0], fov: 90 }), reactive({ ...STARTERS[0], fov: fan })];
  } else if (activity === 'power') {
    const motor = opts.motor ?? 'sprint';
    if (!['balanced', 'sprint'].includes(motor)) throw new Error('Choose the balanced or sprint motor.');
    deployments = [reactive(plan.recommended), reactive({ ...plan.recommended, motor })];
  } else {
    if (!opts.example) throw new Error('Load the recorded Floodplain controller to run this lesson.');
    const champion = missionTrainedPolicy(opts.example), file = champion.training!, design = file.plan.blueprint;
    const field = file.plan.training[0];
    if (field.id !== 'unfamiliar-territory' || field.seed !== 42 || file.plan.settings.seed !== 1 || file.evaluationUse !== 'exploratory') {
      throw new Error('This lesson requires the published exploratory seed-1 Floodplain controller.');
    }
    const parent = freezeDeployment(field, design, champion);
    if (activity === 'mutation') {
      mutationSeed = opts.mutationSeed ?? 7;
      if (!Number.isInteger(mutationSeed) || mutationSeed < 0 || mutationSeed > 0xffffffff) throw new Error('Enter an unsigned 32-bit mutation seed.');
      const plain = { kind: 'neural' as const, architecture: champion.architecture, trainedRobot: champion.trainedRobot, policySeed: champion.policySeed };
      const genome = mutateGenome(champion.genome, MUTATION_RATE, MUTATION_SIGMA, new SeededRandom(mutationSeed));
      deployments = [freezeDeployment(field, design, { ...plain, genome: file.initial.genome }), parent, freezeDeployment(field, design, { ...plain, genome })];
    } else {
      const index = opts.evaluationCase ?? 1;
      if (!Number.isInteger(index) || !file.plan.evaluation[index]) throw new Error('Select a published evaluation field.');
      deployments = [parent, freezeDeployment(file.plan.evaluation[index], design, champion)];
    }
  }
  const flights = Object.freeze(deployments.map((deployment, i) => Object.freeze({ label: labels[activity][i], deployment })));
  const setup: Setup = Object.freeze({ activity, rulesVersion: 1, mutationSeed, flights });
  preparedSetups.add(setup);
  return setup;
}

export interface AcademyOutcome {
  activity: ActivityId; rulesVersion: 1; labels: string[]; reports: MissionReport[]; mutationSeed: number | null;
}
export type LiveAcademyOutcome = AcademyOutcome;
const liveOutcomes = new WeakSet<AcademyOutcome>();
export function isLiveAcademyOutcome(value: unknown): value is LiveAcademyOutcome {
  return typeof value === 'object' && value !== null && liveOutcomes.has(value as AcademyOutcome);
}

export interface FlightObservation {
  minimumRange: number | null; minRangeTick: number; dwellResets: number; peakDwell: number;
  firstAction: { leftWheel:number; rightWheel:number } | null;
}

/** Exclusive owner of one live mission at a time. No timers, workers or background jobs. */
export class AcademySession {
  readonly setup: Setup;
  private current: MissionRunner;
  private index = 0;
  private stopped = false;
  private atBoundary = false;
  private finished: MissionReport[] = [];
  private outcome: LiveAcademyOutcome | null = null;
  readonly observations: FlightObservation[] = [];
  constructor(setup: Setup) {
    if (!preparedSetups.has(setup)) throw new Error('Prepare the frozen Academy experiment before running.');
    this.setup = setup;
    this.current = this.openFlight();
  }
  get runner() { return this.current; }
  get flightIndex() { return this.index; }
  get result() { return this.outcome; }
  get lastFinishedRun() { return this.finished.at(-1); }
  get executedTicks() { return this.finished.reduce((sum,r) => sum + r.measurements.steps, 0) + (this.outcome || this.atBoundary ? 0 : this.current.steps); }
  private openFlight() {
    const observe: FlightObservation = { minimumRange:null, minRangeTick:0, dwellResets:0, peakDwell:0, firstAction:null };
    this.observations.push(observe);
    const d = this.setup.flights[this.index].deployment;
    return new MissionRunner(d, (tick:MissionTick) => {
      const distance = Math.min(...tick.observation.lidar) * d.robot.lidarRange;
      if (observe.minimumRange === null || distance < observe.minimumRange) {
        observe.minimumRange = distance; observe.minRangeTick = tick.tick;
      }
      if (tick.stage === tick.stageAfter && tick.dwellBefore > 0 && tick.dwellAfter === 0) observe.dwellResets++;
      const completedScan = tick.events.some(e => e.kind === 'inspect') ? d.plan.objectives[tick.stage].dwellTicks : 0;
      observe.peakDwell = Math.max(observe.peakDwell, tick.dwellAfter, completedScan);
      if (tick.tick === 1) observe.firstAction = tick.action;
    });
  }
  advance(ticks: number, publishTrialEnd = false) {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 512) throw new Error('Academy work grant must be 1–512 ticks.');
    if (this.stopped || this.outcome) return;
    let remaining = ticks;
    while (remaining > 0) {
      if (this.atBoundary) {
        this.index++;
        this.current = this.openFlight();
        this.atBoundary = false;
      }
      const before = this.current.steps;
      this.current.advance(Math.min(remaining, this.current.deployment.plan.maxSteps));
      remaining -= this.current.steps - before;
      if (this.current.status === 'running') break;
      this.finished.push(this.current.report());
      if (this.finished.length === this.setup.flights.length) {
        this.outcome = immutableCopy({ activity:this.setup.activity, rulesVersion:1, mutationSeed:this.setup.mutationSeed,
          reports:this.finished, labels:this.setup.flights.map(f => f.label) });
        liveOutcomes.add(this.outcome);
        break;
      }
      this.atBoundary = true;
      if (publishTrialEnd) break;
    }
  }
  cancel() { this.stopped = true; this.current.stop('cancelled'); }
}

/** Terminal report validation must already have checked the objective event sequence. */
export function academyEarned(o: AcademyOutcome): boolean {
  const def = activityDefinition(o.activity);
  if (o.rulesVersion !== 1 || o.reports.length !== labels[o.activity].length || o.reports.some(r =>
    r.coreEngine !== ENGINE_VERSION || r.version !== 1 || r.engineVersion !== 1 || r.deployment.mode !== 'autonomous'
    || r.deployment.plan.id !== def.mission || (r.status !== 'completed' && r.status !== 'failed'))) return false;
  const first = o.reports[0];
  if (def.kind === 'lesson') return o.activity !== 'fit' || first.status === 'completed';
  if (first.deployment.controller.kind !== 'reactive' || first.deployment.controller.policySeed !== 0 || first.status !== 'completed') return false;
  switch (o.activity) {
    case 'gate-challenge': return first.measurements.steps <= 600 && first.measurements.collisions === 0;
    case 'energy-challenge': return first.measurements.energyUsed <= 24;
    case 'survey-challenge': return first.measurements.energyUsed <= 20 && first.events.filter(e => e.kind === 'inspect').length === 3;
    default: return false;
  }
}

/** Validate portable evidence without replaying it or issuing a local achievement. */
export function validateAcademyOutcome(value: unknown): AcademyOutcome {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Missing Academy investigation.');
  if (isLiveAcademyOutcome(value)) return value;
  const o = value as AcademyOutcome, def = activityDefinition(o.activity);
  const names = labels[o.activity];
  if (Object.keys(o).length !== 5 || o.rulesVersion !== 1 || !Array.isArray(o.reports) || o.reports.length !== names.length
    || !Array.isArray(o.labels) || o.labels.length !== names.length || o.labels.some((l, i) => l !== names[i])
    || (o.activity === 'mutation' ? !Number.isInteger(o.mutationSeed) || o.mutationSeed! < 0 || o.mutationSeed! > 0xffffffff : o.mutationSeed !== null)) {
    throw new Error('Unsupported Academy rules, flights or mutation seed.');
  }
  const reports = o.reports.map(validateMissionReport);
  const first = reports[0];
  if (reports.some(r => r.deployment.plan.id !== def.mission || r.deployment.mode !== 'autonomous'
    || r.coreEngine !== first.coreEngine || (r.status !== 'completed' && r.status !== 'failed'))) throw new Error('Investigation flight conditions differ from the activity.');
  const deployments = reports.map(r => r.deployment);
  if (o.activity === 'mutation' || o.activity === 'generalization') {
    const parentIndex = o.activity === 'mutation' ? 1 : 0;
    const parent = deployments[parentIndex].controller;
    if (parent.kind !== 'neural' || !parent.training) throw new Error('Missing selected controller provenance.');
    const file = parent.training;
    if (file.plan.training[0].seed !== 42 || file.plan.settings.seed !== 1 || file.evaluationUse !== 'exploratory'
      || canonical(deployments[parentIndex].plan) !== canonical(file.plan.training[0])
      || deployments.some(d => d.controller.kind !== 'neural' || canonical(d.robot) !== canonical(file.plan.robot)
        || canonical(d.controller.architecture) !== canonical(parent.architecture) || d.controller.policySeed !== parent.policySeed)) {
      throw new Error('Academy neural flights differ from the selected training configuration.');
    }
    if (o.activity === 'mutation') {
      const initial = deployments[0].controller, child = deployments[2].controller;
      if (initial.kind !== 'neural' || child.kind !== 'neural' || initial.training || child.training
        || canonical(initial.genome) !== canonical(file.initial.genome) || deployments.some(d => canonical(d.plan) !== canonical(deployments[1].plan))) {
        throw new Error('Mutation experiment has inconsistent parent, initial winner or task.');
      }
      // The integer RNG chooses mutation sites reproducibly. Transcendental
      // roundoff can affect exact regenerated weights; the CLI reports that separately.
      const regenerated = mutateGenome(parent.genome,MUTATION_RATE,MUTATION_SIGMA,new SeededRandom(o.mutationSeed!));
      if (changedWeights(parent.genome,child.genome).map(p=>p.index).join() !== changedWeights(parent.genome,regenerated).map(p=>p.index).join()) {
        throw new Error('Changed parameter indices disagree with the seeded mutation.');
      }
    } else if (!file.plan.evaluation.some(plan => canonical(plan) === canonical(deployments[1].plan))
      || canonical(deployments[1].controller) !== canonical(parent)) throw new Error('Evaluation field or exact genome differs from the declared experiment.');
  } else {
    if (deployments.some(d => d.controller.kind !== 'reactive' || d.controller.policySeed !== 0)) throw new Error('Activity requires the common reactive reference.');
    if (def.kind === 'lesson') {
      const baseline = first.deployment.blueprint;
      const second = deployments[1]?.blueprint;
      const expected = prepareAcademy(o.activity, { chassis:baseline.chassis, fitMotor:baseline.motor, fan:second?.fov as AcademyOptions['fan'], motor:second?.motor as AcademyOptions['motor'] });
      if (deployments.some((d,i) => canonical(d.robot) !== canonical(expected.flights[i].deployment.robot)
        || canonical(d.plan) !== canonical(expected.flights[i].deployment.plan))) throw new Error('Design or mission changed outside the lesson control.');
    }
  }
  return immutableCopy({ activity:o.activity, rulesVersion:1, labels:names, reports, mutationSeed:o.mutationSeed });
}
