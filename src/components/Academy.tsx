import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, Check, Flag, Pause, Play, Save } from 'lucide-react';
import { ACTIVITIES, activityDefinition, prepareAcademy, type ActivityId, type LiveAcademyOutcome } from '../academy/Academy';
import { AcademyDesk } from '../academy/AcademyDesk';
import { academyFile } from '../academy/AcademyEvidence';
import { downloadJson } from '../experiments/ExperimentStorage';
import { CHASSIS, deriveDesign, type Blueprint } from '../garage/Blueprint';
import { MAX_TRAINING_ARTIFACT_BYTES, parseTrainingArtifact, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { MissionRunner } from '../missions/MissionRunner';
import { createMissionPlan, type MissionPlan } from '../missions/Plan';
import { startVisualPlayback } from '../rendering/VisualPlayback';
import { AcademyResults } from './AcademyResults';
import { AcademySetup } from './AcademySetup';
import { FINISH_COLORS } from './BlueprintPreview';
import { SimulationViewport } from './SimulationViewport';
import './Academy.css';

interface AcademyProps {
  draft:Blueprint; desk:AcademyDesk; completed:readonly ActivityId[]; onGarage:()=>void;
  onSave:(outcome:LiveAcademyOutcome)=>Promise<unknown>;
  onInspect?:(tasks:readonly MissionPlan[])=>void;
}
const message = (error:unknown) => error instanceof Error ? error.message : 'Could not run this experiment.';
export function Academy({draft,desk,completed,onGarage,onSave,onInspect}:AcademyProps) {
  useSyncExternalStore(desk.subscribe, desk.snapshot);
  const activity = desk.activity, form = desk.draft, archive = desk.archive;
  const def = activityDefinition(activity);
  const mission = useMemo(() => createMissionPlan(def.mission), [def]);
  const neural = activity === 'mutation' || activity === 'generalization';
  const [example,setExample] = useState<TrainingArtifact|null>(null);
  const [request,setRequest] = useState(0);
  const [loadError,setLoadError] = useState('');
  const [notice,setNotice] = useState('');
  const [intent,setIntent] = useState<'start'|'discard'|null>(null);
  const boundary = useRef<HTMLDivElement>(null), primary = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLDivElement>(null), wasPlaying = useRef(false);
  const nextFocus = useRef<'setup'|'result'|null>(null);
  const source = form.source === 'recorded' && form.recordedDesign ? form.recordedDesign : form.source === 'draft' ? draft : mission.recommended;
  const prepared = useMemo(() => {
    if (neural && !example) return {setup:null,error:''};
    try {
      const design = {...source, battery:form.trialBattery === 'selected' ? source.battery : form.trialBattery,
        motor:form.trialMotor === 'selected' ? source.motor : form.trialMotor};
      const mutationSeed = /^\d{1,10}$/.test(form.mutationSeed) ? Number(form.mutationSeed) : NaN;
      return {setup:prepareAcademy(activity,{...form,design,mutationSeed,example:example ?? undefined}),error:''};
    } catch (error) { return {setup:null,error:message(error)}; }
  }, [activity,form,source,neural,example]);
  const measured = desk.measured;
  const unsaved = measured && measured.saveState !== 'saved' ? measured : null;
  const saving = measured?.saveState === 'saving';
  const selectedMeasured = measured?.outcome.activity === activity && !archive ? measured : null;
  const owned = desk.locked ? desk.job : null;
  const elsewhere = desk.job && !owned ? desk.job : null;
  const retained = archive?.outcome ?? selectedMeasured?.outcome;
  const active = owned?.session ?? (!archive && selectedMeasured?.draft === form ? selectedMeasured.session : null);
  const setup = prepared.setup;
  const reviewingArchive = archive?.draft === form;
  const displayed = active?.runner.deployment ?? (reviewingArchive ? archive?.outcome.reports[0].deployment : undefined) ?? setup?.flights[0].deployment;
  const field = displayed?.plan ?? mission;
  const startSnapshot = useMemo(() => displayed && !active ? new MissionRunner(displayed).snapshot() : null, [displayed,active]);
  const snap = active?.runner.snapshot() ?? startSnapshot;
  const index = active?.runner.progress.index ?? 0;
  const count = active?.setup.flights.length ?? setup?.flights.length ?? 1;
  const runIndex = active?.flightIndex ?? 0;
  const label = active?.setup.flights[runIndex].label ?? setup?.flights[0].label ?? archive?.outcome.labels[0];
  const driver = displayed?.controller.kind === 'neural' ? 'Evolved neural driver' : 'Built-in reactive driver';
  const previousPart = owned?.session.lastFinishedRun;
  const inspect = useRef(onInspect); inspect.current = onInspect;
  useEffect(() => {
    if (!neural || example) return;
    const abort = new AbortController();
    setLoadError('');
    void (async () => {
      const response = await fetch(import.meta.env.BASE_URL + 'examples/floodplain-training.json', {signal:abort.signal});
      if (!response.ok) throw new Error('Could not open the recorded Floodplain controller.');
      if (Number(response.headers.get('Content-Length')) > MAX_TRAINING_ARTIFACT_BYTES) throw new Error('Recorded controller exceeds the size limit.');
      const raw = await response.text();
      if (!abort.signal.aborted) setExample(parseTrainingArtifact(raw));
    })().catch(error => { if (!abort.signal.aborted) setLoadError(message(error)); });
    return () => abort.abort();
  }, [neural,example,request]);
  useEffect(() => {
    const plans = archive ? archive.outcome.reports.map(r => r.deployment.plan) : setup?.flights.map(f => f.deployment.plan);
    if (plans) inspect.current?.(plans);
  }, [archive,setup]);
  useEffect(() => () => desk.leave(), [desk]);
  useEffect(() => {
    if (archive || (!desk.locked && desk.measured?.outcome.activity === desk.activity)) {
      summary.current?.focus({preventScroll:true});
      summary.current?.scrollIntoView({block:'start'});
    }
  }, [desk,archive]);
  useEffect(() => {
    if (!owned || !desk.playing) return;
    return startVisualPlayback({fixedDt:owned.session.runner.deployment.robot.fixedDt,speed:desk.speed,
      onHidden:() => desk.pause(),advance:ticks => {
        if (desk.job !== owned) return false;
        try { return desk.advance(ticks); }
        catch (error) { desk.cancel(); setNotice(message(error)); return false; }
      }});
  }, [desk,owned,desk.playing,desk.speed]);
  useEffect(() => {
    if (intent) boundary.current?.focus();
  }, [intent]);
  useEffect(() => {
    if (nextFocus.current === 'result') { summary.current?.focus(); summary.current?.scrollIntoView({block:'start'}); }
    else if (nextFocus.current === 'setup') primary.current?.focus();
    nextFocus.current = null;
  }, [desk.context]);
  useEffect(() => {
    if (wasPlaying.current && !desk.job && selectedMeasured?.saveState === 'unsaved') {
      summary.current?.focus({preventScroll:true});
    }
    wasPlaying.current = desk.playing;
  }, [desk.playing,desk.job,selectedMeasured]);
  function choose(id:ActivityId, focus:'setup'|'result' = 'setup') {
    if (id === activity && !archive && focus === 'setup') { primary.current?.focus(); return; }
    nextFocus.current = focus;
    setIntent(null); setNotice(''); desk.select(id);
  }
  function start() {
    if (!setup) return;
    setIntent(null); setNotice(''); desk.start(setup);
    primary.current?.focus({preventScroll:true});
  }
  function requestStart() {
    if (owned) { if (desk.playing) desk.pause(); else desk.resume(); }
    else if (unsaved || elsewhere) setIntent('start');
    else start();
  }
  function next() {
    const following = ACTIVITIES[ACTIVITIES.findIndex(a => a.id === activity) + 1];
    if (following) choose(following.id); else onGarage();
  }
  async function save(follow?:'next'|'run') {
    if (!measured) return;
    const context = desk.context;
    if (!await desk.save(measured,onSave) || desk.context !== context) return;
    if (follow === 'next') next();
    if (follow === 'run') { if (elsewhere) desk.cancel(); start(); }
  }
  function discard() {
    if (unsaved && !desk.discard(unsaved)) return;
    if (intent === 'start') { if (elsewhere) desk.cancel(); start(); }
    else { setIntent(null); primary.current?.focus(); }
  }
  const saveLabel = saving ? 'Saving…' : measured?.saveError ? 'Retry save' : 'Save result and robot';
  function focusSetup() { document.querySelector<HTMLElement>('#academy-setup select, #academy-setup input')?.focus(); }
  const actions = retained && <div className="academy-result-actions">
    <p><strong>{archive ? (archive.origin === 'imported' ? 'Imported comparison' : archive.origin === 'example' ? 'Recorded example' : 'Saved in your Garage')
      : measured?.saveState === 'saved' ? 'Saved in your Garage' : saving ? 'Saving to Garage…' : 'Unsaved result · kept in this tab'}</strong>
      {' · '}{retained.reports.at(-1)!.deployment.blueprint.name} · {activityDefinition(retained.activity).title}</p>
    <div className="mission-actions">
      {!archive && measured?.saveState !== 'saved' ? <>
        <button className="button button-primary" disabled={saving} onClick={() => void save()}><Save size={14}/>{saveLabel}</button>
        <button className="button" disabled={saving} onClick={() => void save('next')}>Save and continue</button></> :
        <button className="button button-primary" onClick={next}>Continue to next activity</button>}
      <button className="button" onClick={() => downloadJson(academyFile(retained),'academy-'+retained.activity+'.json')}>Export result</button>
      <button className="button" onClick={focusSetup}>Change setup</button>
      {!archive && unsaved && <button className="button" disabled={saving} onClick={() => { setIntent('discard'); }}>Discard result</button>}
    </div>
    {measured?.saveError && !archive && <p role="alert">{measured.saveError} Your measured result is still available to export.</p>}
  </div>;
  const stage = reviewingArchive ? 'Saved comparison' : owned ? desk.playing ? 'Running' : 'Paused' : active ? 'Finished' : 'Ready check';
  const resultView = retained && !owned && <div ref={summary} tabIndex={-1} id="academy-result">
    <AcademyResults key={archive ? 'saved-'+archive.key : 'measured-'+selectedMeasured?.key} outcome={retained} observed={archive ? undefined : selectedMeasured?.session.observations}
      archived={!!archive} previous={archive ? archive.previous : selectedMeasured?.previous} actions={actions}/>
  </div>;
  return <div className="missions academy"><header className="mission-heading"><h1>Robotics Academy</h1>
    <button className="button" onClick={onGarage}>Back to Garage</button></header>
    <div className="academy-layout"><nav className="mission-card academy-navigation" aria-label="Academy activities">
      {(['lesson','challenge'] as const).map(kind => <div key={kind}><h2>{kind === 'lesson' ? 'Lessons' : 'Engineering challenges'}</h2>
        {ACTIVITIES.filter(a => a.kind === kind).map(a => <button key={a.id} className={a.id === activity ? 'chosen' : ''}
          aria-label={a.title} aria-pressed={a.id === activity} onClick={() => choose(a.id)}>
          {kind === 'lesson' ? <BookOpen size={15}/> : <Flag size={15}/>}<span>{a.title}</span>{completed.includes(a.id) && <Check size={15} aria-label="Earned locally"/>}</button>)}</div>)}
    </nav>
    <section className="academy-trial" aria-label={def.title+' experiment'}>
      <label className="academy-mobile-nav">Choose activity<select value={activity} onChange={e => choose(e.target.value as ActivityId)}>
        {ACTIVITIES.map(a => <option key={a.id} value={a.id}>{a.title}{completed.includes(a.id) ? ' · completed' : ''}</option>)}</select></label>
      <header className="academy-brief"><div><h2>{def.title}</h2><p className="academy-question">{def.question}</p></div>
        {completed.includes(activity) && <span className="academy-earned"><Check size={14}/> Earned here</span>}</header>
      {unsaved && (unsaved.outcome.activity !== activity || archive) && <section className="academy-held mission-card">
        <strong>{activityDefinition(unsaved.outcome.activity).title} · {saving ? 'saving' : 'unsaved result kept in this tab'}</strong>
        <button className="button" onClick={() => choose(unsaved.outcome.activity,'result')}>Return to measured result</button></section>}
      {elsewhere && <section className="academy-held mission-card"><strong>Paused run · {activityDefinition(elsewhere.session.setup.activity).title}</strong>
        <button className="button" onClick={() => choose(elsewhere.session.setup.activity)}>Return to paused run</button>
        <button className="button" onClick={() => desk.cancel()}>Cancel paused run</button></section>}
      {archive && resultView}
      {!owned && <section className="mission-card academy-controls" id="academy-setup"><h3>{retained ? 'Set up your next run' : 'Choose your setup'}</h3>
        <AcademySetup activity={activity} value={form} source={source} garage={draft} recommended={mission.recommended} example={example}
          edit={change => { setIntent(null); setNotice(''); desk.edit(change); }}/>
        {activity === 'fit' && <p>{CHASSIS[form.chassis].radius*2}-unit body · 24-unit opening</p>}
        {neural && !example && !loadError && <p role="status">Opening the recorded driving program…</p>}
        {loadError && neural && <p role="alert">{loadError} <button className="button" onClick={() => setRequest(n => n+1)}>Retry download</button></p>}
        {prepared.error && <p role="alert">{prepared.error}</p>}
        <details><summary>Run conditions</summary><p>{def.rule}</p><p>{field.scenarioId} · rules v1 · {driver} · {field.maxSteps} ticks per run
          {displayed && ' ('+(field.maxSteps*displayed.robot.fixedDt).toFixed(1)+' s)'}.</p>
          <p>Controller means driving program. The built-in reactive driver steers using its sensors. Neural drivers use the weights selected during training.</p></details>
      </section>}
      <section className="mission-card academy-field" aria-label="Experiment field">
        <header><div><strong>{field.title} · {displayed?.blueprint.name ?? mission.recommended.name}</strong>
          <p>{count > 1 ? 'Run '+(runIndex+1)+' of '+count+' · ' : ''}{label ?? driver}
            {owned && activity === 'fit' && displayed && ' · '+displayed.blueprint.chassis+' body · '+displayed.blueprint.motor+' motor'}</p></div>
          <div className="academy-field-status"><strong role="status" className="academy-run-state">{stage}</strong>
            {retained && !owned && <a href="#academy-result">Review result</a>}</div></header>
        <div className="academy-drive"><div className="mission-actions">
          <button ref={primary} className="button button-primary" disabled={(!setup && !owned) || saving} onClick={requestStart}>
            {desk.playing && owned ? <Pause size={15}/> : <Play size={15}/>}
            {owned ? desk.playing ? 'Pause experiment' : 'Resume experiment' : 'Run experiment'}</button>
          <label>Playback speed<select value={desk.speed} onChange={e => desk.setSpeed(Number(e.target.value))}>
            <option value={1}>1× · Real time</option><option value={4}>4×</option><option value={8}>8× · Fast</option></select></label>
          {owned && <button className="button" onClick={() => { desk.cancel(); setNotice('Run cancelled.'); }}>Cancel experiment</button>}
        </div><p className="academy-objective"><strong>{index >= field.objectives.length ? 'All targets reached' : 'Target '+(index+1)+' of '+field.objectives.length}</strong>
          {index < field.objectives.length && ' · '+field.objectives[index].label}</p></div>
        <SimulationViewport world={field.world} robots={snap ? [snap] : []} robotConfig={displayed?.robot ?? deriveDesign(mission.recommended).robot}
          selectedId={snap?.state.id ?? null} onSelect={() => {}} showSensors showTrails showLabels={false} showFootprint
          robotColors={snap && displayed ? {[snap.state.id]:FINISH_COLORS[displayed.blueprint.finish]} : {}}
          markers={field.objectives.map((o,i) => ({...o.region,label:o.id,symbol:String(i+1),status:i<index?'complete':i===index?'active':'waiting'}))}/>
        <div className="academy-readout"><span>{((active?.runner.steps ?? 0)*(displayed?.robot.fixedDt ?? 0)).toFixed(1)} s</span>
          <span>{snap?.state.energyRemaining.toFixed(1) ?? '—'} energy left</span>
          <span>{snap?.state.collisions ?? 0} contact steps</span>
          {previousPart && runIndex > 0 && <span>Previous run · {previousPart.status} in {previousPart.summary.elapsedSeconds.toFixed(1)} s</span>}</div>
        {retained && !owned && <p className="academy-field-outcome"><strong>{archive ? 'Recorded result' : 'Measured result'}</strong>
          {' · '}{retained.reports.filter(r => r.status === 'completed').length}/{retained.reports.length} runs completed
          {' · '}{archive || measured?.saveState === 'saved' ? 'Saved' : 'Unsaved'}</p>}
      </section>
      {intent && <div ref={boundary} className="mission-card academy-decision" tabIndex={-1} role="group" aria-label="Resolve earlier work">
        <h3>{unsaved ? 'Keep the measured result?' : 'End the paused run?'}</h3>
        <p>{unsaved ? activityDefinition(unsaved.outcome.activity).title+' has an unsaved result. Choose what to keep before replacing it.' : 'Starting this experiment will cancel the paused run.'}
          {unsaved && elsewhere && intent === 'start' && ' Starting this experiment will also end the paused run.'}</p>
        <div className="mission-actions">{unsaved && intent === 'start' && <button className="button button-primary" disabled={saving} onClick={() => void save('run')}>Save and run</button>}
          <button className="button" disabled={saving} onClick={discard}>{intent === 'discard' ? 'Confirm discard' : unsaved ? 'Discard and run' : 'Cancel and run'}</button>
          <button className="button" disabled={saving} onClick={() => { setIntent(null); primary.current?.focus(); }}>{unsaved ? 'Keep result' : 'Keep paused run'}</button></div></div>}
      {notice && <p role="status">{notice}</p>}
      {!archive && resultView}
    </section></div></div>;
}
