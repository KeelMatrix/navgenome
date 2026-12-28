import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseRobustArguments, ROBUST_HELP } from '../src/robust/RobustCli';
import { ASSESSMENT_RUNS, createEnvironmentSuites, plannedEvaluations } from '../src/robust/RobustConfig';
import { RobustEvolutionRunner } from '../src/robust/RobustEvolutionRunner';
import { assessChampion, createRobustReport, exportRobustChampion, parseRobustReport } from '../src/robust/RobustReport';
import { parseController } from '../src/experiments/ExperimentStorage';

async function main(): Promise<void> {
  const options = parseRobustArguments(process.argv.slice(2));
  if (options.help) { console.log(ROBUST_HELP); return; }
  const { config } = options;
  const reportPath = resolve(options.output), championPath = resolve(options.championOutput);
  if (reportPath.toLocaleLowerCase('en-US') === championPath.toLocaleLowerCase('en-US')) throw new Error('Report and champion output paths must be different.');
  const started = performance.now();
  const suite = createEnvironmentSuites(config);
  console.log(`NavGenome robust evolution · seed ${config.evolution.seed} · ${suite.training.length} training / ${suite.validation.length} held-out layouts · ${plannedEvaluations(config)} planned episodes`);
  const runner = new RobustEvolutionRunner(config.evolution, suite.training, { maxTotalEvaluations: config.maxTotalEvaluations - suite.validation.length * ASSESSMENT_RUNS });
  for (let generation = 0; generation < config.generations; generation++) {
    const s = runner.runGeneration();
    console.log(`G${String(s.generation).padStart(3, '0')} | aggregate best ${s.best.toFixed(2)} mean ${s.mean.toFixed(2)} worst ${s.worst.toFixed(2)} | mean training success ${(s.meanSuccessRate * 100).toFixed(1)}% | ${s.evaluatedEpisodes} episodes`);
  }
  const assessment = assessChampion(config, runner, suite.validation);
  const report = createRobustReport(config, runner, suite.validation, assessment, performance.now() - started);
  // Validate both output schemas before writing either file.
  parseRobustReport(JSON.parse(JSON.stringify(report)));
  const champion = exportRobustChampion(report);
  parseController(champion);
  await mkdir(dirname(reportPath), { recursive: true });
  await mkdir(dirname(championPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(championPath, `${JSON.stringify(champion, null, 2)}\n`, 'utf8');
  const s = report.scientific;
  console.log('\nHeld-out comparison (identical worlds, sensors, physics, and episode budgets):');
  for (const [label, result] of [
    ['Evolved champion', s.validation.statistics], ['Reactive baseline', s.baselines.reactive.statistics], ['Random baseline', s.baselines.random.statistics],
  ] as const) {
    console.log(`${label.padEnd(18)} ${result.successes}/${result.environmentCount} success (${(result.successRate * 100).toFixed(1)}%) | mean fitness ${result.meanFitness.toFixed(2)} | worst ${result.worstFitness.toFixed(2)} | mean collisions ${result.meanCollisions.toFixed(1)}`);
  }
  console.log(JSON.stringify({ report: reportPath, champion: championPath, scientificHash: report.scientificHash,
    training: s.trainingStatistics, validation: s.validation.statistics, generalization: s.generalization,
    evaluations: s.counts.totalEvaluations, physicsSteps: s.counts.totalPhysicsSteps, wallSeconds: Number((report.performance.wallMs / 1000).toFixed(3)),
  }, null, 2));
}
main().catch((error: unknown) => { console.error(`NavGenome robust-train: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
