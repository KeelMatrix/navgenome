import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Activity, Download, Save, Upload } from 'lucide-react';
import { downloadJson } from '../experiments/ExperimentStorage';
import type { Blueprint } from '../garage/Blueprint';
import { MissionRunner, type MissionReport } from '../missions/MissionRunner';
import { createMissionPlan, type MissionId } from '../missions/Plan';
import { TrainingClient } from '../missionTraining/TrainingClient';
import { activePhase } from '../missionTraining/workerProtocol';
import { createTrainingPlan, DEFAULT_TRAINING_SETTINGS, preparedDeployments, type TrainingPlan } from '../missionTraining/TrainingPlan';
import { artifactReport, makeTrainingArtifact, MAX_TRAINING_ARTIFACT_BYTES, parseTrainingArtifact, trainingCaseCount, type CaseGroup, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { TrainingShelf } from '../missionTraining/TrainingStorage';
import { FINISH_COLORS } from './BlueprintPreview';
import { SimulationViewport } from './SimulationViewport';
import { MissionTraceInspector } from './MissionTraceInspector';
import { TrainingEvidence, labels, portableSelection, type CaseLists, type CaseSelection } from './TrainingEvidence';
import { TrainingPreflight, type TrainingSetup } from './TrainingPreflight';
import './training.css';
import { SaveToGarage } from './SaveToGarage';
import type { Origin } from '../personal/LibraryData';

export interface TrainingEntry { mission: MissionId; seed: number; blueprint: Blueprint; saved?: { artifact: TrainingArtifact; origin: Origin } }
interface Props {
  entry: TrainingEntry & { visit: number }; active: boolean; client: TrainingClient; garage: Blueprint;
  onDeploy: (file: TrainingArtifact) => void;
  shelf: TrainingShelf;
  onSaveController: (name: string, file: TrainingArtifact, origin: Origin) => Promise<string>;
}
const emptyCases: CaseLists = { initial: [], champion: [], latest: [], reference: [], evaluation: [] };
const championCase = { group: 'champion', index: 0 } as const;
const phaseLabels = { ready: 'Ready', baseline: 'Measuring initial population', 'baseline-complete': 'Initial generation measured',
  evolving: 'Live evolution', trained: 'Evolution complete', evaluating: 'Evaluating frozen champion', evaluated: 'Evaluation complete', cancelled: 'Run stopped' };
const message = (error: unknown) => error instanceof Error ? error.message : 'Training operation failed.';
function casesFromFile(file: TrainingArtifact): CaseLists {
  const cases = (group: CaseGroup) => Array.from({ length: trainingCaseCount(file, group) }, (_, i) => artifactReport(file, group, i));
  return { initial: cases('initial'), champion: cases('champion'), evaluation: cases('evaluation'), reference: cases('reference'), latest: [] };
}

export function MissionTraining(props: Props) {
  return <TrainingSession key={props.entry.visit} {...props}/>;
}

function TrainingSession({ entry, active, client, garage, onDeploy, shelf, onSaveController }: Props) {
  const [setup, setSetup] = useState<TrainingSetup>(() => ({ ...entry, settings: { ...DEFAULT_TRAINING_SETTINGS } }));
  const [screen, setScreen] = useState<'setup' | 'run' | 'record'>(entry.saved ? 'record' : 'setup');
  const [record, setRecord] = useState<TrainingArtifact | null>(entry.saved?.artifact ?? null);
  const [source, setSource] = useState<Origin>(entry.saved?.origin ?? 'local');
  const [selection, setSelection] = useState<CaseSelection>(championCase);
  const [inspection, setInspection] = useState<MissionReport | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [openingEvaluation, setOpeningEvaluation] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recordVisit, setRecordVisit] = useState(0);
  const sequence = useRef(0);
  const exampleRequest = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const v = useSyncExternalStore(client.subscribe, client.view);
  useEffect(() => {
    if (!active) return;
    const visibility = () => { if (document.hidden) client.pause(); };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      sequence.current++; exampleRequest.current?.abort(); client.pause(); setOpeningEvaluation(false);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [active, client]);
  const preflight = useMemo(() => {
    try {
      const mission = createMissionPlan(setup.mission, setup.seed);
      return { plan: createTrainingPlan(mission, setup.blueprint, setup.settings), error: '' };
    } catch (e) { return { plan: null, error: message(e) }; }
  }, [setup]);
  const archivedCases = useMemo(() => record ? casesFromFile(record) : emptyCases, [record]);
  const s = v.snapshot;
  const fromFile = screen === 'record';
  const measured = screen === 'run' || fromFile;
  const plan = fromFile ? record?.plan : screen === 'run' ? v.plan : preflight.plan;
  const preview = screen === 'run' ? v.preview : null;
  const field = preview?.group === 'evaluation' ? plan?.evaluation[preview.caseIndex] : plan?.training[preview?.caseIndex ?? 0];
  const spawn = useMemo(() => plan && new MissionRunner(preparedDeployments(plan).training[0]).snapshot(), [plan]);
  const robot = preview?.robot ?? spawn;
  const rows: CaseLists = fromFile ? archivedCases : { initial: s?.initial?.cases ?? [], champion: s?.champion?.cases ?? [],
    latest: s?.latest?.cases ?? [], reference: s?.reference ?? [], evaluation: s?.evaluation ?? [] };
  const baseline = fromFile ? record?.initial : s?.initial;
  const champion = fromFile ? record?.champion : s?.champion;
  const history = fromFile ? record?.history : s?.history;
  const counts = fromFile ? record?.counts : s;
  const use = fromFile ? record?.evaluationUse : v.evaluationUse;
  const working = screen === 'run' && (v.playing || v.stopping || openingEvaluation);
  const paused = screen === 'run' && !working && !v.error && activePhase(s?.phase);
  const status = fromFile ? 'Recorded evidence' : screen === 'setup' ? 'Preflight' : v.error ? 'Worker stopped' :
    v.stopping ? 'Stopping after current chunk' : paused ? 'Paused' : s ? phaseLabels[s.phase] : 'Starting worker';
  const change = () => { sequence.current++; exampleRequest.current?.abort(); setOpeningEvaluation(false); setNotice(''); setError(''); setInspection(null); };
  function review(p?: TrainingPlan) {
    change(); client.pause();
    if (p) setSetup({ mission: p.training[0].id, seed: p.training[0].seed ?? 42, blueprint: p.blueprint, settings: { ...p.settings } });
    setScreen('setup');
  }
  function start() {
    if (!preflight.plan) return;
    change(); setSelection({ group: 'initial', index: 0 }); setScreen('run'); client.baseline(preflight.plan);
  }
  async function evaluate() {
    if (!plan || openingEvaluation) return;
    change(); const token = sequence.current;
    setOpeningEvaluation(true);
    try {
      const exposure = await shelf.markInspected(plan);
      if (token === sequence.current) {
        setSelection({ group: 'evaluation', index: 0 }); client.evaluate(exposure);
      }
    } catch (e) { if (token === sequence.current) setError(message(e)); }
    finally { if (token === sequence.current) setOpeningEvaluation(false); }
  }
  function evidence() {
    if (fromFile && record) return record;
    if (!v.plan || !s) throw new Error('Finish the initial generation to select a champion.');
    return makeTrainingArtifact(v.plan, s, v.evaluationUse);
  }
  function act(action: (file: TrainingArtifact) => void) {
    try { action(evidence()); } catch (e) { setError(message(e)); }
  }
  function open(file: TrainingArtifact, origin: typeof source, selected: CaseSelection) {
    change(); client.pause(); setRecord(file); setSource(origin); setSelection(selected); setScreen('record');
    setRecordVisit(n => n + 1);
    if (file.evaluation.length) void shelf.markInspected(file.plan);
  }
  async function read(input?: File) {
    if (!input) return;
    exampleRequest.current?.abort();
    const token = ++sequence.current;
    try {
      if (input.size > MAX_TRAINING_ARTIFACT_BYTES) throw new Error('Mission controller exceeds the import limit.');
      const text = await input.text();
      if (token === sequence.current) open(parseTrainingArtifact(text), 'imported', championCase);
    } catch (e) { if (token === sequence.current) setError(message(e)); }
  }
  async function openExample() {
    change();
    const token = sequence.current;
    const request = new AbortController();
    exampleRequest.current = request;
    try {
      const response = await fetch(import.meta.env.BASE_URL + 'examples/floodplain-training.json', { signal: request.signal });
      if (!response.ok) throw new Error('Could not load the recorded example. Retry or run the Failure analysis preset.');
      const file = parseTrainingArtifact(await response.text());
      if (token !== sequence.current) return;
      const index = file.evaluation.findIndex(row => row.status === 'failed');
      const selected = index < 0 ? championCase : { group: 'evaluation' as const, index };
      open(file, 'example', selected);
      setInspection(artifactReport(file, selected.group, selected.index));
    } catch (e) { if (token === sequence.current) setError(message(e)); }
    finally { if (exampleRequest.current === request) exampleRequest.current = null; }
  }
  async function retain() {
    setSaving(true);
    try {
      const file = evidence();
      await shelf.save(file, rows[selection.group][selection.index] ? portableSelection(selection) : championCase, fromFile ? source : 'local');
      setNotice('Controller and selected case retained on this browser.'); setError('');
    } catch (e) { setError(message(e)); }
    finally { setSaving(false); }
  }
  if (!active) return null;
  return <div className="missions training-workspace">
    <header className="mission-heading"><div><span className="mission-kicker"><Activity size={15}/> Controller workshop</span>
      <h1>Mission training</h1></div><strong role="status" data-testid="training-status">{status}</strong></header>
    {shelf.warning && <p className="mission-warning">{shelf.warning}</p>}
    {(error || (screen === 'run' && v.error)) && <p className="mission-warning" role="alert">{error || v.error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="training-layout">
      {screen === 'setup' ? <TrainingPreflight setup={setup} change={next => { change(); setSetup(next); }} garage={garage} start={start} plan={preflight.plan} error={preflight.error}/> :
        <section className="mission-card training-controls"><h2>{fromFile ? { imported: 'Imported controller', local: 'Retained controller', example: 'Recorded failure example' }[source] : 'Frozen experiment'}</h2>
          {plan && <><strong>{plan.blueprint.name} · {plan.training[0].title}</strong>
            <p>{plan.blueprint.chassis} chassis · {plan.blueprint.motor} motor · {plan.robot.batteryCapacity} EU · {plan.robot.lidarCount} scanner rays</p>
            <p>{plan.architecture.inputs} → {plan.architecture.hidden} → 2 network · genetic seed {plan.settings.seed} · {plan.training.length} training layouts</p></>}
          {fromFile && <p>Recorded selection history and measured outcomes. Inspect a case to recompute its flight. Rerunning starts a new population.</p>}
          {counts && plan && <dl className="training-counts" data-testid="training-work">
            <div><dt>Generations finished</dt><dd>{history?.length} / {plan.settings.generations}</dd></div>
            <div><dt>Candidates finished</dt><dd>{counts.candidates} / {plan.maxCandidates}</dd></div>
            <div><dt>Episodes finished</dt><dd>{counts.episodes} / {plan.maxEpisodes}</dd></div>
            <div><dt>Physics ticks / limit</dt><dd>{counts.ticks.toLocaleString()} / {plan.maxTicks.toLocaleString()}</dd></div>
          </dl>}
          {screen === 'run' && <>
            {v.playing && <button className="button" onClick={() => client.pause()}>Pause training work</button>}
            {paused && <button className="button button-primary" onClick={() => { change(); client.resume(); }}>Resume training work</button>}
            {(v.playing || paused) && <button className="button" onClick={() => client.cancel()}>Stop run</button>}
            {!v.error && s?.phase === 'baseline-complete' && <button className="button button-primary" onClick={() => { change(); setSelection(championCase); client.evolve(); }}>Evolve controllers</button>}
            {!v.error && !v.evaluationStarted && plan && plan.evaluation.length > 0 && (s?.phase === 'trained' || s?.phase === 'cancelled' && champion) &&
              <button className="button button-primary" disabled={working} onClick={() => void evaluate()}>Evaluate unfamiliar layouts</button>}
            {plan && !plan.evaluation.length && <p>Single-scenario training. This assignment has no unfamiliar evaluation layouts.</p>}
            {s?.phase === 'cancelled' && <p>Run stopped. Finished generations keep their selected champion. Partial candidates earn no ranking.</p>}
          </>}
          {!working && <button className="button" onClick={() => review(plan ?? undefined)}>{fromFile ? 'Rerun this configuration' : 'Review setup and restart'}</button>}
        </section>}
      <section className="mission-card mission-field"><div className="mission-field-head"><h2>{field?.title ?? 'Mission preflight'}</h2>
        <p>{field?.briefing ?? preflight.error}</p>
        {field && <div className="mission-id">{field.scenarioId} · {preview ? (v.playing ? 'Live' : 'Paused sample') + ' · ' + (preview.candidateId ?? 'reactive reference') : 'Starting position'}</div>}
      </div>
        {field && plan && robot && <SimulationViewport world={field.world} robots={[robot]} robotConfig={plan.robot} selectedId={robot.state.id}
          onSelect={() => {}} showSensors showTrails showLabels={false} robotColors={{ [robot.state.id]: FINISH_COLORS[plan.blueprint.finish] }}
          markers={field.objectives.map((o, i) => ({ ...o.region, symbol: String(i + 1), label: o.id, status: i < (preview?.objectiveIndex ?? 0) ? 'complete' : i === (preview?.objectiveIndex ?? 0) ? 'active' : 'waiting' }))}/>}
        {plan && <div className="mission-tracker"><strong>{plan.blueprint.name}</strong><p>{plan.blueprint.chassis} body · {plan.robot.radius * 2} u diameter · {plan.blueprint.wheelbase} u axle · {plan.blueprint.motor} motor · {plan.blueprint.battery} battery · {plan.blueprint.rays} rays / {plan.blueprint.range} u / {plan.blueprint.fov}°.</p></div>}
      </section>
    </div>
    {measured && history && plan && <>
      <TrainingEvidence history={history} lists={rows} selection={selection} select={next => { change(); setSelection(next); }}
        inspect={(r, next) => { change(); client.pause(); setSelection(next); setInspection(r); }}
        expected={selection.group === 'evaluation' ? plan.evaluation.length : plan.training.length} evaluationUse={use === 'exploratory' ? 'Exploratory evaluation · previously inspected or unknown exposure' : 'Held out from training selection'}
        baseline={baseline?.fitness} champion={champion?.fitness}/>
      {inspection && <section className="mission-card"><span className="mission-kicker">{labels[selection.group]} · completed case replay</span>
        <MissionTraceInspector report={inspection} trainingSuccess={selection.group === 'evaluation' && rows.champion.some(r => r.status === 'completed')}/></section>}
    </>}
    <section className="mission-card training-library"><h2>Controller file</h2>
      {champion && measured && <p>Selected {champion.id} from generation {champion.generation} on training fitness. A saved controller contains its genome and evidence. Population resumption requires the live worker.</p>}
      {champion && plan && measured && <SaveToGarage key={[screen, recordVisit, plan.training[0].scenarioId, champion.id, counts?.episodes].join('/')}
        label="Save controller to Garage" field="Controller name" initialName={plan.blueprint.name + ' · ' + champion.id}
        save={name => onSaveController(name, evidence(), fromFile ? source : 'local')} disabled={working}
        success="Named controller saved in your Garage."/>}
      <div className="mission-actions">
        {champion && measured && <>
          <button className="button button-primary" disabled={working} onClick={() => act(onDeploy)}>Use champion in Missions</button>
          <button className="button" disabled={working || saving || selection.group === 'latest'} onClick={() => void retain()}><Save size={14}/> Retain controller and case</button>
          <button className="button" disabled={working} onClick={() => act(f => downloadJson(f, 'navgenome-trained-' + f.plan.training[0].id + '.json'))}><Download size={14}/> Export trained controller</button>
        </>}
        <button className="button" disabled={working} onClick={() => fileInput.current?.click()}><Upload size={14}/> Import trained controller</button>
        <button className="button" disabled={working} onClick={() => void openExample()}>Open recorded failure example</button>
        <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label="Mission-trained controller JSON" onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }}/>
        {shelf.entry && <button className="button" disabled={working} onClick={() => { const entry = shelf.entry!; open(entry.artifact, entry.origin, entry.selection);
          setInspection(artifactReport(entry.artifact, entry.selection.group, entry.selection.index)); }}>Open retained controller</button>}
        {screen !== 'run' && v.plan && <button className="button" onClick={() => { change(); setScreen('run'); setSelection(championCase); }}>Return to live experiment</button>}
      </div></section>
  </div>;
}
