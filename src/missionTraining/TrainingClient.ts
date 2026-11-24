import type { TrainingSnapshot, MissionTrainer } from './Training';
import type { TrainingPlan } from './TrainingPlan';
import { activePhase, type TrainingReply, type TrainingRequest } from './workerProtocol';

export interface TrainingView {
  plan: TrainingPlan | null;
  snapshot: TrainingSnapshot | null;
  preview: ReturnType<MissionTrainer['preview']>;
  playing: boolean;
  stopping: boolean;
  evaluationUse: 'held-out' | 'exploratory';
  evaluationStarted: boolean;
  error: string;
}
const empty: TrainingView = {
  plan: null, snapshot: null, preview: null, playing: false, stopping: false, evaluationUse: 'held-out', evaluationStarted: false, error: '',
};

/** Owns the population across workspace visits. At most one worker request is outstanding. */
export class TrainingClient {
  private state = empty;
  private listeners = new Set<() => void>();
  private worker: Worker | null = null;
  private job = 0;
  private pending = false;
  private cancelling = false;
  constructor(private readonly createWorker = () => new Worker(new URL('../workers/MissionTrainingWorker.ts', import.meta.url), { type: 'module' })) {}
  view = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(patch: Partial<TrainingView>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
  private post(request: TrainingRequest) {
    if (!this.worker || this.pending) return;
    this.pending = true;
    try { this.worker.postMessage(request); }
    catch (error) { this.fail(error instanceof Error ? error.message : 'Could not send work to the training worker.'); }
  }
  private pump() {
    if (!this.worker || this.pending) return;
    if (this.state.stopping && !this.cancelling) {
      this.cancelling = true;
      this.post({ command: 'cancel', job: this.job });
    } else if (this.state.playing && activePhase(this.state.snapshot?.phase)) {
      this.post({ command: 'advance', job: this.job });
    }
  }
  private release() {
    this.job++;
    this.worker?.terminate(); this.worker = null;
    this.pending = false; this.cancelling = false;
  }
  private fail(message: string) {
    this.release();
    this.update({ error: message + ' Restart from the initial population to run again.', playing: false, stopping: false });
  }
  baseline(plan: TrainingPlan) {
    this.release();
    this.update({ ...empty, plan, playing: true });
    const job = this.job;
    try {
      const worker = this.createWorker();
      this.worker = worker;
      worker.onmessage = ({ data }: MessageEvent<TrainingReply>) => {
        if (worker !== this.worker || data.job !== job || !this.pending) return;
        this.pending = false;
        if (data.type === 'error') { this.fail(data.message); return; }
        const stopped = this.cancelling;
        this.update({ snapshot: data.snapshot, preview: data.preview, playing: this.state.playing && activePhase(data.snapshot.phase),
          stopping: this.state.stopping && !stopped });
        this.cancelling = false;
        this.pump();
      };
      worker.onerror = event => { if (worker === this.worker) { event.preventDefault(); this.fail(event.message || 'Training worker stopped unexpectedly.'); } };
      worker.onmessageerror = () => { if (worker === this.worker) this.fail('Could not read the training worker response.'); };
      this.post({ job, command: 'baseline', plan });
    } catch (error) { this.fail(error instanceof Error ? error.message : 'Could not start the training worker.'); }
  }
  evolve() {
    if (!this.worker || this.pending || this.state.snapshot?.phase !== 'baseline-complete') return;
    this.update({ playing: true });
    this.post({ job: this.job, command: 'evolve' });
  }
  evaluate(use: TrainingView['evaluationUse']) {
    if (!this.worker || this.pending || !this.state.snapshot?.champion) return;
    this.update({ evaluationUse: use, evaluationStarted: true, playing: true });
    this.post({ job: this.job, command: 'evaluate' });
  }
  pause() { if (this.state.playing) this.update({ playing: false }); }
  resume() {
    if (!this.worker || this.state.stopping || !activePhase(this.state.snapshot?.phase)) return;
    this.update({ playing: true }); this.pump();
  }
  cancel() {
    if (!this.worker || this.state.stopping) return;
    this.update({ playing: false, stopping: true }); this.pump();
  }
  dispose() { this.release(); }
}
