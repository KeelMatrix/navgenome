import { describe, expect, it } from 'vitest';
import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { parseImport } from '../experiments/ExperimentStorage';
import { STARTERS } from '../garage/Blueprint';
import { MissionTrainer } from '../missionTraining/Training';
import { artifactReport, makeTrainingArtifact, MAX_TRAINING_ARTIFACT_BYTES, missionTrainedPolicy, parseTrainingArtifact, validateTrainingArtifact } from '../missionTraining/TrainingArtifact';
import { createTrainingPlan } from '../missionTraining/TrainingPlan';
import { TrainingShelf } from '../missionTraining/TrainingStorage';
import { verifyTrainingArtifact } from '../missionTraining/TrainingVerification';
import { parseMissionReport, replayMission } from '../missions/Evidence';
import { freezeDeployment, MissionRunner } from '../missions/MissionRunner';
import { createMissionPlan } from '../missions/Plan';

const mission = createMissionPlan('unfamiliar-territory',42);
const plan = createTrainingPlan(mission,STARTERS[0],{ seed: 1, populationSize: 3, hiddenSize: 3, generations: 3,
  trainingCases: 2, evaluationCases: 2, evaluationSeed: 250 });
const finish = (trainer: MissionTrainer) => { while (trainer.active) trainer.advance(128); };
function baseline() {
  const trainer = new MissionTrainer(plan);
  trainer.startBaseline(); finish(trainer);
  return trainer;
}
function measured() {
  const trainer = baseline();
  trainer.startEvolution(); finish(trainer);
  trainer.startEvaluation(); finish(trainer);
  return makeTrainingArtifact(plan,trainer.snapshot());
}
const original = measured();
const select = { group: 'evaluation', index: 0 } as const;
class Store {
  values = new Map<string,string>();
  quota = false;
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { if (this.quota) throw new Error('Quota exceeded'); this.values.set(key,value); }
}
const locks = { async request<T>(_key: string, fn: () => T) { return fn(); } };

describe('mission-trained controller files', () => {
  it('retains the selection chain, complete hardware, weights, and separate evaluation evidence through an actual deployment', () => {
    const file = parseTrainingArtifact(JSON.stringify(original));
    expect(() => parseImport(JSON.stringify(file))).toThrow(/open this controller in mission training/i);
    expect(file.plan.training).toEqual(plan.training);
    expect(file.history).toHaveLength(plan.settings.generations);
    expect(file.reference).toHaveLength(plan.training.length);
    expect(file.evaluation).toHaveLength(plan.evaluation.length);
    expect(verifyTrainingArtifact(file)).toMatchObject({ comparison:'exact', differences: [] });
    const report = new MissionRunner(freezeDeployment(mission,plan.blueprint,missionTrainedPolicy(file))).finish();
    const portable = parseMissionReport(JSON.stringify(report));
    expect(portable.deployment.controller).toMatchObject({ kind:'neural', genome:file.champion.genome, trainedRobot:plan.robot, training:file });
    expect(replayMission(portable).comparison).toBe('exact');
    const evaluation = artifactReport(file,'evaluation',0);
    expect(evaluation.deployment.plan).toEqual(plan.evaluation[0]);
    expect(replayMission(evaluation).comparison).toBe('exact');
    expect(() => artifactReport(file,'evaluation',9)).toThrow(/case/i);
  });

  it('rejects substituted robot, scanner, policy seed, or trained genome', () => {
    const trained = missionTrainedPolicy(original);
    expect(() => freezeDeployment(mission, {...plan.blueprint,battery:'extended'},trained)).toThrow(/design|robot/i);
    expect(() => freezeDeployment(mission, {...plan.blueprint,rays:5},trained)).toThrow(/scanner/i);
    expect(() => freezeDeployment(mission, plan.blueprint,{...trained, policySeed: 9})).toThrow(/provenance/i);
    const genome = trained.genome.slice(); genome[0] += .1;
    expect(() => freezeDeployment(mission,plan.blueprint,{...trained, genome})).toThrow(/provenance/i);
    const raw = structuredClone(baseline().snapshot());
    raw.reference[0].deployment.controller.policySeed++;
    expect(() => makeTrainingArtifact(plan,raw)).toThrow(/different scenario, blueprint or policy/);
  });

  it('rejects oversized, unknown, self-referential or structurally inconsistent records', () => {
    expect(() => parseTrainingArtifact(' '.repeat(MAX_TRAINING_ARTIFACT_BYTES+1))).toThrow(/384/);
    const corruptions = [
      (f: typeof original) => { f.continuation = 'population' as never; },
      (f: typeof original) => { f.counts.ticks++; },
      (f: typeof original) => { f.counts.episodes--; },
      (f: typeof original) => { f.plan.architecture.inputs++; },
      (f: typeof original) => { f.history[0].championId = 'g7-r7'; },
      (f: typeof original) => { f.champion.genome.push(0); },
      (f: typeof original) => { f.evaluation.reverse(); },
      (f: typeof original) => { f.phase = 'cancelled'; },
      (f: typeof original) => { f.evaluation[0].events.push({kind:'complete',tick:2,objectiveId:null}); },
      (f: typeof original) => { Object.assign(f.evaluation[0], { deployment:{ controller:{ training:f } } }); },
    ];
    for (const corrupt of corruptions) {
      const f = structuredClone(original); corrupt(f); expect(() => validateTrainingArtifact(f)).toThrow();
    }
  });

  it('rejects nested receipts before resolving the attached training plan', () => {
    const nested = structuredClone(original);
    Object.assign(nested.reference[0], { deployment:{ controller:{ training:nested } } });
    nested.plan.version = 2 as never;
    expect(() => validateTrainingArtifact(nested)).toThrow(/case receipt/);
  });

  it('keeps a claimed outcome distinct from a recomputation', () => {
    const f = structuredClone(original);
    const row = f.evaluation[0];
    row.measurements.x += .01;
    const imported = parseTrainingArtifact(JSON.stringify(f));
    const diagnostic = verifyTrainingArtifact(imported);
    expect(diagnostic.comparison).toBe('mismatch');
    expect(diagnostic.cases.find(c => c.group === 'evaluation' && c.index === 0)?.differences).toContain('x');
    expect(imported.evaluation[0].measurements.x).toBe(row.measurements.x);
  });

  it('recomputes partial-training work followed by cancellation inside assessment', () => {
    const trainer = baseline();
    trainer.startEvolution(); trainer.advance(200); trainer.cancel();
    trainer.startEvaluation(); trainer.advance(50); trainer.cancel();
    const file = makeTrainingArtifact(plan,trainer.snapshot());
    expect(file.history.length).toBe(1);
    expect(file.counts.ticks - file.counts.evaluationStartTick!).toBe(50);
    expect(file.evaluation).toHaveLength(0);
    const result = verifyTrainingArtifact(file);
    expect(result.comparison).toBe('exact');
    expect(result.recomputedCounts).toEqual(file.counts);

    const badEvaluation = structuredClone(file);
    badEvaluation.counts.ticks = badEvaluation.counts.evaluationStartTick! + plan.evaluation[0].maxSteps;
    expect(() => validateTrainingArtifact(badEvaluation)).toThrow(/evaluation prefix/);
    const badTraining = structuredClone(file);
    badTraining.counts.evaluationStartTick! += plan.training[0].maxSteps;
    badTraining.counts.ticks += plan.training[0].maxSteps;
    expect(() => validateTrainingArtifact(badTraining)).toThrow(/training prefix/);
  });

  it('exports and verifies the completed assessment prefix after cancelling in the following case', () => {
    const trainer = baseline();
    trainer.startEvaluation();
    while (trainer.snapshot().evaluation.length === 0) trainer.advance(64);
    trainer.advance(1);
    trainer.cancel();
    const file = parseTrainingArtifact(JSON.stringify(makeTrainingArtifact(plan,trainer.snapshot())));
    const first = artifactReport(file, 'evaluation', 0);
    expect(file.phase).toBe('cancelled');
    expect(file.evaluation).toHaveLength(1);
    expect(first.measurements.steps).toBeLessThan(file.counts.ticks - file.counts.evaluationStartTick!);
    expect(file.counts.episodes).toBe((1 + plan.settings.populationSize) * plan.training.length + 1);
    expect(() => artifactReport(file, 'evaluation', 1)).toThrow(/completed case/);
    expect(verifyTrainingArtifact(file)).toMatchObject({comparison:'exact', recomputedCounts:file.counts});
  });
});

describe('bounded training shelf', () => {
  it('restores the retained controller, selected case and import origin; failed writes preserve previous evidence', async () => {
    const storage = new Store(), a = new TrainingShelf({storage,locks}), stale = new TrainingShelf({storage,locks});
    await a.save(original,select,'local');
    const retained = canonical(a.entry);
    expect(canonical(new TrainingShelf({storage,locks}).entry)).toBe(retained);
    await expect(stale.save(original,select,'imported')).rejects.toThrow(/another tab/i);
    expect(stale.entry).toBeNull();
    storage.quota = true;
    await expect(a.save(original,{group:'initial',index:0},'imported')).rejects.toThrow(/quota/i);
    expect(canonical(a.entry)).toBe(retained);
    storage.quota = false;
    await a.save(original,{group:'initial',index:0},'imported');
    expect(new TrainingShelf({storage,locks}).entry?.origin).toBe('imported');
  });

  it('rejects unsafe writes when storage is corrupt or coordinated writes are unavailable', async () => {
    const storage = new Store(); storage.setItem('navgenome.mission-trained-controller.v1','{');
    const bad = new TrainingShelf({storage,locks});
    expect(bad.warning).toContain('unavailable');
    await expect(bad.save(original,select,'local')).rejects.toThrow();
    expect(storage.getItem('navgenome.mission-trained-controller.v1')).toBe('{');
    const blocked = new TrainingShelf({storage:new Store(),locks:null});
    expect(await blocked.markInspected(plan)).toBe('exploratory');
  });

  it('tracks exposure across tabs by physical tasks, including overlapping/reordered suites and published cases', async () => {
    const storage = new Store(), a = new TrainingShelf({storage,locks}), b = new TrainingShelf({storage,locks});
    expect(await a.markInspected(plan)).toBe('held-out');
    const renamed = { ...plan, evaluation: [...plan.evaluation].reverse().map(c => ({ ...c, scenarioId: 'different', seed: 1 })) };
    expect(await b.markInspected(renamed)).toBe('exploratory');
    const published = createTrainingPlan(mission,plan.blueprint);
    for (const sample of published.evaluation) {
      const fresh = new TrainingShelf({storage:new Store(),locks});
      expect(await fresh.markInspected({...published, evaluation:[sample]})).toBe('exploratory');
    }
    const observedDuringQuota = createTrainingPlan(mission,plan.blueprint,{evaluationSeed: 900});
    storage.quota = true;
    expect(await a.markInspected(observedDuringQuota)).toBe('exploratory');
    storage.quota = false;
    expect(await a.markInspected(observedDuringQuota)).toBe('exploratory');
    expect(await new TrainingShelf({storage,locks}).markInspected(observedDuringQuota)).toBe('exploratory');
  });

  it('serializes overlapping lesson and evaluation exposure before granting a fresh label', async () => {
    const storage = new Store(), shelf = new TrainingShelf({storage,locks});
    const lesson = shelf.markTasksInspected([plan.evaluation[0]]);
    const evaluation = shelf.markInspected(plan);
    expect(await lesson).toBe('held-out');
    expect(await evaluation).toBe('exploratory');
    expect(await new TrainingShelf({storage,locks}).markInspected(plan)).toBe('exploratory');
  });
});
