import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadJson } from '../experiments/ExperimentStorage';
import { MAX_TRACE_BYTES, browserTraceRuntime, compareTraces, traceFindings, traceMission, type MissionTrace } from '../missions/DiagnosticTrace';
import { parseTrace } from '../missions/TraceFile';
import { diagnoseMissionReplay } from '../missions/Evidence';
import type { MissionReport } from '../missions/MissionRunner';
import { lidarRayAngles } from '../sensors/LidarSensor';
import { SimulationViewport } from './SimulationViewport';
import './mission-trace.css';

interface InspectorProps {
  report: MissionReport;
  trainingSuccess?: boolean;
  completedTrace?: MissionTrace;
  bookmarkTick?: number;
  onBookmark?: (tick:number) => void;
}
export function MissionTraceInspector({ report, trainingSuccess = false, completedTrace, bookmarkTick, onBookmark }: InspectorProps) {
  const trace = useMemo(() => completedTrace ?? traceMission(report, browserTraceRuntime()), [report, completedTrace]);
  const findings = useMemo(() => traceFindings(trace, trainingSuccess), [trace,trainingSuccess]);
  const [selection, setSelection] = useState<{ report: MissionReport; tick: number }>();
  const [imported, setImported] = useState<{report: MissionReport; result: ReturnType<typeof compareTraces>}>();
  const [readError, setReadError] = useState('');
  const file = useRef<HTMLInputElement>(null), sequence = useRef(0);
  useEffect(() => { setReadError(''); return () => { sequence.current++; }; },[report]);
  async function compareFile(source?: File) {
    if (!source) return;
    const token = ++sequence.current;
    try {
      if (source.size > MAX_TRACE_BYTES) throw new Error('Choose a trace of 8 MiB or less.');
      const text = await source.text();
      if (token !== sequence.current) return;
      setImported({report,result:compareTraces(parseTrace(text),trace)}); setReadError('');
    } catch (cause) {
      if (token === sequence.current) setReadError(cause instanceof Error ? cause.message : 'Could not read the diagnostic trace.');
    }
  }
  const compared = imported?.report === report ? imported.result : null;
  const first = compared?.firstOutside ?? compared?.firstDifference;
  const { plan,robot,blueprint } = trace.report.deployment;
  const savedTick = bookmarkTick !== undefined && bookmarkTick <= trace.samples.length ? bookmarkTick : undefined;
  const tick = selection?.report === report ? selection.tick : savedTick ?? findings[0]?.tick ?? trace.samples.length;
  const sample = trace.samples[tick-1], previous = trace.samples[tick-2];
  const select = (n: number) => setSelection({ report, tick: n });
  const diagnosis = diagnoseMissionReplay(report,trace.report);
  const stage = sample && plan.objectives[sample.stage];
  const pose = previous?.post ?? plan.world.spawn;
  const bearings = lidarRayAngles(0,robot.lidarCount,robot.lidarFov);
  return <section className="mission-card diagnostic-inspector" aria-label="Tick inspector">
    <div className="mission-heading"><h2>Tick inspector</h2><div className="mission-actions"><button className="button" onClick={() => downloadJson(trace,'navgenome-trace-' + plan.id + '.json')}>Download diagnostic trace</button>
      <button className="button" onClick={() => file.current?.click()}>Compare trace file</button></div></div>
    <input ref={file} hidden type="file" accept=".json,application/json" aria-label="Diagnostic trace JSON" onChange={e => {void compareFile(e.target.files?.[0]); e.target.value='';}}/>
    {readError && <p role="alert">{readError}</p>}
    {compared && <div role="status"><p>Imported trajectory · <strong>{compared.comparison}</strong>. Terminal comparison · {compared.terminal.comparison}. {compared.terminal.reason}</p>
      <p>Recorded runtime · {compared.recordedRuntime.runtime}. Recomputed runtime · {compared.recomputedRuntime.runtime}.</p>
      {first && <p>{compared.firstOutside ? 'First difference outside allowance' : 'First numerical difference'} · tick {first.tick} · {first.phase} · {first.field}.
        Recorded {String(first.recorded)}, recomputed {String(first.recomputed)}. <button className="button" onClick={() => select(Math.min(trace.samples.length,first.tick))}>Inspect divergence</button></p>}</div>}
    <p>{blueprint.name} · {plan.title} · {plan.scenarioId} · {trace.report.deployment.controller.kind}. Recomputed terminal comparison <strong>{diagnosis.comparison}</strong>.
      {diagnosis.discreteAgreement !== null && ' Discrete outcomes ' + (diagnosis.discreteAgreement ? 'agree.' : 'differ.')}
      {diagnosis.maxDrift !== null && ' Maximum continuous difference ' + diagnosis.maxDrift.toExponential(3) + '.'}</p>
    {bookmarkTick !== undefined && savedTick === undefined && <p role="status">The recomputed flight ended before saved diagnostic tick {bookmarkTick}.</p>}
    {sample && stage ? <>
      <div className="diagnostic-map">
        <SimulationViewport world={plan.world} robotConfig={robot}
          robots={[{ state: sample.post, observation: sample.observation, trail: [plan.world.spawn, ...trace.samples.slice(0,tick).filter((_,i) => i%5 === 0 || i === tick-1).map(s => s.post)], fitness: 0 }]}
          selectedId={sample.post.id} onSelect={() => {}} showSensors={false} showFootprint showTrails showLabels={false} robotColors={{ [sample.post.id]: '#f4be72' }}
          markers={plan.objectives.map((o,i) => ({ ...o.region, label: o.id, symbol: String(i+1), status: i < sample.stageAfter ? 'complete' : i === sample.stageAfter ? 'active' : 'waiting' }))}/>
      </div>
      <label className="diagnostic-tick">Inspection tick <input type="range" min={1} max={trace.samples.length} value={tick} onChange={e => select(Number(e.target.value))}/><output>{tick} / {trace.samples.length}</output></label>
      {onBookmark && <button className="button" disabled={tick === bookmarkTick || tick > report.measurements.steps} onClick={() => onBookmark(tick)}>Save diagnostic tick</button>}
      {findings.length > 0 && <label>Jump to finding <select aria-label="Jump to finding" value="" onChange={e => { if (e.target.value !== '') select(Number(e.target.value)); }}>
        <option value="">Choose a measured event</option>{findings.map(f => <option key={f.kind} value={f.tick}>{f.kind} · tick {f.tick}</option>)}</select></label>}
      {findings.filter(f => f.tick === tick).map(f => <p key={f.kind}><strong>{f.text}</strong></p>)}
      <p><strong>Active objective at input</strong> · {stage.label}. Scanner origin ({pose.x.toFixed(2)}, {pose.y.toFixed(2)}), heading {pose.heading.toFixed(3)} rad.</p>
      <details><summary>Pre-action sensor readings</summary>
        <p>Normalized target distance {sample.observation.goalDistance.toFixed(4)}, bearing {sample.observation.goalBearing.toFixed(4)}, linear velocity {sample.observation.linearVelocity.toFixed(4)}, angular velocity {sample.observation.angularVelocity.toFixed(4)}.</p>
        <ul className="diagnostic-rays">{sample.observation.lidar.map((value,i) => <li key={i}>Ray {i+1} · {Math.round(bearings[i]*180/Math.PI)}° · {(value*robot.lidarRange).toFixed(2)} u</li>)}</ul>
      </details>
      <p><strong>Wheel commands</strong> · left {sample.action.leftWheel.toFixed(5)}, right {sample.action.rightWheel.toFixed(5)}.</p>
      <p><strong>After physics</strong> · ({sample.post.x.toFixed(2)}, {sample.post.y.toFixed(2)}) · {sample.post.linearVelocity.toFixed(3)} u/s · {sample.post.angularVelocity.toFixed(3)} rad/s · {sample.post.energyRemaining.toFixed(3)} EU left · {sample.post.collisions} contact ticks.
        {sample.post.collisions > (previous?.post.collisions ?? 0) && ' Blocked translation at this tick.'}</p>
      <p><strong>Objective transition</strong> · {sample.events.length ? sample.events.map(e => e.kind + (e.objectiveId ? ' · ' + e.objectiveId : '')).join(' / ') : 'No objective completed.'}
        {stage.kind === 'inspect' && ' Dwell ' + sample.dwellBefore + ' → ' + sample.dwellAfter + ' ticks.'}</p>
    </> : <p>No fixed ticks were executed in this attempt.</p>}
  </section>;
}
