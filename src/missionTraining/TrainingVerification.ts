import { BENCHMARK_ROUNDOFF_LIMIT } from '../benchmark/ReplayDiagnostic';
import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { diagnoseMissionReplay } from '../missions/Evidence';
import { MissionTrainer } from './Training';
import { artifactReport, trainingCaseCount, validateTrainingArtifact, type TrainingArtifact } from './TrainingArtifact';

/** Re-execute the measured prefix, including partial-generation ticks before evaluation.
 * Seeded selection runs independently of all recorded scores and genomes. */
export function verifyTrainingArtifact(input: TrainingArtifact) {
  const file = validateTrainingArtifact(input);
  const trainer = new MissionTrainer(file.plan);
  trainer.startBaseline();
  let spent = 0;
  function advanceTo(target: number, training: boolean) {
    while (spent < target) {
      if (!trainer.active) {
        if (training && trainer.phase === 'baseline-complete') trainer.startEvolution();
        else break;
      }
      trainer.advance(Math.min(target - spent, 8192));
      spent = trainer.snapshot().ticks;
    }
  }
  advanceTo(file.counts.evaluationStartTick ?? file.counts.ticks, true);
  if (file.counts.evaluationStartTick !== null && trainer.snapshot().champion) {
    if (trainer.active) trainer.cancel();
    trainer.startEvaluation();
    advanceTo(file.counts.ticks, false);
  }
  if (trainer.phase === 'baseline-complete' && (file.phase === 'evolving' || file.phase === 'cancelled')) trainer.startEvolution();
  if (file.phase === 'cancelled') trainer.cancel();
  const recomputed = trainer.snapshot();
  const differences: string[] = [];
  let mismatch = false, maxDrift = 0;
  function discrete(path: string, left: unknown, right: unknown) {
    if (canonical(left) !== canonical(right)) { differences.push(path); mismatch = true; }
  }
  function continuous(path: string, left: number, right: number) {
    const delta = Math.abs(left - right);
    if (delta === 0) return;
    differences.push(path); maxDrift = Math.max(maxDrift, delta);
    if (delta > BENCHMARK_ROUNDOFF_LIMIT) mismatch = true;
  }
  discrete('phase', file.phase, recomputed.phase);
  for (const key of ['candidates','episodes','ticks','evaluationStartTick'] as const) discrete(key, file.counts[key], recomputed[key]);
  discrete('history.length', file.history.length, recomputed.history.length);
  for (const [i, row] of file.history.entries()) {
    const measured = recomputed.history[i];
    if (!measured) break;
    for (const key of ['generation','winnerId','championId','successfulEpisodes','completedEpisodes','physicsTicks'] as const) {
      discrete('history[' + i + '].' + key, row[key], measured[key]);
    }
    for (const key of ['best','mean'] as const) continuous('history[' + i + '].' + key, row[key], measured[key]);
  }
  const genomes = [];
  for (const group of ['initial','champion'] as const) {
    const actual = recomputed[group];
    if (!actual) { differences.push(group + ' missing'); mismatch = true; continue; }
    const candidate = file[group];
    const weights = candidate.genome.map((value, i) => Math.abs(value - actual.genome[i]));
    genomes.push({ group, recordedId: candidate.id, recomputedId: actual.id,
      differingWeights: weights.filter(delta => delta !== 0).length, maxAbsoluteDifference: Math.max(...weights) });
    discrete(group + '.id', candidate.id, actual.id);
    discrete(group + '.genome', candidate.genome, actual.genome);
    continuous(group + '.fitness', candidate.fitness, actual.fitness);
  }
  const cases = [];
  for (const group of ['reference','initial','champion','evaluation'] as const) {
    const actual = group === 'initial' || group === 'champion' ? recomputed[group]?.cases ?? [] : recomputed[group];
    discrete(group + '.caseCount', trainingCaseCount(file, group), actual.length);
    for (let i = 0; i < Math.min(trainingCaseCount(file, group), actual.length); i++) {
      const diagnostic = diagnoseMissionReplay(artifactReport(file, group, i), actual[i]);
      cases.push({ group, index: i, ...diagnostic });
      if (diagnostic.comparison !== 'exact') differences.push(group + '[' + i + '] ' + diagnostic.comparison);
      if (diagnostic.comparison === 'incompatible' || diagnostic.comparison === 'mismatch') mismatch = true;
      maxDrift = Math.max(maxDrift, diagnostic.maxDrift ?? 0);
    }
  }
  return { comparison: mismatch ? 'mismatch' : differences.length ? 'within-roundoff' : 'exact',
    differences, maxDrift, cases, genomes, recordedCounts: file.counts, recomputedCounts: { candidates: recomputed.candidates,
      episodes: recomputed.episodes, ticks: recomputed.ticks, evaluationStartTick: recomputed.evaluationStartTick } };
}
