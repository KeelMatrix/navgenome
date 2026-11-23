import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gamepad2, Pause, Play, Radar, RotateCcw } from 'lucide-react';
import type { Blueprint } from '../garage/Blueprint';
import { DRIVE_KEYS, Playground, type DriveMode } from '../garage/Playground';
import { SimulationViewport } from './SimulationViewport';
import { FINISH_COLORS } from './BlueprintPreview';

export function TestYard({ draft, pauseRef }: { draft: Blueprint; pauseRef: React.RefObject<(() => void) | null> }) {
  const [session, setSession] = useState<Playground | null>(null);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<DriveMode>('manual');
  const [sensors, setSensors] = useState(true);
  const [footprint, setFootprint] = useState(true);
  const [frame, setFrame] = useState(0);
  const [error, setError] = useState('');
  const driveArea = useRef<HTMLDivElement>(null);
  const preview = useMemo(() => session ?? new Playground(draft, 'manual'), [draft, session]);
  const snapshot = useMemo(() => preview.snapshot(), [preview, frame]);
  const { state } = snapshot, config = preview.simulation.config;
  const pause = useCallback(() => { session?.release(); setPlaying(false); }, [session]);
  useEffect(() => { pauseRef.current = pause; return () => { pauseRef.current = null; }; }, [pauseRef, pause]);
  useEffect(() => {
    if (!session || !playing) return;
    let frameId = 0, last = performance.now(), lastDraw = last;
    const tick = (now: number) => {
      session.advance((now-last)/1000); last = now;
      if (session.simulation.state.done || now-lastDraw >= 32) {
        setFrame(n => n + 1); lastDraw=now;
      }
      if (session.simulation.state.done) { pause(); return; }
      frameId = requestAnimationFrame(tick);
    };
    const visibility = () => { if (document.hidden) pause(); };
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', visibility);
    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId); session.release();
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [session, playing, pause]);
  const start = () => {
    try {
      const run = new Playground(draft, mode);
      session?.release(); setSession(run); setError(''); setPlaying(true); setFrame(0);
      if (mode === 'manual') driveArea.current?.focus();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not start test.'); }
  };
  const resume = () => { setPlaying(true); if (session?.mode === 'manual') driveArea.current?.focus(); };
  const handleDrive = (event: React.KeyboardEvent<HTMLDivElement>, held: boolean) => {
    if (event.target !== event.currentTarget || !session || session.mode !== 'manual' || !playing || !DRIVE_KEYS.includes(event.code)) return;
    event.preventDefault();
    if (held) session.manual.held.add(event.code); else session.manual.held.delete(event.code);
  };
  const status = state.terminationReason === 'goal' ? 'Target reached' : state.terminationReason === 'battery' ? 'Battery exhausted' : state.terminationReason === 'step-budget' ? 'Step limit reached' : !session ? 'Ready' : playing ? 'Driving' : 'Paused';
  return <section id="garage-yard" className="garage-panel garage-yard" aria-labelledby="yard-heading">
    <div className="garage-panel-head"><div><span className="garage-kicker"><Gamepad2 size={14}/> Playground</span><h2 id="yard-heading">Test yard</h2><p>{config.radius * 2 < 30 ? `This ${config.radius * 2}-unit body fits through the 30-unit gate.` : `This ${config.radius * 2}-unit body needs the outside lane around the 30-unit gate.`} Steer past the bollards to the green target.</p></div>
      <div className="garage-drive-controls"><label>Drive mode<select value={mode} onChange={e => setMode(e.target.value as DriveMode)}><option value="manual">Manual drive</option><option value="reactive">Reactive drive</option></select></label>
      <button className="garage-primary" onClick={start}><Play size={15}/> {session ? 'Start new test' : 'Start test'}</button></div>
    </div>
    <div className="garage-yard-meta"><b role="status">{status}</b><span>{preview.blueprint.name} · {session ? session.mode : mode} drive{session ? ' · frozen design' : ''}</span></div>
    <div className="garage-driving-surface" ref={driveArea} tabIndex={0} aria-label="Manual driving area" aria-describedby="drive-help" onKeyDown={e=>handleDrive(e,true)} onKeyUp={e=>handleDrive(e,false)} onBlurCapture={()=>session?.release()} onPointerDown={event=>{ if (event.target instanceof HTMLCanvasElement) driveArea.current?.focus(); }}>
      <SimulationViewport world={preview.simulation.world} robots={[snapshot]} robotConfig={config} selectedId={state.id} onSelect={()=>{}} showLabels={false} showTrails showSensors={sensors} robotColors={{[state.id]: FINISH_COLORS[preview.blueprint.finish]}} showFootprint={footprint}/>
    </div>
    <div className="garage-yard-tools"><span id="drive-help">{session?.mode === 'reactive' || (!session && mode === 'reactive') ? 'Reactive drive steers from its LiDAR and goal observations.' : 'Focus the yard and hold ↑ ↓ to drive, ← → to turn. WASD also works.'}</span>
      <div><button disabled={!session || state.done} className="button" onClick={playing ? pause : resume}>{playing ? <Pause size={14}/> : <Play size={14}/>} {playing ? 'Pause test' : 'Resume test'}</button><button className="button" disabled={!session} onClick={()=>{pause();setSession(null);setFrame(0);setError('');}}><RotateCcw size={14}/> Reset test</button></div>
    </div>
    <dl className="garage-telemetry">
      <div><dt>Battery remaining</dt><dd data-testid="garage-energy">{state.energyRemaining.toFixed(2)} <small>/ {config.batteryCapacity} EU</small></dd></div>
      <div><dt>Speed</dt><dd>{Math.abs(state.linearVelocity).toFixed(1)} <small>u/s</small></dd></div>
      <div><dt>Travel distance</dt><dd data-testid="garage-distance">{state.distanceTraveled.toFixed(1)} <small>u</small></dd></div>
      <div><dt>Contact steps</dt><dd>{state.collisions}</dd></div>
      <div><dt>Time elapsed</dt><dd data-testid="garage-time">{(state.steps*config.fixedDt).toFixed(2)} <small>s</small></dd></div>
    </dl>
    <div className="garage-overlays"><Radar size={15}/><label><input type="checkbox" checked={sensors} onChange={e=>setSensors(e.target.checked)}/> Sensor rays</label><label><input type="checkbox" checked={footprint} onChange={e=>setFootprint(e.target.checked)}/> Collision footprint</label></div>
    {error && <p role="alert" className="garage-error">{error}</p>}
  </section>;
}
