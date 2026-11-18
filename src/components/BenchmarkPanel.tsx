import { useEffect, useMemo, useRef, useState } from 'react';
import type { EvaluationResult } from '../core/types';
import { downloadJson, type ControllerFile } from '../experiments/ExperimentStorage';
import type { Difficulty } from '../robust/types';
import {
  MAX_LAYOUTS, MAX_REPORT_BYTES, POLICY_IDS, createBenchmarkPlan, createBenchmarkReport,
  parseBenchmarkReport, summarizeBenchmark,
  type BenchmarkPlan, type BenchmarkReport, type BenchmarkRow,
} from '../benchmark/Benchmark';
import type { BenchmarkMessage, BenchmarkRequest } from '../benchmark/BenchmarkWorker';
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
  plan: BenchmarkPlan;
  index: number;
  row: BenchmarkRow;
  imported: boolean;
}

interface Results {
  plan: BenchmarkPlan;
  rows: BenchmarkRow[];
  status: BenchmarkReport['status'] | 'running';
  imported: boolean;
}

interface Props {
  controller: ControllerFile | null;
  source: string;
  active: boolean;
  onBusy: (busy: boolean) => void;
  onReplay: (selection: ReplaySelection) => void;
}

function Outcome({ result }: { result?: EvaluationResult }) {
  if (!result) return <>Incomplete</>;
  return <>
    <strong>{result.goalReached ? 'Reached goal' : 'Budget exhausted'}</strong>
    <small>{result.goalReached ? result.timeToGoal!.toFixed(2) + ' s' : result.finalDistance.toFixed(1) + ' units from goal'}</small>
    <small>{result.collisions} collision steps</small>
  </>;
}

export function BenchmarkPanel({ controller, source, active, onBusy, onReplay }: Props) {
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [seed, setSeed] = useState('42');
  const [count, setCount] = useState(3);
  const [results, setResults] = useState<Results | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const worker = useRef<Worker | null>(null);
  const jobId = useRef(0);
  const readId = useRef(0);
  const reportFile = useRef<HTMLInputElement>(null);
  const summary = useMemo(() => results ? summarizeBenchmark(results.rows) : null, [results]);
  const running = results?.status === 'running';
  const seedNumber = Number(seed);
  const validSeed = /^\d+$/.test(seed) && Number.isInteger(seedNumber) && seedNumber <= 0xffffffff;

  useEffect(() => () => {
    jobId.current++;
    readId.current++;
    worker.current?.terminate();
    worker.current = null;
  }, []);

  function endJob() {
    jobId.current++;
    worker.current?.terminate();
    worker.current = null;
    onBusy(false);
  }

  function start() {
    if (!controller || !validSeed || worker.current) return;
    setError(null);
    let plan: BenchmarkPlan;
    try {
      plan = createBenchmarkPlan(controller, seedNumber, difficulty, count);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setSelected(null);
    setResults({ plan, rows: [], status: 'running', imported: false });
    const id = ++jobId.current;
    const fail = (message: string) => {
      if (id !== jobId.current) return;
      endJob();
      setError(message);
      setResults(previous => previous && { ...previous, status: 'failed' });
    };
    try {
      const next = new Worker(new URL('../benchmark/BenchmarkWorker.ts', import.meta.url), { type: 'module' });
      worker.current = next;
      onBusy(true);
      next.onmessage = ({ data }: MessageEvent<BenchmarkMessage>) => {
        if (worker.current !== next || data.jobId !== jobId.current) return;
        if (data.type === 'error') { fail(data.message); return; }
        if (data.type === 'complete') endJob();
        setResults({
          plan, rows: data.rows, status: data.type === 'complete' ? 'complete' : 'running', imported: false,
        });
      };
      next.onerror = event => {
        event.preventDefault();
        fail(event.message || 'The benchmark worker could not run.');
      };
      next.onmessageerror = () => fail('The benchmark worker sent an unreadable message.');
      next.postMessage({ jobId: id, plan } satisfies BenchmarkRequest);
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function cancel() {
    if (!worker.current) return;
    endJob();
    setResults(previous => previous && { ...previous, status: 'cancelled' });
  }

  async function exportReport() {
    if (!results) return;
    try {
      const report = await createBenchmarkReport(results.plan, results.rows,
        results.status === 'running' ? 'incomplete' : results.status);
      downloadJson(report, 'navgenome-benchmark-' + results.plan.masterSeed + '.json');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function importReport(file?: File) {
    if (!file || worker.current) return;
    const id = ++readId.current;
    setError(null);
    setImporting(true);
    try {
      if (file.size > MAX_REPORT_BYTES) throw new Error('Benchmark report exceeds 1 MB.');
      const report = await parseBenchmarkReport(await file.text());
      if (id !== readId.current) return;
      setSelected(null);
      setResults({ plan: report.plan, rows: report.rows, status: report.status, imported: true });
    } catch (cause) {
      if (id === readId.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (id === readId.current) setImporting(false);
    }
  }

  function replay(index: number) {
    if (!results || worker.current || !results.rows[index]) return;
    setSelected(index);
    onReplay({ plan: results.plan, index, row: results.rows[index], imported: results.imported });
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
        {running && <button className="button" type="button" onClick={cancel}>Cancel benchmark</button>}
        <button className="button" type="button" disabled={running} onClick={() => reportFile.current?.click()}>Import benchmark report</button>
        <button className="button" type="button" disabled={!results} onClick={() => void exportReport()}>Export benchmark report</button>
      </div>
      <input ref={reportFile} aria-label="Benchmark report file" type="file" accept=".json,application/json" hidden
        onChange={event => { void importReport(event.target.files?.[0]); event.target.value = ''; }}/>
    </form>
    {error && <p className="transfer-alert" role="alert">{error}</p>}
    {importing && <p role="status">Checking benchmark report…</p>}
    {results && <>
      <div className="benchmark-progress" role="status">
        <strong>{statusNames[results.status]}</strong>
        <span>{results.rows.length} / {results.plan.scenarios.length} layouts complete</span>
        <progress aria-label="Completed benchmark layouts" value={results.rows.length} max={results.plan.scenarios.length}/>
        {results.imported && <span>Imported measurements · replay a layout to verify it.</span>}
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
  </section>;
}
