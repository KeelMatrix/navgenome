import { describe, expect, it } from 'vitest';
import bundled from '../../public/examples/generalist-controller.json';
import { BenchmarkRunner, createBenchmarkPlan, createBenchmarkReport, parseBenchmarkReport } from '../benchmark/Benchmark';
import { NOTEBOOK_BYTES, NOTEBOOK_KEY, NOTEBOOK_LIMIT, listNotebook, openNotebook, removeNotebook, saveNotebook } from '../benchmark/Notebook';
import { BENCHMARK_ROUNDOFF_LIMIT as LIMIT, diagnoseReplay } from '../benchmark/ReplayDiagnostic';
import { parseController } from '../experiments/ExperimentStorage';

function fixture(count = 2, prefix = count) {
  const controller = parseController(bundled);
  controller.robot.maxSteps = 60;
  const runner = new BenchmarkRunner(createBenchmarkPlan(controller, 42, 'easy', count), prefix);
  while (!runner.done) runner.advance(60);
  return { plan: runner.plan, rows: runner.rows() };
}

describe('shared replay diagnostics', () => {
  it('retains the engine and integrity of archived notebook evidence during import and export', async () => {
    const caseData = fixture(1);
    const old = await createBenchmarkReport(caseData.plan, caseData.rows, 'complete', 'navgenome-fixed-step-v2');
    const opened = await parseBenchmarkReport(JSON.stringify(old));
    expect(opened).toEqual(old);
    expect(diagnoseReplay(opened,caseData).comparison).toBe('incompatible');
    expect(await createBenchmarkReport(opened.plan,opened.rows,opened.status,opened.engine)).toEqual(old);
  });
  it('distinguishes exact results, no recomputation, and a completed prefix', () => {
    const recorded = fixture(2, 1);
    expect(diagnoseReplay(recorded).comparison).toBe('not-recomputed');
    expect(diagnoseReplay(recorded, structuredClone(recorded)).comparison).toBe('exact');
    const empty = { ...recorded, rows: [] };
    expect(diagnoseReplay(empty, empty).comparison).toBe('not-recomputed');
  });

  it.each([
    [LIMIT * 0.999, 'within-roundoff'],
    [LIMIT, 'within-roundoff'],
    [LIMIT * 1.001, 'mismatch'],
  ])('uses the fixed absolute allowance at %s', (delta, comparison) => {
    const recorded = fixture(1);
    recorded.rows[0].results.random.fitness = 0;
    const measured = structuredClone(recorded);
    measured.rows[0].results.random.fitness = delta;
    const diagnostic = diagnoseReplay(recorded, measured);
    expect(diagnostic).toMatchObject({ comparison, maxDrift: delta, differenceCount: 1, differences: [{
      policy: 'random', field: 'fitness', recorded: 0, recomputed: delta, absoluteDifference: delta, allowance: LIMIT,
    }] });
  });

  it('compares energy continuously and termination exactly', () => {
    const recorded = fixture(1);
    const measured = structuredClone(recorded);
    measured.rows[0].results.champion.energyUsed += LIMIT / 2;
    expect(diagnoseReplay(recorded, measured).comparison).toBe('within-roundoff');
    measured.rows[0].results.champion.terminationReason = 'battery';
    expect(diagnoseReplay(recorded, measured)).toMatchObject({ comparison: 'mismatch',
      differences: expect.arrayContaining([expect.objectContaining({ field: 'terminationReason', allowance: 0 })]) });
  });

  it('prioritizes discrete mismatches and caps the difference list', () => {
    const recorded = fixture();
    const measured = structuredClone(recorded);
    for (const row of measured.rows) {
      for (const result of Object.values(row.results)) {
        result.finalDistance += LIMIT / 2;
        result.stationarySteps++;
      }
    }
    const diagnosis = diagnoseReplay(recorded, measured);
    expect(diagnosis.comparison).toBe('mismatch');
    expect(diagnosis).toMatchObject({ differenceCount: 12, differences: expect.arrayContaining([
      expect.objectContaining({ field: 'stationarySteps', absoluteDifference: 1, allowance: 0 }),
    ]) });
    expect(diagnosis.differences).toHaveLength(8);
    expect(diagnosis.differences[0].field).toBe('stationarySteps');
  });

  it('rejects changed suite order, geometry, settings, action seeds, and nonfinite results', () => {
    const recorded = fixture();
    const edit: Array<(copy: typeof recorded) => void> = [
      copy => { copy.plan.scenarios.reverse(); },
      copy => { copy.plan.scenarios[0].environment.world.spawn.x++; },
      copy => { copy.plan.scenarios[0].randomSeed++; },
      copy => { copy.plan.controller.robot.maxSteps++; },
      copy => { copy.plan.controller.robot.batteryCapacity++; },
      copy => { copy.plan.controller.robot.lidarRange++; },
      copy => { copy.plan.controller.genome[0] += 0.1; },
      copy => { copy.rows[0].results.random.finalDistance = Infinity; },
      copy => { copy.rows.pop(); },
    ];
    for (const change of edit) {
      const copy = structuredClone(recorded);
      change(copy);
      expect(diagnoseReplay(recorded, copy).comparison).toBe('incompatible');
    }
    const explicit = structuredClone(recorded);
    explicit.plan.scenarios[0].randomSeed = 0;
    const measured = structuredClone(explicit);
    measured.plan.masterSeed++;
    expect(diagnoseReplay(explicit, measured).comparison).toBe('exact');
  });
});

function memoryStorage() {
  let current: string | null = null;
  return {
    getItem: () => current,
    setItem: (_key: string, data: string) => { current = data; },
  };
}

describe('bounded benchmark notebook', () => {
  it('validates immutable evidence on save and reopen, including a cancelled prefix', async () => {
    const storage = memoryStorage();
    const evidence = fixture(2, 1);
    const report = await createBenchmarkReport(evidence.plan, evidence.rows, 'cancelled');
    await saveNotebook(storage, ' Cancelled trial ', report, 'imported');
    const [item] = listNotebook(storage);
    report.rows[0].results.random.collisions += 1;
    const restored = await openNotebook(item);
    expect(item.entry).toMatchObject({ name: 'Cancelled trial', origin: 'imported' });
    expect(restored.status).toBe('cancelled');
    expect(restored.plan.scenarios).toHaveLength(2);
    expect(restored.rows[0].results.random.collisions).not.toBe(report.rows[0].results.random.collisions);
    expect(Object.isFrozen(restored.plan.controller.genome)).toBe(true);
    removeNotebook(storage, item);
    expect(listNotebook(storage)).toHaveLength(0);
  });

  it('does not evict entries on count, byte or quota errors', async () => {
    const storage = memoryStorage();
    const { plan, rows } = fixture(1);
    const report = await createBenchmarkReport(plan, rows, 'complete');
    for (let i = 0; i < NOTEBOOK_LIMIT; i++) await saveNotebook(storage, 'Trial ' + i, report, 'local');
    const full = storage.getItem();
    await expect(saveNotebook(storage, 'Extra', report, 'local')).rejects.toThrow(/full/);
    expect(storage.getItem()).toBe(full);
    const nearLimit = JSON.stringify(['x'.repeat(NOTEBOOK_BYTES - 8)]);
    storage.setItem(NOTEBOOK_KEY, nearLimit);
    await expect(saveNotebook(storage, 'Extra', report, 'local')).rejects.toThrow(/storage limit/);
    expect(storage.getItem()).toBe(nearLimit);
    await expect(saveNotebook({
      getItem: () => '[]', setItem: () => { throw new DOMException('Quota', 'QuotaExceededError'); },
    }, 'Extra', report, 'local')).rejects.toMatchObject({ name: 'QuotaExceededError' });
  });

  it('isolates corrupt entries and refuses to overwrite a corrupt index', async () => {
    const storage = memoryStorage();
    const { plan, rows } = fixture(1);
    const report = await createBenchmarkReport(plan, rows, 'complete');
    await saveNotebook(storage, 'Valid', report, 'local');
    const [valid] = JSON.parse(storage.getItem()!);
    storage.setItem(NOTEBOOK_KEY, JSON.stringify([null, { ...valid, report: '{bad' }, valid]));
    const [invalid, badJson, good] = listNotebook(storage);
    await expect(openNotebook(invalid)).rejects.toThrow(/corrupt/);
    await expect(openNotebook(badJson)).rejects.toThrow();
    expect((await openNotebook(good)).integrity).toBe(report.integrity);
    removeNotebook(storage, invalid);
    expect(listNotebook(storage)).toHaveLength(2);
    storage.setItem(NOTEBOOK_KEY, '{broken');
    await expect(saveNotebook(storage, 'Extra', report, 'local')).rejects.toThrow(/corrupt/);
    expect(storage.getItem()).toBe('{broken');
  });
});
