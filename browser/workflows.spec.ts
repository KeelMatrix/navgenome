import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import bundled from '../public/examples/generalist-controller.json' with { type: 'json' };
import type { BenchmarkReport } from '../src/benchmark/Benchmark';
import { BENCHMARK_ROUNDOFF_LIMIT, diagnoseReplay } from '../src/benchmark/ReplayDiagnostic';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const unexpected: string[] = [];
  errors.set(page, unexpected);
  page.on('pageerror', error => unexpected.push(error.message));
  await page.goto('./');
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

const transfer = (page: Page) => page.getByRole('button', { name: 'Transfer lab', exact: false }).click();
const benchmark = (page: Page) => page.getByRole('button', { name: 'Benchmark', exact: true }).click();
const status = (page: Page, name: string) => page.getByRole('region', { name: 'Live experiment metrics. Status ' + name });
const trainingStep = (page: Page) => page.locator('.telemetry dl div').filter({ hasText: 'Episode step' }).locator('dd');
const file = (name: string, text: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

async function exportJson(page: Page, label: string) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: label }).click();
  const download = await downloading;
  return readFile((await download.path())!, 'utf8');
}

test('production worker supports training lifecycle and preserves a paused run across workspaces', async ({ page }) => {
  const started = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Start Evolution' }).click();
  const worker = await started;
  expect(worker.url()).toMatch(/\/navgenome\/assets\/TrainingWorker-/);
  await expect(status(page, 'running')).toBeVisible();
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause evolution' }).click();
  await expect(status(page, 'paused')).toBeVisible();
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBeGreaterThan(0);
  const before = Number((await trainingStep(page).textContent())!.split('/')[0]);
  await page.getByRole('button', { name: 'Single training step' }).click();
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBe(before + 1);
  await page.getByRole('button', { name: 'Resume evolution' }).click();
  await transfer(page);
  await expect(page.locator('.transfer-controller-source')).toContainText('Recorded generalist');
  await page.getByRole('button', { name: 'Evolution', exact: true }).click();
  await expect(status(page, 'paused')).toBeVisible();
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBeGreaterThanOrEqual(before + 1);
  await page.getByRole('button', { name: 'Stop evolution' }).click();
  await expect(status(page, 'stopped')).toBeVisible();
  await page.getByRole('button', { name: 'Reset training' }).click();
  await expect(status(page, 'ready')).toBeVisible();
  await expect(trainingStep(page)).toHaveText(/^\s*0\s*\//);
});

test('fatal worker load failure can recover only through a new run', async ({ page }) => {
  const pattern = '**/TrainingWorker-*.js';
  await page.route(pattern, route => route.abort());
  await page.getByRole('button', { name: 'Start Evolution' }).click();
  await expect(status(page, 'failed')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Start Evolution');
  await page.unroute(pattern);
  await page.getByRole('button', { name: 'Start Evolution' }).click();
  await expect(status(page, 'running')).toBeVisible();
  await page.getByRole('button', { name: 'Pause evolution' }).click();
  await expect(status(page, 'paused')).toBeVisible();
});

test('latest controller selection wins and paused or finished replay schedules zero frames', async ({ page }) => {
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'slow.json') await new Promise(resolve => setTimeout(resolve, 320));
      return read.call(this);
    };
    const frame = window.requestAnimationFrame;
    let scheduled = 0;
    window.requestAnimationFrame = callback => {
      scheduled++;
      return frame.call(window, callback);
    };
    Object.defineProperty(window, 'scheduledFrames', { get: () => scheduled });
  });
  const input = page.locator('input[type=file]');
  const controller = structuredClone(bundled);
  controller.robot.maxSteps = 60;
  controller.training.generation = 3;
  await input.setInputFiles(file('slow.json', JSON.stringify(controller)));
  controller.training.generation = 8;
  await input.setInputFiles(file('fast.json', JSON.stringify(controller)));
  await expect(page.locator('.replay-result small')).toContainText('generation 8');
  await page.getByRole('button', { name: 'Pause playback' }).click();
  const framesOver250ms = () => page.evaluate(async () => {
    const counter = window as Window & { scheduledFrames?: number };
    const start = counter.scheduledFrames!;
    await new Promise(resolve => setTimeout(resolve, 250));
    return counter.scheduledFrames! - start;
  });
  const paused = await framesOver250ms();
  expect(paused).toBe(0);
  await input.setInputFiles(file('malformed.json', '{bad'));
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('.replay-result small')).toContainText('generation 8');
  await page.getByRole('button', { name: 'Resume playback' }).click();
  await expect(page.locator('.replay-result')).toContainText('Episode complete');
  const finished = await framesOver250ms();
  expect(finished).toBe(0);
  console.log('Replay RAF requests over 250 ms, paused=' + paused + ', finished=' + finished);
  await page.getByRole('button', { name: 'Restart playback' }).click();
  await expect(page.locator('.replay-result')).toContainText('Evaluating controller');
});

test('production examples, benchmark export/import, and exact failure replay agree with the CLI', async ({ page }, info) => {
  const example = page.waitForResponse(response => response.url().endsWith('/navgenome/examples/generalist-controller.json'));
  await transfer(page);
  expect((await example).ok()).toBe(true);
  await page.getByRole('button', { name: '16×' }).click();
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.locator('.transfer-result-card.selected')).toContainText('Target reached', { timeout: 10_000 });
  await page.getByRole('button', { name: /blocked/i }).first().click();
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.locator('.transfer-result-card.selected')).toContainText('Budget exhausted', { timeout: 10_000 });

  await benchmark(page);
  await page.getByLabel('Layout count').selectOption('1');
  const worker = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Start benchmark' }).click();
  expect((await worker).url()).toMatch(/\/navgenome\/assets\/BenchmarkWorker-/);
  await expect(page.getByText('Benchmark complete', { exact: true })).toBeVisible();
  const exported = await exportJson(page, 'Export benchmark report');
  const report: BenchmarkReport = JSON.parse(exported);
  const cli = info.outputPath('cli.json');
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/benchmark-controller.ts', '--layouts', '1', '--output', cli], { stdio: 'pipe' });
  const headless = JSON.parse(await readFile(cli, 'utf8'));
  expect(report.plan).toEqual(headless.plan);
  const diagnostic = diagnoseReplay(report, headless);
  const drift = diagnostic.maxDrift;
  expect(drift).not.toBeNull();
  expect(drift!).toBeLessThanOrEqual(BENCHMARK_ROUNDOFF_LIMIT);
  console.log('Browser–CLI maximum continuous drift: ' + drift);
  const browserReport = info.outputPath('browser.json');
  await writeFile(browserReport, exported);
  const cliVerify = JSON.parse(execFileSync(process.execPath, [
    '--import', 'tsx', 'scripts/benchmark-controller.ts', '--verify', browserReport, '--allow-roundoff',
  ], { encoding: 'utf8' }));
  expect(cliVerify.comparison).toBe(drift === 0 ? 'exact' : 'within-roundoff');
  expect(cliVerify.maxDrift).toBe(drift);

  const reportInput = page.getByLabel('Benchmark report file');
  await reportInput.setInputFiles(file('tampered.json', exported.replace(report.integrity, '0'.repeat(64))));
  await expect(page.getByRole('alert')).toContainText('integrity');
  await reportInput.setInputFiles(file('benchmark.json', exported));
  await expect(page.getByText(/Imported measurements/)).toBeVisible();
  const replay = page.getByRole('button', { name: 'Replay layout 1' });
  await replay.focus();
  await replay.press('Enter');
  await expect(page.getByRole('heading', { name: 'Replay benchmark layout 1' })).toBeFocused();
  await expect(page.getByText(new RegExp('random action seed ' + report.plan.scenarios[0].randomSeed))).toBeVisible();
  await page.getByRole('checkbox', { name: 'Show safe reference route' }).check();
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.getByText(/Recomputed and verified/)).toBeVisible({ timeout: 10_000 });
  const replayExport = JSON.parse(await exportJson(page, 'Export comparison'));
  expect(replayExport.environment).toEqual(report.plan.scenarios[0].environment);
  expect(replayExport.randomSeed).toBe(report.plan.scenarios[0].randomSeed);
  expect(replayExport.results.map((policy: { result: unknown }) => policy.result)).toEqual(Object.values(report.rows[0].results));
  await benchmark(page);
  await expect(replay).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('cancel exports a fair incomplete prefix and a new job ignores stale results', async ({ page }) => {
  await transfer(page);
  await benchmark(page);
  await page.getByLabel('Layout count').selectOption('8');
  await page.getByRole('button', { name: 'Start benchmark' }).click();
  await expect(page.getByText(/1 \/ 8 layouts complete/)).toBeVisible();
  await page.getByLabel('Master seed').fill('77');
  await page.getByRole('button', { name: 'Cancel benchmark' }).click();
  await expect(page.getByText('Benchmark cancelled', { exact: true })).toBeVisible();
  const partial = JSON.parse(await exportJson(page, 'Export benchmark report'));
  expect(partial.status).toBe('cancelled');
  expect(partial.plan.masterSeed).toBe(42);
  expect(partial.rows.length).toBeGreaterThan(0);
  expect(partial.rows.length).toBeLessThan(8);
  expect(partial.summary.random.environmentCount).toBe(partial.rows.length);
  await page.getByLabel('Layout count').selectOption('1');
  await page.getByRole('button', { name: 'Start benchmark' }).click();
  await expect(page.getByText('Benchmark complete', { exact: true })).toBeVisible();
  await expect(page.getByText(/Frozen seed 77/)).toBeVisible();
  await expect(page.getByText('1 / 1 layouts complete', { exact: true })).toBeVisible();
});
