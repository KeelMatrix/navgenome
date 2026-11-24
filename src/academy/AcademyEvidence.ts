import { SeededRandom } from '../core/Random';
import { mutateGenome } from '../evolution/GeneticAlgorithm';
import { replayMission } from '../missions/Evidence';
import { changedWeights, mutationRule, validateAcademyOutcome, type AcademyOutcome } from './Academy';

export const MAX_ACADEMY_BYTES = 512 * 1024;
export function academyFile(outcome: AcademyOutcome) {
  return { format:'navgenome-academy-investigation' as const, version:1 as const, outcome };
}
export function parseAcademyFile(text: string): AcademyOutcome {
  if (text.length > MAX_ACADEMY_BYTES || new TextEncoder().encode(text).length > MAX_ACADEMY_BYTES) throw new Error('Academy investigation exceeds 512 KiB.');
  const f = JSON.parse(text);
  if (f?.format !== 'navgenome-academy-investigation' || f.version !== 1 || Object.keys(f).length !== 3) throw new Error('Unsupported Academy investigation format.');
  return validateAcademyOutcome(f.outcome);
}

export function mutationEvidence(o: AcademyOutcome) {
  if (o.activity !== 'mutation' || o.mutationSeed === null) return null;
  const parent = o.reports[1].deployment.controller, child = o.reports[2].deployment.controller;
  if (parent.kind !== 'neural' || child.kind !== 'neural') throw new Error('Missing mutation genomes.');
  return { ...mutationRule, seed:o.mutationSeed, parent:parent.genome, offspring:child.genome, changed:changedWeights(parent.genome,child.genome) };
}

/** Explicit bounded CLI verification. Stored data is never updated by verification. */
export function verifyAcademy(outcome: AcademyOutcome, regenerate = false) {
  const o = validateAcademyOutcome(outcome);
  const flights = o.reports.map((r,i) => {
    const { comparison, reason, differences, maxDrift, discreteAgreement } = replayMission(r);
    return { label:o.labels[i], comparison, reason, differences, maxDrift, discreteAgreement };
  });
  const mutation = mutationEvidence(o);
  if (regenerate && !mutation) throw new Error('Choose a mutation lesson to regenerate offspring weights.');
  const regenerated = regenerate && mutation ? mutateGenome(mutation.parent, mutation.rate, mutation.sigma, new SeededRandom(mutation.seed)) : null;
  const changed = regenerated && mutation ? changedWeights(mutation.offspring, regenerated) : null;
  return { flights, mutationRegeneration:changed ? { comparison:changed.length ? 'mismatch' : 'exact', differingWeights:changed.length,
    maxAbsoluteDifference:changed.reduce((m,p) => Math.max(m,Math.abs(p.after-p.before)),0) } : null };
}
