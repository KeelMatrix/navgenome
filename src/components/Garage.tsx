import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { ArrowDownRight, ArrowUpRight, BatteryCharging, Blocks, Check, ChevronDown, CircleDot, Copy, Download, FolderOpen, Gauge, Paintbrush, PencilRuler, Radar, Save, Trash2, Upload } from 'lucide-react';
import { downloadJson } from '../experiments/ExperimentStorage';
import { energyRate } from '../core/Energy';
import { cloneBlueprint, deriveDesign, MAX_BLUEPRINT_BYTES, parseBlueprint, STARTERS, validateBlueprint, type Blueprint } from '../garage/Blueprint';
import { BlueprintShelf } from '../garage/BlueprintStorage';
import { BlueprintPreview, FINISH_COLORS } from './BlueprintPreview';
import { TestYard } from './TestYard';
import { PersonalCollection, type CollectionDestination, type PersonalActions } from './PersonalCollection';
import { GarageHomeBar, type AcademyReturn } from './GarageHomeBar';
import { same } from '../personal/LibraryData';
import './garage.css';

export interface GarageReturn { focusId: string; collection?: CollectionDestination }
interface Props extends PersonalActions { returnTo: RefObject<GarageReturn | null>; academyReturn?: AcademyReturn; draft: Blueprint; onDraftChange: (next: Blueprint) => void; onUseDesign: (bp: Blueprint) => void; onMissions: () => void; onTraining: () => void }
type Choice = 'chassis' | 'wheelbase' | 'motor' | 'rays' | 'range' | 'fov' | 'battery' | 'finish';
const starterNotes = ['Small footprint for tight passages.', 'A broad fan for spotting obstacles.', 'Extra capacity for longer routes.'];
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Operation failed.';
function ComponentChoice<K extends Choice>({ label, field, options, draft, change, suffix = '' }: {
  label: string; field: K; options: readonly Blueprint[K][]; draft: Blueprint; change: (next: Blueprint) => void; suffix?: string;
}) {
  return <label className="garage-field">{label}<select value={draft[field]} onChange={e => {
    const value = options.find(choice => String(choice) === e.target.value);
    if (value !== undefined) change({ ...draft, [field]: value });
  }}>{options.map(value => <option key={value} value={value}>{typeof value === 'string' ? value[0]!.toUpperCase() + value.slice(1) : value}{suffix}</option>)}</select></label>;
}

export function Garage({ draft, onDraftChange, onUseDesign, onMissions, onTraining, returnTo, academyReturn, ...personal }: Props) {
  const [collection,setCollection] = useState<CollectionDestination | null>(()=>returnTo.current?.collection ?? null);
  const collectionTrigger = useRef('open-personal-collection');
  const focusAfterSwitch = useRef('');
  const [savingRobot,setSavingRobot] = useState(false);
  const [saveFeedback,setSaveFeedback] = useState<{sequence:number; text:string; error:boolean} | null>(null);
  const personalState = useSyncExternalStore(personal.library.subscribe,personal.library.snapshot);
  const [notice, setNotice] = useState({ text: '', error: false, library: false });
  const [saved, setSaved] = useState<Blueprint[]>([]);
  const [shelf] = useState(() => new BlueprintShelf());
  const [writing, setWriting] = useState(false);
  const [savedId, setSavedId] = useState('');
  const [nameEdit, setNameEdit] = useState<{ id: string; value: string } | null>(null);
  const name = nameEdit?.id === draft.id ? nameEdit.value : draft.name;
  const namedDraft = (design: Blueprint) => validateBlueprint({ ...design, name });
  const [previewFan, setPreviewFan] = useState(true);
  const [previewFootprint, setPreviewFootprint] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<Blueprint | null>(null);
  const confirmDelete = useRef<HTMLDialogElement>(null);
  const pauseTest = useRef<(() => void) | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const showCollection = (collection: Blueprint[], preferred = '') => {
    setSaved(collection);
    setSavedId(collection.find(item=>item.id === preferred)?.id ?? collection[0]?.id ?? '');
  };
  useEffect(() => {
    try { showCollection(shelf.reload()); } catch(error) { setNotice({ text: errorText(error), error:true, library:true }); }
    return () => { sequence.current++; };
  }, [shelf]);
  useEffect(()=>{if (deleteTarget) confirmDelete.current?.showModal();},[deleteTarget]);
  // Restore focus before the workshop accepts input so a late focus change cannot interrupt a rename.
  useLayoutEffect(()=>{
    if (!focusAfterSwitch.current) return;
    (document.getElementById(focusAfterSwitch.current) ?? document.getElementById('workshop-title'))?.focus();
    focusAfterSwitch.current = '';
  },[collection]);
  const openCollection = (destination: CollectionDestination, triggerId: string) => {
    pauseTest.current?.(); sequence.current++;
    collectionTrigger.current = triggerId;
    focusAfterSwitch.current = 'personal-collection-title';
    setCollection(destination);
  };
  const closeCollection = (focusId: string) => {
    focusAfterSwitch.current = focusId;
    setCollection(null);
  };
  const msg = (text: string, error = false, library = false) => setNotice({ text, error, library });
  const localMsg = (text: string, error = false) => msg(text,error,true);
  const write = async (deletion?: Blueprint) => {
    if (writing) return;
    setWriting(true);
    try {
      const items = deletion ? await shelf.remove(deletion.id) : await shelf.save(namedDraft(draft));
      showCollection(items, draft.id);
      localMsg(deletion ? 'Deleted ' + deletion.name + '.' : 'Saved ' + name.trim() + ' in this browser.');
    } catch (error) { localMsg(errorText(error), true); }
    finally { setWriting(false); }
  };
  const update = (next: Blueprint) => {
    sequence.current++;
    try { const valid = namedDraft(next); deriveDesign(valid); onDraftChange(valid); msg(''); }
    catch (error) { msg(errorText(error), true); }
  };
  const commitName = () => {
    const candidate = name.trim();
    if (candidate !== draft.name) {
      try { const valid = namedDraft(draft); sequence.current++; onDraftChange(valid); }
      catch (error) { msg(errorText(error),true); }
    }
    setNameEdit(null);
  };
  const replace = (next: Blueprint, message: string, library = false) => { sequence.current++; onDraftChange({ ...next }); setNameEdit(null); msg(message,false,library); };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    const current = ++sequence.current;
    try {
      if (file.size > MAX_BLUEPRINT_BYTES) throw new Error('Blueprint exceeds the 8 KiB file limit.');
      const bp = parseBlueprint(await file.text());
      if (current === sequence.current) replace(bp, `Opened ${bp.name}. Save it to keep a local copy.`,true);
    } catch (error) { if (current === sequence.current) localMsg(errorText(error),true); }
  };
  const {robot, cost, budget} = deriveDesign(draft);
  const existing = personalState.data.robots.find(r=>r.id===draft.id && !r.archived);
  const matchesSaved = existing && same(existing.blueprint,draft) && name.trim() === draft.name;
  const chosen = saved.find(item=>item.id === savedId);
  const choice = {draft,change:update};
  const saveRobot = async () => {
    if (savingRobot) return;
    const savedSequence = sequence.current;
    setSavingRobot(true);
    try {
      const design = namedDraft(draft);
      const id = await personal.library.saveRobot(design);
      const card = personal.library.data.robots.find(r=>r.id===id);
      setSaveFeedback({sequence:savedSequence,text:'Saved '+design.name+' · hardware revision '+card?.currentRevision+'.',error:false});
    } catch (error) { setSaveFeedback({sequence:savedSequence,text:errorText(error),error:true}); }
    finally { setSavingRobot(false); }
  };
  return <div className="garage">
    <header className="garage-heading"><h1 id="workshop-title" tabIndex={-1}>Robot garage</h1>
      {collection ? <button className="button" onClick={()=>closeCollection(collectionTrigger.current)}>Return to workshop</button> :
        <button id="open-personal-collection" className="button" onClick={()=>openCollection({section:'Robots'},'open-personal-collection')}><FolderOpen size={15}/> Open personal collection</button>}
    </header>
    {collection && <PersonalCollection {...personal} destination={collection} onLeave={(destination, focusId)=>{returnTo.current={collection:destination,focusId};}} draft={draft}
      onEdit={b=>{replace(b,'Opened '+b.name+' in the workshop.');closeCollection('workshop-title');}}/>}
    <div hidden={!!collection}>
    {!collection && <GarageHomeBar library={personal.library} academyReturn={academyReturn && {...academyReturn, open:()=>{
      returnTo.current={focusId:'garage-open-experiment'}; academyReturn.open();
    }}} onAcademy={(activity,savedId)=>{
      returnTo.current={focusId:savedId?'garage-recent-comparison':'garage-next-activity'};
      personal.onAcademy(activity,savedId);
    }} onOpen={openCollection}/>}
    {personalState.warning && !collection && <p className="garage-error" role="alert">Your saved work needs attention. Open your personal collection to recover or export it.</p>}
    <div className="garage-build-heading"><h2>Your workbench</h2><p>Choose a starter or adjust your current robot below.</p></div>
    <div className="garage-starters" role="group" aria-label="Starter designs">{STARTERS.map((bp,i) => <button type="button" key={bp.id} className="garage-starter" aria-pressed={draft.id === bp.id} onClick={()=>replace(bp,`${bp.name} loaded into the workshop.`)}>
      <span className="garage-starter-icon" style={{background: FINISH_COLORS[bp.finish]+'12'}}><BlueprintPreview design={bp} miniature/></span>
      <span><strong>{bp.name}</strong><small>{starterNotes[i]}</small></span>{draft.id === bp.id && <Check size={16}/>}</button>)}</div>
    {notice.text && !notice.library && <div className={`garage-message ${notice.error?'garage-error':''}`} role={notice.error ? 'alert':'status'}>{notice.text}</div>}
    <div className="garage-bench">
      <section className="garage-panel garage-preview" aria-label="Live design preview">
        <div className="garage-preview-head"><span className="garage-kicker"><PencilRuler size={15}/> {matchesSaved?'Saved robot · revision '+existing.currentRevision:'Current draft'}</span><h2>{name.trim() || draft.name}</h2></div>
        <div className="garage-drawing"><BlueprintPreview design={draft} fan={previewFan} footprint={previewFootprint}/>
          <div className="garage-ruler"><span/><small>Body Ø {robot.radius*2} u</small></div><div className="garage-schematic">Schematic · true ray range in test yard</div></div>
        <div className="garage-preview-options">
          <label><input type="checkbox" checked={previewFan} onChange={e=>setPreviewFan(e.target.checked)}/> Scanner fan</label>
          <label><input type="checkbox" checked={previewFootprint} onChange={e=>setPreviewFootprint(e.target.checked)}/> Footprint ring</label>
          <label className="garage-finish"><Paintbrush size={13}/> <select aria-label="Cosmetic finish" value={draft.finish} onChange={e=>update({...draft,finish:e.target.value as Blueprint['finish']})}>
            <option value="amber">Amber</option><option value="teal">Teal</option><option value="indigo">Indigo</option></select></label>
        </div>
        <div className="garage-budget"><div><span><Blocks size={14}/> Component budget</span><strong>{cost} <small>/ {budget} credits</small></strong></div><meter min={0} max={budget} value={cost} aria-label="Component budget used"/><p>{budget-cost} credits available for changes.</p></div>
      </section>
      <section className="garage-panel garage-parts"><div className="garage-parts-heading"><h2>Components</h2><span>Draft configuration</span></div>
        <div className="garage-part"><div className="garage-part-desc"><CircleDot size={17}/><span><b>Chassis</b><small>A smaller disk fits tighter gaps.</small></span></div>
          <div className="garage-choices"><ComponentChoice {...choice} field="chassis" label="Body size" options={['compact','standard','wide']}/><ComponentChoice {...choice} field="wheelbase" label="Wheelbase" options={[14,18,24]} suffix=" u"/></div></div>
        <div className="garage-part"><div className="garage-part-desc"><Gauge size={17}/><span><b>Drive</b><small>Faster motors draw more power under load.</small></span></div>
          <ComponentChoice {...choice} field="motor" label="Motor profile" options={['eco','balanced','sprint']}/></div>
        <div className="garage-part"><div className="garage-part-desc"><Radar size={17}/><span><b>Scanner</b><small>More coverage costs sensing energy.</small></span></div>
          <div className="garage-choices"><ComponentChoice {...choice} field="rays" label="Rays" options={[5,9,15]}/><ComponentChoice {...choice} field="range" label="Range" options={[90,150,210]} suffix=" u"/><ComponentChoice {...choice} field="fov" label="Fan angle" options={[90,180,270,360]} suffix="°"/></div></div>
        <div className="garage-part"><div className="garage-part-desc"><BatteryCharging size={17}/><span><b>Battery</b><small>Extra capacity uses build credits.</small></span></div>
          <ComponentChoice {...choice} field="battery" label="Battery pack" options={['light','standard','extended']}/></div>
        <details className="garage-details"><summary>Engineering details <ChevronDown size={14}/></summary>
          <p>Collision radius {robot.radius} u. Wheelbase {robot.wheelbase} u. Top speed {robot.maxWheelSpeed} u/s. Turn limit {robot.maxAngularSpeed} rad/s.</p>
          <p>Battery {robot.batteryCapacity} energy units (EU). Idle draw {energyRate(robot,0,0).toFixed(3)} EU/s. Full wheel effort {energyRate(robot,1,1).toFixed(3)} EU/s, including when blocked.</p>
          <p>One center scanner casts {robot.lidarCount} rays. A shorter wheelbase turns more sharply until the motor limit. The simulation models no battery mass or inertia. Paint changes appearance only.</p>
        </details>
      </section>
    </div>
    <div className="personal-save-draft garage-panel"><div><strong>{matchesSaved?'Saved in your garage':'Keep this design'}</strong><p>{matchesSaved?'This draft matches saved revision '+existing.currentRevision+'.':existing?'Save your edits to '+existing.blueprint.name+'. Earlier runs keep the robot that made them.':'Save your robot here to keep its parts, controllers and runs together.'}</p></div>
      <label className="garage-field">Robot name<input maxLength={48} value={name} onChange={e=>setNameEdit({id:draft.id,value:e.target.value})} onBlur={commitName} onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}/></label>
      <button className="button button-primary" disabled={savingRobot || !personalState.ready} onClick={()=>void saveRobot()}><Save size={15}/> {savingRobot?'Saving…':'Save robot'}</button>
      {saveFeedback?.sequence===sequence.current && <div className={'garage-save-feedback'+(saveFeedback.error?' garage-error':'')} role={saveFeedback.error?'alert':'status'}>{saveFeedback.text}
        {saveFeedback.error && personalState.warning && <button className="button" id="garage-save-recovery" onClick={()=>openCollection({section:'Robots'},'garage-save-recovery')}>Open save recovery</button>}
      </div>}
    </div>
    <div className="garage-draft-actions"><a className="button" href="#garage-yard">Go to test yard <ArrowDownRight size={15}/></a>
      <button className="button" onClick={onMissions}>Choose rescue mission <ArrowUpRight size={15}/></button><button className="button" onClick={onTraining}>Train this robot</button></div>
    <TestYard draft={draft} pauseRef={pauseTest}/>
    <details className="garage-panel garage-library"><summary><FolderOpen size={16}/> Blueprint files and shelf</summary>
      <p>Open or export a parts-only file here. To keep a shelf design with your runs, open it in the workshop and choose Save robot. The separate shelf holds 12 blueprints within 8 KiB.</p>
      <div className="garage-library-row">
        <button className="button" disabled={writing} onClick={()=>void write()}><Save size={15}/> Save blueprint</button>
        <button className="button" onClick={()=>{try {const copy=cloneBlueprint(draft);replace(copy,`Editing ${copy.name}. Save to add it to your collection.`,true);}catch(error){localMsg(errorText(error),true);}}}><Copy size={15}/> Clone design</button>
        <button className="button" onClick={()=>downloadJson(draft,`navgenome-blueprint-${draft.id}.json`)}><Download size={15}/> Export JSON</button>
        <button className="button" onClick={()=>{pauseTest.current?.();fileInput.current?.click();}}><Upload size={15}/> Import blueprint</button>
        <input type="file" ref={fileInput} accept=".json,application/json" aria-label="Blueprint JSON file" hidden onChange={e=>{void readFile(e.target.files?.[0]);e.target.value='';}}/></div>
      {saved.length > 0 ? <div className="garage-library-row"><label className="garage-field">Saved blueprints<select value={savedId} onChange={e=>setSavedId(e.target.value)}>{saved.map(bp=><option key={bp.id} value={bp.id}>{bp.name}</option>)}</select></label>
        <button className="button" disabled={!chosen} onClick={()=>{if(chosen)replace(chosen,`Opened saved blueprint ${chosen.name}.`,true);}}><FolderOpen size={15}/> Open saved</button>
        <button className="button" disabled={!chosen} onClick={()=>{if(chosen){pauseTest.current?.();setDeleteTarget(chosen);}}}><Trash2 size={15}/> Delete saved</button></div> : <p className="garage-empty">No saved blueprints in this browser. Export JSON for a portable copy.</p>}
      {notice.text && notice.library && <div className={`garage-message ${notice.error?'garage-error':''}`} role={notice.error ? 'alert':'status'}>{notice.text}</div>}
      {notice.error && notice.library && <button className="button" onClick={() => { try {
        showCollection(shelf.reload(), savedId); localMsg('Reloaded saved blueprints. Your draft stays open. Open a saved version to review it, or save your draft to retry.');
      } catch (error) { localMsg(errorText(error), true); } }}>Reload saved blueprints</button>}
      <dialog className="benchmark-leave" ref={confirmDelete} aria-labelledby="delete-blueprint-title" onClose={()=>setDeleteTarget(null)}><h2 id="delete-blueprint-title">Delete saved blueprint?</h2><p>Remove {deleteTarget?.name} from this browser’s collection. Your open draft stays available.</p><div className="benchmark-actions"><button autoFocus className="button" onClick={()=>confirmDelete.current?.close()}>Keep blueprint</button><button className="button" disabled={writing} onClick={()=>{if(deleteTarget) void write(deleteTarget);confirmDelete.current?.close();}}>Delete blueprint</button></div></dialog>
    </details>
    <div className="garage-handoff"><p>Start a research population with this robot’s parts.</p><button className="button" onClick={()=>{pauseTest.current?.();onUseDesign({...draft});}}>Use this design in Lab <ArrowUpRight size={16}/></button></div>
    </div>
  </div>;
}
