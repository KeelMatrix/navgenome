import { expect, it } from 'vitest';
import recording from '../../public/examples/floodplain-training.json';
import { artifactReport, parseTrainingArtifact } from '../missionTraining/TrainingArtifact';
import { verifyTrainingArtifact } from '../missionTraining/TrainingVerification';
import { replayMission } from '../missions/Evidence';

it('reproduces the bundled Floodplain selection and keeps its two failed evaluations inspectable', () => {
  const file = parseTrainingArtifact(JSON.stringify(recording));
  expect(file.plan.blueprint.id).toBe('pocket-navigator');
  expect(file.plan.settings.seed).toBe(1);
  expect(file.plan.training[0].seed).toBe(42);
  expect(file.initial.id).toBe('g1-r5');
  expect(file.history.map(row => row.championId)).toEqual(['g1-r5','g1-r5','g3-r4','g3-r4','g3-r4']);
  expect(file.champion.id).toBe('g3-r4');
  expect(file.champion.fitness).toBeGreaterThan(file.initial.fitness);
  expect(file.counts).toEqual({ candidates:40, episodes:85, ticks:107254, evaluationStartTick:103553 });
  expect(file.evaluationUse).toBe('exploratory');
  expect(file.evaluation.map(c => c.status)).toEqual(['completed','failed','failed']);
  const verified = verifyTrainingArtifact(file);
  expect(['exact','within-roundoff']).toContain(verified.comparison);
  for (const index of [1,2]) {
    const replay = replayMission(artifactReport(file,'evaluation',index));
    expect(['exact','within-roundoff']).toContain(replay.comparison);
    expect(replay.recomputed.events).toEqual(file.evaluation[index].events);
    expect(replay.recomputed.status).toBe('failed');
  }
});
