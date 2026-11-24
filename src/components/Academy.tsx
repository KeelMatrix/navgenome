import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { BookOpen, Check, Flag, Pause, Play, Save } from 'lucide-react';
import { ACTIVITIES, AcademySession, academyEarned, activityDefinition, prepareAcademy,
  type AcademyOptions, type AcademyOutcome, type ActivityId, type LiveAcademyOutcome } from '../academy/Academy';
import { academyFile } from '../academy/AcademyEvidence';
import { downloadJson } from '../experiments/ExperimentStorage';
import { CHASSIS, deriveDesign, type Blueprint } from '../garage/Blueprint';
import { MAX_TRAINING_ARTIFACT_BYTES, parseTrainingArtifact, type TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { MissionRunner } from '../missions/MissionRunner';
import { createMissionPlan, type MissionPlan } from '../missions/Plan';
import { FINISH_COLORS } from './BlueprintPreview';
import { AcademyResults } from './AcademyResults';
import { SimulationViewport } from './SimulationViewport';
import './Academy.css';

export interface AcademyProps {
  draft:Blueprint; initialActivity?:ActivityId; completed:readonly ActivityId[]; onGarage:()=>void;
  savedOutcome?:AcademyOutcome | null;
  onSave:(outcome:LiveAcademyOutcome)=>Promise<unknown>;
  onInspect?:(tasks:readonly MissionPlan[])=>void;
}
export function Academy(props:AcademyProps) {
  const [selected,setSelected]=useState(props.savedOutcome?.activity ?? props.initialActivity ?? 'fit');
  const [visit,refresh]=useReducer(n=>n+1,0);
  const [archived,setArchived]=useState(props.savedOutcome ?? null);
  function choose(id:ActivityId) { setSelected(id); setArchived(null); refresh(); }
  return <div className="missions academy"><header className="mission-heading"><div>
    <span className="mission-kicker"><BookOpen size={15}/> Engineering workshop</span><h1>Robotics Academy</h1></div>
    <button className="button" onClick={props.onGarage}>Back to Garage</button></header>
    <div className="academy-layout"><nav className="mission-card academy-navigation" aria-label="Academy activities">
      {(['lesson','challenge'] as const).map(kind=><div key={kind}><h2>{kind==='lesson' ? 'Lessons' : 'Engineering challenges'}</h2>
        {ACTIVITIES.filter(a=>a.kind===kind).map(a=><button key={a.id} className={a.id===selected ? 'chosen' : ''} aria-label={a.title}
          aria-pressed={a.id===selected} onClick={()=>choose(a.id)}>{kind==='lesson'?<BookOpen size={15}/>:<Flag size={15}/>}
          <span>{a.title}</span>{props.completed.includes(a.id)&& <Check size={15} aria-label="Earned locally"/>}</button>)}</div>)}
    </nav>
    <AcademyTrial key={visit} {...props} activity={selected} archived={archived}/></div>
  </div>;
}

type State='ready'|'running'|'paused'|'finished'|'cancelled';
function AcademyTrial({activity,archived,draft,onSave,onInspect,completed}:AcademyProps & {activity:ActivityId; archived:AcademyOutcome|null}) {
  const def=activityDefinition(activity);
  const mission=useMemo(()=>createMissionPlan(def.mission),[def]);
  const neural=activity==='generalization'||activity==='mutation';
  const [state,setState]=useState<State>('ready');
  const archivedDesign = archived?.reports[0].deployment.blueprint;
  const [options,setOptions]=useState<AcademyOptions>(() => {
    if(!archived) return {};
    const second=archived.reports[1]?.deployment;
    const parent=archived.reports[0].deployment.controller;
    return { chassis:archivedDesign?.chassis,fan:activity==='scan'?second.blueprint.fov as AcademyOptions['fan']:undefined,
      motor:activity==='power'?second.blueprint.motor as AcademyOptions['motor']:undefined,
      evaluationCase:activity==='generalization'&&parent.kind==='neural'?parent.training?.plan.evaluation.findIndex(p=>p.scenarioId===second.plan.scenarioId):undefined };
  });
  const [draftSource,setDraftSource]=useState<'recommended'|'draft'|'recorded'>(archivedDesign?'recorded':'recommended');
  const [energyPart,setEnergyPart]=useState<Blueprint['battery']|'selected'>('selected');
  const [motorPart,setMotorPart]=useState<Blueprint['motor']|'selected'>('selected');
  const [seedText,setSeedText]=useState(String(archived?.mutationSeed??7));
  const [example,setExample]=useState<TrainingArtifact|null>(null);
  const [request,fetchAgain]=useReducer(n=>n+1,0);
  const [error,setError]=useState(''),[loadError,setLoadError]=useState('');
  const [result,setResult]=useState<AcademyOutcome|null>(archived),[persisted,setPersisted]=useState(!!archived);
  const [saving,setSaving]=useState(false);
  const [,paint]=useReducer(n=>n+1,0);
  const job=useRef<AcademySession|null>(null), life=useRef(0);
  const inspect=useRef(onInspect); inspect.current=onInspect;
  const locked=state==='running'||state==='paused'||saving;
  const showingArchive=!!archived && result===archived;
  const source=draftSource==='recorded'&&archivedDesign?archivedDesign:draftSource==='recommended'?mission.recommended:draft;
  const params=useMemo(()=>{
    if (neural && !example) return { setup:null, error:'' };
    try {
      const design={...source,battery:energyPart==='selected'?source.battery:energyPart,motor:motorPart==='selected'?source.motor:motorPart};
      const seed=/^\d{1,10}$/.test(seedText)?Number(seedText):Number.NaN;
      return {setup:prepareAcademy(activity,{...options,example:example??undefined,mutationSeed:seed,design}),error:''};
    } catch(e) {return {setup:null,error:e instanceof Error?e.message:'Could not prepare this experiment.'};}
  },[activity,source,energyPart,motorPart,options,example,neural,seedText]);
  useEffect(()=>{
    if(!neural || showingArchive) return;
    const abort=new AbortController();
    setLoadError('');
    void (async()=>{
      const response=await fetch(import.meta.env.BASE_URL+'examples/floodplain-training.json',{signal:abort.signal});
      if(!response.ok) throw new Error('Recorded controller unavailable. Retry the download or choose a hardware lesson.');
      const length=Number(response.headers.get('Content-Length'));
      if(length>MAX_TRAINING_ARTIFACT_BYTES) throw new Error('Recorded controller exceeds the supported size.');
      const text=await response.text();
      if(!abort.signal.aborted) setExample(parseTrainingArtifact(text));
    })().catch(e=>{if(!abort.signal.aborted)setLoadError(e instanceof Error?e.message:'Could not load the recorded controller.');});
    return ()=>abort.abort();
  },[neural,showingArchive,request]);
  useEffect(()=>{
    const plans=showingArchive?archived!.reports.map(r=>r.deployment.plan):params.setup?.flights.map(f=>f.deployment.plan);
    if(plans) inspect.current?.(plans);
  },[showingArchive,archived,params]);
  useEffect(()=>()=>{ life.current++; job.current?.cancel(); },[]);
  useEffect(()=>{
    if(state!=='running'||!job.current)return;
    const active=job.current;
    let frame=0,alive=true;
    function advance() {
      if(!alive||active!==job.current)return;
      if(document.hidden){setState('paused');return;}
      try {
        active.advance(16);
        if(active.result){setResult(active.result);setState('finished');}
        else {paint();frame=requestAnimationFrame(advance);}
      }catch(e){active.cancel();setState('cancelled');setError(e instanceof Error?e.message:'Flight stopped. Retry the experiment.');}
    }
    const visibility=()=>{if(document.hidden)setState('paused');};
    frame=requestAnimationFrame(advance);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{alive=false;cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',visibility);};
  },[state]);
  const previewDeployment=showingArchive?archived!.reports[0].deployment:params.setup?.flights[0].deployment;
  const spawn=useMemo(()=>previewDeployment?new MissionRunner(previewDeployment).snapshot():null,[previewDeployment]);
  const active=job.current,shown=active?.runner.deployment??previewDeployment;
  const snap=active?.runner.snapshot()??spawn,index=active?.runner.progress.index??0;
  const field=shown?.plan??mission;
  function clear() {life.current++;job.current?.cancel();job.current=null;setResult(null);setState('ready');setPersisted(false);setError('');}
  function start() {if(!params.setup)return;clear();job.current=new AcademySession(params.setup);setState('running');}
  async function save() {
    if(!job.current?.result || saving)return;
    const token=life.current;
    setSaving(true);setError('');
    try{await onSave(job.current.result);if(token===life.current)setPersisted(true);}
    catch(e){if(token===life.current)setError(e instanceof Error?e.message:'Save failed. Export this investigation and retry.');}
    finally{if(token===life.current)setSaving(false);}
  }
  return <section className="academy-trial" aria-label={def.title+' experiment'}>
    <header className="mission-card academy-brief"><div><span className="mission-kicker">{def.kind==='lesson'?'Lesson':'Engineering challenge'} · rules v1</span>
      <h2>{def.title}</h2></div>{completed.includes(activity)&&<span className="academy-earned"><Check size={14}/> Earned locally</span>}
      <p className="academy-question">{def.question}</p><p>{def.rule}</p></header>
    <section className="mission-card academy-field" aria-label="Experiment field"><header><div><h3>{field.title}</h3>
      <span>{field.scenarioId} · {shown?.blueprint.name??'Preflight'}</span></div>
      <strong role="status">{showingArchive?'Frozen start':state==='running'?'Flying':state==='paused'?'Paused':state==='finished'?'Finished':state==='cancelled'?'Cancelled':'Preflight'}</strong></header>
      <SimulationViewport world={field.world} robots={snap?[snap]:[]} robotConfig={shown?.robot??deriveDesign(mission.recommended).robot}
        selectedId={snap?.state.id??null} onSelect={()=>{}} showSensors showTrails showLabels={false} showFootprint
        robotColors={snap&&shown?{[snap.state.id]:FINISH_COLORS[shown.blueprint.finish]}:{}}
        markers={field.objectives.map((o,i)=>({...o.region,label:o.id,symbol:String(i+1),status:i<index?'complete':i===index?'active':'waiting'}))}/>
      <p>{active?active.setup.flights[active.flightIndex].label:'Starting position'} · tick {active?.runner.steps??0} / {field.maxSteps}
        {active && ' · '+index+'/'+field.objectives.length+' objectives · '+snap!.state.energyRemaining.toFixed(2)+' EU left'}</p>
    </section>
    {!showingArchive && <section className="mission-card academy-controls"><h3>Experiment setup</h3>
      <div className="academy-fields">
        {activity==='fit'&&<label>Trial chassis<select disabled={locked} value={options.chassis??'compact'} onChange={e=>{clear();setOptions({...options,chassis:e.target.value as Blueprint['chassis']});}}>
          {Object.entries(CHASSIS).map(([key,c])=><option key={key} value={key}>{key} · {2*c.radius} units wide</option>)}</select></label>}
        {activity==='scan'&&<label>Test scanner fan<select disabled={locked} value={options.fan??270} onChange={e=>{clear();setOptions({...options,fan:Number(e.target.value) as 180|270|360});}}>
          {[180,270,360].map(f=><option key={f}>{f}</option>)}</select></label>}
        {activity==='power'&&<label>Test motor<select disabled={locked} value={options.motor??'sprint'} onChange={e=>{clear();setOptions({...options,motor:e.target.value as 'balanced'|'sprint'});}}>
          <option>balanced</option><option>sprint</option></select></label>}
        {activity==='mutation'&&<label>Mutation seed<input type="number" disabled={locked} value={seedText} min={0} max={4294967295} onChange={e=>{clear();setSeedText(e.target.value);}}/></label>}
        {activity==='generalization'&&<label>Published evaluation field<select disabled={locked} value={options.evaluationCase??1} onChange={e=>{clear();setOptions({...options,evaluationCase:Number(e.target.value)});}}>
          {example?.plan.evaluation.map((p,i)=><option value={i} key={p.scenarioId}>{p.scenarioId}</option>)}</select></label>}
        {def.kind==='challenge'&&<><label>Challenge robot<select disabled={locked} value={draftSource} onChange={e=>{clear();setDraftSource(e.target.value as typeof draftSource);setEnergyPart('selected');setMotorPart('selected');}}>
          {archivedDesign&&<option value="recorded">{archivedDesign.name} · recorded revision</option>}
          <option value="recommended">{mission.recommended.name} · recommended</option><option value="draft">{draft.name} · Garage draft</option></select></label>
          <label>Trial battery<select disabled={locked} value={energyPart} onChange={e=>{clear();setEnergyPart(e.target.value as typeof energyPart);}}><option value="selected">Fitted · {source.battery}</option>
            {['light','standard','extended'].map(b=><option key={b}>{b}</option>)}</select></label>
          <label>Trial motor<select disabled={locked} value={motorPart} onChange={e=>{clear();setMotorPart(e.target.value as typeof motorPart);}}><option value="selected">Fitted · {source.motor}</option>
            {['eco','balanced','sprint'].map(m=><option key={m}>{m}</option>)}</select></label></>}
      </div>
      {activity==='fit'&&<p>Opening 24 u · trial body {CHASSIS[options.chassis??'compact'].radius*2} u wide. Clearance checks every required leg for this body.</p>}
      {neural&&!example&&!loadError&&<p role="status">Loading recorded seed-1 Floodplain controller…</p>}
      {loadError&&<p role="alert">{loadError} <button className="button" onClick={fetchAgain}>Reload teaching controller</button></p>}
      {params.error&&<p role="alert">{params.error}</p>}
      {params.setup&&<p>{params.setup.flights.length} autonomous {params.setup.flights.length===1?'flight':'flights'} · up to {params.setup.flights.reduce((s,f)=>s+f.deployment.plan.maxSteps,0).toLocaleString()} physics ticks · {neural?'serialized neural weights':'sensor-only reactive controller'}.</p>}
      <div className="mission-actions">
        <button className="button button-primary" disabled={!params.setup||saving} onClick={state==='running'?()=>setState('paused'):state==='paused'?()=>setState('running'):start}>
          {state==='running'?<Pause size={15}/>:<Play size={15}/>}
          {state==='running'?'Pause experiment':state==='paused'?'Resume experiment':result||state==='cancelled'?'Retry experiment':'Run experiment'}</button>
        {(state==='running'||state==='paused')&&<button className="button" onClick={()=>{job.current?.cancel();setState('cancelled');}}>Cancel experiment</button>}
      </div>{state==='cancelled'&&<p>Trial stopped. Completed evidence requires finishing this experiment.</p>}
    </section>}
    {result&&<><AcademyResults outcome={result} observed={active?.observations} archived={showingArchive}/>
      <section className="mission-card academy-save"><p>{showingArchive?'Retained flight measurements. Replaying these flights preserves the original record.':persisted?
        'Investigation saved in Personal Garage.':academyEarned(result)?'Target met. Save the investigation to retain its flights and local milestone.':'Save this attempt to revisit its unfinished objective or try another design.'}</p>
      <div className="mission-actions">{showingArchive?<button className="button button-primary" onClick={clear}>Set up another experiment</button>:
        <button className="button button-primary" disabled={persisted||saving} onClick={()=>void save()}><Save size={14}/>{saving?'Saving investigation…':persisted?'Investigation saved':'Save investigation'}</button>}
        <button className="button" onClick={()=>downloadJson(academyFile(result),'academy-'+activity+'.json')}>Export investigation</button></div></section></>}
    {error&&<p className="mission-warning" role="alert">{error}</p>}
  </section>;
}
