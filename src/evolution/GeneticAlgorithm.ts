import type { ExperimentConfig } from '../core/types';
import type { SeededRandom } from '../core/Random';

export const MAX_WEIGHT = 8;
export type GeneticConfig = Pick<ExperimentConfig, 'mutationRate' | 'mutationSigma' | 'eliteFraction' | 'tournamentSize' | 'crossoverRate'>;
export interface ScoredGenome { id: string; genome: number[]; result: { fitness: number } | null }
export interface UnevaluatedIndividual { id: string; genome: number[]; result: null }

function fitness(individual: ScoredGenome): number {
  const value = individual.result?.fitness;
  return value !== undefined && Number.isFinite(value) ? value : -Infinity;
}

/** Select with replacement, so small populations support any tournament size. */
export function selectTournament<T extends ScoredGenome>(population: readonly T[], size: number, rng: SeededRandom): T {
  if (population.length === 0 || !Number.isInteger(size) || size < 1) throw new RangeError('Tournament needs a population and a positive integer size.');
  let best = population[rng.int(population.length)];
  for (let index = 1; index < size; index++) {
    const candidate = population[rng.int(population.length)];
    if (fitness(candidate) > fitness(best)) best = candidate;
  }
  return best;
}

/** Uniform crossover returns a fresh genome and never changes either parent. */
export function crossoverGenomes(a: readonly number[], b: readonly number[], probability: number, rng: SeededRandom): number[] {
  if (a.length !== b.length || a.length === 0) throw new RangeError('Parents must have matching nonempty genomes.');
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) throw new RangeError('Crossover probability must be between 0 and 1.');
  if (rng.next() >= probability) return a.slice();
  return a.map((gene, index) => rng.next() < 0.5 ? gene : b[index]);
}

/** Gaussian perturbations include a 5% chance of a three-sigma exploration step. */
export function mutateGenome(genome: readonly number[], rate: number, sigma: number, rng: SeededRandom): number[] {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1 || !Number.isFinite(sigma) || sigma < 0) throw new RangeError('Invalid mutation settings.');
  return genome.map(gene => {
    if (!Number.isFinite(gene)) throw new RangeError('Genome weights must be finite.');
    const perturbation = rng.next() < rate ? rng.gaussian() * sigma * (rng.next() < 0.05 ? 3 : 1) : 0;
    return Math.min(MAX_WEIGHT, Math.max(-MAX_WEIGHT, gene + perturbation));
  });
}

/** Stable ranking also makes tied fitness values reproducible across generations. */
export function rankPopulation<T extends ScoredGenome>(population: readonly T[]): T[] {
  return population.slice().sort((a, b) => fitness(b) - fitness(a));
}

export function reproduce<T extends ScoredGenome>(population: readonly T[], config: GeneticConfig, rng: SeededRandom, generation: number): UnevaluatedIndividual[] {
  if (population.length === 0 || population.some(individual => individual.result === null)) throw new Error('Evaluate every individual before reproduction.');
  if (!Number.isFinite(config.eliteFraction) || config.eliteFraction < 0 || config.eliteFraction > 1) throw new RangeError('Elite fraction must be between 0 and 1.');
  const ranked = rankPopulation(population);
  const eliteCount = Math.max(1, Math.min(population.length, Math.floor(population.length * config.eliteFraction)));
  const next: UnevaluatedIndividual[] = [];
  for (let index = 0; index < population.length; index++) {
    let genome: number[];
    if (index < eliteCount) {
      genome = ranked[index].genome.slice();
    } else {
      const a = selectTournament(population, config.tournamentSize, rng);
      const b = selectTournament(population, config.tournamentSize, rng);
      genome = mutateGenome(crossoverGenomes(a.genome, b.genome, config.crossoverRate, rng), config.mutationRate, config.mutationSigma, rng);
    }
    next.push({ id: `g${generation}-r${index + 1}`, genome, result: null });
  }
  return next;
}
