import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ACTIVITIES, AcademySession, academyEarned, activityDefinition, prepareAcademy, type AcademyOptions, type ActivityId } from '../src/academy/Academy';
import { academyFile, MAX_ACADEMY_BYTES, mutationEvidence, parseAcademyFile, verifyAcademy } from '../src/academy/AcademyEvidence';
import { MAX_BLUEPRINT_BYTES, parseBlueprint } from '../src/garage/Blueprint';
import { parseTrainingArtifact } from '../src/missionTraining/TrainingArtifact';
import { ENGINE_VERSION } from '../src/robust/CompletedEpisode';
import { readBounded, writeNewJson } from './mission-files';

const help = 'academy run <activity> [--out FILE] [--blueprint FILE | --mutation-seed UINT | --evaluation-case 0..2]\n'
  + 'academy verify <file> [--regenerate-mutation] [--allow-roundoff]\nacademy measure [--out FILE]\n'
  + 'Activities: ' + ACTIVITIES.map(a=>a.id).join(', ');
async function run() {
  const { values, positionals } = parseArgs({allowPositionals:true,options:{
    out:{type:'string'},blueprint:{type:'string'},'mutation-seed':{type:'string'},'evaluation-case':{type:'string'},
    'regenerate-mutation':{type:'boolean'},'allow-roundoff':{type:'boolean'},help:{type:'boolean'},
  }});
  if (values.help) { console.log(help); return; }
  const [command, target] = positionals;
  if (command === 'verify' && target && positionals.length === 2) {
    if (Object.keys(values).some(k=>!['regenerate-mutation','allow-roundoff'].includes(k))) throw new Error(help);
    const original = parseAcademyFile(await readBounded(target,MAX_ACADEMY_BYTES));
    const result = verifyAcademy(original, values['regenerate-mutation']);
    console.log(JSON.stringify(result));
    if (result.flights.some(f => f.comparison !== 'exact' && !(values['allow-roundoff'] && f.comparison === 'within-roundoff'))
      || result.mutationRegeneration?.comparison === 'mismatch') process.exitCode=1;
    return;
  }
  if ((command !== 'measure' && command !== 'run') || positionals.length !== (command === 'measure' ? 1 : 2)
    || values['allow-roundoff'] || values['regenerate-mutation']) throw new Error(help);
  const artifact = parseTrainingArtifact(await readFile(new URL('../public/examples/floodplain-training.json',import.meta.url),'utf8'));
  function execute(id: ActivityId, opts: AcademyOptions = {}) {
    const session = new AcademySession(prepareAcademy(id,{ example:artifact,...opts }));
    while (!session.result) session.advance(128);
    return { outcome:session.result, observations:session.observations };
  }
  let result;
  if (command === 'run') {
    const id=target as ActivityId;
    const def=activityDefinition(id);
    if ((values.blueprint && def.kind !== 'challenge') || (values['mutation-seed'] !== undefined && id !== 'mutation')
      || (values['evaluation-case'] !== undefined && id !== 'generalization')) throw new Error(help);
    const numberOption = (v:string|undefined) => {
      if(v === undefined) return undefined;
      if(!/^\d{1,10}$/.test(v)) throw new Error('Expected an unsigned integer.');
      return Number(v);
    };
    result=academyFile(execute(id,{ design:values.blueprint ? parseBlueprint(await readBounded(values.blueprint,MAX_BLUEPRINT_BYTES)) : undefined,
      mutationSeed:numberOption(values['mutation-seed']), evaluationCase:numberOption(values['evaluation-case']) }).outcome);
  } else {
    if(Object.keys(values).some(k=>k!=='out')) throw new Error(help);
    const runs=ACTIVITIES.map(a=>execute(a.id));
    const power=activityDefinition('energy-challenge');
    const rover=runs.find(r=>r.outcome.activity===power.id)!.outcome.reports[0].deployment.blueprint;
    runs.push(execute(power.id,{design:{...rover,battery:'light'}}));
    result={ engine:ENGINE_VERSION, activities:runs.map(({outcome:o,observations})=>({
      activity:o.activity,rulesVersion:o.rulesVersion,earned:academyEarned(o),
      flights:o.reports.map((r,i)=>({ label:o.labels[i], blueprint:r.deployment.blueprint, scenario:r.deployment.plan.scenarioId,
        status:r.status, reason:r.reason, ticks:r.measurements.steps, energyUsed:r.measurements.energyUsed, contacts:r.measurements.collisions,
        events:r.events, score:r.summary.score, observations:observations[i] })),
      ...(o.activity==='mutation'?{mutation:mutationEvidence(o)}:{}),
    }))};
  }
  if(values.out) { await writeNewJson(values.out,result); console.log(JSON.stringify({file:values.out})); }
  else console.log(JSON.stringify(result));
}
run().catch(e=>{ console.error(e instanceof Error?e.message:String(e)); process.exitCode=1; });
