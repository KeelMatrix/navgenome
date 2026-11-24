import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import type { EvaluationResult } from '../core/types';
import type { PolicyId } from '../transfer/TransferSession';
import { ENGINE, POLICY_IDS, type BenchmarkPlan, type BenchmarkRow, type BenchmarkReport } from './Benchmark';

export const BENCHMARK_ROUNDOFF_LIMIT = 1e-7;
const MAX_DIFFERENCES = 8;
const continuous = ['startDistance', 'minDistance', 'finalDistance', 'distanceTraveled', 'fitness', 'energyUsed', 'energyRemaining'] as const;
const counts = ['steps', 'maxSteps', 'collisions', 'stationarySteps', 'checkpointsReached', 'totalCheckpoints'] as const;
const discrete = ['goalReached', 'timeToGoal', 'terminationReason', ...counts] as const;
type Value = EvaluationResult[keyof EvaluationResult];

export interface ReplayDifference {
  environmentId: string;
  policy: PolicyId;
  field: keyof EvaluationResult;
  recorded: Value;
  recomputed: Value;
  absoluteDifference: number | null;
  allowance: number;
}
interface ReplayEvidence {
  engine?: BenchmarkReport['engine'];
  plan: BenchmarkPlan;
  rows: readonly BenchmarkRow[];
}
type Comparison = 'not-recomputed' | 'exact' | 'within-roundoff' | 'mismatch' | 'incompatible';
export interface ReplayDiagnostic {
  comparison: Comparison;
  reason: string;
  differences: ReplayDifference[];
  differenceCount: number;
  maxDrift: number | null;
}

function withoutDifferences(comparison: Comparison, reason: string): ReplayDiagnostic {
  return { comparison, reason, differences: [], differenceCount: 0, maxDrift: null };
}

function incompatibility(recorded: ReplayEvidence, recomputed: ReplayEvidence): string | undefined {
  if ((recorded.engine ?? ENGINE) !== (recomputed.engine ?? ENGINE)) return 'Recorded and recomputed physics engines differ.';
  const a = recorded.plan;
  const b = recomputed.plan;
  if (canonical(a.controller.robot) !== canonical(b.controller.robot)) return 'Robot, sensor or episode settings differ.';
  if (canonical(a.controller.architecture) !== canonical(b.controller.architecture)
    || canonical(a.controller.genome) !== canonical(b.controller.genome)) return 'Controller architecture or weights differ.';
  if (a.scenarios.length !== b.scenarios.length) return 'Frozen suite sizes differ.';
  for (const [index, scenario] of a.scenarios.entries()) {
    const other = b.scenarios[index];
    if (canonical(scenario.environment) !== canonical(other.environment)) return 'Frozen environment geometry or order differs at layout ' + (index + 1) + '.';
    if (scenario.randomSeed !== other.randomSeed) return 'Recorded random action seed differs at layout ' + (index + 1) + '.';
  }
  if (recorded.rows.length !== recomputed.rows.length) return 'Completed layout counts differ.';
  let previousIndex = -1;
  for (const [index, row] of recorded.rows.entries()) {
    const scenarioIndex = a.scenarios.findIndex(scenario => scenario.environment.definition.id === row.environmentId);
    if (scenarioIndex <= previousIndex || row.environmentId !== recomputed.rows[index].environmentId) {
      return 'Recomputed rows do not match the recorded layout order.';
    }
    previousIndex = scenarioIndex;
  }
}

function validResult(result: EvaluationResult): boolean {
  return result && typeof result.goalReached === 'boolean'
    && (result.timeToGoal === null || Number.isFinite(result.timeToGoal))
    && continuous.every(field => Number.isFinite(result[field]))
    && counts.every(field => Number.isInteger(result[field]))
    && (result.terminationReason === 'goal' || result.terminationReason === 'battery' || result.terminationReason === 'step-budget');
}

/** Compares trusted, validated evidence or outcomes from the simulation. */
export function diagnoseReplay(recorded: ReplayEvidence, recomputed?: ReplayEvidence): ReplayDiagnostic {
  if (!recomputed) return withoutDifferences('not-recomputed', 'Run the comparison to recompute the recorded outcomes.');
  try {
    const incompatible = incompatibility(recorded, recomputed);
    if (incompatible) return withoutDifferences('incompatible', incompatible);
    if (!recorded.rows.length) return withoutDifferences('not-recomputed', 'There are no completed layouts to recompute.');

    const significant: ReplayDifference[] = [];
    const small: ReplayDifference[] = [];
    let maxDrift = 0;
    let differenceCount = 0;
    for (const [index, row] of recorded.rows.entries()) {
      for (const policy of POLICY_IDS) {
        const before = row.results[policy];
        const after = recomputed.rows[index].results[policy];
        if (!validResult(before) || !validResult(after)) {
          return withoutDifferences('incompatible', 'Replay evidence contains invalid or nonfinite outcomes.');
        }
        for (const field of [...discrete, ...continuous]) {
          const allowance = (continuous as readonly string[]).includes(field) ? BENCHMARK_ROUNDOFF_LIMIT : 0;
          const expected = before[field];
          const actual = after[field];
          if (expected === actual) continue;
          const delta = typeof expected === 'number' && typeof actual === 'number' ? Math.abs(expected - actual) : null;
          if (delta !== null && !Number.isFinite(delta)) return withoutDifferences('incompatible', 'Replay difference exceeds the numerical range.');
          if (allowance && delta !== null) maxDrift = Math.max(maxDrift, delta);
          const differences = !allowance || delta === null || delta > allowance ? significant : small;
          if (differences.length < MAX_DIFFERENCES) {
            differences.push({ environmentId: row.environmentId, policy, field, recorded: expected, recomputed: actual, absoluteDifference: delta, allowance });
          }
          differenceCount++;
        }
      }
    }
    const comparison = significant.length ? 'mismatch' : small.length ? 'within-roundoff' : 'exact';
    const reason = comparison === 'exact' ? 'Recomputed and verified. All recorded outcomes match exactly.'
      : comparison === 'within-roundoff' ? 'Recomputed with rounding differences. This is not an exact match.'
        : 'Recomputed outcomes differ beyond the allowed rounding or have different discrete values.';
    return { comparison, reason, maxDrift, differenceCount, differences: [...significant, ...small].slice(0, MAX_DIFFERENCES) };
  } catch {
    return withoutDifferences('incompatible', 'Replay evidence has an invalid suite or configuration.');
  }
}
