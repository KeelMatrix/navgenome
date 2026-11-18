import { BenchmarkRunner, type BenchmarkPlan, type BenchmarkRow } from './Benchmark';

export type BenchmarkRequest = { jobId: number; plan: BenchmarkPlan; limit?: number };
export type BenchmarkMessage =
  | { jobId: number; type: 'progress' | 'complete'; rows: BenchmarkRow[] }
  | { jobId: number; type: 'error'; message: string };

self.onmessage = ({ data }: MessageEvent<BenchmarkRequest>) => {
  const { jobId } = data;
  const fail = (error: unknown) => postMessage({
    jobId, type: 'error', message: error instanceof Error ? error.message : String(error),
  } satisfies BenchmarkMessage);
  try {
    const runner = new BenchmarkRunner(data.plan, data.limit);
    const pump = () => {
      try {
        const before = runner.completedCount;
        if (!runner.done) runner.advance(64);
        if (runner.done || runner.completedCount !== before) {
          postMessage({
            jobId, type: runner.done ? 'complete' : 'progress', rows: runner.rows(),
          } satisfies BenchmarkMessage);
        }
        if (!runner.done) setTimeout(pump, 0);
      } catch (error) {
        fail(error);
      }
    };
    pump();
  } catch (error) {
    fail(error);
  }
};
