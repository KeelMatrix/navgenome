import { ReturnProgress } from './components/ReturnProgress';
import { RandomTrials } from './components/RandomTrials';
import { Discover } from './components/Discover';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, ArrowUpRight, Box, Check, ChevronRight, Cpu, Download, FlaskConical, FolderOpen, Info, Pause, Play, RotateCcw, Save, SkipForward, Square, Upload, X, Zap } from 'lucide-react';
import type { EvolutionSnapshot, ExperimentConfig, RobotSnapshot } from './core/types';
import { Simulation } from './core/Simulation';
import { NeuralController } from './controllers/NeuralController';
import { actionSeed, RandomController } from './controllers/RandomController';
import { ReactiveController } from './controllers/ReactiveController';
import { COURSES, getCourse } from './environments/Course';
import { EvolutionRunner } from './evolution/EvolutionRunner';
import { calculateFitness } from './evolution/Fitness';
import { cloneConfig, DEFAULT_CONFIG } from './experiments/ExperimentConfig';
import { controllerFile, downloadJson, experimentFile, loadLocal, parseImport, saveLocal, validateConfig } from './experiments/ExperimentStorage';
import type { ControllerFile } from './experiments/ExperimentStorage';
import type { TrainingCommand, TrainingMessage, TrainingSpeed } from './workers/protocol';
import { TrainingControls } from './components/TrainingControls';
import { SimulationViewport } from './components/SimulationViewport';
import { RobotInspector } from './components/RobotInspector';
import { MetricsDashboard } from './components/MetricsDashboard';
import { EvolutionCharts } from './components/EvolutionCharts';
import { TransferLab } from './components/TransferLab';
import { useBenchmark } from './benchmark/useBenchmark';
import { Garage, type GarageReturn } from './components/Garage';
import { WorkspaceNavigation, type Workspace } from './components/WorkspaceNavigation';
import { Missions } from './components/Missions';
import type { TrainingEntry } from './components/MissionTraining';
import { TrainingClient } from './missionTraining/TrainingClient';
import { missionTrainedPolicy, type TrainingArtifact } from './missionTraining/TrainingArtifact';
import type { MissionController, MissionReport } from './missions/MissionRunner';
import type { MissionPlan } from './missions/Plan';
import { activityDefinition, type ActivityId } from './academy/Academy';
import { AcademyDesk } from './academy/AcademyDesk';
import { usePersonalGarage } from './personal/usePersonalGarage';
import type { Origin } from './personal/LibraryData';
import { CampaignSession } from './missions/CampaignStorage';
import { deriveDesign, STARTERS, validateBlueprint, type Blueprint } from './garage/Blueprint';
import { validateReachability } from './environments/Reachability';
import './workspace.css';

const MissionTraining = lazy(() => import('./components/MissionTraining').then(module => ({ default: module.MissionTraining })));
const Academy = lazy(() => import('./components/Academy').then(module => ({ default: module.Academy })));

type Status = 'ready' | 'running' | 'paused' | 'stopped' | 'failed';
type Mode = 'population' | 'champion' | 'reactive' | 'random';
const courseNames: Record<string, string> = Object.fromEntries(COURSES.map(course => [course.id, course.name]));
function copyRobot(sim: Simulation): RobotSnapshot {
  const result = sim.result();
  return { state: { ...sim.state }, observation: { ...sim.observation, lidar: [...sim.observation.lidar] }, trail: sim.trail.map(p => ({ ...p })), fitness: calculateFitness(result) };
}
export default function App() {
  const [workspace, setWorkspace] = useState<Workspace>('discover');
  const [academyDesk] = useState(() => new AcademyDesk());
  const navigation = useRef<HTMLElement>(null);
  const garageReturn = useRef<GarageReturn | null>(null);
  const previousWorkspace = useRef(workspace);
  useEffect(() => {
    if (previousWorkspace.current === workspace) return;
    previousWorkspace.current = workspace;
    if (workspace === 'academy' && (academyDesk.archive ||
      (academyDesk.measured?.outcome.activity === academyDesk.activity && !academyDesk.locked))) return;
    if (workspace === 'garage' && garageReturn.current) {
      const target = document.getElementById(garageReturn.current.focusId);
      garageReturn.current = null;
      if (target) { target.focus(); return; }
    }
    navigation.current?.querySelector<HTMLButtonElement>('button[data-current="true"]')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [workspace, academyDesk]);
  const [campaign] = useState(() => new CampaignSession());
  const { library, shelf, draft, setDraft, preserveDraft, inspectTasks, data } = usePersonalGarage(campaign.data.selectedDesign ?? STARTERS[0]!);
  const returnRun = useSyncExternalStore(academyDesk.subscribe, () => academyDesk.job ??
    (academyDesk.measured?.saveState === 'saved' ? null : academyDesk.measured));
  useEffect(() => academyDesk.bindUnload(), [academyDesk]);
  const [missionPreset, setMissionPreset] = useState<MissionPlan | null>(null);
  const [trainer] = useState(() => new TrainingClient());
  const [trainingEntry, setTrainingEntry] = useState<(TrainingEntry & { visit: number }) | null>(null);
  const [missionPolicy, setMissionPolicy] = useState<MissionController | null>(null);
  useEffect(() => () => trainer.dispose(), [trainer]);
  const [pendingDesign, setPendingDesign] = useState<Blueprint | null>(null);
  const [appliedDesign, setAppliedDesign] = useState<string | null>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const leaveDestination = useRef<Workspace>('evolution');
  useEffect(() => {
    if (pendingDesign) reviewDialog.current?.showModal();
  }, [pendingDesign]);
  const benchmark = useBenchmark();
  const leaveBenchmark = useRef<HTMLDialogElement>(null);
  const [transferController, setTransferController] = useState<ControllerFile | null>(null);
  const [config, setConfig] = useState<ExperimentConfig>(() => cloneConfig(DEFAULT_CONFIG));
  const [runConfig, setRunConfig] = useState<ExperimentConfig>(() => cloneConfig(DEFAULT_CONFIG));
  const [snapshot, setSnapshot] = useState<EvolutionSnapshot>(() => new EvolutionRunner(DEFAULT_CONFIG).snapshot());
  const [status, setStatus] = useState<Status>('ready');
  const [speed, setSpeed] = useState<TrainingSpeed>(16);
  const [mode, setMode] = useState<Mode>('population');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSensors, setShowSensors] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [showLabels, setShowLabels] = useState(false);
  const [testCourse, setTestCourse] = useState(DEFAULT_CONFIG.courseId);
  const [testSeed, setTestSeed] = useState(DEFAULT_CONFIG.seed);
  const [importedController, setImportedController] = useState<ControllerFile | null>(null);
  const [replayRobot, setReplayRobot] = useState<RobotSnapshot | undefined>();
  const [replayPlaying, setReplayPlaying] = useState(true);
  const [replayRevision, setReplayRevision] = useState(0);
  const [replayInfo, setReplayInfo] = useState('');
  const [replayRobotConfig, setReplayRobotConfig] = useState(DEFAULT_CONFIG.robot);
  const [savedGeneration, setSavedGeneration] = useState(0);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const worker = useRef<Worker | null>(null);
  const activeRunId = useRef(0);
  const importVersion = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const helpDialog = useRef<HTMLElement>(null);
  const snapshotRef = useRef(snapshot);
  const runConfigRef = useRef(runConfig);
  const replay = useRef<Simulation | null>(null);
  // A replay keeps its original weights even when the worker finds a better driver.
  const [replayedController, setReplayedController] = useState<ControllerFile | null>(null);
  const currentController = snapshot.champion ? controllerFile(snapshot.champion, runConfig) : null;
  const selectedController = mode === 'champion' ? replayedController : importedController ?? currentController;
  snapshotRef.current = snapshot;
  runConfigRef.current = runConfig;

  const notify = useCallback((text: string, error = false) => setNotice({ text, error }), []);
  const disposeWorker = useCallback(() => {
    const current = worker.current;
    worker.current = null;
    activeRunId.current++;
    current?.terminate();
  }, []);
  const ensureWorker = () => {
    if (worker.current) return worker.current;
    const w = new Worker(new URL('./workers/TrainingWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const fail = (message: string) => {
      if (worker.current !== w) return;
      disposeWorker();
      setStatus('failed');
      notify(`Training stopped: ${message} Start Evolution to create a new run.`, true);
    };
    w.onmessage = (event: MessageEvent<TrainingMessage>) => {
      if (worker.current !== w || event.data.runId !== activeRunId.current) return;
      if (event.data.type === 'snapshot') setSnapshot(event.data.snapshot);
      else fail(event.data.message);
    };
    w.onerror = event => {
      event.preventDefault();
      fail(event.message || 'The training worker could not run.');
    };
    w.onmessageerror = () => fail('The training worker sent an unreadable message.');
    return w;
  };
  const send = (command: TrainingCommand) => worker.current?.postMessage(command);
  useEffect(() => () => {
    importVersion.current++;
    disposeWorker();
  }, [disposeWorker]);

  // Snapshot every completed generation; playback remains explicit after a page reload.
  const completedGeneration = snapshot.history.at(-1)?.generation ?? 0;
  useEffect(() => {
    if (!completedGeneration) return;
    try { saveLocal(experimentFile(runConfigRef.current, snapshotRef.current.generation, snapshotRef.current.history, snapshotRef.current.champion)); setSavedGeneration(completedGeneration); }
    catch { notify('Local autosave unavailable. Export JSON to keep this experiment.', true); }
  }, [completedGeneration, notify]);
  useEffect(() => { if (!notice || notice.error) return; const id = setTimeout(() => setNotice(null), 5500); return () => clearTimeout(id); }, [notice]);
  useEffect(() => {
    if (!helpOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const buttons = () => Array.from(helpDialog.current?.querySelectorAll<HTMLElement>('button, a[href], input, select, [tabindex="0"]') ?? []);
    buttons()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setHelpOpen(false); return; }
      if (event.key !== 'Tab') return;
      const controls = buttons(); const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, [helpOpen]);

  const initializeRun = (valid: ExperimentConfig, activate = false) => {
    const initial = new EvolutionRunner(valid).snapshot();
    disposeWorker();
    setTestCourse(valid.courseId); setTestSeed(valid.seed);
    setRunConfig(valid); runConfigRef.current = valid;
    setSnapshot(initial); snapshotRef.current = initial;
    setSelectedId(null); setSavedGeneration(0);
    if (activate) ensureWorker().postMessage({ type: 'init', config: valid, runId: activeRunId.current } satisfies TrainingCommand);
  };
  const changeConfig = (next: ExperimentConfig) => {
    if (Object.entries(config.robot).some(([field, previous]) => next.robot[field as keyof typeof next.robot] !== previous)) setAppliedDesign(null);
    setConfig(next);
    if (status === 'ready') {
      try { initializeRun(validateConfig(next)); } catch { /* Keep incomplete edits until Start validates them. */ }
    }
  };
  const returnToTraining = () => {
    importVersion.current++;
    setImportedController(null);
    setReplayedController(null);
    setMode('population');
    setSelectedId(null);
    setReplayPlaying(false);
  };
  const start = () => {
    try {
      if (status !== 'paused' || !worker.current) {
        const valid = validateConfig(config);
        initializeRun(valid, true);
      }
      returnToTraining();
      setNotice(null);
      send({ type: 'run', speed }); setStatus('running');
    } catch (error) {
      if (!worker.current && status === 'paused') setStatus('failed');
      notify(error instanceof Error ? error.message : 'Could not start training.', true);
    }
  };
  const pause = () => { send({ type: 'pause' }); setStatus('paused'); };
  const reset = () => {
    try { initializeRun(validateConfig(config)); setStatus('ready'); returnToTraining(); }
    catch (error) { notify(error instanceof Error ? error.message : 'Invalid configuration.', true); }
  };
  const step = () => {
    try {
      if (!worker.current) initializeRun(validateConfig(config), true);
      returnToTraining();
      send({ type: 'step' }); setStatus('paused');
    } catch (error) { notify(error instanceof Error ? error.message : 'Invalid configuration.', true); }
  };
  const changeSpeed = (value: string) => { const next = value === 'turbo' ? 'turbo' : Number(value) as TrainingSpeed; setSpeed(next); if (status === 'running') send({ type: 'run', speed: next }); };
  const chooseMode = (next: Mode) => {
    if (next === 'population') { returnToTraining(); return; }
    setReplayedController(next === 'champion' ? importedController ?? currentController : null);
    setMode(next); setSelectedId(null); setReplayPlaying(true);
    setReplayRevision(n => n + 1);
  };
  const openWorkspace = (next: Workspace) => {
    if (next === workspace) return;
    preserveDraft();
    if (next === 'training' && !trainingEntry) {
      setTrainingEntry({ mission: 'unfamiliar-territory', seed: 42, blueprint: draft, visit: 0 });
    }
    if (workspace === 'transfer' && benchmark.running) {
      leaveDestination.current = next;
      leaveBenchmark.current?.showModal();
      return;
    }
    setHelpOpen(false);
    if (workspace === 'training') trainer.pause();
    if (next !== 'evolution') {
      importVersion.current++;
      send({ type: 'pause' });
      setStatus(previous => previous === 'running' ? 'paused' : previous);
      setReplayPlaying(false);
    }
    if (next === 'transfer') {
      setTransferController(selectedController);
    }
    setWorkspace(next);
  };
  const trainDesign = (mission: TrainingEntry['mission'], seed: number) => {
    openWorkspace('training');
    setTrainingEntry(previous => ({ mission, seed, blueprint: draft, visit: (previous?.visit ?? 0) + 1 }));
  };
  const useMissionChampion = (file: TrainingArtifact) => {
    const assignment = file.plan.training[0];
    const policy = missionTrainedPolicy(file);
    campaign.select(assignment.id, assignment.seed ?? 42, file.plan.blueprint);
    setDraft(file.plan.blueprint);
    setMissionPolicy(policy);
    setMissionPreset(assignment);
    openWorkspace('missions');
  };
  const openController = (artifact: TrainingArtifact, origin: Origin) => {
    const mission = artifact.plan.training[0];
    openWorkspace('training');
    setTrainingEntry(previous => ({ mission: mission.id, seed: mission.seed ?? 42, blueprint: artifact.plan.blueprint,
      visit: (previous?.visit ?? 0) + 1, saved: { artifact, origin } }));
    if (artifact.evaluation.length) void shelf.markInspected(artifact.plan);
  };
  const retryFlight = (report: MissionReport) => {
    const { plan, controller, blueprint } = report.deployment;
    campaign.select(plan.id, plan.seed ?? 42, blueprint);
    setMissionPreset(plan); setMissionPolicy(controller); setDraft(blueprint);
    openWorkspace('missions');
  };
  const openAcademy = (activity?: ActivityId, savedId?: string) => {
    if (savedId) {
      const saved = library.savedComparison(savedId);
      academyDesk.select(saved.outcome.activity,saved.outcome,saved.origin,saved.previous);
    } else academyDesk.select(activity ?? 'fit');
    openWorkspace('academy');
  };

  const applyDesign = () => {
    if (!pendingDesign) return;
    try {
      const { robot } = deriveDesign(pendingDesign);
      const next = validateConfig({ ...config, robot });
      const clearance = validateReachability(getCourse(next.courseId, next.seed), { robotRadius: robot.radius, safetyMargin: 0, gridSize: 10 });
      if (!clearance.reachable) throw new Error('This design cannot clear the selected course. ' + clearance.reason);
      initializeRun(next);
      returnToTraining();
      setConfig(next);
      setAppliedDesign(pendingDesign.name);
      setStatus('ready');
      setTransferController(null);
      setTestCourse(next.courseId);
      setTestSeed(next.seed);
      setReplayPlaying(false);
      reviewDialog.current?.close();
      setPendingDesign(null);
      setWorkspace('evolution');
      notify(pendingDesign.name + ' is ready in Evolution. Start when you want to train.');
    } catch (error) {
      reviewDialog.current?.close();
      setPendingDesign(null);
      notify(error instanceof Error ? error.message : 'Could not apply the design.', true);
    }
  };

  useEffect(() => {
    if (mode === 'population') { replay.current = null; return; }
    const trained = replayedController;
    const robotConfig = trained?.robot ?? importedController?.robot ?? runConfig.robot;
    setReplayRobotConfig(robotConfig);
    const controller = mode === 'champion' && trained ? new NeuralController(trained.genome, trained.architecture) : mode === 'random' ? new RandomController(actionSeed(testSeed)) : new ReactiveController();
    const sim = new Simulation(getCourse(testCourse, testSeed), robotConfig, controller, `${mode}-replay`);
    replay.current = sim;
    setReplayRobot(copyRobot(sim));
    setReplayInfo(mode === 'champion' && trained ? trained.training.provenance ? `Generalist · generation ${trained.training.generation} · ${trained.training.provenance.environmentIds.length} training environments` : `Champion · generation ${trained.training.generation} · trained on ${courseNames[trained.training.courseId]}` : `${mode === 'reactive' ? 'Reactive' : 'Random'} baseline · same physics and episode budget`);
  }, [mode, testCourse, testSeed, replayRevision, importedController, replayedController, runConfig]);

  useEffect(() => {
    const sim = replay.current;
    if (workspace !== 'evolution' || !replayPlaying || !sim || sim.state.done) return;
    let frame = 0;
    let last = performance.now();
    let accumulator = 0;
    let lastRender = 0;
    let dirty = false;
    const animate = (now: number) => {
      accumulator += Math.min((now - last) / 1000, 0.1);
      last = now;
      while (accumulator >= sim.config.fixedDt && !sim.state.done) {
        sim.step();
        dirty = true;
        accumulator -= sim.config.fixedDt;
      }
      if (dirty && (sim.state.done || now - lastRender >= 32)) {
        setReplayRobot(copyRobot(sim));
        dirty = false;
        lastRender = now;
      }
      if (sim.state.done) {
        setReplayPlaying(false);
        return;
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [workspace, replayPlaying, mode, testCourse, testSeed, replayRevision, importedController, replayedController, runConfig]);

  const exportController = () => {
    const c = selectedController;
    if (c) { downloadJson(c, `navgenome-champion-g${c.training.generation}.json`); notify('Champion exported with architecture and sensor configuration.'); }
  };
  const exportExperiment = () => { downloadJson(experimentFile(runConfig, snapshot.generation, snapshot.history, snapshot.champion), `navgenome-${runConfig.courseId}-seed${runConfig.seed}.json`); notify('Experiment exported. Contains history and champion; population resumption is not included.'); };
  const load = (data: ReturnType<typeof parseImport>) => {
    const c = data.format === 'navgenome-controller' ? data : data.champion;
    if (!c) { notify('This experiment has no champion to replay. Train at least one generation first.', true); return; }
    if (appliedDesign && Object.entries(runConfig.robot).some(([field, expected]) => c.robot[field as keyof typeof c.robot] !== expected)) {
      notify('This controller belongs to a different robot configuration. Open it in Transfer lab to replay its recorded design.', true);
      return;
    }
    if (worker.current) {
      send({ type: 'pause' });
      setStatus(previous => previous === 'running' ? 'paused' : previous);
    }
    setImportedController(c); setReplayedController(c); setMode('champion'); setTestCourse(c.training.courseId); setTestSeed(c.training.seed); setReplayPlaying(true); setSelectedId(null);
    notify('Champion loaded for independent playback. Training history and population remain in the current run.');
  };
  const restore = () => { importVersion.current++; try { const saved = loadLocal(); if (saved) load(saved); else notify('No saved experiment yet. Completed generations are saved automatically.'); } catch (error) { notify(error instanceof Error ? error.message : 'Could not read local experiment.', true); } };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const version = ++importVersion.current;
    try {
      if (file.size > 5_000_000) throw new Error('File exceeds 5 MB limit.');
      const text = await file.text();
      if (version === importVersion.current) load(parseImport(text));
    } catch (error) {
      if (version === importVersion.current) notify(error instanceof Error ? error.message : 'Could not import file.', true);
    }
  };

  const reviewedRobot = pendingDesign && deriveDesign(pendingDesign).robot;
  const isReplay = mode !== 'population';
  const robots = isReplay ? replayRobot ? [replayRobot] : [] : snapshot.robots;
  const inspected = robots.find(r => r.state.id === selectedId) ?? robots.reduce<RobotSnapshot | undefined>((best, r) => !best || r.fitness > best.fitness ? r : best, undefined);
  const viewRobotConfig = isReplay ? replayRobotConfig : runConfig.robot;
  const world = getCourse(isReplay ? testCourse : runConfig.courseId, isReplay ? testSeed : runConfig.seed);
  const canChampion = !!selectedController;
  const locked = status === 'running' || status === 'paused';
  const latest = snapshot.history.at(-1);
  const network = mode === 'champion' ? replayedController?.architecture : { inputs: runConfig.robot.lidarCount + 4, hidden: runConfig.hiddenSize, outputs: 2 };
  return (
    <div className="app-shell">
      <header className="app-header">
        <a className="brand" href="#" aria-label="NavGenome home" onClick={e => { e.preventDefault(); openWorkspace('discover'); }}><span className="brand-mark"><Box size={24} strokeWidth={1.6}/></span><span className="brand-copy">NAV<span>GENOME</span><small>AUTONOMOUS ROBOTICS LAB</small></span></a>
        <span className="header-divider"/><span className="header-context"><FlaskConical size={15}/> {workspace === 'discover' ? 'Discover' : workspace === 'garage' ? 'Garage' : workspace === 'academy' ? 'Academy' : workspace === 'missions' ? 'Missions' : workspace === 'training' ? 'Mission training' : workspace === 'transfer' ? 'Transfer workspace' : 'Evolution workspace'} <ChevronRight size={13}/> <b>{workspace === 'discover' ? 'Guided experiment' : workspace === 'garage' ? 'Robot workshop' : workspace === 'academy' ? 'Engineering activities' : workspace === 'missions' ? 'Rescue campaign' : workspace === 'training' ? 'Controller workshop' : workspace === 'transfer' ? 'Policy comparison' : 'Experiment setup'}</b></span>
        <div className="header-right"><span className="local-badge"><i/> Local engine</span>{workspace === 'evolution' && <><button className="button button-ghost" onClick={() => setHelpOpen(true)}><Info size={15}/> How it works</button><button className="button button-ghost" onClick={exportExperiment} title="Export configuration, metrics and champion"><Download size={15}/><span>Export run</span></button></>}</div>
      </header>
      <main className="app-main">
        <WorkspaceNavigation navigation={navigation} workspace={workspace} open={openWorkspace}/>
        {trainingEntry && <Suspense fallback={workspace === 'training' && <p role="status">Opening mission training…</p>}>
          <MissionTraining entry={trainingEntry} garage={draft} client={trainer} active={workspace === 'training'} onDeploy={useMissionChampion}
            shelf={shelf} onSaveController={(name, artifact, origin) => library.saveController(name, artifact, origin)}/>
        </Suspense>}
        {workspace === 'discover' ? <>
          <ReturnProgress data={data} campaign={campaign.data} openAcademy={openAcademy}
            garage={() => openWorkspace('garage')} missions={() => openWorkspace('missions')}/>
          <Discover explore={() => openWorkspace('evolution')}/>
        </> : workspace === 'training' ? null : workspace === 'academy' ? <Suspense fallback={<p role="status">Opening Robotics Academy…</p>}>
          <Academy draft={draft} desk={academyDesk} onInspect={inspectTasks}
            completed={data.investigations.filter(row => row.earned && row.origin === 'local').map(row => row.activity)}
            onSave={async outcome => { await library.saveAcademy(outcome); }} onGarage={() => openWorkspace('garage')}/>
        </Suspense> : workspace === 'garage' ? <Garage returnTo={garageReturn} draft={draft} onDraftChange={setDraft} onMissions={() => openWorkspace('missions')}
          academyReturn={returnRun ? {title:activityDefinition(returnRun.session.setup.activity).title,
            label:returnRun === academyDesk.job ? 'Return to paused run' : 'Return to measured result',
            open:() => openAcademy(returnRun.session.setup.activity)} : undefined}
          library={library} onAcademy={openAcademy} onOpenController={openController} onRetryAttempt={retryFlight}
          onTraining={() => trainDesign('unfamiliar-territory', 42)} onUseDesign={bp => setPendingDesign(validateBlueprint(bp))}/> :
          workspace === 'missions' ? <Missions draft={draft} onDraftChange={setDraft} onGarage={() => openWorkspace('garage')} campaign={campaign}
            trainedPolicy={missionPolicy} preset={missionPreset} onInspectTasks={inspectTasks} onSaveFlight={(name, report, id) => library.saveFlight(name, report, id)}
            savedRunIds={data.attempts.filter(r => r.origin === 'local' && r.workflow === 'mission').map(r => r.id)}
            onTraining={trainDesign} champion={selectedController}/> : workspace === 'transfer' ? <TransferLab initialController={transferController} labRobot={runConfig.robot} designName={appliedDesign} benchmark={benchmark}/> : <>
        <section className="workspace-intro"><div><div className="eyebrow"><span/> NEUROEVOLUTION LABORATORY</div><h1>Evolve a navigation controller</h1><p>{appliedDesign && <strong>{appliedDesign} · </strong>}Compare simulated robots as selection and mutation change their network weights between generations.</p></div><div className="run-controls"><span className={`status-chip ${status}`}><i/>{status === 'ready' ? 'Ready to evolve' : status === 'running' ? 'Evolution running' : status === 'paused' ? 'Evolution paused' : status === 'failed' ? 'Training failed' : 'Run stopped'}</span><button className="button button-icon" title="Reset training with current settings" aria-label="Reset training" onClick={reset}><RotateCcw size={16}/></button>{status === 'running' ? <button className="button button-primary" onClick={pause}><Pause size={16}/> Pause evolution</button> : <button className="button button-primary" onClick={start}><Play size={16} fill="currentColor"/> {status === 'paused' ? 'Resume evolution' : 'Start Evolution'}</button>}</div></section>
        <MetricsDashboard snapshot={snapshot} status={status}/>
        <section className="workspace-grid">
          <TrainingControls config={config} onChange={changeConfig} locked={locked}/>
          <div className="simulation-panel">
            <div className="simulation-toolbar"><div className="mode-tabs" role="tablist" aria-label="Simulation mode"><button role="tab" aria-selected={mode === 'population'} className={`mode-tab ${mode === 'population' ? 'active' : ''}`} onClick={() => chooseMode('population')}><Cpu size={14}/> Population</button><button role="tab" aria-selected={mode === 'champion'} className={`mode-tab ${mode === 'champion' ? 'active' : ''}`} disabled={!canChampion} onClick={() => chooseMode('champion')}><Zap size={14}/> Champion</button></div><label className="speed-control"><span>Speed</span><select aria-label="Training speed" value={speed} onChange={e => changeSpeed(e.target.value)}><option value={1}>1×</option><option value={4}>4×</option><option value={16}>16×</option><option value={64}>64×</option><option value="turbo">Turbo</option></select></label></div>
            <div className="canvas-meta"><span><i className={status === 'running' && !isReplay ? 'live-dot' : ''}/>{isReplay ? 'CONTROLLER EVALUATION' : `GENERATION ${String(snapshot.generation).padStart(3, '0')}`}<b>{world.name}</b></span><small>{isReplay ? `REAL-TIME REPLAY · ${Math.round(1 / viewRobotConfig.fixedDt)} Hz` : `${snapshot.populationSize} independent robots · fixed timestep`}</small></div>
            <SimulationViewport world={world} robots={robots} robotConfig={viewRobotConfig} selectedId={inspected?.state.id ?? null} onSelect={setSelectedId} showSensors={showSensors} showTrails={showTrails} showLabels={showLabels}/>
            <div className="viewport-footer"><div className="view-toggles"><label><input type="checkbox" checked={showTrails} onChange={e => setShowTrails(e.target.checked)}/> Trails</label><label><input type="checkbox" checked={showSensors} onChange={e => setShowSensors(e.target.checked)}/> Sensors</label><label><input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)}/> IDs</label></div><div className="step-controls">{isReplay ? <><button className="button button-icon" disabled={replayRobot?.state.done} aria-label={replayPlaying ? 'Pause playback' : 'Resume playback'} onClick={() => setReplayPlaying(v => !v)}>{replayPlaying ? <Pause size={14}/> : <Play size={14}/>}</button><button className="button button-icon" title="Single playback step" aria-label="Single playback step" disabled={replayRobot?.state.done} onClick={() => { setReplayPlaying(false); const sim = replay.current; if (sim && !sim.state.done) { sim.step(); setReplayRobot(copyRobot(sim)); } }}><SkipForward size={14}/></button><button className="button button-icon" aria-label="Restart playback" onClick={() => { setReplayRevision(n => n + 1); setReplayPlaying(true); }}><RotateCcw size={14}/></button></> : <><button className="button button-icon" title="Pause and advance one fixed physics step" aria-label="Single training step" onClick={step}><SkipForward size={14}/></button><button className="button button-icon" aria-label="Stop evolution" title="Stop; next Start Evolution begins a new population" disabled={status === 'ready' || status === 'stopped' || status === 'failed'} onClick={() => { disposeWorker(); setStatus('stopped'); }}><Square size={13}/></button></>}</div></div>
            <div className="episode-progress"><div style={{ width: `${Math.min(100, (isReplay ? replayRobot?.state.steps ?? 0 : snapshot.episodeStep) / viewRobotConfig.maxSteps * 100)}%` }}/></div>
            {isReplay ? <div className={`replay-result ${replayRobot?.state.goalReached ? 'success' : ''}`}><span>{replayRobot?.state.done ? replayRobot.state.goalReached ? '✓ Destination reached' : replayRobot.state.terminationReason === 'battery' ? 'Episode complete · battery exhausted' : 'Episode complete · step budget exhausted' : 'Evaluating controller…'}</span><small>{replayInfo}</small></div> : <div className="simulation-note"><span><Activity size={12}/> All trajectories come from live neural controller outputs.</span><span>{snapshot.evaluated}/{snapshot.populationSize} evaluated</span></div>}
          </div>
          <RobotInspector robot={inspected} robotConfig={viewRobotConfig} controllerType={mode === 'reactive' ? 'Reactive baseline' : mode === 'random' ? 'Random baseline' : 'Neural network'}/>
        </section>
        <section className="bottom-grid"><EvolutionCharts history={snapshot.history}/><aside className="run-panel"><div className="panel-heading"><span><FlaskConical size={15}/> Controller bench</span><span className="small-badge">VALIDATION</span></div><p>Replay the champion or compare baselines on a fresh course and seed.</p><div className="bench-row"><select aria-label="Controller to evaluate" value={mode} onChange={e => chooseMode(e.target.value as Mode)}><option value="population">Training population</option><option value="champion" disabled={!canChampion}>Neural champion</option><option value="reactive">Reactive baseline</option><option value="random">Random baseline</option></select></div><div className="bench-row"><select aria-label="Validation course" disabled={!isReplay} value={testCourse} onChange={e => { setTestCourse(e.target.value); setReplayPlaying(true); }}>{Object.entries(courseNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><input aria-label="Validation seed" title="Validation seed" type="number" min="0" max="4294967295" disabled={!isReplay} value={testSeed} onChange={e => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 0 && n <= 4294967295 && n !== testSeed) { setTestSeed(n); setReplayPlaying(true); } }}/></div>{mode === 'random' && <RandomTrials key={JSON.stringify([testCourse,testSeed,viewRobotConfig])} world={world} seed={testSeed} robot={viewRobotConfig}/>}<div className="bench-actions"><button className="button" disabled={!canChampion} onClick={exportController}><Download size={13}/> Champion</button><button className="button" onClick={() => fileInput.current?.click()}><Upload size={13}/> Import</button><button className="button button-icon" aria-label="Load local champion" title="Load last automatically saved champion" onClick={restore}><FolderOpen size={14}/></button></div><input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }}/><div className="save-status"><Save size={11}/>{savedGeneration ? `Saved locally · generation ${savedGeneration}` : 'Autosave after each generation'}</div></aside></section>
        <footer className="app-footer"><span><span className="footer-dot"/> Deterministic physics · Seed {isReplay ? testSeed : runConfig.seed} · {viewRobotConfig.lidarCount} LiDAR rays · {mode === 'reactive' ? 'Reactive baseline' : mode === 'random' ? 'Random baseline' : `${network?.inputs} → ${network?.hidden} → 2 network`}</span><span>{latest ? `${snapshot.totalEvaluations.toLocaleString()} evaluations completed` : 'Sensor → neural network → action → selection'}<ArrowUpRight size={12}/></span></footer>
        </>}
      </main>
      {pendingDesign && reviewedRobot && <dialog ref={reviewDialog} className="benchmark-leave" aria-labelledby="review-design-title" onClose={() => setPendingDesign(null)}>
        <h2 id="review-design-title">Use this design in Evolution?</h2>
        <p><strong>{pendingDesign.name}</strong> on {courseNames[config.courseId]}. The disk radius is {reviewedRobot.radius} units, with a {reviewedRobot.wheelbase}-unit wheelbase, wheel speed limit {reviewedRobot.maxWheelSpeed} units/s and turn limit {reviewedRobot.maxAngularSpeed} rad/s.</p>
        <p>{pendingDesign.rays} scanner rays · {pendingDesign.range} units · {pendingDesign.fov}° fan · {reviewedRobot.batteryCapacity} energy units · {reviewedRobot.maxSteps} steps. The new neural network has {pendingDesign.rays + 4} inputs.</p>
        <p>{status === 'ready' && !snapshot.champion ? 'Applying prepares a fresh population.' : 'Applying replaces the current Evolution population and its in-memory history.'} Training starts when you press Start Evolution. Existing controller files and benchmark reports retain their recorded design.</p>
        {selectedController && <button className="button" onClick={exportController}>Export current controller</button>}
        <div className="benchmark-actions">
          <button autoFocus className="button" onClick={() => reviewDialog.current?.close()}>Keep working in Garage</button>
          <button className="button button-primary" onClick={applyDesign}>Apply design to Evolution</button>
        </div>
      </dialog>}
      <dialog ref={leaveBenchmark} className="benchmark-leave" aria-labelledby="leave-benchmark-title" aria-describedby="leave-benchmark-detail">
        <h2 id="leave-benchmark-title">Leave the running benchmark?</h2>
        <p id="leave-benchmark-detail">Stay to let it finish, or stop the benchmark and keep its completed layouts in Transfer lab.</p>
        <div className="benchmark-actions">
          <button autoFocus className="button" onClick={() => leaveBenchmark.current?.close()}>Stay in Transfer lab</button>
          <button className="button button-primary" onClick={() => {
            leaveBenchmark.current?.close();
            benchmark.cancel();
            setWorkspace(leaveDestination.current);
          }}>Cancel benchmark and leave</button>
        </div>
      </dialog>
      {notice && <div className={`toast ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <Info size={16}/> : <Check size={16}/>}<span>{notice.text}</span><button aria-label="Dismiss notification" onClick={() => setNotice(null)}><X size={15}/></button></div>}
      {helpOpen && <div className="modal-backdrop" onClick={() => setHelpOpen(false)}><section ref={helpDialog} className="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={e => e.stopPropagation()}><button className="modal-close button button-icon" aria-label="Close explanation" onClick={() => setHelpOpen(false)}><X size={18}/></button><span className="eyebrow">INSIDE THE EXPERIMENT</span><h2 id="help-title">How neuroevolution works</h2><ol><li><b>Sense.</b> Each robot sees normalized ray distances, relative goal bearing and distance, and its own velocities. It cannot read the map.</li><li><b>Act.</b> A tanh neural network turns those observations into left and right wheel commands. Physics, sensors, and collisions run at fixed steps.</li><li><b>Evaluate.</b> Fitness rewards reaching the goal, then progress and checkpoints. Collisions, wasteful travel, and inactivity reduce the score.</li><li><b>Evolve.</b> Tournament selection favors effective controllers. Elites survive; offspring inherit mixed weights and Gaussian mutations.</li></ol><p>Each robot uses fixed weights during its episode. Weights evolve between generations, and every robot faces the same course and budget. Charts show completed evaluations only. Evolution can plateau or regress. A successful training course does not establish performance on unseen courses.</p><p>Use <b>Controller bench</b> to replay a champion or baseline. Training settings unlock after Stop; starting then creates a new run. JSON stores the champion and history, not an exact population checkpoint.</p><button className="button button-primary" onClick={() => setHelpOpen(false)}>Back to the lab <ChevronRight size={15}/></button></section></div>}
    </div>
  );
}
