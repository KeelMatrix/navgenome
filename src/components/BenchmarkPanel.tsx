import { useEffect, useMemo, useRef, useState } from 'react';
import type { EvaluationResult } from '../core/types';
import { downloadJson, type ControllerFile } from '../experiments/ExperimentStorage';
import type { Difficulty } from '../robust/types';
import {
  MAX_LAYOUTS, MAX_REPORT_BYTES, POLICY_IDS, createBenchmarkPlan, createBenchmarkReport,
  parseBenchmarkReport, summarizeBenchmark,
  type BenchmarkPlan, type BenchmarkRow, type BenchmarkReport,
} from '../benchmark/Benchmark';
import type { BenchmarkWorkspace, EvidenceOrigin } from '../benchmark/useBenchmark';
import { BenchmarkNotebook } from './BenchmarkNotebook';
import './BenchmarkPanel.css';

const names = { champion: 'Neural champion', reactive: 'Reactive baseline', random: 'Random baseline' };
const novelty = {
  unknown: 'Training geometry unknown',
  'recorded-training-geometry': 'Matches recorded training geometry',
  'outside-recorded-training-geometry': 'Outside recorded training geometry',
};
const statusNames = {
  running: 'Benchmark running', complete: 'Benchmark complete', cancelled: 'Benchmark cancelled',
  failed: 'Benchmark stopped after an error', incomplete: 'Incomplete benchmark',
};

export interface ReplaySelection {
  engine: BenchmarkReport['engine'];
  plan: BenchmarkPlan;
  index: number;
  row: BenchmarkRow;
  origin: EvidenceOrigin;
  savedName?: string;
}

interface Props {
  controller: ControllerFile | null;
  source: string;
  active: boolean;
  workspace: BenchmarkWorkspace;
  onReplay: (selection: ReplaySelection) => void;
}

function Outcome({ result }: { result?: EvaluationResult }) {
  if (!result) return <>Incomplete</>;
  return <>
    <strong>{result.goalReached ? 'Reached goal' : result.terminationReason === 'battery' ? 'Battery depleted' : 'Step budget exhausted'}</strong>
    <small>{result.goalReached ? result.timeToGoal!.toFixed(2) + ' s' : result.finalDistance.toFixed(1) + ' units from goal'}</small>
    <small>{result.collisions} collision steps · {result.energyUsed.toFixed(2)} EU used</small>
  </>;
}

export function BenchmarkPanel({ controller, source, active, workspace, onReplay }: Props) {
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [seed, setSeed] = useState('42');
  const [count, setCount] = useState(3);
  const { evidence: results, selected, setSelected, running } = workspace;
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const readId = useRef(0);
  const reportFile = useRef<HTMLInputElement>(null);
  const summary = useMemo(() => results ? summarizeBenchmark(results.rows) : null, [results]);
  const seedNumber = Number(seed);
  const validSeed = /^\d+$/.test(seed) && Number.isInteger(seedNumber) && seedNumber <= 0xffffffff;

  useEffect(() => () => { readId.current++; }, []);

  function start() {
    if (!controller || !validSeed || running) return;
    setError(null);
    try {
      workspace.start(createBenchmarkPlan(controller, seedNumber, difficulty, count));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function exportReport() {
    if (!results) return;
    try {
      const report = await createBenchmarkReport(results.plan, results.rows,
        results.status === 'running' ? 'incomplete' : results.status, results.engine);
      downloadJson(report, 'navgenome-benchmark-' + results.plan.masterSeed + '.json');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function importReport(file?: File) {
    if (!file || running) return;
    const id = ++readId.current;
    setError(null);
    setImporting(true);
    try {
      if (file.size > MAX_REPORT_BYTES) throw new Error('Benchmark report exceeds 1 MB.');
      const report = await parseBenchmarkReport(await file.text());
      if (id !== readId.current) return;
      if (!workspace.open(report, 'imported')) throw new Error('Finish or cancel the active benchmark before opening imported evidence.');
    } catch (cause) {
      if (id === readId.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (id === readId.current) setImporting(false);
    }
  }

  function replay(index: number) {
    if (!results || running || !results.rows[index]) return;
    setSelected(index);
    onReplay({ plan: results.plan, index, row: results.rows[index], engine: results.engine, origin: results.origin, savedName: results.savedName });
  }

  return <section hidden={!active} className="benchmark-panel" aria-labelledby="benchmark-heading">
    <h2 id="benchmark-heading">Benchmark frozen controller</h2>
    <p>Compare the selected controller with both baselines on a seeded suite. Evolution and single-layout playback stay paused while the benchmark runs.</p>
    <form onSubmit={event => { event.preventDefault(); start(); }}>
      <div className="benchmark-fields">
        <div><span>Controller</span><strong>{source}</strong></div>
        <label>Benchmark difficulty
          <select value={difficulty} onChange={event => setDifficulty(event.target.value as Difficulty)}>
            <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
        </label>
        <label>Master seed
          <input inputMode="numeric" value={seed} onChange={event => setSeed(event.target.value)} aria-invalid={!validSeed}/>
        </label>
        <label>Layout count
          <select value={count} onChange={event => setCount(Number(event.target.value))}>
            {Array.from({ length: MAX_LAYOUTS }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
          </select>
        </label>
      </div>
      <p>{count} {count === 1 ? 'layout' : 'layouts'} × 3 controllers · {count * 3} episodes · up to {controller
        ? (count * 3 * controller.robot.maxSteps).toLocaleString() + ' physics steps' : 'select a controller to see the step budget'}</p>
      {!validSeed && <p>Enter an integer from 0 through 4294967295.</p>}
      <p>Exploratory benchmark. Overlap checks use the controller’s recorded training geometry when available.</p>
      <div className="benchmark-actions">
        <button className="button button-primary" type="submit" disabled={!controller || !validSeed || running || importing}>Start benchmark</button>
        {running && <button className="button" type="button" onClick={workspace.cancel}>Cancel benchmark</button>}
        <button className="button" type="button" disabled={running} onClick={() => reportFile.current?.click()}>Import benchmark report</button>
        <button className="button" type="button" disabled={!results} onClick={() => void exportReport()}>Export benchmark report</button>
      </div>
      <input ref={reportFile} aria-label="Benchmark report file" type="file" accept=".json,application/json" hidden
        onChange={event => { void importReport(event.target.files?.[0]); event.target.value = ''; }}/>
    </form>
    {(error || workspace.error) && <p className="transfer-alert" role="alert">{error || workspace.error}</p>}
    {importing && <p role="status">Checking benchmark report…</p>}
    {results && <>
      <div className="benchmark-progress" role="status">
        <strong>{statusNames[results.status]}</strong>
        <span>{results.rows.length} / {results.plan.scenarios.length} layouts complete</span>
        <progress aria-label="Completed benchmark layouts" value={results.rows.length} max={results.plan.scenarios.length}/>
        {results.savedName
          ? <span>Opened {results.savedName} · {results.origin === 'imported' ? 'originally imported' : 'originally measured locally'} · replay to verify in this session.</span>
          : results.origin === 'imported' && <span>Imported measurements · replay a layout to verify it.</span>}
      </div>
      <p>Frozen seed {results.plan.masterSeed} · {results.plan.difficulty} · {results.plan.controller.robot.maxSteps} steps per episode</p>
      <div className="benchmark-summary">
        {POLICY_IDS.map(id => {
          const stats = summary?.[id];
          return <article key={id}>
            <strong>{names[id]}</strong>
            <span>{stats?.successes ?? 0} / {results.rows.length} completed episodes reached the goal</span>
            <span>Mean successful time {stats?.meanCompletionTime == null ? '—' : stats.meanCompletionTime.toFixed(2) + ' s'}</span>
            <span>Mean collision steps {stats?.meanCollisions.toFixed(1) ?? '—'}</span>
            <span>Mean failure distance {stats?.meanFailureDistance == null ? '—' : stats.meanFailureDistance.toFixed(1) + ' units'}</span>
          </article>;
        })}
      </div>
      <div className="benchmark-table" role="region" aria-label="Benchmark results by layout" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Layout</th>{POLICY_IDS.map(id => <th scope="col" key={id}>{names[id]}</th>)}<th scope="col">Replay</th></tr></thead>
          <tbody>{results.plan.scenarios.map((scenario, index) => <tr key={scenario.environment.definition.id}>
            <th scope="row">Layout {index + 1} · seed {scenario.environment.definition.seed}<small>{novelty[scenario.novelty]}</small></th>
            {POLICY_IDS.map(id => <td key={id}><Outcome result={results.rows[index]?.results[id]}/></td>)}
            <td><button className="button" type="button" disabled={running || !results.rows[index]}
              aria-pressed={selected === index} onClick={() => replay(index)}>Replay layout {index + 1}</button></td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>All summaries use the same completed layouts. Unfinished layouts are excluded.</p>
    </>}
    <BenchmarkNotebook workspace={workspace}/>
  </section>;
}
