import { canonicalScientificJson } from '../core/CanonicalJson';
import { MAX_TRACE_BYTES, type MissionTrace } from './DiagnosticTrace';
import { validateMissionReport } from './Evidence';
import { MissionRunner } from './MissionRunner';

function fields(value: unknown, expected: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== expected.length ||
    !expected.every(key => Object.hasOwn(value,key))) throw new Error('Invalid trace fields.');
  return value as Record<string, unknown>;
}
function number(value: unknown, min: number, max: number, integer = false): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new Error('Trace measurement exceeds its bounds.');
}

/** Structural validation before replay. Tick agreement is tested by compareTraces. */
export function parseTrace(text: string): MissionTrace {
  if (text.length > MAX_TRACE_BYTES || new TextEncoder().encode(text).length > MAX_TRACE_BYTES) throw new Error('Diagnostic trace exceeds 8 MiB.');
  const value = fields(JSON.parse(text), ['format','version','runtime','report','samples']);
  if (value.format !== 'navgenome-mission-trace' || value.version !== 1) throw new Error('Unsupported diagnostic trace format.');
  const runtime = fields(value.runtime,['runtime','engine','platform']);
  for (const item of Object.values(runtime)) if (typeof item !== 'string' || !item.length || item.length > 512) throw new Error('Invalid trace runtime.');
  const report = validateMissionReport(value.report);
  const { plan,robot } = report.deployment;
  if (!Array.isArray(value.samples) || value.samples.length !== report.measurements.steps) throw new Error('Trace needs one sample per executed tick.');
  const exemplars = new MissionRunner(report.deployment).snapshot();
  const postKeys = Object.keys(exemplars.state);
  let stage = 0, dwell = 0;
  const terminalReason = report.reason === 'objectives' ? 'goal' :
    report.reason === 'battery' || report.reason === 'step-budget' ? report.reason : null;
  for (const [index,item] of value.samples.entries()) {
    const row = fields(item,['tick','stage','dwellBefore','observation','action','post','stageAfter','dwellAfter','cargoAfter','events']);
    const tick = index+1;
    if (row.tick !== tick || row.stage !== stage || row.dwellBefore !== dwell) throw new Error('Misaligned tick or mission stage.');
    number(row.stageAfter,stage,Math.min(stage+1,plan.objectives.length),true);
    number(row.dwellAfter,0,plan.maxSteps,true);
    if (row.cargoAfter !== null && !plan.objectives.some(o => o.kind === 'pickup' && o.packageId === row.cargoAfter)) throw new Error('Unknown traced cargo.');
    const observation = fields(row.observation,Object.keys(exemplars.observation));
    if (!Array.isArray(observation.lidar) || observation.lidar.length !== robot.lidarCount) throw new Error('Trace LiDAR channel count differs from the scanner.');
    for (const ray of observation.lidar) number(ray,0,1);
    number(observation.goalDistance,0,1);
    for (const key of ['goalBearing','linearVelocity','angularVelocity']) number(observation[key],-1,1);
    const action = fields(row.action,['leftWheel','rightWheel']);
    number(action.leftWheel,-1,1); number(action.rightWheel,-1,1);
    const post = fields(row.post,postKeys);
    if (post.id !== exemplars.state.id || post.steps !== tick || typeof post.done !== 'boolean' || typeof post.goalReached !== 'boolean' ||
      ![null,'goal','step-budget','battery'].includes(post.terminationReason as string | null)) throw new Error('Invalid post-step state.');
    const reason = tick === report.measurements.steps ? terminalReason : null;
    if (post.terminationReason !== reason || post.done !== (reason !== null) || post.goalReached !== (reason === 'goal')) throw new Error('Trace contains an inconsistent terminal tick.');
    number(post.x,0,plan.world.width); number(post.y,0,plan.world.height); number(post.heading,-Math.PI,Math.PI);
    number(post.linearVelocity,-robot.maxWheelSpeed-1e-7,robot.maxWheelSpeed+1e-7); number(post.angularVelocity,-robot.maxAngularSpeed,robot.maxAngularSpeed);
    number(post.leftWheel,-1,1); number(post.rightWheel,-1,1);
    for (const key of ['startGoalDistance','minGoalDistance','goalDistance']) number(post[key],0,Math.hypot(plan.world.width,plan.world.height));
    for (const key of ['energyUsed','energyRemaining']) number(post[key],0,robot.batteryCapacity);
    for (const key of ['collisions','stationarySteps','checkpointsReached']) number(post[key],0,tick,true);
    number(post.distanceTraveled,0,tick*robot.fixedDt*robot.maxWheelSpeed+1e-7);
    if (!Array.isArray(row.events) || row.events.length > 2) throw new Error('Too many objective events in one tick.');
    for (const event of row.events) fields(event,['kind','objectiveId','tick']);
    const expected = report.events.filter(e => e.tick===tick);
    if (canonicalScientificJson(row.events) !== canonicalScientificJson(expected) ||
        row.stageAfter !== stage + expected.filter(e => e.kind !== 'complete').length) throw new Error('Trace objective events disagree with its report.');
    if (tick === report.measurements.steps) {
      for (const key of ['x','y','heading','distanceTraveled','collisions','energyRemaining','energyUsed'] as const) {
        if (post[key] !== report.measurements[key]) throw new Error('Last trace sample disagrees with terminal measurements.');
      }
      if (row.dwellAfter !== report.measurements.dwellTicks) throw new Error('Last trace sample disagrees with terminal dwell.');
    }
    stage = row.stageAfter; dwell = row.dwellAfter;
  }
  return { format: value.format, version: 1, report, runtime: runtime as unknown as MissionTrace['runtime'], samples: value.samples as MissionTrace['samples'] };
}
