import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowUpRight, Bot, Check, ChevronRight, CircleHelp, Download, FlaskConical, Gauge, LoaderCircle, Map, Pause, Play, Radio, RotateCcw, Shuffle, SkipForward, Target, Upload, X } from 'lucide-react';
import { createProceduralDefinition, instantiateEnvironment } from '../environments/ProceduralCourse';
import type { RobotConfig } from '../core/types';
import { downloadJson, parseImport, type ControllerFile } from '../experiments/ExperimentStorage';
import type { Difficulty } from '../robust/types';
import { TransferSession } from '../transfer/TransferSession';
import { createReferenceRoute } from '../transfer/ReferenceRoute';
import { SimulationViewport } from './SimulationViewport';
import { RobotInspector } from './RobotInspector';
import { BenchmarkPanel, type ReplaySelection } from './BenchmarkPanel';
import type { BenchmarkWorkspace } from '../benchmark/useBenchmark';
import { finishedRow, scenarioSession } from '../benchmark/Benchmark';
import { diagnoseReplay } from '../benchmark/ReplayDiagnostic';
import './TransferLab.css';

interface Props { initialController: ControllerFile | null; labRobot: RobotConfig; designName: string | null; benchmark: BenchmarkWorkspace }
type Trial = ReturnType<TransferSession['snapshot']>[number];
type ControllerSource = { kind: 'current' | 'recorded' | 'imported' | 'none'; label: string };
const COLORS = { champion: '#3ddbd0', reactive: '#f4b860', random: '#b49aff' };
const POLICIES = [
  { id: 'champion', name: 'Neural champion', description: 'Evolved sensor policy', color: COLORS.champion, number: '01' },
  { id: 'reactive', name: 'Reactive baseline', description: 'Handwritten sensor policy', color: COLORS.reactive, number: '02' },
  { id: 'random', name: 'Random baseline', description: 'Seeded wheel commands', color: COLORS.random, number: '03' },
] as const;
const PRESETS = [
  { seed: 582326639, name: 'Recorded solved', detail: 'Recorded sample', type: 'solved' },
  { seed: 1681882769, name: 'Recorded blocked', detail: 'Recorded sample', type: 'blocked' },
  { seed: 42, name: 'Fresh layout', detail: 'Seed 42', type: 'fresh' },
] as const;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'An unexpected error occurred.';
const progress = (trial: Trial) => trial.result.goalReached ? 100 : Math.max(0, Math.min(100, (1 - trial.result.finalDistance / Math.max(1, trial.result.startDistance)) * 100));

export function TransferLab({ initialController, labRobot, designName, benchmark }: Props) {
  const [view, setView] = useState<'comparison' | 'benchmark'>(benchmark.evidence ? 'benchmark' : 'comparison');
  const benchmarkBusy = benchmark.running;
  const [exactReplay, setExactReplay] = useState<ReplaySelection | null>(null);
  const replayHeading = useRef<HTMLHeadingElement>(null);
  const replayInstance = useRef<{ selection: ReplaySelection; session: TransferSession } | null>(null);
  const [controller, setController] = useState<ControllerFile | null>(initialController);
  const [source, setSource] = useState<ControllerSource>({ kind: initialController ? 'current' : 'none', label: initialController ? 'Champion from Evolution workspace' : designName ?? 'No neural controller loaded' });
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [seed, setSeed] = useState(582326639);
  const [seedInput, setSeedInput] = useState('582326639');
  const [session, setSession] = useState<TransferSession | null>(null);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 4 | 16>(4);
  const [sensors, setSensors] = useState(false);
  const [showRoute, setShowRoute] = useState(false);
  const [selectedId, setSelectedId] = useState('champion');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState<'recorded' | 'import' | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const initialProvided = useRef(!!initialController || !!designName);
  const requestVersion = useRef(0);
  const fetchAbort = useRef<AbortController | null>(null);

  const resetSession = useCallback(() => {
    setPlaying(false);
    setMessage(null);
    try {
      const robot = controller?.robot ?? labRobot;
      const next = exactReplay ? scenarioSession(exactReplay.plan, exactReplay.index)
        : new TransferSession(instantiateEnvironment(createProceduralDefinition(seed, difficulty, { robotRadius: robot.radius })), controller, robot);
      replayInstance.current = exactReplay ? { selection: exactReplay, session: next } : null;
      setSession(next); setTrials(next.snapshot()); setError(null);
      return next;
    } catch (cause) {
      setSession(null); setTrials([]); setError(`Could not construct this comparison: ${errorMessage(cause)}`);
      return null;
    }
  }, [controller, difficulty, seed, exactReplay, labRobot]);
  useEffect(() => { resetSession(); }, [resetSession]);
  useEffect(() => { if (exactReplay && view === 'comparison') replayHeading.current?.focus(); }, [exactReplay, view]);

  const loadRecorded = useCallback(async () => {
    const version = ++requestVersion.current;
    fetchAbort.current?.abort();
    const abort = new AbortController(); fetchAbort.current = abort;
    setLoading('recorded'); setError(null); setPlaying(false);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}examples/generalist-controller.json`, { signal: abort.signal });
      if (!response.ok) throw new Error(`Recorded controller is unavailable (${response.status}). Import a controller JSON to continue.`);
      const text = await response.text();
      if (text.length > 5_000_000) throw new Error('Controller file exceeds 5 MB limit.');
      const imported = parseImport(text);
      const next = imported.format === 'navgenome-controller' ? imported : imported.champion;
      if (!next) throw new Error('The recorded file contains no champion.');
      if (version !== requestVersion.current || abort.signal.aborted) return;
      setExactReplay(null); setController(next); setSource({ kind: 'recorded', label: 'Recorded generalist' }); setSelectedId('champion');
    } catch (cause) {
      if (version === requestVersion.current && !abort.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (version === requestVersion.current) setLoading(null);
    }
  }, []);

  useEffect(() => {
    if (!initialProvided.current) void loadRecorded();
    return () => { ++requestVersion.current; fetchAbort.current?.abort(); };
  }, [loadRecorded]);

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const version = ++requestVersion.current;
    fetchAbort.current?.abort(); setPlaying(false); setLoading('import'); setError(null);
    try {
      if (file.size > 5_000_000) throw new Error('File exceeds 5 MB limit.');
      const imported = parseImport(await file.text());
      const next = imported.format === 'navgenome-controller' ? imported : imported.champion;
      if (!next) throw new Error('This experiment contains no champion. Export a controller after training.');
      if (version !== requestVersion.current) return;
      setExactReplay(null); setController(next); setSource({ kind: 'imported', label: file.name }); setSelectedId('champion');
    } catch (cause) {
      if (version === requestVersion.current) setError(`Import failed. ${errorMessage(cause)}`);
    } finally {
      if (version === requestVersion.current) setLoading(null);
    }
  };

  useEffect(() => {
    if (!playing || !session || view !== 'comparison' || benchmarkBusy) return;
    let frame = 0, previous = performance.now(), accumulator = 0;
    const advance = (now: number) => {
      accumulator = Math.min(120 * session.robotConfig.fixedDt, accumulator + Math.min(.1, (now - previous) / 1000) * speed);
      previous = now;
      const count = Math.min(120, Math.floor(accumulator / session.robotConfig.fixedDt));
      if (count > 0) {
        try {
          session.step(count); accumulator -= count * session.robotConfig.fixedDt;
          setTrials(session.snapshot());
          if (session.done) { setPlaying(false); return; }
        } catch (cause) { setError(`Simulation stopped: ${errorMessage(cause)}`); setPlaying(false); return; }
      }
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, session, speed, view, benchmarkBusy]);

  const openReplay = (selection: ReplaySelection) => {
    ++requestVersion.current;
    fetchAbort.current?.abort();
    setLoading(null);
    setPlaying(false);
    setSelectedId('champion');
    setExactReplay({ ...selection });
    setView('comparison');
  };

  const applySeed = () => {
    const value = Number(seedInput);
    setPlaying(false);
    if (!seedInput.trim() || !Number.isInteger(value) || value < 0 || value > 0xffffffff) { setError('Enter an integer seed from 0 to 4294967295. The current layout has not changed.'); return; }
    setError(null); setExactReplay(null); setSeed(value); setSeedInput(String(value));
    if (value === seed && !exactReplay) resetSession();
  };
  const chooseLayout = (nextSeed: number, nextDifficulty = difficulty) => {
    setPlaying(false); setExactReplay(null); setSeed(nextSeed); setSeedInput(String(nextSeed)); setDifficulty(nextDifficulty);
    if (nextSeed === seed && nextDifficulty === difficulty && !exactReplay) resetSession();
  };
  const run = () => {
    if (playing) { setPlaying(false); return; }
    if (session?.done) { if (resetSession()) setPlaying(true); }
    else if (session) setPlaying(true);
  };
  const singleStep = () => {
    setPlaying(false);
    if (!session || session.done) return;
    try { session.step(); setTrials(session.snapshot()); }
    catch (cause) { setError(`Simulation stopped: ${errorMessage(cause)}`); }
  };
  const exportComparison = () => {
    if (!session) return;
    const complete = session.done;
    downloadJson(session.report(), `navgenome-transfer-${session.environment.definition.seed}-${complete ? 'complete' : 'partial'}.json`);
    setMessage(complete ? 'Complete comparison exported with all controller results and the exact environment.' : 'Partial comparison exported. Results describe the current step; unfinished episodes are marked incomplete.');
  };

  const selected = trials.find(trial => trial.id === selectedId) ?? trials[0];
  const robotConfig = session?.robotConfig ?? controller?.robot ?? labRobot;
  const elapsed = (session?.steps ?? 0) * robotConfig.fixedDt;
  const episodeDuration = robotConfig.maxSteps * robotConfig.fixedDt;
  const complete = session?.done ?? false;
  const layoutInTraining = session && controller?.training.provenance?.environmentIds.includes(session.environment.definition.id);
  const knownTraining = !!controller?.training.provenance;
  const sample = !exactReplay && difficulty === 'medium' ? PRESETS.find(preset => preset.seed === seed && preset.type !== 'fresh') : undefined;
  const pendingSeed = !exactReplay && seedInput !== String(seed);
  const referenceRoute = useMemo(() => session && showRoute ? createReferenceRoute(session.environment) : null, [session, showRoute]);
  const replayDiagnostic = useMemo(() => {
    if (!exactReplay) return null;
    const recorded = { plan: exactReplay.plan, rows: [exactReplay.row], engine: exactReplay.engine };
    if (!complete || !session || replayInstance.current?.selection !== exactReplay || replayInstance.current.session !== session) {
      return diagnoseReplay(recorded);
    }
    const measured = session.report();
    const scenarios = exactReplay.plan.scenarios.map((item, i) => i === exactReplay.index
      ? { ...item, environment: measured.environment, randomSeed: measured.randomSeed } : item);
    const plan = { ...exactReplay.plan, scenarios, controller: { ...measured.controller!, robot: measured.robotConfig } };
    return diagnoseReplay(recorded, { plan, rows: [finishedRow(session)] });
  }, [exactReplay, session, complete]);

  return <section className="transfer-lab">
    <div className="transfer-intro">
      <div><h1>Transfer lab</h1><p>Compare one layout, or benchmark the same controller across a seeded suite.</p></div>
      <div className="transfer-header-actions"><button className="button button-ghost" onClick={() => fileInput.current?.click()}><Upload size={14}/> Import controller</button>{view === 'comparison'
        ? <button className="button" disabled={!session || pendingSeed} onClick={exportComparison}><Download size={14}/> Export comparison</button>
        : <button className="button" onClick={() => void loadRecorded()} disabled={!!loading}>Load recorded generalist</button>}</div>
    </div>
    {error && <div className="transfer-alert" role="alert"><CircleHelp size={16}/><span>{error}</span><button className="button-icon" aria-label="Dismiss error" onClick={() => setError(null)}><X size={15}/></button></div>}
    {message && <div className="transfer-message" role="status"><Check size={15}/><span>{message}</span><button className="button-icon" aria-label="Dismiss export message" onClick={() => setMessage(null)}><X size={15}/></button></div>}
    <nav className="benchmark-mode" aria-label="Transfer workflow">
      <button className="button" aria-pressed={view === 'comparison'} disabled={benchmarkBusy}
        onClick={() => setView('comparison')}>Single-layout comparison</button>
      <button className="button" aria-pressed={view === 'benchmark'} onClick={() => { setPlaying(false); setView('benchmark'); }}>Benchmark</button>
    </nav>
    <BenchmarkPanel active={view === 'benchmark'} controller={controller} source={source.label} workspace={benchmark} onReplay={openReplay}/>
    {view === 'comparison' && <>
    {exactReplay && <div className="transfer-replay-evidence">
      <h2 ref={replayHeading} tabIndex={-1}>Replay benchmark layout {exactReplay.index + 1}</h2>
      <p>Frozen geometry · random action seed {exactReplay.plan.scenarios[exactReplay.index].randomSeed} · {exactReplay.savedName
        ? 'Saved report: ' + exactReplay.savedName : exactReplay.origin === 'imported' ? 'Imported measurement' : 'Local benchmark measurement'}</p>
      <p role="status" data-replay-comparison={replayDiagnostic?.comparison}>{replayDiagnostic?.reason}</p>
      {!!replayDiagnostic?.differences.length && <details open>
        <summary>{replayDiagnostic.differences.length} of {replayDiagnostic.differenceCount} differences shown</summary>
        <div className="benchmark-table" role="region" aria-label="Replay differences" tabIndex={0}>
          <table>
            <thead><tr><th>Policy</th><th>Field</th><th>Recorded</th><th>Recomputed</th><th>Absolute difference</th><th>Allowance</th></tr></thead>
            <tbody>{replayDiagnostic.differences.map(difference => <tr key={difference.policy + difference.field}>
              <th scope="row">{difference.policy}</th><td>{difference.field}</td>
              <td>{String(difference.recorded)}</td><td>{String(difference.recomputed)}</td>
              <td>{difference.absoluteDifference ?? '—'}</td><td>{difference.allowance}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>}
      <button className="button" onClick={() => { setExactReplay(null); setPlaying(false); }}>Exit benchmark replay</button>
    </div>}
    <div className="transfer-layout">
      {exactReplay ? <aside className="transfer-settings panel">
        <div className="panel-heading">Frozen benchmark setup</div>
        <div className="transfer-setting-section">
          <p>Neural controller · generation {exactReplay.plan.controller.training.generation}</p>
          <p>{exactReplay.plan.difficulty} · {exactReplay.plan.controller.robot.maxSteps} steps per policy</p>
          <p>Each policy uses the recorded geometry and robot settings.</p>
        </div>
      </aside> : <aside className="transfer-settings panel">
        <div className="panel-heading"><span><FlaskConical size={15}/> Test conditions</span><span className="transfer-micro">01 / SETUP</span></div>
        <div className="transfer-setting-section transfer-controller-section">
          <div className="transfer-section-label">CONTROLLER UNDER TEST</div>
          <div className="transfer-controller-source"><span className="transfer-source-icon"><Bot size={22}/></span><div><strong>{loading ? 'Loading controller…' : source.kind === 'recorded' ? 'Recorded generalist' : controller ? 'Neural champion' : 'No champion loaded'}</strong><span>{controller ? `Generation ${controller.training.generation} · ${controller.architecture.inputs} → ${controller.architecture.hidden} → 2` : 'Baselines are available below'}</span></div>{loading && <LoaderCircle className="transfer-loading" size={15}/>}</div>
          <div className="transfer-source-label" title={source.label}>{source.label}</div>
          <p className="transfer-hint">{source.kind === 'recorded' ? 'These weights come from the original training run. Replay the solved and blocked examples to measure this robot with the current engine.' : controller ? `${controller.training.provenance?.environmentIds.length ?? 1} recorded training environments. Performance on this layout is measured live.` : 'Load a neural controller to compare its behavior against both baselines.'}</p>
          {designName && controller && <button className="button" onClick={() => {
            requestVersion.current++; fetchAbort.current?.abort(); setLoading(null); setPlaying(false);
            setExactReplay(null); setController(null); setSource({ kind: 'none', label: designName }); setSelectedId('reactive');
          }}>Use {designName} baselines</button>}
          <button className="button transfer-demo-button" onClick={() => void loadRecorded()} disabled={loading === 'recorded'}>{loading === 'recorded' ? <LoaderCircle className="transfer-loading" size={13}/> : <Download size={13}/>} Load recorded generalist</button>
        </div>
        <div className="transfer-setting-section">
          <div className="transfer-section-label">PROCEDURAL SLALOM <Map size={12}/></div>
          <label className="transfer-label" id="transfer-difficulty-label">Difficulty</label>
          <div className="transfer-difficulty" aria-labelledby="transfer-difficulty-label">{(['easy', 'medium', 'hard'] as const).map(value => <button key={value} className={difficulty === value ? 'active' : ''} aria-pressed={difficulty === value} onClick={() => { setPlaying(false); setDifficulty(value); }}>{value}</button>)}</div>
          <form className="transfer-seed-form" noValidate onSubmit={event => { event.preventDefault(); applySeed(); }}><label className="transfer-label" htmlFor="transfer-seed">Environment seed</label><div><input id="transfer-seed" type="number" min="0" max="4294967295" step="1" value={seedInput} onChange={event => { setPlaying(false); setSeedInput(event.target.value); }}/><button type="submit" className="button" title="Apply environment seed">Apply</button></div>{pendingSeed && <p className="transfer-seed-pending">Apply the seed to update the layout.</p>}</form>
          <button className="button transfer-new-layout" onClick={() => chooseLayout((seed + 0x9e3779b9) >>> 0)}><Shuffle size={14}/> New layout <ArrowUpRight size={13}/></button>
          <p className="transfer-hint">The seed, difficulty, and robot clearance determine the geometry. Changing either resets the comparison.</p>
        </div>
        <div className="transfer-setting-section">
          <div className="transfer-section-label">START WITH A SAMPLE</div>
          <div className="transfer-presets">{PRESETS.map(preset => <button key={preset.seed} aria-pressed={seed === preset.seed && difficulty === 'medium'} className={seed === preset.seed && difficulty === 'medium' ? 'active' : ''} onClick={() => chooseLayout(preset.seed, 'medium')}><span className={`transfer-preset-mark ${preset.type}`}>{preset.type === 'solved' ? <Check size={13}/> : preset.type === 'blocked' ? <X size={12}/> : <Shuffle size={12}/>}</span><span><strong>{preset.name}</strong><small>{preset.detail}</small></span><ChevronRight size={13}/></button>)}</div>
          <p className="transfer-hint">Sample outcomes describe the recorded generalist on medium difficulty. An imported controller may behave differently.</p>
        </div>
        <div className="transfer-fairness"><span><Check size={13}/> A fair comparison</span><p>Each robot runs independently. No shared learning, map access, or collisions between robots.</p></div>
      </aside>}

      <div className="transfer-workspace">
        <div className="transfer-arena-row">
          <div className="transfer-arena panel">
            <div className="transfer-arena-toolbar"><span><span className={`transfer-status-dot ${playing ? 'running' : ''}`}/>{complete ? 'Comparison complete' : playing ? 'Comparison running' : session?.steps ? 'Comparison paused' : 'Ready to compare'}</span><span className="transfer-layout-badge">{sample ? 'RECORDED SAMPLE' : 'GENERATED LAYOUT'}</span></div>
            <div className="transfer-map-meta"><span>SLALOM / {(exactReplay?.plan.difficulty ?? difficulty).toUpperCase()} <i/> SEED {session?.environment.definition.seed ?? seed}</span><span className={layoutInTraining ? 'transfer-trained' : ''}>{exactReplay ? 'Frozen benchmark layout' : !controller ? 'Baselines only' : knownTraining ? layoutInTraining ? 'Recorded training ID' : 'ID absent from training record' : 'Training layouts unavailable'}</span></div>
            {session ? <SimulationViewport world={session.environment.world} robots={trials.map(trial => trial.robot)} robotConfig={robotConfig} selectedId={selected?.robot.state.id ?? null} onSelect={setSelectedId} showSensors={sensors} showTrails showLabels={false} robotColors={COLORS} referenceRoute={referenceRoute?.reachable ? referenceRoute : undefined}/> : <div className="transfer-unavailable"><Map size={30}/><strong>No valid layout available</strong><p>Review the error above or choose different environment settings.</p></div>}
            <div className="transfer-race-legend">{POLICIES.map(policy => <button key={policy.id} className={selected?.id === policy.id ? 'selected' : ''} disabled={!trials.some(trial => trial.id === policy.id)} onClick={() => setSelectedId(policy.id)}><i style={{ background: policy.color }}/>{policy.id === 'champion' ? 'Champion' : policy.id === 'reactive' ? 'Reactive' : 'Random'}</button>)}<div className="transfer-overlays"><label><input type="checkbox" checked={showRoute} onChange={event => setShowRoute(event.target.checked)} aria-label="Show safe reference route" disabled={!session}/><Map size={12}/> Safe route</label><label><input type="checkbox" checked={sensors} onChange={event => setSensors(event.target.checked)}/><Radio size={12}/> Sensors</label></div></div>
            {referenceRoute && <div className="transfer-reference-note" role="status"><span><i/>{referenceRoute.reachable ? `Reference route · ${referenceRoute.length.toFixed(0)} units` : 'No reference route found'}</span><p>{referenceRoute.reachable ? `Robot radius ${referenceRoute.robotRadius} + safety margin ${referenceRoute.safetyMargin}. One feasible route to the target center; controllers cannot see it.` : referenceRoute.reason}</p></div>}
            <div className="transfer-transport"><div className="transfer-playback"><button className="button button-primary" onClick={run} disabled={!session || !!loading || pendingSeed}>{playing ? <Pause size={14}/> : <Play size={14} fill="currentColor"/>}{playing ? 'Pause' : complete ? 'Run again' : 'Run comparison'}</button><button className="button button-icon" onClick={resetSession} disabled={!session || pendingSeed} title="Restart comparison" aria-label="Restart comparison"><RotateCcw size={15}/></button><button className="button button-icon" onClick={singleStep} disabled={!session || complete || pendingSeed} title="Advance one fixed step" aria-label="Advance one comparison step"><SkipForward size={15}/></button></div><div className="transfer-speed"><Gauge size={13}/>{([1, 4, 16] as const).map(value => <button key={value} className={speed === value ? 'active' : ''} aria-pressed={speed === value} onClick={() => setSpeed(value)}>{value}×</button>)}</div></div>
            <div className="transfer-timeline"><span style={{ width: `${Math.min(100, (session?.steps ?? 0) / robotConfig.maxSteps * 100)}%` }}/></div>
            <div className="transfer-arena-footer"><span>{elapsed.toFixed(2)} <small>/ {episodeDuration.toFixed(2)} s simulated</small></span><span>{session?.steps ?? 0} / {robotConfig.maxSteps} steps <i/> {Math.round(1 / robotConfig.fixedDt)} Hz physics</span></div>
          </div>
          <div className="transfer-inspector"><RobotInspector robot={selected?.robot} robotConfig={robotConfig} controllerType={selected?.label ?? 'No controller selected'}/></div>
        </div>

        <div className="transfer-results-heading"><div><span className="transfer-section-label">OBSERVE THE DIFFERENCE</span><h2>Same challenge. Different decisions.</h2></div><span className={`transfer-completion ${complete ? 'complete' : ''}`}>{complete ? <Check size={12}/> : <span/>}{complete ? 'Final results' : session?.steps ? 'Live · partial results' : 'Awaiting comparison'}</span></div>
        <div className="transfer-results">{POLICIES.map(policy => {
          const trial = trials.find(candidate => candidate.id === policy.id);
          const reached = trial?.result.goalReached, done = trial?.robot.state.done, started = !!trial?.result.steps;
          return <article key={policy.id} className={`transfer-result-card ${selected?.id === policy.id ? 'selected' : ''} ${!trial ? 'unavailable' : ''}`} style={{ '--policy-color': policy.color } as CSSProperties}>
            <button className="transfer-result-title" onClick={() => setSelectedId(policy.id)} disabled={!trial} aria-label={`Inspect ${policy.name}`}><span className="transfer-policy-number">{policy.number}</span><span><strong>{policy.name}</strong><small>{policy.description}</small></span><ChevronRight size={14}/></button>
            {trial ? <><div className="transfer-result-status"><span className={reached ? 'success' : done ? 'failure' : ''}>{reached ? <Check size={12}/> : done ? <X size={12}/> : <span/>}{reached ? 'Target reached' : done ? trial.result.terminationReason === 'battery' ? 'Battery depleted' : 'Step budget exhausted' : started ? playing ? 'Navigating' : 'Paused' : 'At the starting line'}</span><strong>{reached && trial.result.timeToGoal !== null ? `${trial.result.timeToGoal.toFixed(2)} s` : `${progress(trial).toFixed(0)}% progress`}</strong></div><div className="transfer-result-progress"><span style={{ width: `${progress(trial)}%` }}/></div><div className="transfer-result-numbers"><div><span>Fitness</span><strong>{trial.result.fitness.toFixed(1)}</strong></div><div><span>Blocked steps</span><strong>{trial.result.collisions}</strong></div><div><span>Energy left</span><strong>{trial.result.energyRemaining.toFixed(1)}<small> EU</small></strong></div><div><span>To target</span><strong>{trial.result.finalDistance.toFixed(0)}<small> u</small></strong></div></div><p className="transfer-diagnosis">{started ? trial.diagnosis : 'Ready. Results will come from this controller’s actual sensor-driven actions.'}</p></> : <div className="transfer-result-empty"><Bot size={22}/><p>Import a controller or load the recorded generalist to join this comparison.</p></div>}
          </article>;
        })}</div>
        <div className="transfer-science-note"><Target size={14}/><p>A reachable route does not guarantee a capable controller. This is one measured layout, not a generalization score. Goal progress measures the reduction in straight-line distance; fitness also accounts for checkpoints, efficiency, and collisions.</p></div>
        {session && <details className="transfer-reproducibility"><summary>Reproduce this comparison <ChevronRight size={12}/></summary><div><span>Environment</span><code>{session.environment.definition.id}</code><span>Random baseline seed</span><code>{session.randomSeed}</code><span>Export</span><p>Comparison JSON includes the exact generated world, controller, shared robot settings, and {complete ? 'completed' : 'explicitly incomplete'} results.</p></div></details>}
      </div>
    </div>
    </>}
    <input ref={fileInput} aria-label="Transfer controller file" type="file" accept=".json,application/json" hidden onChange={event => { void importFile(event.target.files?.[0]); event.target.value = ''; }}/>
  </section>;
}
