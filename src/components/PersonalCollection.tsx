import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CircuitBoard, Copy, Download, Trash2, Wrench } from 'lucide-react';
import { ACTIVITIES, activityDefinition, type AcademyOutcome, type ActivityId } from '../academy/Academy';
import { deriveDesign, type Blueprint } from '../garage/Blueprint';
import type { TrainingArtifact } from '../missionTraining/TrainingArtifact';
import { compareEvidenceVersions } from '../missions/Evidence';
import { describeRun } from '../missions/RunExplanation';
import type { MissionReport } from '../missions/MissionRunner';
import { physicalIdentity, type Origin, type RobotCard } from '../personal/LibraryData';
import type { PersonalLibrary } from '../personal/PersonalLibrary';
import { BlueprintPreview } from './BlueprintPreview';
import { DesignComparison } from './DesignComparison';
import { MissionComparisonDetails } from './MissionDebrief';
import { downloadPersonal, PersonalFiles } from './PersonalFiles';
import { PersonalReplay } from './PersonalReplay';
import './personal-garage.css';

export interface PersonalActions {
  library: PersonalLibrary;
  onAcademy: (activity?: ActivityId, outcome?: AcademyOutcome, origin?: 'local'|'imported') => void;
  onOpenController: (artifact: TrainingArtifact, origin: Origin) => void;
  onRetryAttempt: (report: MissionReport) => void;
}
const tabs = ['Robots','Controllers','Pinned runs','Milestones','Files'] as const;
type Section = typeof tabs[number];
export interface CollectionDestination { section: Section; robotId?: string; controllerId?: string; flightId?: string; compareId?: string; scope?: string }
type Confirm = { title: string; detail: string; action: string; run: () => Promise<unknown> };
const message = (e: unknown) => e instanceof Error ? e.message : 'Could not save the change. Export a copy or reload the collection.';
const originText = { local:'Measured here', imported:'Imported history', example:'Recorded example' };
function describeOrigin({origin,recordedOrigin}: {origin: Origin; recordedOrigin: Origin}) {
  if (origin !== 'imported' || recordedOrigin === 'imported') return originText[origin];
  return 'Imported history · ' + (recordedOrigin === 'example' ? 'originally a recorded example' : 'originally measured in the source Garage');
}
const describe = (b: Blueprint) => [b.chassis+' body',b.motor+' motor',b.rays+' rays',b.battery+' battery'].join(' · ');

export function PersonalCollection({ library, draft, onEdit, onAcademy, onOpenController, onRetryAttempt, destination, onLeave }: PersonalActions & {
  destination: CollectionDestination; onLeave: (destination: CollectionDestination, focusId: string) => void;
  draft: Blueprint; onEdit: (blueprint: Blueprint) => void;
}) {
  const { data, warning, pending, ready } = useSyncExternalStore(library.subscribe,library.snapshot);
  const [section,setSection] = useState<Section>(destination.section);
  const [robotId, setRobot] = useState(destination.robotId ?? data.selectedRobotId ?? '');
  const [scope, setScope] = useState(destination.scope ?? '');
  const [controllerId, setController] = useState(destination.controllerId ?? ''), [flightId,setFlight] = useState(destination.flightId ?? ''), [compareId,setCompare] = useState(destination.compareId ?? '');
  const [busy, setBusy] = useState(false), [notice,setNotice] = useState(''), [error,setError] = useState('');
  const [confirm,setConfirm] = useState<Confirm | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const tabButton = useRef<HTMLButtonElement | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current=true; return () => {live.current=false;}; },[]);
  useEffect(() => { if (confirm) dialog.current?.showModal(); },[confirm]);
  const tab = (target: Section) => { setSection(target); setError(''); setNotice(''); };
  const run = async (operation: () => Promise<unknown>, success?: string) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await operation(); if (live.current && success) setNotice(success); }
    catch (e) { if (live.current) setError(message(e)); }
    finally { if (live.current) setBusy(false); }
  };
  const robot = data.robots.find(r=>r.id===robotId) ?? data.robots.find(r=>r.id===data.selectedRobotId) ?? data.robots[0];
  const controllers = data.controllers.filter(c => !scope || c.robotId===scope);
  const flights = data.attempts.filter(a => !scope || a.robotId===scope);
  const selected = controllers.find(c => c.id===controllerId) ?? controllers[0];
  const flight = flights.find(a => a.id===flightId) ?? flights[0];
  const compared = data.attempts.find(a => a.id===compareId && a.id!==flight?.id);
  const earned = new Set(data.investigations.filter(i => i.earned).map(i=>i.activity));
  const next = ACTIVITIES.find(a => !earned.has(a.id));
  const records = section === 'Milestones' ? library.records() : [];
  const frozenRobot = (id: string) => data.robots.find(r => r.id === id)?.blueprint.name ?? 'Archived robot';
  const remember = (focusId: string) => onLeave({section,robotId:robot?.id,scope,controllerId:selected?.id,flightId:flight?.id,compareId},focusId);
  const filter = <label className="garage-field">Filter by robot<select value={scope} onChange={e => { setScope(e.target.value); setCompare(''); }}>
    <option value="">All robots</option>{data.robots.map(r=><option key={r.id} value={r.id}>{r.blueprint.name}{r.archived ? ' · archived' : ''}</option>)}</select></label>;
  return <section className="personal-collection garage-panel" aria-label="Personal collection">
    <header className="personal-intro"><div><h2 id="personal-collection-title" tabIndex={-1}>Personal collection</h2><p>Choose a robot, its driving program or a recorded run.</p></div></header>
    <nav className="personal-tabs" aria-label="Collection sections">{tabs.map(t=><button className="button" key={t} ref={section===t ? tabButton : undefined} aria-pressed={section===t} onClick={()=>tab(t)}>{t}</button>)}</nav>
    {!ready && <p role="status">Opening local collection…</p>}
    {warning && <div className="personal-recovery" role="alert"><p>{warning}</p>
      <div className="personal-actionbar">{pending && <><button className="button" onClick={()=>downloadPersonal(library.export(true),'navgenome-unsaved-garage.json')}>Export unsaved collection</button>
        <button className="button" disabled={busy} onClick={()=>void run(()=>library.retry(),'Pending changes saved.')}>Retry pending save</button></>}
        <button className="button" disabled={busy} onClick={()=>pending ? setConfirm({title:'Reload the saved collection?',detail:'Export your pending version first to keep a copy. Reload opens the last committed collection and discards this pending change. Your workshop draft stays open.',action:'Discard pending and reload',run:()=>library.reload(true)}) : void run(()=>library.reload(),'Saved collection reloaded.')}>Reload collection</button></div>
    </div>}
    {error && <p role="alert" className="garage-error">{error}</p>}
    {notice && <p role="status" className="personal-notice">{notice}</p>}
    {section === 'Robots' && <div className="personal-body">
      {!robot ? <div className="personal-empty"><Wrench/><h3>Your first robot</h3><p>Save the robot on your workbench to keep its parts and finish here.</p>
        <button className="button button-primary" disabled={busy || !ready} onClick={()=>void run(async()=>{ setRobot(await library.saveRobot(draft)); },'Robot saved.')}>Save robot</button></div> :
        <><label className="garage-field">Robot card<select value={robot.id} onChange={e=>setRobot(e.target.value)}>{data.robots.map(r=><option key={r.id} value={r.id}>{r.blueprint.name}{r.archived?' · archived':''}</option>)}</select></label>
        <RobotDetails key={robot.id + '/' + robot.currentRevision} robot={robot} cards={data.robots}
          canRemove={!robot.archived || !(data.controllers.some(c=>c.robotId===robot.id) || data.attempts.some(a=>a.robotId===robot.id))}
          onEdit={b=>void run(async()=>{await library.selectRobot(robot.id); if(live.current) onEdit(b);})}
          onClone={()=>void run(async()=>{setRobot(await library.cloneRobot(robot.id));},'Independent robot card created.')}
          onRemove={()=>setConfirm({title:'Delete robot card?',action:'Delete card',detail:'Saved runs, controllers and their recorded hardware stay available. A card with linked evidence becomes archived. Your current workshop draft stays open.',run:()=>library.deleteRobot(robot.id)})}/>
        <div className="personal-crosslinks"><button className="button" onClick={()=>{setScope(robot.id);tab('Controllers');}}>Controllers for this robot ({data.controllers.filter(c=>c.robotId===robot.id).length})</button>
          <button className="button" onClick={()=>{setScope(robot.id);tab('Pinned runs');}}>Runs for this robot ({data.attempts.filter(a=>a.robotId===robot.id).length})</button></div>
        </>}
    </div>}
    {section === 'Controllers' && <div className="personal-body">{filter}
      {!selected ? <p>No named controllers in this selection. Save a trained driving program in Mission training or open a controller file under Files.</p> : <>
        <label className="garage-field">Saved controller<select value={selected.id} onChange={e=>setController(e.target.value)}>{controllers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <div className="personal-artifact"><CircuitBoard/><div><h3>{selected.name}</h3><p>{describeOrigin(selected)} · {frozenRobot(selected.robotId)} · revision {selected.revision}</p></div></div>
        <p>{describe(selected.artifact.plan.blueprint)} · {selected.artifact.plan.robot.lidarRange} u range</p>
        <p>Network {selected.artifact.plan.architecture.inputs} → {selected.artifact.plan.architecture.hidden} → 2 · {selected.artifact.champion.genome.length} weights · selected {selected.artifact.champion.id} on {selected.artifact.plan.training[0].title} · genetic seed {selected.artifact.plan.settings.seed}.</p>
        <p>{physicalIdentity(selected.artifact.plan.blueprint)===physicalIdentity(draft) ? 'The current workshop hardware matches this controller.' : 'The workshop has different hardware. Opening this controller restores its trained robot in Mission training.'}</p>
        <div className="personal-actionbar"><button className="button button-primary" id="open-saved-controller" onClick={()=>{ remember('open-saved-controller'); onOpenController(selected.artifact,selected.origin); }}>Open controller in training</button>
          <button className="button" onClick={()=>downloadPersonal(JSON.stringify(selected.artifact),'navgenome-trained-controller.json')}><Download size={14}/> Export controller</button>
          <button className="button" onClick={()=>setConfirm({title:'Remove named controller?',detail:'Remove '+selected.name+' from the controller list. Pinned runs retain their recorded weights and training evidence.',action:'Remove controller',run:()=>library.deleteController(selected.id)})}>Remove controller</button></div>
        <ControllerName key={selected.id+'/' + selected.name} current={selected.name} disabled={busy}
          save={name=>void run(()=>library.renameController(selected.id,name),'Controller renamed.')}/>
      </>}
    </div>}
    {section === 'Pinned runs' && <div className="personal-body">{filter}
      {!flight ? <p>No pinned runs in this selection. Save a run from Missions or the Academy, or open a run file under Files.</p> : <>
        <label className="garage-field">Pinned run<select value={flight.id} onChange={e=>{setFlight(e.target.value);setCompare('');}}>{flights.map(a=><option key={a.id} value={a.id}>{a.name} · {a.report.status}</option>)}</select></label>
        <h3>{flight.name}</h3><p>{describeOrigin(flight)} · {flight.workflow} · {flight.report.deployment.mode} · recorded robot {flight.report.deployment.blueprint.name}, revision {flight.revision}</p>
        <FlightMeasurements report={flight.report}/>
        <PersonalReplay key={flight.id} report={flight.report} bookmarkTick={flight.bookmarkTick}
          onBookmark={tick=>void run(()=>library.bookmarkAttempt(flight.id,tick),'Diagnostic tick saved.')}/>
        <div className="personal-actionbar">
          <button className="button" id="retry-pinned-run" disabled={compareEvidenceVersions(flight.report,flight.report).status!=='current'} onClick={()=>{ remember('retry-pinned-run'); onRetryAttempt(flight.report); }}>Retry this run in Missions</button>
          <button className="button" onClick={()=>downloadPersonal(JSON.stringify(flight.report),'navgenome-pinned-flight.json')}>Export pinned run</button>
          <button className="button" onClick={()=>setConfirm({title:'Remove pinned run?',detail:'Remove any linked saved comparison before deleting its run. Export the run to keep a portable copy.',action:'Remove run',run:()=>library.deleteAttempt(flight.id)})}>Remove pinned run</button>
        </div>
        {flight.bookmarkTick !== undefined && <div className="personal-actionbar">
          <span>Saved diagnostic tick {flight.bookmarkTick} of {flight.report.measurements.steps}</span>
          <button className="button" disabled={busy} onClick={()=>void run(()=>library.bookmarkAttempt(flight.id,null),'Diagnostic bookmark cleared.')}>Clear saved tick</button>
        </div>}
        {data.attempts.length>1 && <div className="personal-compare"><h3>Compare measured runs</h3><label className="garage-field">Compare pinned run with<select value={compared?.id??''} onChange={e=>setCompare(e.target.value)}>
          <option value="">Select another run</option>{data.attempts.filter(a=>a.id!==flight.id).map(a=><option key={a.id} value={a.id}>{a.name} · {a.report.deployment.blueprint.name} · {a.report.status}</option>)}</select></label>
          {compared && <><p>A · {flight.name}</p><p>B · {compared.name}</p><FlightMeasurements report={compared.report}/><MissionComparisonDetails left={flight.report} right={compared.report}/></>}</div>}
      </>}
    </div>}
    {section === 'Milestones' && <div className="personal-body"><h3>Saved comparisons</h3>
      <p>{ACTIVITIES.filter(a=>a.kind==='lesson' && earned.has(a.id)).length} of 5 lessons · {ACTIVITIES.filter(a=>a.kind==='challenge' && earned.has(a.id)).length} of 3 challenges earned here.</p>
      {next && <button className="button" id="next-collection-activity" onClick={()=>{remember('next-collection-activity');onAcademy(next.id);}}>Try {next.title}</button>}
      {data.investigations.map(i=><div className="personal-row" key={i.id}><div><strong>{activityDefinition(i.activity).title}</strong><p>{i.earned?'Earned here':describeOrigin(i)+' · saved comparison'} · {i.attemptIds.length} recorded runs · rules v{i.rulesVersion}</p></div>
        <button className="button" id={'open-comparison-'+i.id} onClick={()=>{try{const outcome=library.outcome(i.id); remember('open-comparison-'+i.id); onAcademy(i.activity,outcome,i.origin==='local'?'local':'imported');}catch(e){setError(message(e));}}}>Open saved comparison</button>
        <button className="button" onClick={()=>setConfirm({title:'Remove comparison?',detail:'Its runs stay pinned. If this is your last qualifying comparison, removing it also removes the milestone.',action:'Remove comparison',run:()=>library.deleteInvestigation(i.id)})}>Remove comparison</button></div>)}
      <h3>Personal challenge records</h3>
      {records.length ? records.map(({investigation,attempt,eligible})=><div className="personal-row" key={investigation.id}><div><strong>{activityDefinition(investigation.activity).title} · {attempt.report.summary.score} points</strong>
        <p>{attempt.report.deployment.blueprint.name} · {eligible} eligible result{eligible===1?'':'s'} · {attempt.report.deployment.plan.scenarioId} · {attempt.report.coreEngine} · {attempt.report.deployment.plan.maxSteps} ticks · {attempt.report.deployment.plan.energyLimit??'pack'} EU limit · {attempt.report.deployment.mode} {attempt.report.deployment.controller.kind} · challenge v{investigation.rulesVersion}</p></div>
        <button className="button" onClick={()=>{setFlight(attempt.id);setScope('');tab('Pinned runs');}}>Open record run</button></div>) : <p>Complete a challenge under its frozen rules to set a personal record.</p>}
    </div>}
    {section === 'Files' && <PersonalFiles library={library}/>}
    <dialog ref={dialog} className="benchmark-leave" aria-labelledby="personal-change-title" onClose={()=>{setConfirm(null); if(!document.activeElement || document.activeElement===document.body) tabButton.current?.focus();}}>
      <h2 id="personal-change-title">{confirm?.title}</h2><p>{confirm?.detail}</p><div className="personal-actionbar"><button className="button" autoFocus onClick={()=>dialog.current?.close()}>Keep current work</button>
        <button className="button" disabled={busy} onClick={()=>{if(confirm) void run(confirm.run,'Collection updated.');dialog.current?.close();}}>{confirm?.action}</button></div>
    </dialog>
  </section>;
}

function ControllerName({ current, disabled, save }: { current:string; disabled:boolean; save:(name:string)=>void }) {
  const [name,setName] = useState(current);
  return <details><summary>Change controller name</summary><div className="personal-actionbar">
    <label className="garage-field">Controller display name<input value={name} maxLength={64} onChange={e=>setName(e.target.value)}/></label>
    <button className="button" disabled={disabled || !name.trim() || current===name.trim()} onClick={()=>save(name)}>Save controller name</button>
  </div></details>;
}

function RobotDetails({ robot, cards, canRemove, onEdit, onClone, onRemove }: { robot: RobotCard; cards: RobotCard[]; canRemove:boolean; onEdit:(b:Blueprint)=>void;onClone:()=>void;onRemove:()=>void }) {
  const [index,setIndex] = useState(robot.currentRevision-1);
  const b = robot.revisions[index], hardware = deriveDesign(b).robot;
  return <div className="personal-robot">
    <div className="personal-diagram"><BlueprintPreview design={{...b,finish:robot.blueprint.finish}}/></div>
    <div className="personal-robot-copy"><h3>{robot.blueprint.name}</h3><p>{robot.archived?'Archived robot':'Active robot'} · current revision {robot.currentRevision}</p>
      <label className="garage-field">Hardware revision<select value={index} onChange={e=>setIndex(Number(e.target.value))}>{robot.revisions.map((r,i)=><option key={i} value={i}>Revision {i+1} · {r.chassis} · {r.motor}</option>)}</select></label>
      <p>{describe(b)} · {2*hardware.radius} u footprint · {hardware.batteryCapacity} EU · {b.range} u scanner range, {b.fov}° fan.</p>
      <div className="personal-actionbar">{!robot.archived && <button className="button button-primary" onClick={()=>onEdit({...b,id:robot.blueprint.id,name:robot.blueprint.name,finish:robot.blueprint.finish})}><Wrench size={14}/> Edit in workshop</button>}
        <button className="button" onClick={onClone}><Copy size={14}/> Clone robot card</button>
        {canRemove && <button className="button" onClick={onRemove}><Trash2 size={14}/> {robot.archived?'Remove archived card':'Delete robot card'}</button>}</div>
      <DesignComparison cards={cards} robot={robot} index={index}/>
    </div>
  </div>;
}

function FlightMeasurements({ report }: { report: MissionReport }) {
  const { measurements:m, summary:s, deployment:d }=report;
  return <div className="personal-measured"><strong>{d.plan.title}</strong><p>{describeRun(report)}</p>
    <p>{m.energyUsed.toFixed(2)} energy units used · {describe(d.blueprint)}</p>
    <details><summary>Recorded conditions and events</summary>
      <p>{report.status} · {report.reason} · {d.plan.scenarioId} · {report.coreEngine} · {d.controller.kind} · {d.mode}</p>
      <p>{s.completedObjectives}/{s.totalObjectives} objectives · {m.steps} ticks · {m.collisions} contact steps · {m.distanceTraveled.toFixed(2)} u traveled</p>
      <ol>{report.events.map((e,i)=><li key={i}>{e.kind} · {e.objectiveId??'mission'} · tick {e.tick}</li>)}</ol>{!report.events.length && <p>No objective completed.</p>}</details></div>;
}
