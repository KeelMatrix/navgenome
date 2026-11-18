import { canonicalScientificJson as canonical } from '../core/CanonicalJson';
import { SeededRandom } from '../core/Random';
import type { EvaluationResult, World } from '../core/types';
import { createBuiltinDefinition, createProceduralDefinition, instantiateEnvironment, parseEnvironmentDefinition } from '../environments/ProceduralCourse';
import { calculateFitness } from '../evolution/Fitness';
import { parseController, type ControllerFile } from '../experiments/ExperimentStorage';
import { immutableCopy, summarizeEvaluations } from '../robust/Evaluation';
import type { BuiltinCourseId, Difficulty, EnvironmentInstance, EvaluationStatistics } from '../robust/types';
import { TransferSession, type PolicyId } from '../transfer/TransferSession';

export const MAX_LAYOUTS = 8;
export const MAX_REPORT_BYTES = 1_000_000;
export const POLICY_IDS = ['champion', 'reactive', 'random'] as const;
export const ENGINE = 'navgenome-fixed-step-v1';
export type BenchmarkStatus = 'running' | 'complete' | 'cancelled' | 'failed';
type Novelty = 'recorded-training-geometry' | 'outside-recorded-training-geometry' | 'unknown';

export interface BenchmarkScenario {
  environment: EnvironmentInstance;
  randomSeed: number;
  novelty: Novelty;
}
export interface BenchmarkPlan {
  controller: ControllerFile;
  masterSeed: number;
  difficulty: Difficulty;
  scenarios: BenchmarkScenario[];
}
export interface BenchmarkRow {
  environmentId: string;
  results: Record<PolicyId, EvaluationResult>;
}
export interface BenchmarkReport {
  format: 'navgenome-benchmark';
  version: 1;
  engine: typeof ENGINE;
  purpose: 'exploratory';
  plan: BenchmarkPlan;
  status: Exclude<BenchmarkStatus, 'running'> | 'incomplete';
  rows: BenchmarkRow[];
  summary: Record<PolicyId, EvaluationStatistics | null>;
  integrity: string;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object.');
  return value as Record<string, unknown>;
}

function uint(value: unknown, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new Error('Invalid ' + label + '.');
  }
  return value;
}

function difficultyOf(value: unknown): Difficulty {
  if (value === 'easy' || value === 'medium' || value === 'hard') return value;
  throw new Error('Unknown benchmark difficulty.');
}

/** Ignore IDs, spawn jitter, and obstacle ordering when checking obstacle geometry. */
export function geometryKey(world: World): string {
  return canonical([world.width, world.height, world.obstacles.map(obstacle => canonical(obstacle)).sort()]);
}

function trainingGeometry(controller: ControllerFile): Set<string> | null {
  const provenance = controller.training.provenance;
  if (!provenance) return null;
  const keys = new Set<string>();
  for (const id of provenance.environmentIds) {
    const builtin = /^builtin-v1:([^:]+):(\d+)$/.exec(id);
    const procedural = /^slalom-v1:slalom:(easy|medium|hard):(\d+):w([^:]+):h([^:]+):r([^:]+):m([^:]+):g([^:]+):a([^:]+)$/.exec(id);
    try {
      let definition;
      if (builtin) {
        definition = createBuiltinDefinition(builtin[1] as BuiltinCourseId, Number(builtin[2]));
      } else if (procedural) {
        const [, band, seed, w, h, r, m, g, a] = procedural;
        const [width, height, robotRadius, safetyMargin, gridSize, maxAttempts] = [w, h, r, m, g, a].map(Number);
        // Unknown provenance is preferable to doing unbounded work on imported metadata.
        if ((width / gridSize + 1) * (height / gridSize + 1) * maxAttempts > 160_000) return null;
        definition = createProceduralDefinition(Number(seed), difficultyOf(band), { width, height, robotRadius, safetyMargin, gridSize, maxAttempts });
      } else return null;
      if (definition.id !== id) return null;
      keys.add(geometryKey(instantiateEnvironment(definition).world));
    } catch {
      return null;
    }
  }
  return keys;
}

function identify(scenarios: BenchmarkScenario[], controller: ControllerFile): void {
  const known = trainingGeometry(controller);
  const seen = new Set<string>();
  for (const scenario of scenarios) {
    const key = geometryKey(scenario.environment.world);
    if (seen.has(key)) throw new Error('Benchmark contains duplicate obstacle geometry.');
    seen.add(key);
    scenario.novelty = known === null ? 'unknown' : known.has(key)
      ? 'recorded-training-geometry' : 'outside-recorded-training-geometry';
  }
}

export function createBenchmarkPlan(input: ControllerFile, masterSeed: number, difficulty: Difficulty, count: number): BenchmarkPlan {
  const controller = parseController(input);
  uint(masterSeed, 0xffffffff, 'master seed');
  uint(count, MAX_LAYOUTS, 'layout count');
  if (!count) throw new Error('Select at least one layout.');
  difficultyOf(difficulty);
  const layouts = new SeededRandom(masterSeed);
  const actions = new SeededRandom((masterSeed ^ 0x42454e43) >>> 0);
  const scenarios: BenchmarkScenario[] = Array.from({ length: count }, () => ({
    environment: instantiateEnvironment(createProceduralDefinition(layouts.int(2 ** 32), difficulty, { robotRadius: controller.robot.radius })),
    randomSeed: actions.int(2 ** 32),
    novelty: 'unknown',
  }));
  identify(scenarios, controller);
  return immutableCopy({ controller, masterSeed, difficulty, scenarios });
}

function parsePlan(value: unknown): BenchmarkPlan {
  const source = record(value);
  const controller = parseController(source.controller);
  const masterSeed = uint(source.masterSeed, 0xffffffff, 'master seed');
  const difficulty = difficultyOf(source.difficulty);
  if (!Array.isArray(source.scenarios) || source.scenarios.length < 1 || source.scenarios.length > MAX_LAYOUTS) {
    throw new Error('Invalid benchmark layout count.');
  }
  const scenarios: BenchmarkScenario[] = source.scenarios.map(item => {
    const scenario = record(item);
    const saved = record(scenario.environment);
    const definition = parseEnvironmentDefinition(saved.definition);
    // Version 1 supports only the default generation work bounds.
    const expected = createProceduralDefinition(definition.seed, difficulty, { robotRadius: controller.robot.radius });
    if (canonical(definition) !== canonical(expected)) throw new Error('Unsupported benchmark environment settings.');
    const environment = instantiateEnvironment(expected);
    if (canonical(saved) !== canonical(environment)) throw new Error('Saved geometry does not match its reproducible definition.');
    return { environment, randomSeed: uint(scenario.randomSeed, 0xffffffff, 'random action seed'), novelty: 'unknown' };
  });
  identify(scenarios, controller);
  return immutableCopy({ controller, masterSeed, difficulty, scenarios });
}

export function summarizeBenchmark(rows: readonly BenchmarkRow[]): BenchmarkReport['summary'] {
  const summarize = (id: PolicyId) => rows.length
    ? summarizeEvaluations(rows.map(row => ({ environmentId: row.environmentId, result: row.results[id] }))) : null;
  return { champion: summarize('champion'), reactive: summarize('reactive'), random: summarize('random') };
}

export function scenarioSession(plan: BenchmarkPlan, index: number): TransferSession {
  const scenario = plan.scenarios[index];
  if (!scenario) throw new Error('Benchmark scenario is unavailable.');
  return new TransferSession(scenario.environment, plan.controller, plan.controller.robot, scenario.randomSeed);
}

export function finishedRow(session: TransferSession): BenchmarkRow {
  if (!session.done) throw new Error('All three policies must finish before recording a row.');
  const [champion, reactive, random] = session.outcomes();
  if (!champion || !reactive || !random) throw new Error('A benchmark requires all three policies.');
  return {
    environmentId: session.environment.definition.id,
    results: { champion: champion.result, reactive: reactive.result, random: random.result },
  };
}

/** Publish only full rows, even if one policy finishes early. */
export class BenchmarkRunner {
  readonly plan: BenchmarkPlan;
  private completed: BenchmarkRow[] = [];
  private session: TransferSession | undefined;

  constructor(plan: BenchmarkPlan, readonly limit = plan.scenarios.length) {
    this.plan = parsePlan(plan);
    uint(limit, this.plan.scenarios.length, 'replay layout count');
  }

  get done(): boolean { return this.completed.length === this.limit; }
  get completedCount(): number { return this.completed.length; }
  rows(): BenchmarkRow[] { return structuredClone(this.completed); }

  advance(chunk: number): void {
    if (!uint(chunk, 1000, 'benchmark chunk')) throw new Error('Benchmark chunk must be positive.');
    if (this.done) return;
    this.session ??= scenarioSession(this.plan, this.completed.length);
    this.session.step(chunk);
    if (this.session.done) {
      this.completed.push(finishedRow(this.session));
      this.session = undefined;
    }
  }
}

function validateEpisode(value: unknown, plan: BenchmarkPlan, index: number): EvaluationResult {
  const result = record(value) as unknown as EvaluationResult;
  const { world } = plan.scenarios[index].environment;
  const robot = plan.controller.robot;
  const diagonal = Math.hypot(world.width, world.height);
  const steps = uint(result.steps, robot.maxSteps, 'episode steps');
  const bounded = (value: number, maximum: number) => typeof value === 'number' && value >= 0 && value <= maximum;
  if (!bounded(result.startDistance, diagonal) || !bounded(result.minDistance, diagonal) || !bounded(result.finalDistance, diagonal)
    || Math.abs(result.startDistance - Math.hypot(world.goal.x - world.spawn.x, world.goal.y - world.spawn.y)) > 1e-9
    || !bounded(result.distanceTraveled, robot.maxWheelSpeed * robot.fixedDt * steps + 1e-7)
    || typeof result.goalReached !== 'boolean' || result.goalReached !== (result.finalDistance <= world.goal.radius)
    || (result.goalReached ? result.timeToGoal !== steps * robot.fixedDt : result.timeToGoal !== null || steps !== robot.maxSteps)
    || result.maxSteps !== robot.maxSteps || result.totalCheckpoints !== world.checkpoints.length) {
    throw new Error('Invalid completed benchmark episode.');
  }
  uint(result.collisions, steps, 'collision steps');
  uint(result.stationarySteps, steps, 'stationary steps');
  uint(result.checkpointsReached, world.checkpoints.length, 'checkpoint count');
  if (!Number.isFinite(result.fitness) || Math.abs(calculateFitness(result) - result.fitness) > 1e-9) {
    throw new Error('Invalid benchmark fitness.');
  }
  return {
    goalReached: result.goalReached, timeToGoal: result.timeToGoal, steps, maxSteps: robot.maxSteps,
    startDistance: result.startDistance, minDistance: result.minDistance, finalDistance: result.finalDistance,
    collisions: result.collisions, distanceTraveled: result.distanceTraveled, stationarySteps: result.stationarySteps,
    checkpointsReached: result.checkpointsReached, totalCheckpoints: result.totalCheckpoints, fitness: result.fitness,
  };
}

function validateShape(value: unknown): void {
  let nodes = 0;
  const visit = (item: unknown, depth: number) => {
    if (++nodes > 24_000 || depth > 16) throw new Error('Report exceeds JSON depth or collection limits.');
    if (item && typeof item === 'object') {
      const values = Object.values(item);
      if (values.length > 4096) throw new Error('Report collection is too large.');
      for (const child of values) visit(child, depth + 1);
    }
  };
  visit(value, 0);
}

async function integrity(payload: Omit<BenchmarkReport, 'integrity'>): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(payload)));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function createBenchmarkReport(plan: BenchmarkPlan, rows: BenchmarkRow[], status: BenchmarkReport['status']): Promise<BenchmarkReport> {
  const payload = { format: 'navgenome-benchmark', version: 1, engine: ENGINE, purpose: 'exploratory', plan, rows, status, summary: summarizeBenchmark(rows) } as const;
  return { ...payload, integrity: await integrity(payload) };
}

export async function parseBenchmarkReport(text: string): Promise<BenchmarkReport> {
  if (text.length > MAX_REPORT_BYTES || new TextEncoder().encode(text).byteLength > MAX_REPORT_BYTES) {
    throw new Error('Benchmark report exceeds 1 MB.');
  }
  const parsed: unknown = JSON.parse(text);
  validateShape(parsed);
  const source = record(parsed);
  if (source.format !== 'navgenome-benchmark' || source.version !== 1 || source.engine !== ENGINE || source.purpose !== 'exploratory') {
    throw new Error('Unsupported benchmark report version, engine, or purpose.');
  }
  const plan = parsePlan(source.plan);
  const status = source.status;
  if (status !== 'complete' && status !== 'cancelled' && status !== 'failed' && status !== 'incomplete') {
    throw new Error('Invalid benchmark status.');
  }
  if (!Array.isArray(source.rows) || source.rows.length > plan.scenarios.length
    || (status === 'complete') !== (source.rows.length === plan.scenarios.length)) throw new Error('Inconsistent completed layout count.');
  const rows = source.rows.map((item, index) => {
    const row = record(item);
    const environmentId = plan.scenarios[index].environment.definition.id;
    if (row.environmentId !== environmentId) throw new Error('Benchmark rows must match the completed prefix of the frozen suite.');
    const results = record(row.results);
    return { environmentId, results: {
      champion: validateEpisode(results.champion, plan, index),
      reactive: validateEpisode(results.reactive, plan, index),
      random: validateEpisode(results.random, plan, index),
    } };
  });
  const report = await createBenchmarkReport(plan, rows, status);
  if (canonical(source.summary) !== canonical(report.summary)) throw new Error('Benchmark summary does not match raw outcomes.');
  if (source.integrity !== report.integrity || canonical(source) !== canonical(report)) {
    throw new Error('Benchmark integrity or schema mismatch.');
  }
  return immutableCopy(report);
}

export function sameBenchmarkRows(left: readonly BenchmarkRow[], right: readonly BenchmarkRow[]): boolean {
  return canonical(left) === canonical(right);
}

/** Cross-runtime diagnostic. All outcomes and discrete counters still have to match. */
export function benchmarkRoundoff(left: readonly BenchmarkRow[], right: readonly BenchmarkRow[]): number | null {
  if (left.length !== right.length) return null;
  let drift = 0;
  for (const [index, row] of left.entries()) {
    if (row.environmentId !== right[index].environmentId) return null;
    for (const id of POLICY_IDS) {
      const { startDistance: sx, minDistance: mx, finalDistance: fx, distanceTraveled: dx, fitness: px, ...x } = row.results[id];
      const { startDistance: sy, minDistance: my, finalDistance: fy, distanceTraveled: dy, fitness: py, ...y } = right[index].results[id];
      if (canonical(x) !== canonical(y)) return null;
      drift = Math.max(drift, Math.abs(sx - sy), Math.abs(mx - my), Math.abs(fx - fy), Math.abs(dx - dy), Math.abs(px - py));
    }
  }
  return drift;
}

export const BENCHMARK_ROUNDOFF_LIMIT = 1e-7;
