import { openResearch } from './workspace';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { TrainingArtifact } from '../src/missionTraining/TrainingArtifact';
import type { TrainingReply, TrainingRequest } from '../src/missionTraining/workerProtocol';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const status = (page: Page) => page.getByTestId('training-status');

async function exportSelection(page: Page): Promise<TrainingArtifact> {
  const downloading = page.waitForEvent('download');
  await button(page, 'Export trained controller').click();
  const path = await (await downloading).path();
  return JSON.parse(await readFile(path!, 'utf8'));
}

async function assertIdle(page: Page) {
  const work = await page.getByTestId('training-work').innerText();
  const observed = await page.evaluate(async () => {
    let frames = 0;
    const original = window.requestAnimationFrame;
    const before = document.documentElement.dataset.trainingAdvances;
    window.requestAnimationFrame = cb => { frames++; return original.call(window, cb); };
    try {
      await new Promise(resolve => setTimeout(resolve, 130));
      return { frames, unchanged: before === document.documentElement.dataset.trainingAdvances };
    } finally { window.requestAnimationFrame = original; }
  });
  expect(observed).toEqual({ frames: 0, unchanged: true });
  expect(await page.getByTestId('training-work').innerText()).toBe(work);
}

test('mission worker pauses across a Garage visit and retains measured selection after a partial generation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes('MissionTrainingWorker-')) return;
        const state = document.documentElement.dataset;
        const send = this.postMessage.bind(this);
        let evolving = false, chunks = 0, job = 0;
        // Hold a single outstanding grant after one real evolution chunk. No
        // invented snapshots, idle spinning, or timing race with the Stop button.
        this.postMessage = (message: TrainingRequest) => {
          job = message.job;
          if (message.command === 'evolve') evolving = true;
          if (message.command === 'advance') {
            state.trainingAdvances = String(Number(state.trainingAdvances ?? 0) + 1);
            if (evolving && (++chunks === 2 || state.holdNextChunk === 'yes')) {
              delete state.holdNextChunk;
              state.chunkHeld = 'yes';
              window.addEventListener('release-training-grant', () => {
                delete state.chunkHeld; send(message);
              }, { once: true });
              return;
            }
          }
          send(message);
        };
        this.addEventListener('message', (event: MessageEvent<TrainingReply>) => {
          if (event.data.type === 'progress') state.lastTrainingTicks = String(event.data.snapshot.ticks);
        });
        const terminate = this.terminate.bind(this);
        this.terminate = () => {
          const listener = this.onmessage;
          terminate();
          if (listener) setTimeout(() => {
            state.lateTrainingReply = 'delivered';
            listener.call(this, new MessageEvent('message', {data: {job, type: 'error', message: 'stale training reply'}}));
          }, 20);
        };
      }
    };
  });
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await openResearch(page, 'Mission training');
  await button(page, 'Run initial generation').click();
  await expect(status(page)).toHaveText('Initial generation measured');
  const baseline = await exportSelection(page);
  await assertIdle(page);
  await button(page, 'Evolve controllers').click();
  await expect(page.locator('html')).toHaveAttribute('data-chunk-held', 'yes');
  await button(page, 'Garage').click();
  await expect(page.getByRole('heading', {name: 'Robot garage'})).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('release-training-grant')));
  await expect(page.locator('html')).toHaveAttribute('data-last-training-ticks', String(baseline.counts.ticks + 2048));
  await openResearch(page, 'Mission training');
  await expect(status(page)).toHaveText('Paused');
  await assertIdle(page);
  await page.evaluate(() => { document.documentElement.dataset.holdNextChunk = 'yes'; });
  await button(page, 'Resume training work').click();
  await expect(page.locator('html')).toHaveAttribute('data-chunk-held', 'yes');
  await button(page, 'Stop run').click();
  await expect(status(page)).toHaveText('Stopping after current chunk');
  await page.evaluate(() => window.dispatchEvent(new Event('release-training-grant')));
  await expect(status(page)).toHaveText('Run stopped');
  await assertIdle(page);
  const partial = await exportSelection(page);
  expect(partial.phase).toBe('cancelled');
  expect(partial.counts.ticks).toBe(baseline.counts.ticks + 3072);
  expect(partial.counts.candidates).toBeGreaterThan(baseline.counts.candidates);
  expect(partial.history).toEqual(baseline.history);
  expect(partial.champion).toEqual(baseline.champion);
  await button(page, 'Review setup and restart').click();
  await button(page, 'Run initial generation').click();
  await expect(page.locator('html')).toHaveAttribute('data-late-training-reply', 'delivered');
  await expect(status(page)).toHaveText('Initial generation measured');
  const restarted = await exportSelection(page);
  expect(restarted.counts).toEqual(baseline.counts);
  expect(restarted.champion).toEqual(baseline.champion);
  expect(errors).toEqual([]);
});

test('a fatal mission worker error preserves the last complete champion and permits a fresh run', async ({ page }) => {
  const injected = 'training fixture worker exception';
  const errors: string[] = [];
  page.on('pageerror', error => { if (!error.message.includes(injected)) errors.push(error.message); });
  await page.route('**/MissionTrainingWorker-*.js', async route => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body: source + '\nself.addEventListener("message", e => { if (e.data.command === "evolve") throw new Error("training fixture worker exception"); });' });
  }, { times: 1 });
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await openResearch(page, 'Mission training');
  await button(page, 'Run initial generation').click();
  await expect(status(page)).toHaveText('Initial generation measured');
  const selected = await exportSelection(page);
  await button(page, 'Evolve controllers').click();
  await expect(status(page)).toHaveText('Worker stopped');
  await expect(page.getByRole('alert')).toContainText('Restart from the initial population');
  const recovered = await exportSelection(page);
  expect(recovered.champion).toEqual(selected.champion);
  await assertIdle(page);
  await button(page, 'Review setup and restart').click();
  await button(page, 'Run initial generation').click();
  await expect(status(page)).toHaveText('Initial generation measured');
  await button(page, 'Evolve controllers').click();
  await expect(status(page)).toHaveText('Evolution complete');
  expect(errors).toEqual([]);
});
