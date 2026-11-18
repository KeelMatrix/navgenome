import { EvolutionRunner } from '../evolution/EvolutionRunner';
import type { TrainingCommand, TrainingMessage, TrainingSpeed } from './protocol';

let runner: EvolutionRunner | undefined;
let running = false;
let speed: TrainingSpeed = 16;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastTime = 0;
let lastPublished = 0;
let accumulated = 0;
let runId = 0;
function publish() {
  if (!runner) return;
  const message: TrainingMessage = { type: 'snapshot', snapshot: runner.snapshot(), running, runId };
  postMessage(message);
  lastPublished = performance.now();
}
function stop() { running = false; if (timer !== undefined) clearTimeout(timer); timer = undefined; accumulated = 0; }
function fail(error: unknown) {
  stop();
  postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), runId } satisfies TrainingMessage);
}
function pump() {
  if (!running || !runner) return;
  try {
    const started = performance.now();
    const oldGeneration = runner.generation;
    if (speed === 'turbo') {
      do { runner.tick(1); } while (performance.now() - started < 18);
    } else {
      accumulated += Math.min(0.15, (started - lastTime) / 1000) * speed / runner.config.robot.fixedDt;
      while (accumulated >= 1 && performance.now() - started < 18) { runner.tick(1); accumulated -= 1; }
    }
    lastTime = started;
    if (performance.now() - lastPublished > (typeof speed === 'number' && speed <= 4 ? 32 : 80) || runner.generation !== oldGeneration) publish();
    timer = setTimeout(pump, speed === 'turbo' ? 0 : 8);
  } catch (error) { fail(error); }
}
self.onmessage = (event: MessageEvent<TrainingCommand>) => {
  try {
    const command = event.data;
    if (command.type === 'init') { stop(); runId = command.runId; runner = new EvolutionRunner(command.config); publish(); }
    if (command.type === 'pause') { stop(); publish(); }
    if (command.type === 'step') { stop(); runner?.tick(1); publish(); }
    if (command.type === 'run') {
      if (speed !== command.speed) { accumulated = 0; lastTime = performance.now(); }
      speed = command.speed;
      if (!running) { running = true; lastTime = performance.now(); publish(); pump(); }
    }
  } catch (error) { fail(error); }
};
