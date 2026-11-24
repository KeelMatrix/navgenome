import { activityDefinition, type ActivityId } from '../academy/Academy';
import type { AcademyDraft } from '../academy/AcademyDesk';
import { CHASSIS, type Blueprint } from '../garage/Blueprint';
import type { TrainingArtifact } from '../missionTraining/TrainingArtifact';

interface Props {
  activity: ActivityId;
  value: AcademyDraft;
  edit: (change:Partial<AcademyDraft>) => void;
  garage: Blueprint;
  recommended: Blueprint;
  source: Blueprint;
  example: TrainingArtifact | null;
}
export function AcademySetup({activity,value,edit,garage,recommended,source,example}:Props) {
  return <fieldset className="academy-fields"><legend>Robot setup</legend>
    {activity === 'fit' && <>
      <label>Trial chassis<select value={value.chassis} onChange={e => edit({chassis:e.target.value as Blueprint['chassis']})}>
        {Object.entries(CHASSIS).map(([key,chassis]) => <option key={key} value={key}>{key} · {chassis.radius*2} units wide</option>)}
      </select></label>
      <label>Trial motor<select value={value.fitMotor} onChange={e => edit({fitMotor:e.target.value as Blueprint['motor']})}>
        {['eco','balanced','sprint'].map(m => <option key={m}>{m}</option>)}
      </select></label>
    </>}
    {activity === 'scan' && <label>Test scanner fan<select value={value.fan} onChange={e => edit({fan:Number(e.target.value) as AcademyDraft['fan']})}>
      {[180,270,360].map(f => <option key={f} value={f}>{f}°</option>)}</select></label>}
    {activity === 'power' && <label>Test motor<select value={value.motor} onChange={e => edit({motor:e.target.value as AcademyDraft['motor']})}>
      <option>balanced</option><option>sprint</option></select></label>}
    {activity === 'mutation' && <label>Mutation seed<input type="number" min={0} max={4294967295} value={value.mutationSeed}
      onChange={e => edit({mutationSeed:e.target.value})}/></label>}
    {activity === 'generalization' && <label>Published evaluation field<select value={value.evaluationCase} onChange={e => edit({evaluationCase:Number(e.target.value)})}>
      {example?.plan.evaluation.map((p,i) => <option value={i} key={p.scenarioId}>{p.scenarioId}</option>)}</select></label>}
    {activityDefinition(activity).kind === 'challenge' && <>
      <label>Challenge robot<select value={value.source} onChange={e => edit({source:e.target.value as AcademyDraft['source'],trialBattery:'selected',trialMotor:'selected'})}>
        {value.recordedDesign && <option value="recorded">{value.recordedDesign.name} · saved setup</option>}
        <option value="recommended">{recommended.name} · recommended</option><option value="draft">{garage.name} · Garage draft</option></select></label>
      <label>Trial battery<select value={value.trialBattery} onChange={e => edit({trialBattery:e.target.value as AcademyDraft['trialBattery']})}>
        <option value="selected">Fitted · {source.battery}</option>{['light','standard','extended'].map(b => <option key={b}>{b}</option>)}</select></label>
      <label>Trial motor<select value={value.trialMotor} onChange={e => edit({trialMotor:e.target.value as AcademyDraft['trialMotor']})}>
        <option value="selected">Fitted · {source.motor}</option>{['eco','balanced','sprint'].map(m => <option key={m}>{m}</option>)}</select></label>
    </>}
  </fieldset>;
}
