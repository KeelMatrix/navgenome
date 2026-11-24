import { BENCHMARK_ROUNDOFF_LIMIT } from '../benchmark/ReplayDiagnostic';
import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { energyRate } from '../core/Energy';
import type { RobotAction } from '../core/types';
import type { Blueprint } from '../garage/Blueprint';
import { ENGINE_VERSION, isRecordedEngine } from '../robust/CompletedEpisode';
import {
  MissionRunner, missionStartingEnergy, summarizeMission, validateDeployment,
  type FrozenDeployment, type MissionReport,
} from './MissionRunner';

export const MAX_MISSION_REPORT_BYTES = 512 * 1024;
type Measurements = MissionReport['measurements'];
type Event = MissionReport['events'][number];

function object(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a mission evidence object.');
  if (Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) throw new Error('Unexpected or missing mission evidence fields.');
  return value as Record<string, unknown>;
}

function bounded(value: unknown, low: number, high: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) throw new Error('Invalid ' + field + ' in mission evidence.');
  return value;
}

function integer(value: unknown, low: number, high: number, field: string): number {
  if (!Number.isSafeInteger(value)) throw new Error('Expected an integer for ' + field + '.');
  return bounded(value, low, high, field);
}

function readMeasurements(value: unknown, d: FrozenDeployment): Measurements {
  const raw = object(value, ['steps', 'energyUsed', 'energyRemaining', 'x', 'y', 'heading', 'distanceTraveled', 'collisions', 'dwellTicks']);
  const steps = integer(raw.steps, 0, d.plan.maxSteps, 'elapsed ticks');
  const startEnergy = missionStartingEnergy(d);
  const energyUsed = bounded(raw.energyUsed, 0, startEnergy, 'energy used');
  const energyRemaining = bounded(raw.energyRemaining, 0, startEnergy, 'remaining charge');
  if (Math.abs(energyUsed + energyRemaining - startEnergy) > BENCHMARK_ROUNDOFF_LIMIT) throw new Error('Energy readings disagree with the launch charge.');
  const seconds = steps * d.robot.fixedDt;
  const idleDraw = Math.min(startEnergy, seconds * energyRate(d.robot, 0, 0));
  const maxDraw = Math.min(startEnergy, seconds * energyRate(d.robot, 1, 1));
  if (energyUsed < idleDraw - BENCHMARK_ROUNDOFF_LIMIT || energyUsed > maxDraw + BENCHMARK_ROUNDOFF_LIMIT) throw new Error('Energy readings exceed the possible draw for the recorded ticks.');
  const { world } = d.plan;
  const x = bounded(raw.x, d.robot.radius, world.width - d.robot.radius, 'final x');
  const y = bounded(raw.y, d.robot.radius, world.height - d.robot.radius, 'final y');
  const distanceTraveled = bounded(raw.distanceTraveled, 0, seconds * d.robot.maxWheelSpeed + BENCHMARK_ROUNDOFF_LIMIT, 'distance traveled');
  if (Math.hypot(x - world.spawn.x, y - world.spawn.y) > distanceTraveled + BENCHMARK_ROUNDOFF_LIMIT) throw new Error('Final position exceeds the measured travel distance.');
  return {
    steps, energyUsed, energyRemaining, x, y, distanceTraveled,
    heading: bounded(raw.heading, -2 * Math.PI, 2 * Math.PI, 'final heading'),
    collisions: integer(raw.collisions, 0, steps, 'contacts'), dwellTicks: integer(raw.dwellTicks, 0, steps, 'inspection progress'),
  };
}

function readEvents(value: unknown, d: FrozenDeployment, steps: number): Event[] {
  const objectives = d.plan.objectives;
  if (!Array.isArray(value) || value.length > objectives.length + 1) throw new Error('Invalid objective event count.');
  let previousTick = 0;
  return value.map((item: unknown, index) => {
    const event = object(item, ['kind', 'objectiveId', 'tick']);
    const tick = integer(event.tick, 1, steps, 'event tick');
    const objective = objectives[index];
    if (!objective) {
      if (event.kind !== 'complete' || event.objectiveId !== null || tick !== previousTick) throw new Error('Invalid mission completion event.');
      return { kind: 'complete', objectiveId: null, tick };
    }
    if (event.kind !== objective.kind || event.objectiveId !== objective.id || tick <= previousTick
      || (objective.kind === 'inspect' && tick - previousTick < objective.dwellTicks)) {
      throw new Error('Objective events disagree with the required order, rules, or timing.');
    }
    previousTick = tick;
    return { kind: objective.kind, objectiveId: objective.id, tick };
  });
}

function readActions(value: unknown, d: FrozenDeployment, steps: number): RobotAction[] {
  if (!Array.isArray(value) || value.length !== (d.mode === 'practice' ? steps : 0)) throw new Error('Practice needs exactly one action per executed tick. Autonomous reports must have no actions.');
  return value.map((item: unknown) => {
    const action = object(item, ['leftWheel', 'rightWheel']);
    return {
      leftWheel: bounded(action.leftWheel, -1, 1, 'left wheel action'),
      rightWheel: bounded(action.rightWheel, -1, 1, 'right wheel action'),
    };
  });
}

/** Structural consistency only. This never grants campaign credit or attests to execution. */
export function validateMissionReport(value: unknown): MissionReport {
  const raw = object(value, ['format', 'version', 'engineVersion', 'coreEngine', 'deployment', 'measurements', 'events', 'actions', 'status', 'reason', 'summary']);
  if (raw.format !== 'navgenome-mission-attempt' || raw.version !== 1 || raw.engineVersion !== 1 || !isRecordedEngine(raw.coreEngine)) throw new Error('Unsupported mission attempt or engine version.');
  const deployment = validateDeployment(raw.deployment);
  const measurements = readMeasurements(raw.measurements, deployment);
  const { steps, energyRemaining, dwellTicks } = measurements;
  const events = readEvents(raw.events, deployment, steps);
  const actions = readActions(raw.actions, deployment, steps);
  const { status, reason } = raw;
  const total = deployment.plan.objectives.length;
  const complete = events.length === total + 1;
  if (events.length === total || complete !== (status === 'completed') || (complete && events[total].tick !== steps)) throw new Error('Completion requires every objective and the terminal event on the final tick.');
  const currentObjective = deployment.plan.objectives[events.length];
  if (dwellTicks && (currentObjective?.kind !== 'inspect' || dwellTicks >= currentObjective.dwellTicks || dwellTicks > steps - (events.at(-1)?.tick ?? 0))) throw new Error('Invalid partial inspection progress.');
  const expectedReason = complete ? 'objectives' : energyRemaining === 0 ? 'battery' : steps === deployment.plan.maxSteps ? 'step-budget' : status;
  if (reason !== expectedReason || !(reason === 'objectives' || reason === 'battery' || reason === 'step-budget' || reason === 'cancelled' || reason === 'interrupted')) throw new Error('Termination reason disagrees with recorded objectives, energy or tick budget.');
  const expectedStatus = reason === 'objectives' ? 'completed' : reason === 'battery' || reason === 'step-budget' ? 'failed' : reason;
  if (status !== expectedStatus) throw new Error('Invalid attempt status.');
  const summary = summarizeMission(deployment, expectedStatus, events, measurements);
  if (canonical(raw.summary) !== canonical(summary)) throw new Error('The recorded summary disagrees with the raw mission evidence.');
  return { format: raw.format, version: raw.version, engineVersion: raw.engineVersion, coreEngine: raw.coreEngine,
    deployment, measurements, events, actions, status: expectedStatus, reason, summary };
}

export function parseMissionReport(text: string): MissionReport {
  if (text.length > MAX_MISSION_REPORT_BYTES || new TextEncoder().encode(text).length > MAX_MISSION_REPORT_BYTES) throw new Error('Mission report exceeds 512 KiB.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Could not read mission report JSON.'); }
  return validateMissionReport(value);
}

const partKeys = ['chassis', 'wheelbase', 'motor', 'rays', 'range', 'fov', 'battery', 'finish'] as const satisfies readonly (keyof Blueprint)[];
function evidenceVersions(r: MissionReport) {
  return { format: r.format, version: r.version, coreEngine: r.coreEngine, engineVersion: r.engineVersion,
    planVersion: r.deployment.plan.version, scoringVersion: r.deployment.plan.scoringVersion };
}

export function compareEvidenceVersions(left: MissionReport, right: MissionReport) {
  const a = evidenceVersions(left), b = evidenceVersions(right);
  const current = a.format === 'navgenome-mission-attempt' && a.version === 1 && a.coreEngine === ENGINE_VERSION
    && a.engineVersion === 1 && a.planVersion === 1 && a.scoringVersion === 1;
  const status = canonical(a) !== canonical(b) ? 'incompatible' : current ? 'current' : 'historical';
  return { status, left: a, right: b } as const;
}

function policyIdentity(policy: MissionReport['deployment']['controller']) {
  if (policy.kind !== 'neural') return policy;
  return { kind: policy.kind, policySeed: policy.policySeed, architecture: policy.architecture, genome: policy.genome };
}

/** Alternative hardware may compete within the same declared task and control rules. */
export function missionRecordGroup(report: MissionReport): string {
  const { plan, robot, mode, controller } = report.deployment;
  return canonical({ ...evidenceVersions(report), assignment: plan.id, scenario: plan.scenarioId,
    generator: plan.generatorVersion, world: plan.world, objectives: plan.objectives, constraints: plan.constraints,
    ticks: plan.maxSteps, energy: plan.energyLimit, timestep: robot.fixedDt, mode, controller: policyIdentity(controller), actions: report.actions });
}

export function compareMissionDesigns(left: MissionReport, right: MissionReport) {
  const a = left.deployment;
  const b = right.deployment;
  const parts = partKeys.filter(key => a.blueprint[key] !== b.blueprint[key])
    .map(part => ({ part, before: a.blueprint[part], after: b.blueprint[part] }));
  const differences: string[] = [];
  const versions = compareEvidenceVersions(left, right);
  if (versions.status === 'incompatible') differences.push('Evidence format, physics engine or mission rules differ.');
  if (a.plan.id !== b.plan.id || a.plan.generatorVersion !== b.plan.generatorVersion || a.plan.scenarioId !== b.plan.scenarioId || canonical(a.plan.world) !== canonical(b.plan.world)
    || canonical(a.plan.objectives) !== canonical(b.plan.objectives)) differences.push('Scenario geometry or objective rules differ.');
  if (a.plan.maxSteps !== b.plan.maxSteps || a.plan.energyLimit !== b.plan.energyLimit || canonical(a.plan.constraints) !== canonical(b.plan.constraints)
    || a.robot.fixedDt !== b.robot.fixedDt) differences.push('Mission budget or constraints differ.');
  if (a.mode !== b.mode) differences.push('Execution mode differs.');
  if (canonical(policyIdentity(a.controller)) !== canonical(policyIdentity(b.controller))) differences.push('Controller or policy seed differs.');
  const provenance = (c: typeof a.controller) => c.kind === 'neural' ? c.training ?? null : null;
  const provenanceDiffers = canonical(provenance(a.controller)) !== canonical(provenance(b.controller));
  if (a.mode === 'practice' && b.mode === 'practice' && canonical(left.actions) !== canonical(right.actions)) differences.push('Practice wheel inputs differ.');
  const derived = (Object.keys(a.robot) as (keyof typeof a.robot)[]).filter(key => a.robot[key] !== b.robot[key])
    .map(field => ({ field, before: a.robot[field], after: b.robot[field] }));
  return { versions, parts, derived, differences, provenanceDiffers };
}

export function missionComparisonFile(left: MissionReport, right: MissionReport) {
  return { format: 'navgenome-design-comparison' as const, version: 1, left, right, comparison: compareMissionDesigns(left, right) };
}

type Comparison = 'exact' | 'within-roundoff' | 'mismatch' | 'incompatible';
const continuous = ['x', 'y', 'heading', 'energyUsed', 'energyRemaining', 'distanceTraveled'] as const;

export function diagnoseMissionReplay(recorded: MissionReport, recomputed: MissionReport): {comparison: Comparison; reason: string; differences: string[]; discreteAgreement: boolean | null; maxDrift: number | null} {
  const commonActions = Math.min(recorded.actions.length, recomputed.actions.length);
  if (compareEvidenceVersions(recorded, recomputed).status === 'incompatible'
    || canonical(recorded.deployment) !== canonical(recomputed.deployment)
    || canonical(recorded.actions.slice(0, commonActions)) !== canonical(recomputed.actions.slice(0, commonActions))) {
    return { comparison: 'incompatible', reason: 'Frozen deployment, engine, or Practice inputs differ.', differences: [], discreteAgreement: null, maxDrift: null };
  }
  const differences: string[] = [];
  if (recorded.status !== recomputed.status) differences.push('status');
  if (recorded.reason !== recomputed.reason) differences.push('reason');
  if (recorded.summary.score !== recomputed.summary.score) differences.push('campaign score');
  if (canonical(recorded.events) !== canonical(recomputed.events)) differences.push('objective events (kind, order, ID or tick)');
  for (const field of ['steps', 'collisions', 'dwellTicks'] as const) if (recorded.measurements[field] !== recomputed.measurements[field]) differences.push(field);
  const discreteAgreement = differences.length === 0;
  let significant = !discreteAgreement, maxDrift = 0;
  for (const field of continuous) {
    const delta = Math.abs(recorded.measurements[field] - recomputed.measurements[field]);
    maxDrift = Math.max(maxDrift, delta);
    if (delta === 0) continue;
    if (!Number.isFinite(delta) || delta > BENCHMARK_ROUNDOFF_LIMIT) significant = true;
    differences.push(field);
  }
  const comparison = significant ? 'mismatch' : differences.length ? 'within-roundoff' : 'exact';
  const reason = significant ? 'Recomputed objectives or measurements differ.' : differences.length
    ? 'Discrete events and outcomes agree. Continuous measurements differ by at most 1e-7.'
    : 'Every objective event and terminal measurement matches exactly.';
  return { comparison, reason, differences, discreteAgreement, maxDrift };
}

/** Advance a validated replay on the same schedule as live playback. */
export function advanceMissionReplay(runner: MissionRunner, recorded: MissionReport, ticks: number): void {
  if (runner.status !== 'running') return;
  const stop = recorded.status === 'cancelled' || recorded.status === 'interrupted' ? recorded.status : null;
  if (!stop && recorded.deployment.mode === 'autonomous') { runner.advance(Math.min(ticks, runner.deployment.plan.maxSteps)); return; }
  const start = runner.snapshot().state.steps;
  const end = Math.min(start + integer(ticks, 0, Number.MAX_SAFE_INTEGER, 'chunk size'), recorded.measurements.steps);
  if (recorded.deployment.mode === 'practice') {
    for (let i = start; i < end && runner.status === 'running'; i++) runner.advance(1, recorded.actions[i]);
  } else if (end > start) runner.advance(end - start);
  // Practice can exhaust its supplied inputs before reproducing the claimed result.
  if (end === recorded.measurements.steps && runner.status === 'running') runner.stop(stop ?? 'interrupted');
}

export function replayMission(value: MissionReport) {
  const recorded = validateMissionReport(value);
  const runner = new MissionRunner(recorded.deployment);
  while (runner.status === 'running') advanceMissionReplay(runner, recorded, 128);
  const recomputed = runner.report();
  return { ...diagnoseMissionReplay(recorded, recomputed), recorded, recomputed };
}
