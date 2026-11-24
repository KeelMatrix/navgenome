import { describe, expect, it } from 'vitest';
import { TrainingClient } from '../missionTraining/TrainingClient';
import type { TrainingPlan } from '../missionTraining/TrainingPlan';
import type { TrainingSnapshot } from '../missionTraining/Training';
import type { TrainingRequest, TrainingReply } from '../missionTraining/workerProtocol';

class MockWorker {
  messages: TrainingRequest[] = [];
  terminated = false;
  onmessage?: (event: { data: TrainingReply }) => void;
  postMessage(command: TrainingRequest) { this.messages.push(command); }
  terminate() { this.terminated = true; }
  progress(phase: TrainingSnapshot['phase']) {
    this.onmessage?.({ data: { job: this.messages[0].job, type: 'progress', snapshot: { phase } as TrainingSnapshot, preview: null } });
  }
}
function harness() {
  const workers: MockWorker[] = [];
  const client = new TrainingClient(() => {
    const worker = new MockWorker(); workers.push(worker); return worker as unknown as Worker;
  });
  client.baseline({} as TrainingPlan);
  return { client, workers, first: workers[0] };
}

describe('mission training worker ownership', () => {
  it('bounds pending work, pauses inside baseline, and stops scheduling at its boundary', () => {
    const { client, first } = harness();
    first.progress('baseline'); client.resume(); client.resume();
    expect(first.messages.map(m => m.command)).toEqual(['baseline', 'advance']);
    client.pause(); first.progress('baseline');
    expect(first.messages).toHaveLength(2);
    client.resume(); first.progress('baseline-complete');
    expect(client.view().playing).toBe(false);
    expect(first.messages).toHaveLength(3);
    client.evolve(); first.progress('evolving');
    expect(first.messages.at(-1)?.command).toBe('advance');
    client.cancel(); first.progress('evolving'); first.progress('cancelled');
    expect(first.messages.at(-1)?.command).toBe('cancel');
    expect(client.view()).toMatchObject({ playing: false, stopping: false, snapshot: { phase: 'cancelled' } });
  });
  it('keeps the last snapshot after fatal failure and ignores deliveries from a replaced worker', () => {
    const { client, first, workers } = harness();
    first.progress('baseline-complete');
    const last = client.view().snapshot;
    client.evolve();
    first.onmessage?.({ data: { type: 'error', job: first.messages[0].job, message: 'Worker failed' } });
    expect(client.view().snapshot).toBe(last);
    expect(client.view().error).toMatch(/Restart/);
    client.baseline({} as TrainingPlan);
    first.progress('trained');
    expect(client.view().snapshot).toBeNull();
    workers[1].progress('baseline-complete');
    expect(client.view().snapshot?.phase).toBe('baseline-complete');
    client.dispose(); expect(workers[1].terminated).toBe(true);
  });
});
