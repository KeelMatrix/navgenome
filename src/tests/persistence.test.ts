import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, cloneConfig } from '../experiments/ExperimentConfig';
import { controllerFile, experimentFile, loadLocal, parseController, parseExperiment, parseImport, saveLocal, validateConfig } from '../experiments/ExperimentStorage';
import { EvolutionRunner } from '../evolution/EvolutionRunner';
import { NeuralController } from '../controllers/NeuralController';
import { Simulation } from '../core/Simulation';
import { calculateFitness } from '../evolution/Fitness';

function completedRun() {
  const config = cloneConfig(DEFAULT_CONFIG); config.populationSize = 20; config.robot.maxSteps = 60;
  const runner = new EvolutionRunner(config); runner.tick(60);
  return runner;
}
describe('portable controller and experiment storage', () => {
  it('preserves an older local experiment when the new engine autosaves', () => {
    const oldKey = 'navgenome.experiment.v1';
    const entries = new Map([[oldKey, '{"version":1}']]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => entries.set(key, value) });
    try {
      expect(loadLocal).toThrow(/version 1/);
      const run = completedRun();
      const current = experimentFile(run.config, run.generation, run.history, run.champion);
      saveLocal(current);
      expect(loadLocal()).toEqual(current);
      expect(entries.get(oldKey)).toBe('{"version":1}');
    } finally { vi.unstubAllGlobals(); }
  });

  it('round-trips champion weights, architecture, robot settings, and replay behavior', () => {
    const runner = completedRun();
    const file = controllerFile(runner.champion!, runner.config);
    const restored = parseController(JSON.parse(JSON.stringify(file)));
    expect(restored).toEqual(file);
    const sim = new Simulation(runner.world, restored.robot, new NeuralController(restored.genome, restored.architecture));
    while (!sim.state.done) sim.step();
    expect(calculateFitness(sim.result())).toBe(runner.champion!.result.fitness);
  });
  it('round-trips an experiment without pretending to store a population checkpoint', () => {
    const runner = completedRun();
    const file = experimentFile(runner.config, runner.generation, runner.history, runner.champion);
    expect(parseExperiment(JSON.parse(JSON.stringify(file)))).toEqual(file);
    expect(file.continuation).toBe('champion-only');
    expect(parseImport(JSON.stringify(file)).format).toBe('navgenome-experiment');
  });
  it.each(['length', 'nan', 'infinity', 'string', 'unbounded'] as const)('rejects invalid %s genome', kind => {
    const runner = completedRun(); const file = controllerFile(runner.champion!, runner.config);
    if (kind === 'length') file.genome.pop();
    if (kind === 'nan') file.genome[0] = NaN;
    if (kind === 'infinity') file.genome[0] = Infinity;
    if (kind === 'string') (file.genome as unknown[])[0] = '0.1';
    if (kind === 'unbounded') file.genome[0] = 11;
    expect(() => parseController(file)).toThrow();
  });
  it('rejects mismatched sensor dimensions and unsupported versions', () => {
    const runner = completedRun(); const file = controllerFile(runner.champion!, runner.config);
    expect(() => parseController({ ...file, version: 1 })).toThrow(/version/);
    expect(() => parseController({ ...file, architecture: { ...file.architecture, inputs: 8 } })).toThrow(/sensors/);
    expect(() => parseImport('null')).toThrow();
    expect(() => parseImport('not json')).toThrow();
  });
  it('rejects maliciously large input, invalid history, and mismatched champion metadata', () => {
    expect(() => parseImport(' '.repeat(5_000_001))).toThrow(/5 MB/);
    const runner = completedRun(); const file = experimentFile(runner.config, runner.generation, runner.history, runner.champion);
    expect(() => parseExperiment({ ...file, history: [{ ...file.history[0], mean: NaN }] })).toThrow();
    expect(() => parseExperiment({ ...file, configuration: { ...file.configuration, seed: 999 } })).toThrow(/metadata/);
  });
  it('rejects unbounded settings before a worker can allocate a population', () => {
    expect(() => validateConfig({ ...DEFAULT_CONFIG, populationSize: 1e9 })).toThrow();
    expect(() => validateConfig({ ...DEFAULT_CONFIG, seed: NaN })).toThrow();
    expect(() => validateConfig({ ...DEFAULT_CONFIG, robot: { ...DEFAULT_CONFIG.robot, maxSteps: -1 } })).toThrow();
    expect(() => validateConfig({ ...DEFAULT_CONFIG, courseId: 'unknown' })).toThrow();
    expect(validateConfig(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG);
  });
});
