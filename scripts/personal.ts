import { parseArgs } from 'node:util';
import { LIBRARY_LIMITS, PersonalLibrary, parseLibrary } from '../src/personal/PersonalLibrary';
import type { StoredGarage } from '../src/personal/LibraryStore';
import { MAX_MISSION_REPORT_BYTES, parseMissionReport, replayMission } from '../src/missions/Evidence';
import { MAX_TRAINING_ARTIFACT_BYTES, parseTrainingArtifact } from '../src/missionTraining/TrainingArtifact';
import { verifyTrainingArtifact } from '../src/missionTraining/TrainingVerification';
import { readBounded, writeNewJson } from './mission-files';

const help = [
  'personal inspect <garage.json>',
  'personal replay <garage.json> --attempt <id> [--allow-roundoff]',
  'personal verify-controller <garage.json> --controller <id> [--allow-roundoff]',
  'personal collect --attempt <attempt.json> --controller <trained.json> --out <new-garage.json>',
].join('\n');

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    attempt: { type: 'string' }, controller: { type: 'string' }, out: { type: 'string' },
    'allow-roundoff': { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(help); return; }
  const [action, file] = positionals;
  if (action === 'collect') {
    if (positionals.length !== 1 || !values.attempt || !values.controller || !values.out || values['allow-roundoff']) throw new Error(help);
    const attempt = parseMissionReport(await readBounded(values.attempt, MAX_MISSION_REPORT_BYTES));
    const controller = parseTrainingArtifact(await readBounded(values.controller, MAX_TRAINING_ARTIFACT_BYTES));
    // This command creates one new file in one process. It never opens the browser's database.
    let stored: StoredGarage | null = null;
    const library = new PersonalLibrary({ read: async () => stored, commit: async (_, next) => { stored = next; } });
    await library.load();
    const attemptId = await library.saveAttempt(attempt.deployment.plan.title, attempt, 'imported');
    const controllerId = await library.saveController(controller.champion.id, controller, 'imported');
    const collection = library.export();
    parseLibrary(collection);
    await writeNewJson(values.out, JSON.parse(collection));
    console.log(JSON.stringify({ file: values.out, attemptId, controllerId }));
    return;
  }
  if (!file || positionals.length !== 2 || values.out) throw new Error(help);
  const data = parseLibrary(await readBounded(file, LIBRARY_LIMITS.bytes));
  if (action === 'inspect' && !Object.keys(values).length) {
    console.log(JSON.stringify({
      robots: data.robots.map(r => ({ id: r.id, name: r.blueprint.name, revision: r.currentRevision, archived: r.archived })),
      controllers: data.controllers.map(({ id, name, origin, robotId, revision, artifact }) => ({ id, name, origin, robotId, revision, champion: artifact.champion.id, architecture: artifact.plan.architecture })),
      attempts: data.attempts.map(({ id, name, origin, report }) => ({ id, name, origin, engine: report.coreEngine, scenario: report.deployment.plan.scenarioId, status: report.status, mode: report.deployment.mode })),
      investigations: data.investigations.map(({ id, activity, origin, earned }) => ({ id, activity, origin, recordedCompletion: earned })),
    }));
    return;
  }
  let result;
  if (action === 'replay' && values.attempt && !values.controller) {
    const row = data.attempts.find(a => a.id === values.attempt);
    if (!row) throw new Error('Attempt ID does not exist in this Garage.');
    result = replayMission(row.report);
  } else if (action === 'verify-controller' && values.controller && !values.attempt) {
    const row = data.controllers.find(c => c.id === values.controller);
    if (!row) throw new Error('Controller ID does not exist in this Garage.');
    result = verifyTrainingArtifact(row.artifact);
  } else throw new Error(help);
  console.log(JSON.stringify(result));
  if (result.comparison !== 'exact' && !(values['allow-roundoff'] && result.comparison === 'within-roundoff')) process.exitCode = 1;
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
