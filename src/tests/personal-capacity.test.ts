import { expect, it } from 'vitest';
import { STARTERS, validateBlueprint } from '../garage/Blueprint';
import { MissionTrainer } from '../missionTraining/Training';
import { makeTrainingArtifact } from '../missionTraining/TrainingArtifact';
import { createTrainingPlan } from '../missionTraining/TrainingPlan';
import { freezeDeployment, MissionRunner } from '../missions/MissionRunner';
import { createMissionPlan } from '../missions/Plan';
import { emptyData, encodedBytes, LIBRARY_LIMITS, parseLibrary, serializeLibrary, type SavedAttempt } from '../personal/LibraryData';

it('bounds maximum-length wheel recordings, multibyte metadata, and trained artifact references by actual encoded bytes', () => {
  const plan = createMissionPlan('power-outage');
  const design = validateBlueprint({...plan.recommended,id:'x'.repeat(64),name:'界'.repeat(48)});
  const runner = new MissionRunner(freezeDeployment(plan, design, {kind:'manual',policySeed:4294967295}));
  const command = {leftWheel:-1.2345678901234567e-300,rightWheel:-2.3456789012345678e-300};
  runner.advance(1900,command);
  const report = runner.report();
  expect(report.actions).toHaveLength(1900);
  const data = emptyData();
  data.robots.push({id:design.id,aliases:[],blueprint:design,revisions:[design],currentRevision:1,archived:false});
  const attempt:SavedAttempt = {name:'界'.repeat(64),id:'a'.repeat(64),report,origin:'local',recordedOrigin:'local',workflow:'pin',robotId:design.id,revision:1,bookmarkTick:1900};
  let largest = '';
  for (let i=0;i<LIBRARY_LIMITS.attempts;i++) {
    data.attempts.push({...attempt,id:('a'.repeat(64)+i).slice(-64)});
    try { largest = serializeLibrary(data); } catch (e) {
      expect(String(e)).toContain('3072 KiB');
      break;
    }
  }
  expect(data.attempts.length).toBeLessThan(LIBRARY_LIMITS.attempts);
  expect(encodedBytes(largest)).toBeGreaterThan(LIBRARY_LIMITS.bytes * .9);
  expect(parseLibrary(largest).attempts).toHaveLength(data.attempts.length-1);
  const wide = validateBlueprint({...STARTERS[1],name:'界'.repeat(48),id:'w'.repeat(64)});
  const training = createTrainingPlan(createMissionPlan('unfamiliar-territory',42),wide,{
    seed:1,populationSize:2,hiddenSize:16,generations:12,trainingCases:3,evaluationCases:5,
  });
  const trainer = new MissionTrainer(training);
  trainer.startBaseline(); while (trainer.active) trainer.advance(512);
  trainer.startEvolution(); while (trainer.active) trainer.advance(512);
  trainer.startEvaluation(); while (trainer.active) trainer.advance(512);
  const artifact = makeTrainingArtifact(training,trainer.snapshot(),'exploratory');
  const entries = emptyData();
  entries.robots.push({id:wide.id,aliases:[],blueprint:wide,revisions:[wide],currentRevision:1,archived:false});
  for (let i=0;i<LIBRARY_LIMITS.controllers;i++) entries.controllers.push({id:'controller-'+i,name:'界'.repeat(63)+i,
    origin:'local',recordedOrigin:'local',robotId:wide.id,revision:1,artifact});
  const file = serializeLibrary(entries);
  expect(JSON.parse(file).artifacts).toHaveLength(1);
  expect(parseLibrary(file).controllers).toHaveLength(LIBRARY_LIMITS.controllers);
  console.info(JSON.stringify({wheelReportBytes:encodedBytes(JSON.stringify(report)),maxLengthReports:data.attempts.length-1,
    largestFittingBytes:encodedBytes(largest),artifactBytes:encodedBytes(JSON.stringify(artifact)),
    weights:artifact.champion.genome.length,controllerAliasesBytes:encodedBytes(file)}));
});
