import { useEffect, useRef, useState } from 'react';
import { advanceMissionReplay, compareEvidenceVersions, diagnoseMissionReplay } from '../missions/Evidence';
import { browserTraceRuntime, type MissionTrace } from '../missions/DiagnosticTrace';
import { MissionRunner, type MissionReport, type MissionTick } from '../missions/MissionRunner';
import { startVisualPlayback } from '../rendering/VisualPlayback';
import { FINISH_COLORS } from './BlueprintPreview';
import { MissionTraceInspector } from './MissionTraceInspector';
import { SimulationViewport } from './SimulationViewport';

type Mode = 'watch' | 'check';
interface ReplayJob { runner: MissionRunner; mode: Mode; samples: MissionTick[]; cancelled: boolean }

/** A selected report owns a single playback or check. Its recorded result stays intact. */
export function PersonalReplay({ report, trainingSuccess = false, bookmarkTick, onBookmark, active = true }: {
  report: MissionReport; trainingSuccess?: boolean; bookmarkTick?: number; onBookmark?: (tick:number) => void; active?: boolean;
}) {
  const job = useRef<ReplayJob | null>(null);
  const [state, setState] = useState<'idle'|'running'|'paused'|'cancelled'|'done'>('idle');
  const [tick, setTick] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [trace, setTrace] = useState<MissionTrace | null>(null);
  const [watched, setWatched] = useState<MissionReport | null>(null);
  const [error, setError] = useState('');
  const { plan, robot, blueprint } = report.deployment;
  const current = job.current;
  const watching = current?.mode === 'watch';
  const working = state === 'running' || state === 'paused';

  useEffect(() => {
    if (state !== 'running' || !current) return;
    if (!active) { setState('paused'); return; }
    return startVisualPlayback({
      fixedDt: robot.fixedDt, speed: watching ? speed : 32,
      onHidden: () => setState('paused'),
      advance(ticks) {
        if (current !== job.current || current.cancelled) return false;
        try {
          advanceMissionReplay(current.runner, report, ticks);
          setTick(current.runner.steps);
          if (current.runner.status === 'running') return true;
          const measured = current.runner.report();
          if (watching) setWatched(measured);
          else setTrace({format:'navgenome-mission-trace', version:1, runtime:browserTraceRuntime(), report:measured, samples:current.samples});
          setState('done');
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Replay stopped. Try again.');
          setState('cancelled');
        }
        return false;
      },
    });
  }, [state, current, report, robot.fixedDt, speed, active, watching]);

  if (compareEvidenceVersions(report, report).status !== 'current') return <p role="status">Incompatible with the current engine. The original measurements and objective events remain available.</p>;

  function start(mode: Mode) {
    try {
      const samples: MissionTick[] = [];
      job.current = { mode, cancelled:false, runner: new MissionRunner(report.deployment, mode === 'check' ? sample => samples.push(sample) : undefined), samples };
      setError(''); setTrace(null); setWatched(null); setTick(0); setState('running');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this run.');
    }
  }
  function control(mode: Mode) {
    if (working && current?.mode === mode) setState(state === 'running' ? 'paused' : 'running');
    else start(mode);
  }
  function cancel() {
    // Mark the job stopped before an already-queued paint can advance it.
    if (current) current.cancelled = true;
    setState('cancelled');
  }
  const snapshot = watching && state !== 'cancelled' ? current.runner.snapshot() : null;
  const stage = current?.runner.progress.index ?? 0;
  const verb = watching ? 'Replay' : 'Check';
  const outcome = watched ? diagnoseMissionReplay(report, watched) : null;
  return <section className="personal-replay" aria-label="Replay and result check">
    <div className="personal-actionbar">
      <button className="button" disabled={!active || (working && !watching)} onClick={() => control('watch')}>
        {working && watching ? (state === 'paused' ? 'Resume replay' : 'Pause replay') : 'Watch replay'}</button>
      <label>Replay speed <select value={speed} disabled={working && !watching} onChange={e => setSpeed(Number(e.target.value))}>
        <option value={1}>1× · Real time</option><option value={4}>4×</option><option value={8}>8×</option>
      </select></label>
      <button className="button" disabled={!active || (working && watching)} onClick={() => control('check')}>
        {working && !watching ? (state === 'paused' ? 'Resume check' : 'Pause check') : 'Check result'}</button>
      {working && <button className="button" onClick={cancel}>{watching ? 'Cancel replay' : 'Cancel check'}</button>}
    </div>
    {state !== 'idle' && <p><strong>{verb} {state === 'running' ? 'in progress' : state === 'done' ? 'finished' : state}</strong> · {(tick * robot.fixedDt).toFixed(2)} s · tick {tick}
      {watching && current && state !== 'cancelled' && <> · {plan.objectives[stage]?.label ?? 'All targets completed'}</>}</p>}
    {error && <p role="alert">{error}</p>}
    {snapshot && <SimulationViewport world={plan.world} robots={[snapshot]} selectedId={snapshot.state.id} robotConfig={robot}
      markers={plan.objectives.map((o,i) => ({...o.region, label:o.id, symbol:String(i + 1), status:i < stage ? 'complete' : i === stage ? 'active' : 'waiting'}))}
      onSelect={() => {}} showSensors showTrails showFootprint showLabels={false} robotColors={{ [snapshot.state.id]:FINISH_COLORS[blueprint.finish] }}/>}
    {outcome && <p>Replay compared with recorded result · <strong>{outcome.comparison}</strong>. {outcome.reason}</p>}
    {trace && <MissionTraceInspector report={report} completedTrace={trace} trainingSuccess={trainingSuccess} bookmarkTick={bookmarkTick} onBookmark={onBookmark}/>}
  </section>;
}
