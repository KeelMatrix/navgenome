import { parseArgs } from 'node:util';
import { MAX_BLUEPRINT_BYTES, parseBlueprint, STARTERS } from '../src/garage/Blueprint';
import { MAX_TRAINING_ARTIFACT_BYTES, artifactReport, makeTrainingArtifact, parseTrainingArtifact,
  type CaseGroup } from '../src/missionTraining/TrainingArtifact';
import { MissionTrainer } from '../src/missionTraining/Training';
import { createTrainingPlan, type TrainingSettings } from '../src/missionTraining/TrainingPlan';
import { verifyTrainingArtifact } from '../src/missionTraining/TrainingVerification';
import { replayMission } from '../src/missions/Evidence';
import { createMissionPlan, MISSION_IDS, type MissionId } from '../src/missions/Plan';
import { readBounded, writeNewJson } from './mission-files';

const usage = [
  'mission-train train <assignment> [--seed N] [--genetic-seed N] [--evaluation-seed N] [--policy-seed N] [--design <starter-id> | --blueprint <file>] [--population N] [--generations N] [--hidden N] [--training-cases N] [--evaluation-cases N] [--out <new-file>]',
  'mission-train verify <controller.json> [--allow-roundoff]',
  'mission-train replay <controller.json> [--group initial|champion|reference|evaluation] [--case N] [--allow-roundoff]',
  'Case indices start at zero. Without --out, train writes the portable controller JSON to stdout.',
].join('\n');
const settings = {
  'genetic-seed': 'seed', 'evaluation-seed': 'evaluationSeed', 'policy-seed': 'policySeed', population: 'populationSize',
  generations: 'generations', hidden: 'hiddenSize', 'training-cases': 'trainingCases', 'evaluation-cases': 'evaluationCases',
} as const;
function uint(raw: string, label: string): number {
  if (!/^\d{1,10}$/.test(raw) || Number(raw) > 0xffffffff) throw new Error(label + ' must be an unsigned 32-bit integer.');
  return Number(raw);
}
const str = { type: 'string' as const };
async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    seed: str, 'genetic-seed': str, 'evaluation-seed': str, 'policy-seed': str, design: str, blueprint: str, population: str,
    generations: str, hidden: str, 'training-cases': str, 'evaluation-cases': str, out: str, group: str, case: str,
    'allow-roundoff': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) { console.log(usage); return; }
  const [command, target] = positionals;
  if (positionals.length !== 2 || !target) throw new Error(usage);
  if (command === 'train') {
    if (!MISSION_IDS.includes(target as MissionId) || values.group !== undefined || values.case !== undefined || values['allow-roundoff']) throw new Error(usage);
    if (target !== 'unfamiliar-territory' && values.seed !== undefined) throw new Error('Only Unfamiliar Territory takes a mission seed.');
    const mission = createMissionPlan(target as MissionId, uint(values.seed ?? '42', 'seed'));
    if (values.blueprint !== undefined && values.design !== undefined) throw new Error('Choose either --blueprint or --design.');
    const bp = values.blueprint !== undefined ? parseBlueprint(await readBounded(values.blueprint, MAX_BLUEPRINT_BYTES))
      : values.design !== undefined ? STARTERS.find(b => b.id === values.design) : mission.recommended;
    if (!bp) throw new Error('Unknown starter design.');
    const overrides: Partial<TrainingSettings> = {};
    for (const [cliKey, key] of Object.entries(settings)) {
      const v = values[cliKey as keyof typeof settings];
      if (v !== undefined) overrides[key] = uint(v, cliKey);
    }
    const plan = createTrainingPlan(mission, bp, overrides);
    const trainer = new MissionTrainer(plan);
    trainer.startBaseline();
    const finish = () => { while (trainer.active) trainer.advance(2048); };
    finish(); trainer.startEvolution(); finish();
    if (plan.evaluation.length) { trainer.startEvaluation(); finish(); }
    const file = makeTrainingArtifact(plan, trainer.snapshot(), 'exploratory');
    if (values.out === undefined) console.log(JSON.stringify(file));
    else {
      await writeNewJson(values.out, file);
      console.log(JSON.stringify({ file: values.out, initial: file.initial.fitness, champion: file.champion.fitness,
        counts: file.counts, evaluation: file.evaluation.map(c => c.status) }));
    }
    return;
  }
  if (!['replay','verify'].includes(command) || Object.keys(values).some(k => !['group','case','allow-roundoff'].includes(k))) throw new Error(usage);
  if (command === 'verify' && (values.group !== undefined || values.case !== undefined)) throw new Error(usage);
  const group = values.group ?? 'champion';
  if (!['initial','champion','reference','evaluation'].includes(group)) throw new Error('Unknown case group.');
  const index = uint(values.case ?? '0', 'case');
  try {
    const file = parseTrainingArtifact(await readBounded(target, MAX_TRAINING_ARTIFACT_BYTES));
    const result = command === 'verify' ? verifyTrainingArtifact(file) : replayMission(artifactReport(file, group as CaseGroup, index));
    console.log(JSON.stringify(result));
    if (result.comparison !== 'exact' && !(result.comparison === 'within-roundoff' && values['allow-roundoff'])) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ comparison: 'incompatible', reason: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
