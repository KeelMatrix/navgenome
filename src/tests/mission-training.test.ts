import { describe, expect, it, vi } from 'vitest';
import { SeededRandom } from '../core/Random';
import { createMissionPlan } from '../missions/Plan';
import { MissionRunner, type MissionReport } from '../missions/MissionRunner';
import { candidateFitness, missionTrainingFitness } from '../missionTraining/Fitness';
import { MissionTrainer, summarizeCases } from '../missionTraining/Training';
import { createTrainingPlan, missionTaskIdentity, validateTrainingPlan } from '../missionTraining/TrainingPlan';
import examples from '../../docs/fixtures/mission-training-examples.json';

const flood = createMissionPlan('unfamiliar-territory', 42);
const small = () => createTrainingPlan(flood, flood.recommended, { populationSize: 3, generations: 3, trainingCases: 2 });
function finishPhase(trainer: MissionTrainer, chunk = 511) {
  while (trainer.active) trainer.advance(chunk);
}

describe('frozen mission suites', () => {
  it('uses canonical physical task semantics independent of labels and serialized obstacle order', () => {
    const a = structuredClone(flood);
    const b = structuredClone(flood);
    b.scenarioId += '-other'; b.seed = 0; b.title = 'Another label'; b.world.id = 'other';
    b.world.obstacles.reverse(); b.objectives[0].id = 'renamed'; b.objectives[1].dependsOn = 'renamed';
    b.objectives[0].label = 'Another label';
    expect(missionTaskIdentity(a)).toBe(missionTaskIdentity(b));
    b.objectives[0].region.radius++;
    expect(missionTaskIdentity(a)).not.toBe(missionTaskIdentity(b));
    const s = small();
    expect(new Set([...s.training, ...s.evaluation].map(missionTaskIdentity)).size).toBe(5);
  });

  it('bounds duplicate generation even when every seed generates the same layout', () => {
    const fixed = vi.spyOn(SeededRandom.prototype, 'int').mockReturnValue(0);
    try {
      const repeated = createMissionPlan('unfamiliar-territory', 0);
      expect(() => createTrainingPlan(repeated, repeated.recommended)).toThrow(/distinct mission geometries/);
    } finally { fixed.mockRestore(); }
  });

  it('freezes architecture, suites and total work, and rejects altered imports and oversized work', () => {
    const plan = small();
    const restored = validateTrainingPlan(JSON.parse(JSON.stringify(plan)));
    expect(restored).toEqual(plan);
    expect(Object.isFrozen(restored.training[0].world.spawn)).toBe(true);
    expect(restored.maxCandidates).toBe(9);
    expect(restored.maxEpisodes).toBe(23);
    expect(restored.maxTicks).toBe(1300 * 23);
    const tampered = structuredClone(plan);
    tampered.evaluation[0].objectives[0].region.x++;
    expect(() => validateTrainingPlan(tampered)).toThrow(/plan differs/);
    expect(() => createTrainingPlan(flood, flood.recommended, { hiddenSize: 500 })).toThrow(/hiddenSize/);
    expect(() => createTrainingPlan(flood, flood.recommended, { seed: -1 })).toThrow(/seed/);
    expect(() => createTrainingPlan(flood, flood.recommended, { mutationRate: NaN })).toThrow(/mutationRate/);
  });

  it.each(['survey-sweep', 'supply-run'] as const)('measures the whole authored %s mission and declares zero unfamiliar cases', id => {
    const mission = createMissionPlan(id);
    const trainer = new MissionTrainer(createTrainingPlan(mission, mission.recommended, { populationSize: 2 }));
    trainer.startBaseline(); finishPhase(trainer);
    const baseline = trainer.snapshot();
    expect(baseline.reference[0].summary.completedObjectives).toBe(mission.objectives.length);
    expect(baseline.reference[0].events.map(e => e.kind)).toEqual([...mission.objectives.map(o => o.kind), 'complete']);
    const best = baseline.initial!.cases[0];
    expect(best.deployment.plan).toEqual(mission);
    expect(new MissionRunner(best.deployment).finish()).toEqual(best);
    expect(trainer.plan.training).toHaveLength(1);
    expect(trainer.plan.evaluation).toHaveLength(0);
    expect(() => trainer.startEvaluation()).toThrow(/unused evaluation suite/);
  });
});

describe('incremental mission evolution', () => {
  it('produces identical ranked genes, case reports and exact work under different chunk schedules', () => {
    function run(pattern: number[]) {
      const trainer = new MissionTrainer(small());
      let i = 0;
      for (const action of ['startBaseline', 'startEvolution', 'startEvaluation'] as const) {
        trainer[action]();
        while (trainer.active) trainer.advance(pattern[i++ % pattern.length]);
      }
      return trainer.snapshot();
    }
    const slow = run([1, 7, 3, 101]);
    expect(slow).toEqual(run([16000]));
    expect(slow.candidates).toBe(9);
    expect(slow.episodes).toBe(2 + 9 * 2 + 3);
    const expectedTicks = [...slow.reference, ...slow.evaluation].reduce((sum, c) => sum + c.measurements.steps, 0)
      + slow.history.reduce((sum, g) => sum + g.physicsTicks, 0);
    expect(slow.ticks).toBe(expectedTicks);
    expect(slow.ticks).toBeLessThanOrEqual(small().maxTicks);
  });

  it('charges a cancelled partial episode without ranking it or consuming more scheduled ticks', () => {
    const t = new MissionTrainer(small());
    t.startBaseline(); t.advance(37);
    expect(t.preview()!.robot.state.steps).toBe(37);
    expect(t.snapshot()).toMatchObject({ ticks: 37, candidates: 0, episodes: 0, initial: null });
    t.cancel(); t.advance(100);
    expect(t.snapshot()).toMatchObject({ ticks: 37, phase: 'cancelled', history: [], champion: null, episodes: 0 });
    expect(t.preview()).toBeNull();
  });

  it('retains the selected generation across partial generations and assessment; assessment never samples training RNG', () => {
    const t = new MissionTrainer(small());
    t.startBaseline(); finishPhase(t);
    const baseline = t.snapshot();
    t.startEvolution();
    while (t.snapshot().candidates === baseline.candidates) t.advance(13);
    t.cancel();
    const partial = t.snapshot();
    expect(partial.candidates).toBe(4);
    expect(partial.history).toEqual(baseline.history);
    expect(partial.champion).toEqual(baseline.champion);
    const draw = vi.spyOn(SeededRandom.prototype, 'next');
    try {
      t.startEvaluation(); t.advance(20); t.cancel();
      expect(draw).not.toHaveBeenCalled();
    } finally { draw.mockRestore(); }
    expect(t.snapshot()).toMatchObject({ candidates: 4, evaluation: [], ticks: partial.ticks + 20,
      evaluationStartTick: partial.ticks, champion: baseline.champion });
    expect(() => t.startEvaluation()).toThrow();
  });

  it('preserves earliest champion on equal training fitness', () => {
    const p = createTrainingPlan(flood, flood.recommended, { seed: 10, populationSize: 2, generations: 4,
      crossoverRate: 0, mutationRate: 0, eliteFraction: 0.5 });
    const t = new MissionTrainer(p);
    t.startBaseline(); finishPhase(t); t.startEvolution(); finishPhase(t);
    const s = t.snapshot();
    expect(s.champion).toEqual(s.initial);
    for (const row of s.history.slice(1)) expect(row.winnerId).toBe('g' + row.generation + '-r1');
  });
});

describe('mission-training fitness', () => {
  const mission = createMissionPlan('supply-run');
  const plan = createTrainingPlan(mission, mission.recommended);
  const runner = new MissionTrainer(plan);
  runner.startBaseline(); finishPhase(runner);
  const success = runner.snapshot().reference[0];
  function unfinished(index: number, x: number, y: number): MissionReport {
    const report = structuredClone(success);
    report.status = 'failed'; report.reason = 'step-budget'; report.events = report.events.slice(0, index);
    report.summary.completedObjectives = index; report.measurements.x = x; report.measurements.y = y;
    return report;
  }
  it('bounds revisits, travel, wheel oscillation and repeated pickup; completed stages and success dominate', () => {
    const pickup = mission.objectives[0].region, delivery = mission.objectives[1].region;
    const before = unfinished(0, pickup.x, pickup.y);
    const carrying = unfinished(1, pickup.x, pickup.y);
    const approaching = unfinished(1, delivery.x, delivery.y);
    expect(missionTrainingFitness(carrying)).toBeGreaterThan(missionTrainingFitness(before));
    expect(missionTrainingFitness(approaching)).toBeGreaterThan(missionTrainingFitness(carrying));
    const revisited = structuredClone(carrying);
    revisited.measurements.distanceTraveled += 10000; revisited.measurements.heading = -Math.PI;
    revisited.measurements.collisions += 50; revisited.events.push(revisited.events[0]);
    expect(missionTrainingFitness(revisited)).toBe(missionTrainingFitness(carrying));
    expect(candidateFitness([success, before])).toBeGreaterThan(candidateFitness([approaching, approaching]));
  });

  it('shapes the active inspection from uninterrupted terminal dwell and discards stale dwell', () => {
    const survey = createMissionPlan('survey-sweep');
    const t = new MissionTrainer(createTrainingPlan(survey, survey.recommended, { populationSize: 2 }));
    t.startBaseline(); finishPhase(t);
    const report = structuredClone(t.snapshot().reference[0]);
    report.status = 'failed'; report.summary.completedObjectives = 1;
    const region = survey.objectives[1].region;
    report.measurements.x = region.x; report.measurements.y = region.y; report.measurements.dwellTicks = 0;
    const noDwell = missionTrainingFitness(report);
    report.measurements.dwellTicks = 29;
    expect(missionTrainingFitness(report)).toBeGreaterThan(noDwell);
    report.measurements.dwellTicks = 0;
    expect(missionTrainingFitness(report)).toBe(noDwell);
  });
});

it.each(examples.presets)('reproduces the measured initial population, complete selection history and independent evaluation for seed $settings.seed', recorded => {
  const t = new MissionTrainer(createTrainingPlan(flood, flood.recommended, recorded.settings));
  t.startBaseline(); finishPhase(t); t.startEvolution(); finishPhase(t); t.startEvaluation(); finishPhase(t);
  const s = t.snapshot();
  expect(s.champion!.fitness).toBeGreaterThan(s.initial!.fitness);
  expect(s.initial!.id).toBe(recorded.initial.id);
  expect(s.champion!.id).toBe(recorded.champion.id);
  expect(s.ticks).toBe(recorded.ticks);
  expect(s.episodes).toBe(recorded.completedEpisodes);
  s.history.forEach((row, i) => {
    const { mean, best, ...discrete } = row;
    const { mean: expectedMean, best: expectedBest, ...expected } = recorded.history[i];
    expect(discrete).toEqual(expected);
    expect(Math.abs(mean - expectedMean)).toBeLessThanOrEqual(1e-7);
    expect(Math.abs(best - expectedBest)).toBeLessThanOrEqual(1e-7);
  });
  for (const [actual, expected] of [[s.reference, recorded.reference], [s.initial!.cases, recorded.initial.cases],
    [s.champion!.cases, recorded.champion.cases], [s.evaluation, recorded.evaluation]] as const) {
    actual.forEach((r, i) => {
      expect(r.events).toEqual(expected[i].events);
      expect(r.reason).toBe(expected[i].reason);
      expect(r.measurements.steps).toBe(expected[i].ticks);
      expect(r.measurements.collisions).toBe(expected[i].contacts);
      expect(Math.abs(r.measurements.energyUsed - expected[i].energyUsed)).toBeLessThanOrEqual(1e-7);
    });
  }
  const stats = summarizeCases(s.evaluation);
  expect(stats.completed).toBe(3);
  const wins = recorded.evaluation.filter(c => c.status === 'completed');
  expect(stats.successes).toBe(wins.length);
  expect(stats.meanCompletionSeconds).toBe(wins.reduce((sum, c) => sum + c.elapsedSeconds, 0) / wins.length);
});
