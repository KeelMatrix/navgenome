import { useEffect, useRef, useState } from 'react';
import { advanceMissionReplay, compareEvidenceVersions } from '../missions/Evidence';
import { browserTraceRuntime, type MissionTrace } from '../missions/DiagnosticTrace';
import { MissionRunner, type MissionReport, type MissionTick } from '../missions/MissionRunner';
import { FINISH_COLORS } from './BlueprintPreview';
import { MissionTraceInspector } from './MissionTraceInspector';
import { SimulationViewport } from './SimulationViewport';

interface ReplayJob { runner: MissionRunner; samples: MissionTick[] }

/** Mounted only for the selected receipt. Switching receipts discards the job. */
export function PersonalReplay({ report, trainingSuccess = false, bookmarkTick, onBookmark }: {
  report: MissionReport; trainingSuccess?: boolean; bookmarkTick?: number; onBookmark?: (tick:number) => void;
}) {
  const job = useRef<ReplayJob | null>(null);
  const [state, setState] = useState<'idle'|'running'|'paused'|'cancelled'|'done'>('idle');
  const [tick, setTick] = useState(0);
  const [trace, setTrace] = useState<MissionTrace | null>(null);
  const [error, setError] = useState('');
  const { plan, robot, blueprint } = report.deployment;
  useEffect(() => {
    if (state !== 'running' || !job.current) return;
    const active = job.current;
    let live = true;
    let frame = 0;
    function advance() {
      if (!live || active !== job.current) return;
      if (document.hidden) { setState('paused'); return; }
      try {
        advanceMissionReplay(active.runner, report, 24);
        setTick(active.runner.steps);
        if (active.runner.status === 'running') frame = requestAnimationFrame(advance);
        else {
          setTrace({ format:'navgenome-mission-trace', version:1, runtime:browserTraceRuntime(), report:active.runner.report(), samples:active.samples });
          job.current = null;
          setState('done');
        }
      } catch (cause) {
        job.current = null;
        setError(cause instanceof Error ? cause.message : 'Replay failed. Retry the selected flight.');
        setState('cancelled');
      }
    }
    const visibility = () => { if (document.hidden) setState('paused'); };
    document.addEventListener('visibilitychange', visibility);
    frame = requestAnimationFrame(advance);
    return () => { live = false; cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', visibility); };
  }, [state, report]);

  if (compareEvidenceVersions(report,report).status !== 'current') return <p role="status">Incompatible with the current engine. The original measurements and objective events remain available.</p>;

  function start() {
    try {
      const samples: MissionTick[] = [];
      job.current = { runner:new MissionRunner(report.deployment, sample => samples.push(sample)), samples };
      setError(''); setTrace(null); setTick(0); setState('running');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start this replay.'); }
  }
  const snapshot = job.current?.runner.snapshot();
  return <section className="personal-replay" aria-label="Frozen replay">
    <div className="personal-actionbar">
      {(state === 'idle' || state === 'cancelled' || state === 'done') && <button className="button" onClick={start}>Verify and inspect replay</button>}
      {state === 'running' && <button className="button" onClick={() => setState('paused')}>Pause replay verification</button>}
      {state === 'paused' && <button className="button" onClick={() => setState('running')}>Resume replay verification</button>}
      {(state === 'running' || state === 'paused') && <button className="button" onClick={() => { job.current = null; setState('cancelled'); }}>Cancel replay verification</button>}
      {state !== 'idle' && <span role="status">{state === 'done' ? 'Verification finished' : state === 'cancelled' ? 'Verification cancelled' : state === 'paused' ? 'Verification paused' : 'Recomputing frozen flight'} · tick {tick}</span>}
    </div>
    {error && <p role="alert">{error}</p>}
    {snapshot && <SimulationViewport world={plan.world} robots={[snapshot]} selectedId={snapshot.state.id} robotConfig={robot}
      onSelect={() => {}} showSensors showTrails showFootprint showLabels={false} robotColors={{ [snapshot.state.id]:FINISH_COLORS[blueprint.finish] }}/>}
    {trace && <MissionTraceInspector report={report} completedTrace={trace} trainingSuccess={trainingSuccess} bookmarkTick={bookmarkTick} onBookmark={onBookmark}/>}
  </section>;
}
