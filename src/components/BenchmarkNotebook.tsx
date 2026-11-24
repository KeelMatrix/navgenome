import { useEffect, useRef, useState } from 'react';
import { createBenchmarkReport } from '../benchmark/Benchmark';
import { NOTEBOOK_KEY, NOTEBOOK_LIMIT, NOTEBOOK_NAME_LIMIT, listNotebook, openNotebook, removeNotebook, saveNotebook, type NotebookItem } from '../benchmark/Notebook';
import type { BenchmarkWorkspace } from '../benchmark/useBenchmark';
import { downloadJson } from '../experiments/ExperimentStorage';

export function BenchmarkNotebook({ workspace }: { workspace: BenchmarkWorkspace }) {
  const [entries, setEntries] = useState<NotebookItem[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const lifetime = useRef(0);
  const current = workspace.evidence;

  function refresh() {
    try {
      setEntries(listNotebook(localStorage));
      setStorageAvailable(true);
    } catch (cause) {
      setStorageAvailable(false);
      setError(message(cause));
    }
  }

  useEffect(() => {
    refresh();
    const update = (event: StorageEvent) => {
      if (event.key === NOTEBOOK_KEY || event.key === null) refresh();
    };
    window.addEventListener('storage', update);
    return () => {
      lifetime.current++;
      window.removeEventListener('storage', update);
    };
  }, []);

  function message(cause: unknown) {
    if (cause instanceof DOMException && cause.name === 'QuotaExceededError') return 'Browser storage is full. Export the report as JSON to keep it.';
    if (cause instanceof DOMException && cause.name === 'SecurityError') return 'Browser storage is unavailable. You can still export reports as JSON.';
    return cause instanceof Error ? cause.message : String(cause);
  }

  async function act(action: (alive: () => boolean) => Promise<void>) {
    const version = lifetime.current;
    const alive = () => version === lifetime.current;
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      await action(alive);
    } catch (cause) {
      if (alive()) setError(message(cause));
    } finally {
      if (alive()) setWorking(false);
    }
  }

  function save() {
    if (!current || current.status === 'running') return;
    const { plan, rows, status, origin } = current;
    return act(async alive => {
      const report = await createBenchmarkReport(plan, rows, status, current.engine);
      await saveNotebook(localStorage, name, report, origin);
      if (!alive()) return;
      setName('');
      refresh();
      setNotice('Saved ' + name.trim() + ' to this browser.');
    });
  }

  function open(item: NotebookItem, exportOnly = false) {
    return act(async alive => {
      const report = await openNotebook(item);
      if (!alive() || !item.entry) return;
      if (exportOnly) {
        downloadJson(report, 'navgenome-benchmark-' + report.plan.masterSeed + '.json');
        return;
      }
      if (!workspace.open(report, item.entry.origin, item.entry.name)) throw new Error('Finish or cancel the active benchmark before opening saved evidence.');
      setNotice('Opened ' + item.entry.name + '. Replay a layout to verify its outcomes.');
      heading.current?.focus();
    });
  }

  function remove(item: NotebookItem) {
    return act(async () => {
      removeNotebook(localStorage, item);
      refresh();
      setNotice('Removed ' + (item.entry?.name ?? 'the corrupt entry') + ' from this browser.');
      heading.current?.focus();
    });
  }

  return <section className="benchmark-notebook" aria-labelledby="notebook-heading">
    <h3 ref={heading} tabIndex={-1} id="notebook-heading">Benchmark notebook</h3>
    <p>Save up to {NOTEBOOK_LIMIT} reports or 512 KiB in this browser for this site. Export JSON for a backup or to move evidence to another device.</p>
    {!entries.length && storageAvailable && <p>No saved reports. Run or import a benchmark to save evidence here.</p>}
    <form className="benchmark-actions" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label>Report name <input value={name} onChange={event => setName(event.target.value)} maxLength={NOTEBOOK_NAME_LIMIT}/></label>
      <button className="button" disabled={!current || workspace.running || !storageAvailable || working || !name.trim()}>Save current report</button>
    </form>
    {error && <p className="transfer-alert" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!!entries.length && <ul>
      {entries.map(item => {
        const label = item.entry?.name ?? 'Corrupt entry ' + (item.index + 1);
        return <li key={(item.entry?.id ?? 'corrupt') + ':' + item.index}>
          <div><strong>{label}</strong><small>{item.entry ? item.entry.origin === 'local' ? 'Measured locally' : 'Imported evidence' : 'Report metadata cannot be read'}</small></div>
          <div className="benchmark-actions">
            <button className="button" disabled={working || workspace.running || !item.entry} aria-label={'Open ' + label} onClick={() => void open(item)}>Open</button>
            <button className="button" disabled={working || !item.entry} aria-label={'Export ' + label} onClick={() => void open(item, true)}>Export</button>
            <button className="button" disabled={working} aria-label={'Remove ' + label} onClick={() => void remove(item)}>Remove</button>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
