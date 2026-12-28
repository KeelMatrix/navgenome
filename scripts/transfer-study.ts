import { createDefaultRobustConfig, createEnvironmentSuites, environmentSeeds } from '../src/robust/RobustConfig';
import { RobustEvolutionRunner } from '../src/robust/RobustEvolutionRunner';
import { assessChampion, createRobustReport, parseRobustReport } from '../src/robust/RobustReport';
import { ENGINE_VERSION } from '../src/robust/CompletedEpisode';

// One statistical unit per independent training run, never per episode.
function interval(values: number[], lower = 0) {
  const mean = values.reduce((a,b) => a + b, 0) / values.length;
  const margin = (1 - lower) * Math.sqrt(Math.log(2 / 0.05) / (2 * values.length));
  return { mean, lower95: Math.max(lower, mean - margin), upper95: Math.min(1, mean + margin) };
}

function run(seed: number) {
  const config = { ...createDefaultRobustConfig(), ...environmentSeeds(seed), generations: 6 };
  config.evolution.seed = seed;
  config.evolution.populationSize = 24;
  const { training, validation } = createEnvironmentSuites(config);
  const runner = new RobustEvolutionRunner(config.evolution, training);
  for (let i = 0; i < config.generations; i++) runner.runGeneration();
  const assessment = assessChampion(config, runner, validation);
  const report = parseRobustReport(createRobustReport(config, runner, validation, assessment, 0));
  const g = report.scientific.generalization;
  const transfer = g.crossFamilyTransfer.find(row => row.family === 'narrow-passages')!;
  return {
    seed, scientificHash: report.scientificHash,
    trainingSuccess: g.proceduralTraining!.successRate,
    heldOutSuccess: g.proceduralEvaluation.successRate,
    matchedGap: g.matchedGap!.successRate,
    narrowPassagesSuccess: Number(transfer.result.goalReached),
    randomByLayout: g.randomByLayout,
  };
}

const runs = Array.from({ length: 20 }, (_, index) => run(101 + index));
console.log(JSON.stringify({
  engine: ENGINE_VERSION, population: 24, generations: 6, interval: '95% Hoeffding by independent training seed',
  trainingSlalom: interval(runs.map(row => row.trainingSuccess)),
  unseenSlalom: interval(runs.map(row => row.heldOutSuccess)),
  pairedSlalomGap: interval(runs.map(row => row.matchedGap), -1),
  narrowPassages: interval(runs.map(row => row.narrowPassagesSuccess)),
  runs,
}, null, 2));
