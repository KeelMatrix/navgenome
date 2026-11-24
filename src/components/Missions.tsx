import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Activity, BatteryCharging, Check, CircleDot, Compass, Download, Flag, MapPin, Package, Pause, Play, ScanLine, Wrench } from 'lucide-react';
import { downloadJson, type ControllerFile } from '../experiments/ExperimentStorage';
import { STARTERS, deriveDesign, type Blueprint } from '../garage/Blueprint';
import { DRIVE_KEYS } from '../garage/Playground';
import { MAX_CAMPAIGN_BYTES, parseCampaign, type CampaignData, type CampaignSession } from '../missions/CampaignStorage';
import { MAX_MISSION_REPORT_BYTES, parseMissionReport } from '../missions/Evidence';
import { freezeDeployment, MissionRunner, missionNeuralController, missionStartingEnergy, type MissionController, type MissionReport } from '../missions/MissionRunner';
import { createMissionPlan, MISSION_IDS, type MissionId, type MissionPlan } from '../missions/Plan';
import { useMissionFlight } from '../missions/useMissionFlight';
import { FINISH_COLORS } from './BlueprintPreview';
import { MissionComparison, MissionDebrief } from './MissionDebrief';
import { SimulationViewport } from './SimulationViewport';
import './missions.css';
import { SaveToGarage } from './SaveToGarage';
import { canonicalScientificJson } from '../core/CanonicalJson';

const icons = [Flag, ScanLine, Package, CircleDot, Compass, BatteryCharging];
const symbols = { reach: '+', inspect: '◎', pickup: '□', deliver: '↓' };
const shortNames = { reach: 'Post', inspect: 'Scan', pickup: 'Depot', deliver: 'Delivery' };
const msg = (e: unknown) => e instanceof Error ? e.message : 'Mission operation failed.';

interface Props {
  draft: Blueprint; onDraftChange: (b: Blueprint) => void; onGarage: () => void;
  campaign: CampaignSession; champion: ControllerFile | null;
  onTraining: (mission: MissionId, seed: number) => void; trainedPolicy: MissionController | null;
  preset: MissionPlan | null;
  onSaveFlight: (name: string, report: MissionReport, id: string) => Promise<string>;
  savedRunIds: readonly string[];
  onInspectTasks: (plans: readonly MissionPlan[]) => void;
}

export function Missions({ draft, onDraftChange, onGarage, campaign, champion, onTraining, trainedPolicy, preset, onSaveFlight, savedRunIds, onInspectTasks }: Props) {
  const [assignment, setAssignment] = useState(campaign.data.selectedMission);
  const [seed, setSeed] = useState(campaign.data.seed);
  const [controllerKind, setControllerKind] = useState<MissionController['kind']>(trainedPolicy?.kind ?? 'reactive');
  const [useLab, setUseLab] = useState(false);
  const [archivedNeural, setArchivedNeural] = useState<MissionController | null>(trainedPolicy?.kind === 'neural' ? trainedPolicy : null);
  const hasSavedNeural = !!archivedNeural || trainedPolicy?.kind === 'neural';
  const [imported, setImported] = useState<MissionReport | null>(null);
  const [archive, setArchive] = useState<CampaignData | null>(null);
  const [notice, setNotice] = useState('');
  const [showSensors, setShowSensors] = useState(true);
  const [showPrevious, setShowPrevious] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  const archiveFile = useRef<HTMLInputElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const readSequence = useRef(0);
  const mounted = useRef(false);
  const [, refresh] = useReducer(n => n + 1, 0);
  const run = useMissionFlight(campaign);
  const plan = useMemo(() => preset && assignment === preset.id && (preset.seed === null || seed === preset.seed)
    ? preset : createMissionPlan(assignment, seed), [assignment, seed, preset]);
  useEffect(() => { onInspectTasks([plan]); }, [onInspectTasks, plan]);
  const preflight = useMemo(() => {
    try {
      const selected = useLab ? null : archivedNeural ?? trainedPolicy;
      const policy = controllerKind === 'neural' ? (selected?.kind === 'neural' ? selected : champion && missionNeuralController(champion))
        : { kind: controllerKind, policySeed: selected?.kind === controllerKind ? selected.policySeed : 0 };
      if (!policy) throw new Error('Open a compatible trained controller in Evolution, or choose reactive control.');
      const deployment = freezeDeployment(plan, draft, policy);
      return { deployment, preview: new MissionRunner(deployment).snapshot(), error: '' };
    } catch (e) { return { deployment: null, preview: null, error: msg(e) }; }
  }, [plan, draft, controllerKind, useLab, archivedNeural, trainedPolicy, champion]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; readSequence.current++; };
  }, []);
  useEffect(() => {
    if (JSON.stringify(draft) !== JSON.stringify(campaign.data.selectedDesign)) {
      campaign.select(campaign.data.selectedMission, campaign.data.seed, draft);
      void campaign.flush().then(() => { if (mounted.current) refresh(); });
    }
  }, [campaign, draft]);
  useEffect(() => {
    if (run.playing && run.flight?.deployment.mode === 'practice' && !run.flight.recording) surface.current?.focus();
  }, [run.playing, run.flight]);
  function update() {
    refresh();
    void campaign.flush().then(() => { if (mounted.current) refresh(); });
  }
  function configure(id: MissionId, nextSeed: number, design: Blueprint) {
    readSequence.current++; setImported(null); setArchive(null); setNotice(''); run.resetView(); setShowPrevious(false);
    setAssignment(id); setSeed(nextSeed); onDraftChange(design);
    campaign.select(id, nextSeed, design); update();
  }
  function recommended() {
    configure(assignment, seed, plan.recommended);
    setControllerKind('reactive'); setArchivedNeural(null);
  }
  function deploy() {
    if (!preflight.deployment) return;
    readSequence.current++; setNotice('');
    try {
      campaign.select(assignment, seed, draft);
      run.launch(preflight.deployment); update();
    } catch (e) { setNotice(msg(e)); }
  }
  function useAttempt(report: MissionReport, replay: boolean) {
    if (run.busy) return;
    readSequence.current++; setNotice('');
    try {
      const d = report.deployment;
      if (!replay) {
        configure(d.plan.id, d.plan.seed ?? seed, d.blueprint);
        setControllerKind(d.controller.kind); setUseLab(false);
        setArchivedNeural(d.controller.kind === 'neural' ? d.controller : null);
      }
      run.launch(d, replay ? report : null);
    } catch (e) { setNotice(msg(e)); }
  }
  async function readFile(input: File | undefined, isArchive: boolean) {
    if (!input) return;
    const token = ++readSequence.current;
    try {
      if (input.size > (isArchive ? MAX_CAMPAIGN_BYTES : MAX_MISSION_REPORT_BYTES)) throw new Error(isArchive ? 'Campaign exports must fit within 4 MiB.' : 'Choose a mission attempt smaller than 512 KiB.');
      const raw = await input.text();
      if (readSequence.current !== token) return;
      if (isArchive) {
        const record = parseCampaign(raw);
        setArchive(record); setImported(record.attempts.at(-1)?.report ?? null);
      } else {
        const report = parseMissionReport(raw);
        setImported(report); setArchive(null);
      }
      setNotice(''); run.resetView(); setShowPrevious(false);
    } catch (e) { if (readSequence.current === token) setNotice(msg(e)); }
  }

  const d = run.flight?.deployment ?? preflight.deployment;
  const fieldPlan = d?.plan ?? plan;
  const { robot, cost } = deriveDesign(draft);
  const snap = run.flight?.runner.snapshot() ?? preflight.preview;
  const progress = run.flight?.runner.progress;
  const index = progress?.index ?? 0;
  const markers = fieldPlan.objectives.map((o, i) => ({ ...o.region, symbol: symbols[o.kind],
    label: shortNames[o.kind] + ' ' + (i + 1), status: i < index ? 'complete' as const : i === index ? 'active' as const : 'waiting' as const }));
  const lastEntry = [...campaign.data.attempts].reverse().find(a => a.report.deployment.plan.scenarioId === plan.scenarioId);
  const lastAttempt = lastEntry?.report;
  const previousDesignMatches = lastAttempt && lastAttempt.deployment.blueprint.id === draft.id && canonicalScientificJson(lastAttempt.deployment.robot) === canonicalScientificJson(robot);
  const report = run.result ?? (!run.busy && showPrevious && previousDesignMatches ? lastAttempt : null);
  const attemptId = run.result ? run.attemptId : lastEntry?.id;
  const isPractice = controllerKind === 'manual';
  const editable = !run.busy;
  const currentMarker = fieldPlan.objectives[index];
  const blueprint = d?.blueprint ?? draft;
  const isReplay = !!run.flight?.recording;
  return <div className="missions">
    <div className="mission-heading"><div><span className="mission-kicker"><Activity size={14}/> Rescue campaign</span>
      <h1>Mission control</h1></div><strong data-testid="mission-progress">{campaign.data.completed.length} of 6 assignments complete</strong></div>
    {campaign.warning && <p className="mission-warning" role="alert">{campaign.warning}</p>}
    {campaign.interrupted && <div className="mission-warning" role="status"><b>Interrupted deployment · {campaign.interrupted.plan.title}.</b> This tab closed before a result was saved. Last measured tick unknown. <button onClick={() => { campaign.clearInterrupted(); refresh(); }}>Dismiss</button></div>}
    <div className="mission-layout">
      <aside className="mission-card mission-list"><h2>Assignments</h2>
        {MISSION_IDS.map((id, i) => {
          const Icon = icons[i]!;
          const title = id.split('-').map(w => w[0]!.toUpperCase() + w.slice(1)).join(' ');
          return <button key={id} disabled={run.busy} aria-pressed={assignment === id} aria-label={title} onClick={() => configure(id, seed, draft)}>
            <Icon size={18}/><span>{title}</span>{campaign.data.completed.includes(id) && <Check size={15} aria-label="Completed"/>}</button>;
        })}
      </aside>
      <section className="mission-card mission-field"><div className="mission-field-head"><div className="mission-heading">
        <h2>{fieldPlan.title}</h2><span className="mission-kicker">{isReplay ? 'Recorded run · replay' : run.busy ? run.playing ? 'Running' : 'Paused' : run.result ? 'Run finished' : 'Ready check'}</span></div>
        <p>{fieldPlan.briefing}</p>
        <div className="mission-id" data-testid="mission-scenario">{fieldPlan.scenarioId}{fieldPlan.seed !== null && ' · seed ' + fieldPlan.seed}</div>
      </div>
      <div ref={surface} tabIndex={d?.mode === 'practice' && !isReplay ? 0 : -1} role="group" aria-label={d?.mode === 'practice' ? 'Practice driving area' : 'Rescue field'}
        onBlur={() => run.held.current.clear()}
        onKeyDown={e => { if (run.playing && !isReplay && d?.mode === 'practice' && DRIVE_KEYS.includes(e.code)) { e.preventDefault(); run.held.current.add(e.code); } }}
        onKeyUp={e => { run.held.current.delete(e.code); }}>
        <SimulationViewport world={fieldPlan.world} robots={snap ? [snap] : []} robotConfig={d?.robot ?? robot}
          selectedId={snap?.state.id ?? null} onSelect={() => {}} showFootprint showTrails showLabels={false} showSensors={showSensors}
          robotColors={{ [snap?.state.id ?? '']: FINISH_COLORS[blueprint.finish] }} markers={markers}/>
      </div>
      <div className="mission-field-foot"><strong>{blueprint.name} · {d?.controller.kind ?? controllerKind}</strong>
        <label><input type="checkbox" checked={showSensors} onChange={e => setShowSensors(e.target.checked)}/> Show sensors</label></div>
      <dl className="mission-stats">
        <div><dt>Tick</dt><dd data-testid="mission-tick">{snap?.state.steps ?? 0}</dd></div>
        <div><dt>Travel</dt><dd data-testid="mission-distance">{(snap?.state.distanceTraveled ?? 0).toFixed(1)} u</dd></div>
        <div><dt>Charge</dt><dd data-testid="mission-energy">{(snap?.state.energyRemaining ?? Math.min(robot.batteryCapacity, fieldPlan.energyLimit ?? Infinity)).toFixed(2)} EU</dd></div>
        <div><dt>Contact steps</dt><dd>{snap?.state.collisions ?? 0}</dd></div>
      </dl>
      <div className="mission-tracker"><h3><MapPin size={15}/> Objectives</h3>
        <ol className="mission-checks">{fieldPlan.objectives.map((o, i) => <li key={o.id}><span>{i + 1}. {o.label}</span><strong>{i < index ? 'Done' : i > index ? 'Waiting' : o.kind === 'inspect' ? 'Scanning · ' + (progress?.dwellTicks ?? 0) + '/' + o.dwellTicks + ' ticks' : 'Current target'}</strong></li>)}</ol>
        {currentMarker?.kind === 'inspect' && <p>Hold inside the ring at ≤ {currentMarker.maxSpeed} u/s. Progress resets on exit or excess speed.</p>}
        {fieldPlan.objectives.some(o => o.kind === 'pickup') && <p data-testid="mission-cargo">Cargo · {progress?.cargo ? 'Carrying medical kit · 1/1' : 'Empty · 0/1'}</p>}
      </div></section>
      <aside className="mission-card mission-preflight"><h2>{isReplay ? 'Replay controls' : 'Deployment'}</h2>
        {isReplay && d ? <><p><strong>{d.plan.title} · {d.blueprint.name}</strong></p>
          <p>{d.controller.kind} · {d.mode} · {missionStartingEnergy(d)} energy units · {(d.plan.maxSteps * d.robot.fixedDt).toFixed(1)} s time limit. This replay uses the recorded design.</p></> : <>
        <p><strong>Recommended · {plan.recommended.name}</strong><br/>{plan.designTip}</p>
        <button className="button" disabled={!editable} onClick={recommended}>Use recommended design</button>
        <label>Mission robot<select disabled={!editable} value="draft" onChange={e => {
          const choice = STARTERS.find(b => b.id === e.target.value);
          if (choice) configure(assignment, seed, choice);
        }}><option value="draft">{draft.name} · Garage draft</option>{STARTERS.map(b => <option key={b.id} value={b.id}>{b.name} · starter</option>)}</select></label>
        <button className="button" onClick={onGarage}><Wrench size={14}/> Revise in Garage</button>
        <button className="button" disabled={!editable} onClick={() => onTraining(assignment, seed)}>Train on this mission</button>
        <label>Drive controller<select value={controllerKind === 'neural' && useLab ? 'lab' : controllerKind} disabled={!editable} onChange={e => {
          readSequence.current++; setUseLab(e.target.value === 'lab'); setControllerKind(e.target.value === 'lab' ? 'neural' : e.target.value as MissionController['kind']); run.resetView(); setShowPrevious(false); setNotice('');
        }}><option value="reactive">Autonomous · reactive</option><option value="neural" disabled={!champion && !hasSavedNeural}>Autonomous · {hasSavedNeural ? 'selected neural controller' : 'trained Lab controller'}</option>
          {champion && hasSavedNeural && <option value="lab">Autonomous · trained Lab controller</option>}<option value="manual">Practice · manual</option></select></label>
        {preflight.deployment?.controller.kind === 'neural' && preflight.deployment.controller.training && <p>Mission-trained {preflight.deployment.controller.training.champion.id} · selected on {preflight.deployment.controller.training.plan.training[0].title}.</p>}
        <p>{isPractice ? 'Focus the field and drive with WASD or arrow keys. Practice earns no campaign credit.' : controllerKind === 'reactive' ? 'The built-in driver steers using its scanner, speed and current target. A controller is the robot’s driving program. Watch at 4× speed.' : 'The neural driver uses its saved weights and the robot’s current sensors. Watch at 4× speed.'}</p>
        <dl className="mission-checks mission-specs">
          <div><dt>Body diameter</dt><dd>{2 * robot.radius} u</dd></div><div><dt>Parts budget</dt><dd>{cost} / {plan.constraints.maxDesignCost} credits</dd></div>
          <div><dt>Starting charge</dt><dd>{preflight.deployment ? missionStartingEnergy(preflight.deployment) : Math.min(robot.batteryCapacity, plan.energyLimit ?? Infinity)} EU</dd></div>
          <div><dt>Time limit</dt><dd>{(plan.maxSteps * robot.fixedDt).toFixed(1)} s · {plan.maxSteps} ticks</dd></div>
        </dl>
        <details><summary>Robot and mission constraints</summary>
          <p>{draft.chassis} chassis · {draft.wheelbase} u wheelbase · {draft.motor} motor · {robot.maxWheelSpeed} u/s · {robot.maxAngularSpeed} rad/s · {draft.rays} rays · {draft.range} u · {draft.fov}° · {draft.battery} battery ({robot.batteryCapacity} EU) · {draft.finish} finish.</p>
          <p>{plan.energyLimit === null ? 'Starts on a full battery.' : 'Available launch charge capped at ' + plan.energyLimit + ' EU.'} One physics and energy update per {(robot.fixedDt * 1000).toFixed(2)} ms tick.</p>
        </details>
        <p className={preflight.error ? 'mission-warning' : 'mission-clear'} role={preflight.error ? 'alert' : undefined}>{preflight.error || '✓ Clearance checked for every objective and leg.'}</p></>}
        {run.busy ? <div className="mission-actions">
          <button className="button button-primary" onClick={run.playing ? run.pause : run.resume}>{run.playing ? <Pause size={14}/> : <Play size={14}/>} {run.playing ? 'Pause mission' : 'Resume mission'}</button>
          <button className="button" onClick={run.cancel}>{isReplay ? 'Close replay' : 'Cancel attempt'}</button></div> :
          isReplay ? <button className="button" onClick={() => run.resetView()}>Back to ready check</button> :
          <button className="button button-primary" disabled={!preflight.deployment} onClick={deploy}><Play size={14}/>{lastAttempt ? 'Retry same scenario' : isPractice ? 'Start Practice' : 'Deploy autonomously'}</button>}
        {assignment === 'unfamiliar-territory' && !isReplay && <button className="button" disabled={!editable} onClick={() => configure(assignment, (seed + 1) >>> 0, draft)}>New variation</button>}
        {run.busy && <p>Leaving this workspace ends the active run.</p>}
      </aside>
    </div>
    {(notice || run.error) && <p className="mission-warning" role="alert">{notice || run.error}</p>}
    {run.diagnosis && <div className="mission-card" role="status"><h2>Replay · {run.diagnosis.comparison}</h2><p>{run.diagnosis.reason} {run.diagnosis.differences.join(', ')}</p></div>}
    {report && <MissionDebrief report={report} source={isReplay ? 'Recomputed replay' : run.result ? 'Measured run' : 'Last measured attempt'}/>}
    {report && attemptId && !isReplay && <section className="mission-card"><h2>Keep this run</h2>
      {savedRunIds.includes(attemptId) ? <p role="status">Robot and run saved in your Garage.</p> : <>
        <p>Saving keeps this run with the exact robot that made it. The campaign keeps four recent runs plus comparison pins and assignment successes.</p>
        <SaveToGarage key={attemptId} field="Run name" label="Save robot and run" initialName={report.deployment.plan.title + ' · ' + report.deployment.blueprint.name}
          save={name => onSaveFlight(name, report, attemptId)} success="Robot and run saved in your Garage."/>
      </>}
      <button className="button" onClick={onGarage}>Return to robot Garage</button>
    </section>}
    <MissionComparison campaign={campaign} disabled={run.busy} update={update} replay={r => useAttempt(r, true)} retry={r => useAttempt(r, false)}/>
    <section className="mission-card mission-files"><h2>Portable evidence</h2>
      <div className="mission-actions"><button className="button" onClick={() => downloadJson(campaign.data, 'navgenome-rescue-campaign.json')}><Download size={14}/> Export campaign</button>
        <button className="button" disabled={run.busy} onClick={() => file.current?.click()}>Open attempt report</button>
        <button className="button" disabled={run.busy} onClick={() => archiveFile.current?.click()}>Open campaign export</button>
        <input hidden ref={file} type="file" accept=".json,application/json" aria-label="Attempt JSON file" onChange={e => { void readFile(e.target.files?.[0], false); e.target.value = ''; }}/>
        <input hidden ref={archiveFile} type="file" accept=".json,application/json" aria-label="Campaign JSON file" onChange={e => { void readFile(e.target.files?.[0], true); e.target.value = ''; }}/>
      </div>
      {archive && <div><h3>Opened campaign export</h3><p>{archive.attempts.length} retained attempts · selected assignment {archive.selectedMission} · {archive.selectedDesign?.name ?? 'No selected design'}</p>
        {archive.attempts.length > 0 && <label>Exported attempt<select disabled={run.busy} value={archive.attempts.find(a => a.report === imported)?.id ?? ''}
          onChange={e => { readSequence.current++; setImported(archive.attempts.find(a => a.id === e.target.value)?.report ?? null); run.resetView(); }}>
          {archive.attempts.map(a => <option key={a.id} value={a.id}>{a.report.deployment.plan.title} · {a.report.deployment.blueprint.name} · {a.report.status} · {a.id.slice(0, 6)}</option>)}
        </select></label>}</div>}
      {imported && <div><h3>Imported record · {imported.deployment.plan.title}</h3><p>{imported.deployment.blueprint.name} · recorded {imported.status} · {imported.summary.completedObjectives}/{imported.summary.totalObjectives} objectives. Replay checks these claims. Imported records earn no campaign credit.</p>
        <div className="mission-actions"><button className="button" disabled={run.busy} onClick={() => useAttempt(imported, true)}>Replay imported attempt</button>
          <button className="button" disabled={run.busy} onClick={() => useAttempt(imported, false)}>Retry imported design</button></div></div>}
    </section>
  </div>;
}
