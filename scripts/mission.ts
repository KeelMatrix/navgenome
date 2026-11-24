import { readBounded, writeNewJson } from './mission-files';
import { parseArgs } from 'node:util';
import { MAX_MISSION_REPORT_BYTES, parseMissionReport, replayMission } from '../src/missions/Evidence';
import { MissionRunner, freezeDeployment, type MissionReport } from '../src/missions/MissionRunner';
import { MISSION_IDS, createMissionPlan, type MissionId } from '../src/missions/Plan';
import { MAX_BLUEPRINT_BYTES, STARTERS, parseBlueprint } from '../src/garage/Blueprint';
import { MAX_TRAINING_ARTIFACT_BYTES, missionTrainedPolicy, parseTrainingArtifact } from '../src/missionTraining/TrainingArtifact';

const usage = [
  'npm run mission -- run <assignment> [--design <starter-id> | --blueprint <file>] [--controller <mission-trained-file>] [--seed <uint32>] [--out <new-file>]',
  'npm run mission -- replay <report-file> [--allow-roundoff]',
  'Assignments: ' + MISSION_IDS.join(', '),
  'Designs: ' + STARTERS.map(design => design.id).join(', '),
].join('\n');

function outcome(report: MissionReport) {
  return { status: report.status, reason: report.reason, summary: report.summary, measurements: report.measurements, events: report.events };
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    design: { type: 'string' }, blueprint: { type: 'string' }, controller: { type: 'string' }, seed: { type: 'string' }, out: { type: 'string' },
    'allow-roundoff': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) { console.log(usage); return; }
  const [command, target] = positionals;
  if (positionals.length !== 2 || !target) throw new Error(usage);
  if (command === 'replay') {
    if (values.design !== undefined || values.blueprint !== undefined || values.controller !== undefined || values.seed !== undefined || values.out !== undefined) throw new Error('Replay uses the settings frozen inside the report.');
    try {
      const report = parseMissionReport(await readBounded(target, MAX_MISSION_REPORT_BYTES));
      const { recorded, recomputed, ...diagnostic } = replayMission(report);
      const { comparison } = diagnostic;
      console.log(JSON.stringify({ ...diagnostic, recorded: outcome(recorded), recomputed: outcome(recomputed) }));
      if (comparison !== 'exact' && !(comparison === 'within-roundoff' && values['allow-roundoff'])) process.exitCode = 1;
    } catch (error) {
      console.log(JSON.stringify({ comparison: 'incompatible', reason: error instanceof Error ? error.message : String(error), differences: [] }));
      process.exitCode = 1;
    }
    return;
  }
  if (command !== 'run' || values['allow-roundoff']) throw new Error(usage);
  if (!MISSION_IDS.includes(target as MissionId)) throw new Error('Unknown assignment.\n' + usage);
  if (values.seed !== undefined && target !== 'unfamiliar-territory') throw new Error('Only Unfamiliar Territory has a variation seed.');
  const seed = values.seed ?? '42';
  if (!/^\d{1,10}$/.test(seed) || Number(seed) > 0xffffffff) throw new Error('Use a seed between 0 and 4294967295 inclusive.');
  const plan = createMissionPlan(target as MissionId, Number(seed));
  if (values.design !== undefined && values.blueprint !== undefined) throw new Error('Choose one design source.');
  const file = values.controller === undefined ? null : parseTrainingArtifact(await readBounded(values.controller, MAX_TRAINING_ARTIFACT_BYTES));
  let design = values.design === undefined ? file?.plan.blueprint ?? plan.recommended : STARTERS.find(item => item.id === values.design);
  if (values.blueprint !== undefined) design = parseBlueprint(await readBounded(values.blueprint, MAX_BLUEPRINT_BYTES));
  if (!design) throw new Error('Unknown starter design.\n' + usage);
  const report = new MissionRunner(freezeDeployment(plan, design, file ? missionTrainedPolicy(file) : undefined)).finish();
  if (values.out === undefined) { process.stdout.write(JSON.stringify(report) + '\n'); return; }
  await writeNewJson(values.out, report);
  console.log(JSON.stringify({ file: values.out, assignment: target, scenario: plan.scenarioId, design: design.id, ...outcome(report) }));
}

main().catch((error: unknown) => {
  console.error('NavGenome mission: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
