import { describe, expect, it } from 'vitest';
import curved from '../../docs/fixtures/curved-replay-v2.json';
import { BENCHMARK_ROUNDOFF_LIMIT } from '../benchmark/ReplayDiagnostic';
import { integratePhysics } from '../core/Physics';
import { MissionRunner, freezeDeployment } from '../missions/MissionRunner';
import { createMissionPlan, type MissionId } from '../missions/Plan';
import { compareTraces, traceFindings, traceMission, type MissionTrace } from '../missions/DiagnosticTrace';
import { diagnoseMissionReplay, validateMissionReport } from '../missions/Evidence';
import { parseTrace } from '../missions/TraceFile';

const runtime = { runtime: 'unit test', engine: 'same JavaScript runtime', platform: 'local' };
function run(id: MissionId) {
  const p = createMissionPlan(id);
  return new MissionRunner(freezeDeployment(p,p.recommended)).finish();
}

describe('arc numerics and per-tick replay', () => {
  it('integrates tiny yaw without loss of translation magnitude or direction', () => {
    const report = run('supply-run'), { world } = report.deployment.plan;
    const robot = report.deployment.robot;
    const state = new MissionRunner(report.deployment).snapshot().state;
    state.heading = 1.3;
    const delta = 1e-9, start = { ...state };
    integratePhysics(state,{ leftWheel: .8, rightWheel: .8+delta },world,robot);
    const angle = -delta*robot.maxWheelSpeed/robot.wheelbase*robot.fixedDt;
    const travel = (.8+delta/2)*robot.maxWheelSpeed*robot.fixedDt;
    expect(Math.abs(state.x-start.x-travel*Math.cos(start.heading+angle/2))).toBeLessThan(1e-12);
    expect(Math.abs(state.y-start.y-travel*Math.sin(start.heading+angle/2))).toBeLessThan(1e-12);
  });

  it.each(curved.cases)('preserves the original $assignment mismatch and rejects cross-engine exact replay', row => {
    const node = validateMissionReport(row.reference);
    const browser = validateMissionReport({ ...row.reference, measurements: row.chromiumMeasurements, events: row.chromiumEvents,
      status: row.chromiumStatus, reason: row.chromiumReason });
    expect(diagnoseMissionReplay(node,browser)).toMatchObject({ comparison: 'mismatch', discreteAgreement: true, maxDrift: row.terminalMaxDifference });
    expect(row.firstOutside.delta).toBeGreaterThan(BENCHMARK_ROUNDOFF_LIMIT);
    const current = traceMission(node, runtime);
    expect(compareTraces({ ...current, report: node }, current)).toMatchObject({
      comparison: 'incompatible', maxContinuousDelta: null, terminal: { comparison: 'incompatible', discreteAgreement: null }
    });
  });

  it('aligns the causal input, command, charged state and stage change on the pickup tick', () => {
    const report = run('supply-run'), trace = traceMission(report,runtime);
    const control = new MissionRunner(report.deployment);
    const tick = report.events[0].tick;
    control.advance(tick-1);
    const before = control.snapshot();
    const row = trace.samples[tick-1];
    control.advance(1);
    const after = control.snapshot();
    expect(row.observation).toEqual(before.observation);
    expect(row.observation.goalBearing).not.toBe(after.observation.goalBearing);
    expect(row.action).toEqual({leftWheel:after.state.leftWheel,rightWheel:after.state.rightWheel});
    expect(row.post).toEqual(after.state);
    expect(row).toMatchObject({stage:0,stageAfter:1,cargoAfter:'medical-kit',events:[report.events[0]]});
    expect(trace.report).toEqual(report);
    expect(parseTrace(JSON.stringify(trace))).toEqual(trace);
    expect(compareTraces(trace,traceMission(report,runtime))).toMatchObject({comparison:'exact',firstDifference:null,firstOutside:null});
  });

  it('finds the earliest differing phase and keeps terminal and trajectory diagnoses separate', () => {
    const a = traceMission(run('power-outage'),runtime), b = structuredClone(a);
    b.samples[4].observation.lidar[0] -= 1e-10;
    b.samples[5].action.rightWheel += 1e-6;
    b.samples[6].post.x += 1e-5;
    expect(compareTraces(a,b)).toMatchObject({comparison:'mismatch',terminal:{comparison:'exact'},
      firstDifference:{tick:5,phase:'observation',field:'LiDAR 1'},firstOutside:{tick:6,phase:'action',field:'rightWheel'}});
  });

  it('detaches observer data from the mission and controller', () => {
    const reference=run('supply-run');
    const replay=new MissionRunner(reference.deployment,sample => {
      sample.observation.lidar.fill(0); sample.action.leftWheel=0; sample.post.x=0;
      sample.events.forEach(e=>{ e.tick=1; });
    });
    expect(replay.finish()).toEqual(reference);
  });

  it('bounds imports and rejects impossible sensor counts, stage references and tick order', () => {
    const t = traceMission(run('supply-run'),runtime);
    for (const change of [(a:MissionTrace)=>a.samples[1].tick++, (a:MissionTrace)=>a.samples[0].stageAfter=900,
      (a:MissionTrace)=>a.samples[0].observation.lidar.pop(),(a:MissionTrace)=>a.samples[0].post.x=1e15]) {
      const copy=structuredClone(t); change(copy);
      expect(() => parseTrace(JSON.stringify(copy))).toThrow();
    }
  });
});

describe('selectable factual findings', () => {
  it('locates the first blocked step and third turn reversal passing both thresholds', () => {
    const t=traceMission(run('first-response'),runtime);
    t.samples.forEach(s => { s.post.angularVelocity=0; });
    t.samples[0].post.angularVelocity=.49;
    for (const [i,yaw] of [[3,1],[5,-1],[9,1],[15,-1]]) t.samples[i].post.angularVelocity=yaw;
    t.samples[20].post.collisions=1;
    expect(traceFindings(t)).toEqual(expect.arrayContaining([expect.objectContaining({kind:'oscillation',tick:16}),expect.objectContaining({kind:'contact',tick:21})]));
    t.samples[15].post.angularVelocity=0; t.samples[40].post.angularVelocity=-1;
    expect(traceFindings(t).some(f=>f.kind==='oscillation')).toBe(false);
  });
  it('distinguishes inspection interruption and battery-limited partial progress', () => {
    const t=traceMission(run('survey-sweep'),runtime), sample=t.samples[50];
    const region=t.report.deployment.plan.objectives[sample.stage].region;
    sample.dwellBefore=3; sample.dwellAfter=0; sample.post.x=region.x;sample.post.y=region.y;
    sample.post.linearVelocity=46;
    expect(traceFindings(t).find(f=>f.kind==='inspection')?.text).toContain('Speed exceeded');
    sample.post.x=region.x+region.radius+1; sample.post.linearVelocity=0;
    expect(traceFindings(t).find(f=>f.kind==='inspection')?.text).toContain('left the region');
    const p=createMissionPlan('power-outage');
    const low=new MissionRunner(freezeDeployment(p,{...p.recommended,battery:'light'})).finish();
    const findings=traceFindings(traceMission(low,runtime),true);
    expect(findings.map(f=>f.kind)).toEqual(expect.arrayContaining(['battery','unfinished','transfer']));
    expect(findings.find(f=>f.kind==='battery')?.tick).toBe(low.measurements.steps);
  });
});
