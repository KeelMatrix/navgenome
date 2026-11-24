import { BENCHMARK_ROUNDOFF_LIMIT } from '../benchmark/ReplayDiagnostic';
import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { advanceMissionReplay, diagnoseMissionReplay, validateMissionReport } from './Evidence';
import { MissionRunner, type MissionReport, type MissionTick } from './MissionRunner';

export const MAX_TRACE_BYTES = 8 * 1024 * 1024;
export interface TraceRuntime { runtime: string; engine: string; platform: string }
export interface MissionTrace {
  format: 'navgenome-mission-trace';
  version: 1;
  runtime: TraceRuntime;
  report: MissionReport;
  samples: MissionTick[];
}

export function browserTraceRuntime(): TraceRuntime {
  return { runtime: navigator.userAgent, engine: 'Browser does not expose its JavaScript engine build', platform: navigator.platform };
}

/** Capture only one selected replay. The observer receives detached data after the
 * real step. Input is sampled before act(); post and events are from that tick. */
export function traceMission(evidence: MissionReport, runtime: TraceRuntime): MissionTrace {
  const source = validateMissionReport(evidence);
  const samples: MissionTick[] = [];
  const runner = new MissionRunner(source.deployment, sample => samples.push(sample));
  while (runner.status === 'running') advanceMissionReplay(runner, source, 96);
  return { format: 'navgenome-mission-trace', version: 1, runtime: { ...runtime }, report: runner.report(), samples };
}

type Phase = 'objective before' | 'observation' | 'action' | 'physics' | 'objective after';
interface Divergence { tick: number; phase: Phase; field: string; recorded: unknown; recomputed: unknown; delta: number | null }

/** Terminal agreement and tick-by-tick agreement are separate comparisons.
 * Counts, IDs, flags and event timing always require equality. */
export function compareTraces(a: MissionTrace, b: MissionTrace) {
  const terminal = diagnoseMissionReplay(a.report, b.report);
  let firstDifference: Divergence | null = null;
  let firstOutside: Divergence | null = null;
  let maxContinuousDelta = 0;
  function compare(tick: number, phase: Phase, field: string, recorded: unknown, recomputed: unknown, continuous = false) {
    if (recorded === recomputed) return;
    const delta = typeof recorded === 'number' && typeof recomputed === 'number' ? Math.abs(recorded - recomputed) : null;
    const difference = { tick, phase, field, recorded, recomputed, delta };
    firstDifference ??= difference;
    if (continuous && delta !== null) maxContinuousDelta = Math.max(maxContinuousDelta, delta);
    if (!continuous || delta === null || delta > BENCHMARK_ROUNDOFF_LIMIT) firstOutside ??= difference;
  }
  if (terminal.comparison !== 'incompatible') {
    for (let i = 0; i < Math.min(a.samples.length, b.samples.length); i++) {
      const lhs = a.samples[i], rhs = b.samples[i], tick = i + 1;
      compare(tick, 'objective before', 'stage', lhs.stage, rhs.stage);
      compare(tick, 'objective before', 'dwell ticks', lhs.dwellBefore, rhs.dwellBefore);
      for (const [ray, value] of lhs.observation.lidar.entries()) {
        compare(tick, 'observation', 'LiDAR ' + (ray + 1), value, rhs.observation.lidar[ray], true);
      }
      for (const key of ['goalBearing','goalDistance','linearVelocity','angularVelocity'] as const) {
        compare(tick, 'observation', key, lhs.observation[key], rhs.observation[key], true);
      }
      for (const key of ['leftWheel','rightWheel'] as const) compare(tick,'action',key,lhs.action[key],rhs.action[key],true);
      for (const key of ['x','y','heading','linearVelocity','angularVelocity','leftWheel','rightWheel','distanceTraveled','goalDistance',
        'minGoalDistance','startGoalDistance','energyUsed','energyRemaining'] as const) compare(tick,'physics',key,lhs.post[key],rhs.post[key],true);
      for (const key of ['collisions','stationarySteps','checkpointsReached','goalReached','done','terminationReason'] as const) {
        compare(tick,'physics',key,lhs.post[key],rhs.post[key]);
      }
      compare(tick,'objective after','stage',lhs.stageAfter,rhs.stageAfter);
      compare(tick,'objective after','dwell ticks',lhs.dwellAfter,rhs.dwellAfter);
      compare(tick,'objective after','cargo',lhs.cargoAfter,rhs.cargoAfter);
      compare(tick,'objective after','events',canonical(lhs.events),canonical(rhs.events));
    }
    compare(Math.min(a.samples.length,b.samples.length) + 1,'physics','executed ticks',a.samples.length,b.samples.length);
  }
  const comparison = terminal.comparison === 'incompatible' ? 'incompatible'
    : firstOutside || terminal.comparison === 'mismatch' ? 'mismatch'
    : firstDifference || terminal.comparison === 'within-roundoff' ? 'within-roundoff' : 'exact';
  return { comparison, terminal, firstDifference: firstDifference as Divergence | null, firstOutside: firstOutside as Divergence | null,
    maxContinuousDelta: comparison === 'incompatible' ? null : maxContinuousDelta,
    recordedRuntime: a.runtime, recomputedRuntime: b.runtime };
}

export interface Finding { kind: 'contact'|'oscillation'|'inspection'|'unfinished'|'battery'|'transfer'; tick: number; text: string }

/** Record the first instance per classified kind. Turning requires three changes
 * in direction with |yaw| ≥ 0.5 rad/s in a 30-tick window. */
export function traceFindings(trace: MissionTrace, trainingSuccess = false): Finding[] {
  const findings = new Map<Finding['kind'], Finding>();
  const record = (kind: Finding['kind'], tick: number, text: string) => {
    if (!findings.has(kind)) findings.set(kind, { kind, tick, text });
  };
  const { report, samples } = trace, plan = report.deployment.plan;
  let contacts = 0, lastSign = 0;
  let turns: number[] = [];
  for (const sample of samples) {
    const { post, tick } = sample;
    if (post.collisions > contacts) record('contact', tick, 'Translation was blocked during this tick at the robot shown on the field.');
    contacts = post.collisions;
    if (Math.abs(post.angularVelocity) >= .5) {
      const sign = Math.sign(post.angularVelocity);
      if (lastSign && lastSign !== sign) turns.push(tick);
      lastSign = sign;
    }
    turns = turns.filter(turn => tick - turn < 30);
    if (turns.length >= 3) record('oscillation', tick, 'Turning direction reversed three times in 30 ticks at yaw rates of at least 0.5 rad/s.');
    const objective = plan.objectives[sample.stage];
    if (objective?.kind === 'inspect' && sample.stage === sample.stageAfter && sample.dwellBefore > 0 && sample.dwellAfter === 0) {
      const outside = Math.hypot(post.x-objective.region.x, post.y-objective.region.y) > objective.region.radius;
      const fast = Math.abs(post.linearVelocity) > objective.maxSpeed!;
      record('inspection', tick, 'Inspection reset after ' + sample.dwellBefore + ' dwell ticks. ' +
        [outside ? 'Robot left the region.' : '',fast ? 'Speed exceeded ' + objective.maxSpeed + ' u/s.' : ''].filter(Boolean).join(' '));
    }
  }
  const stage = plan.objectives[report.summary.completedObjectives]?.label;
  if (stage && report.status === 'failed') record('unfinished', report.measurements.steps, 'Unfinished objective · ' + stage + '.');
  if (report.reason === 'battery') record('battery', report.measurements.steps, 'Energy reached zero before ' + stage + ' was complete.');
  if (trainingSuccess && report.status === 'failed') record('transfer', report.measurements.steps, 'This controller completed a training case and failed this evaluation case.');
  return [...findings.values()];
}
