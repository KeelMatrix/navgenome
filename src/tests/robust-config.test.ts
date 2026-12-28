import { describe, expect, it } from 'vitest';
import { createDefaultRobustConfig, createEnvironmentSuites, plannedEvaluations, validateRobustConfig } from '../robust/RobustConfig';
import { COURSE_IDS } from '../environments/Course';
import { parseRobustArguments } from '../robust/RobustCli';

describe('robust configuration and dataset construction', () => {
  it('defaults to a four-layout training suite and four independent holdouts', () => {
    const config = createDefaultRobustConfig(); const suite = createEnvironmentSuites(config);
    expect(suite.training).toHaveLength(4); expect(suite.validation).toHaveLength(4);
    const trainIds = new Set(suite.training.map(e => e.definition.id));
    const trainSeeds = new Set(suite.training.map(e => e.definition.seed));
    expect(suite.validation.every(e => !trainIds.has(e.definition.id) && !trainSeeds.has(e.definition.seed))).toBe(true);
    expect(suite.validation.filter(e => e.definition.kind === 'procedural')).toHaveLength(3);
    const heldOut = suite.validation.find(e => e.definition.kind === 'builtin')!;
    expect(config.trainingFamilies).not.toContain(heldOut.definition.family);
    expect(plannedEvaluations(config)).toBe(1948);
    expect(createEnvironmentSuites(config)).toEqual(suite);
  });
  it('fails before training when the total episode budget would be exceeded', () => {
    const config = createDefaultRobustConfig(); config.maxTotalEvaluations = 1947;
    expect(() => validateRobustConfig(config)).toThrow(/1948.*1947/);
  });
  it('requires multiple training layouts, independent seeds, and a held-out family', () => {
    const config = createDefaultRobustConfig();
    expect(() => validateRobustConfig({ ...config, trainingFamilies: ['slalom'], proceduralCount: 0 })).toThrow(/2–20/);
    expect(() => validateRobustConfig({ ...config, validationSeed: config.environmentSeed })).toThrow(/independent/);
    expect(() => validateRobustConfig({ ...config, trainingFamilies: [...COURSE_IDS] })).toThrow(/held-out/);
    expect(() => validateRobustConfig({ ...config, evolution: { ...config.evolution, courseId: 'maze' },
      trainingFamilies: COURSE_IDS.filter(id => id !== 'slalom') })).toThrow(/held-out/);
    expect(() => validateRobustConfig({ ...config, generator: { ...config.generator, robotRadius: 10 } })).toThrow(/collision radius/);
  });
  it('validates fixed and generated worlds for a wide chassis before starting any evaluation', () => {
    const config = createDefaultRobustConfig();
    config.evolution.robot.radius = 17; config.generator.robotRadius = 17;
    const { training, validation } = createEnvironmentSuites(config);
    expect([...training, ...validation].every(environment => environment.clearanceRadius === 21)).toBe(true);
  });
});

describe('robust CLI arguments', () => {
  it('supports help and a small bounded deterministic workload', () => {
    expect(parseRobustArguments(['--help']).help).toBe(true);
    const a = parseRobustArguments(['--seed','7','--population','4','--generations','2','--steps','120','--battery','0.1','--procedural-count','1','--difficulty','easy','--families','open-field,slalom','--output','results/smoke.json']);
    expect(a.config.evolution.seed).toBe(7); expect(a.config.evolution.populationSize).toBe(4);
    expect(a.config.evolution.robot.batteryCapacity).toBe(0.1);
    expect(plannedEvaluations(a.config)).toBe(52);
    expect(a.config.environmentSeed).not.toBe(a.config.validationSeed);
    expect(a.output).toBe('results/smoke.json');
  });
  it.each([
    ['--unknown','4'], ['--battery','0'], ['--battery','Infinity'], ['--seed'], ['--seed','1','--seed','2'], ['--population','NaN'], ['--seed','-1'],
    ['--generations','2.5'], ['--difficulty','extreme'], ['--validation-count','3'], ['--families','slalom,slalom'],
    ['--families','unknown'], ['--population','200','--generations','1000'], ['--max-evaluations','1000001'],
  ])('rejects malformed or excessive options %j', (...argv) => expect(() => parseRobustArguments(argv)).toThrow());
});
