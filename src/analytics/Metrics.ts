import type { GenerationStats, Individual } from '../core/types';

/** Only completed, finite evaluations are accepted into reported statistics. */
export function generationMetrics(population: readonly Individual[], generation: number, durationMs: number, physicsSteps: number): GenerationStats {
  if (population.length === 0 || population.some(individual => individual.result === null || !Number.isFinite(individual.result.fitness))) {
    throw new Error('Generation statistics require a fully evaluated finite population.');
  }
  const results = population.map(individual => individual.result!);
  const ranked = results.slice().sort((a, b) => a.fitness - b.fitness);
  const midpoint = Math.floor(ranked.length / 2);
  const median = ranked.length % 2 ? ranked[midpoint].fitness : (ranked[midpoint - 1].fitness + ranked[midpoint].fitness) / 2;
  const duration = Math.max(0.001, Number.isFinite(durationMs) ? durationMs : 0.001);
  const best = ranked[ranked.length - 1];
  return {
    generation, best: best.fitness, mean: results.reduce((sum, result) => sum + result.fitness, 0) / results.length,
    median, worst: ranked[0].fitness, successRate: results.filter(result => result.goalReached).length / results.length,
    championTime: best.timeToGoal, averageCollisions: results.reduce((sum, result) => sum + result.collisions, 0) / results.length,
    evaluated: results.length, durationMs: duration, evaluationsPerSecond: results.length * 1000 / duration,
    stepsPerSecond: Math.max(0, physicsSteps) * 1000 / duration,
  };
}
