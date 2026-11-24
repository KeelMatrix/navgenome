import { useEffect, useRef, useState } from 'react';
import { ENGINE, type BenchmarkPlan, type BenchmarkReport, type BenchmarkRow } from './Benchmark';
import type { BenchmarkMessage, BenchmarkRequest } from './BenchmarkWorker';

export type EvidenceOrigin = 'local' | 'imported';
export interface BenchmarkEvidence {
  engine: BenchmarkReport['engine'];
  plan: BenchmarkPlan;
  rows: BenchmarkRow[];
  status: BenchmarkReport['status'] | 'running';
  origin: EvidenceOrigin;
  savedName?: string;
}

/** The workspace owns evidence; a worker exists only for its current active job. */
export function useBenchmark() {
  const [evidence, setEvidence] = useState<BenchmarkEvidence | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const sequence = useRef(0);

  function dispose() {
    sequence.current++;
    const current = worker.current;
    worker.current = null;
    current?.terminate();
  }

  useEffect(() => () => dispose(), []);

  function start(plan: BenchmarkPlan) {
    if (worker.current) return;
    setSelected(null);
    setError(null);
    setEvidence({ plan, rows: [], status: 'running', origin: 'local', engine: ENGINE });
    const jobId = ++sequence.current;
    const fail = (message: string) => {
      if (jobId !== sequence.current) return;
      dispose();
      setError(message);
      setEvidence(previous => previous && { ...previous, status: 'failed' });
    };

    try {
      const current = new Worker(new URL('./BenchmarkWorker.ts', import.meta.url), { type: 'module' });
      worker.current = current;
      current.onmessage = ({ data }: MessageEvent<BenchmarkMessage>) => {
        if (worker.current !== current || data.jobId !== sequence.current) return;
        if (data.type === 'error') { fail(data.message); return; }
        if (data.type === 'complete') dispose();
        setEvidence({ plan, rows: data.rows, status: data.type === 'complete' ? 'complete' : 'running', origin: 'local', engine: ENGINE });
      };
      current.onerror = event => {
        event.preventDefault();
        fail(event.message || 'The benchmark worker could not run.');
      };
      current.onmessageerror = () => fail('The benchmark worker sent an unreadable message.');
      current.postMessage({ jobId, plan } satisfies BenchmarkRequest);
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : String(cause));
    }
  }

  function cancel() {
    if (!worker.current) return;
    dispose();
    setEvidence(previous => previous && { ...previous, status: 'cancelled' });
  }

  function open(report: BenchmarkReport, origin: EvidenceOrigin, savedName?: string) {
    if (worker.current) return false;
    setSelected(null);
    setError(null);
    setEvidence({ plan: report.plan, rows: report.rows, status: report.status, engine: report.engine, origin, savedName });
    return true;
  }

  return { evidence, selected, setSelected, error, running: evidence?.status === 'running', start, cancel, open };
}

export type BenchmarkWorkspace = ReturnType<typeof useBenchmark>;
