import { openResearch } from './workspace';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import bundled from '../public/examples/generalist-controller.json' with { type: 'json' };
import { BenchmarkRunner, createBenchmarkPlan, createBenchmarkReport, type BenchmarkReport } from '../src/benchmark/Benchmark';
import { calculateFitness } from '../src/evolution/Fitness';
import { createProceduralDefinition } from '../src/environments/ProceduralCourse';
import { parseController } from '../src/experiments/ExperimentStorage';
import { BENCHMARK_ROUNDOFF_LIMIT, diagnoseReplay } from '../src/benchmark/ReplayDiagnostic';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const unexpected: string[] = [];
  errors.set(page, unexpected);
  page.on('pageerror', error => unexpected.push(error.message));
  await page.goto('./');
  await openResearch(page, 'Evolution');
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

const transfer = (page: Page) => openResearch(page, 'Transfer lab');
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
  await page.evaluate(() => {
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes('TrainingWorker-')) return;
        this.addEventListener('message', ({ data }) => {
          if (data.type !== 'snapshot') return;
          const state = document.documentElement.dataset;
          state.trainingSnapshot = data.running ? 'running' : 'paused';
          state.trainingStep = String(data.snapshot.episodeStep);
        });
      }
    };
  });
  await page.getByLabel('Training speed').selectOption('1');
  const started = page.waitForEvent('worker');
  await page.getByRole('button', { name: 'Start Evolution' }).click();
  const worker = await started;
  expect(worker.url()).toMatch(/\/navgenome\/assets\/TrainingWorker-/);
  await expect(status(page, 'running')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-training-snapshot', 'running');
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause evolution' }).click();
  await expect(status(page, 'paused')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-training-snapshot', 'paused');
  const before = Number(await page.locator('html').getAttribute('data-training-step'));
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBe(before);
  await page.getByRole('button', { name: 'Single training step' }).click();
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBe(before + 1);
  await page.getByRole('button', { name: 'Resume evolution' }).click();
  await transfer(page);
  await expect(page.locator('.transfer-controller-source')).toContainText('Recorded generalist');
  await openResearch(page, 'Evolution');
  await expect(status(page, 'paused')).toBeVisible();
  await expect.poll(async () => Number((await trainingStep(page).textContent())!.split('/')[0])).toBeGreaterThanOrEqual(before + 1);
  await page.getByRole('button', { name: 'Stop evolution' }).click();
  await expect(status(page, 'stopped')).toBeVisible();
  await page.getByRole('button', { name: 'Reset training' }).click();
  await expect(status(page, 'ready')).toBeVisible();
  await expect(trainingStep(page)).toHaveText(/^\s*0\s*\//);
});

test('Garage preserves a paused population until handoff and rejects a controller for a different robot', async ({ page }) => {
  await page.getByRole('button', { name: 'Single training step' }).click();
  await expect(trainingStep(page)).toHaveText(/^\s*1\s*\//);
  await page.getByRole('button', { name: 'Garage', exact: true }).click();
  await page.getByRole('button', { name: /Panorama Scout/ }).click();
  await page.getByRole('button', { name: 'Use this design in Lab' }).click();
  const review = page.getByRole('dialog', { name: 'Use this design in Evolution?' });
  await expect(review).toContainText('replaces the current Evolution population');
  await expect(review).toContainText('19 inputs');
  await review.getByRole('button', { name: 'Keep working in Garage' }).click();
  await openResearch(page, 'Evolution');
  await expect(status(page, 'paused')).toBeVisible();
  await expect(trainingStep(page)).toHaveText(/^\s*1\s*\//);
  await page.getByRole('button', { name: 'Garage', exact: true }).click();
  await page.getByRole('button', { name: 'Use this design in Lab' }).click();
  await review.getByRole('button', { name: 'Apply design to Evolution' }).click();
  await expect(status(page, 'ready')).toBeVisible();
  await expect(trainingStep(page)).toHaveText(/^\s*0\s*\//);
  await page.locator('input[type=file]').setInputFiles(file('different-robot.json', JSON.stringify(bundled)));
  await expect(page.getByRole('alert')).toContainText('different robot configuration');
  await expect(page.getByRole('tab', { name: 'Population' })).toHaveAttribute('aria-selected', 'true');
  const result = JSON.parse(await exportJson(page, 'Export run'));
  expect(result.configuration.robot).toMatchObject({ radius: 13, lidarCount: 15, batteryCapacity: 18 });
  expect(result.champion).toBeNull();
  await transfer(page);
  await expect(page.locator('.transfer-source-label')).toHaveText('Panorama Scout');
  const comparison = JSON.parse(await exportJson(page, 'Export comparison'));
  expect(comparison.controller).toBeNull();
  expect(comparison.robotConfig).toEqual(result.configuration.robot);
  await page.getByRole('button', { name: 'Load recorded generalist' }).click();
  await expect(page.locator('.transfer-controller-source')).toContainText('Recorded generalist');
  await page.getByRole('button', { name: 'Use Panorama Scout baselines' }).click();
  expect(JSON.parse(await exportJson(page, 'Export comparison')).robotConfig).toEqual(result.configuration.robot);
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
  await expect(page.locator('.transfer-result-card.selected')).toContainText('Step budget exhausted', { timeout: 10_000 });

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

test('retains a cancelled prefix across navigation and discards late worker delivery', async ({ page }) => {
  await page.evaluate(() => {
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes('BenchmarkWorker-')) return;
        let last: MessageEvent | undefined;
        this.addEventListener('message', event => { last = event; });
        const state = document.documentElement.dataset;
        state.benchmarkWorkerActive = 'true';
        const originalTerminate = this.terminate.bind(this);
        this.terminate = () => {
          state.benchmarkWorkerActive = 'false';
          originalTerminate();
          if (last) {
            const late = new MessageEvent('message', { data: { ...last.data, type: 'complete', rows: [] } });
            setTimeout(() => this.onmessage?.call(this, late), 25);
          }
        };
      }
    };
  });
  await transfer(page);
  await benchmark(page);
  await page.getByLabel('Layout count').selectOption('8');
  await page.getByRole('button', { name: 'Start benchmark' }).click();
  await expect(page.getByText(/[1-7] \/ 8 layouts complete/)).toBeVisible();
  await openResearch(page, 'Evolution');
  const dialog = page.getByRole('dialog', { name: 'Leave the running benchmark?' });
  await expect(dialog.getByRole('button', { name: 'Stay in Transfer lab' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Garage', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel benchmark and leave' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-benchmark-worker-active', 'false');
  await expect(page.getByRole('button', { name: 'Garage', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await transfer(page);
  await expect(page.getByText('Benchmark cancelled', { exact: true })).toBeVisible();
  const report = JSON.parse(await exportJson(page, 'Export benchmark report'));
  expect(report.status).toBe('cancelled');
  expect(report.rows.length).toBeGreaterThan(0);
  expect(report.rows.length).toBeLessThan(8);
});

test('opens named evidence after reload and controller changes without launching a benchmark', async ({ page }) => {
  await transfer(page);
  await benchmark(page);
  await page.getByLabel('Layout count').selectOption('1');
  await page.getByRole('button', { name: 'Start benchmark' }).click();
  await expect(page.getByText('Benchmark complete', { exact: true })).toBeVisible();
  const finished = await exportJson(page, 'Export benchmark report');
  await page.getByRole('button', { name: 'Garage', exact: true }).click();
  await page.getByLabel('Robot name').fill('Field response prototype');
  await page.getByLabel('Robot name').press('Enter');
  await page.getByRole('button', { name: 'Choose rescue mission' }).click();
  await page.getByRole('button', { name: 'Deploy autonomously' }).click();
  await expect(page.getByRole('heading', { name: 'Mission complete', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Garage', exact: true }).click();
  await expect(page.getByLabel('Robot name')).toHaveValue('Field response prototype');
  await openResearch(page, 'Evolution');
  await transfer(page);
  await expect(page.getByText('Benchmark complete', { exact: true })).toBeVisible();
  await page.getByLabel('Benchmark report file').setInputFiles(file('evidence.json', finished));
  await expect(page.getByText(/Imported measurements/)).toBeVisible();
  await page.getByRole('button', { name: 'Replay layout 1' }).click();
  await openResearch(page, 'Evolution');
  await transfer(page);
  await expect(page.getByText(/Imported measurements/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Replay layout 1' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('Report name').fill('Field notes');
  await page.getByRole('button', { name: 'Save current report' }).click();
  await expect(page.getByText(/Saved Field notes/)).toBeVisible();
  await page.reload();
  let workers = 0;
  page.on('worker', worker => { if (worker.url().includes('BenchmarkWorker-')) workers++; });
  await transfer(page);
  await benchmark(page);
  const other = structuredClone(bundled);
  other.robot.maxSteps = 60;
  await page.getByLabel('Transfer controller file').setInputFiles(file('short-controller.json', JSON.stringify(other)));
  await expect(page.getByText('short-controller.json', { exact: true })).toBeVisible();
  const open = page.getByRole('button', { name: 'Open Field notes' });
  await open.focus();
  await open.press('Enter');
  await expect(page.getByText(/originally imported · replay/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Benchmark notebook' })).toBeFocused();
  expect(workers).toBe(0);
  expect(JSON.parse(await exportJson(page, 'Export benchmark report'))).toEqual(JSON.parse(finished));

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Remove Field notes' }).click();
  await expect(page.getByText(/No saved reports/)).toBeVisible();
  await expect(page.getByText('Benchmark complete', { exact: true })).toBeVisible();
});

test('quota errors preserve current evidence and JSON export', async ({ page }) => {
  await transfer(page);
  await benchmark(page);
  await page.getByLabel('Layout count').selectOption('1');
  await page.getByRole('button', { name: 'Start benchmark' }).click();
  await expect(page.getByText('Benchmark complete', { exact: true })).toBeVisible();
  const finished = await exportJson(page, 'Export benchmark report');
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'navgenome.benchmark-notebook.v1') throw new DOMException('Quota', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.getByLabel('Report name').fill('Trial');
  await page.getByRole('button', { name: 'Save current report' }).click();
  await expect(page.getByRole('alert')).toContainText('Browser storage is full');
  expect(await exportJson(page, 'Export benchmark report')).toBe(finished);
});

test('browser and CLI identify the same roundoff and discrete mismatches', async ({ page }, info) => {
  await transfer(page);
  await benchmark(page);
  const controller = parseController(bundled);
  controller.robot.maxSteps = 60;
  const runner = new BenchmarkRunner(createBenchmarkPlan(controller, 42, 'easy', 1));
  while (!runner.done) runner.advance(60);
  const expected = runner.rows();
  for (const kind of ['within-roundoff', 'mismatch'] as const) {
    const rows = structuredClone(expected);
    const row = rows[0].results.random;
    row.finalDistance += 2e-8;
    if (kind === 'mismatch') row.stationarySteps += row.stationarySteps === row.steps ? -1 : 1;
    row.fitness = calculateFitness(row);
    const report = await createBenchmarkReport(runner.plan, rows, 'complete');
    const original = JSON.stringify(report);
    const filepath = info.outputPath(kind + '.json');
    await mkdir(dirname(filepath), { recursive: true });
    await writeFile(filepath, original);
    const args = ['--import', 'tsx', 'scripts/benchmark-controller.ts', '--verify', filepath];
    const exact = spawnSync(process.execPath, args, { encoding: 'utf8' });
    expect(exact.status).toBe(1);
    expect(JSON.parse(exact.stdout).comparison).toBe(kind);
    const allowed = spawnSync(process.execPath, [...args, '--allow-roundoff'], { encoding: 'utf8' });
    expect(allowed.status).toBe(kind === 'within-roundoff' ? 0 : 1);
    expect(JSON.parse(allowed.stdout).verified).toBe(false);

    await page.getByLabel('Benchmark report file').setInputFiles(file(kind + '.json', original));
    await expect(page.getByText(/Imported measurements/)).toBeVisible();
    await page.getByRole('button', { name: 'Replay layout 1' }).click();
    await page.getByRole('button', { name: '16×' }).click();
    await page.getByRole('button', { name: 'Run comparison' }).click();
    await expect(page.locator('[data-replay-comparison]')).toHaveAttribute('data-replay-comparison', kind);
    await expect(page.getByRole('region', { name: 'Replay differences' })).toContainText(kind === 'mismatch' ? 'stationarySteps' : 'finalDistance');
    await benchmark(page);
    expect(JSON.parse(await exportJson(page, 'Export benchmark report'))).toEqual(report);
  }
});

test('profiles the largest bounded plan and report import', async ({ page }) => {
  const controller = parseController(bundled);
  controller.robot.lidarCount = 31;
  controller.robot.maxSteps = 60;
  controller.architecture = { inputs: 35, hidden: 64, outputs: 2 };
  controller.genome = Array.from({ length: (35 + 1) * 64 + (64 + 1) * 2 }, (_, i) => Math.sin(i));
  controller.training.provenance!.environmentIds = Array.from({ length: 32 }, (_, i) => createProceduralDefinition(i, 'hard').id);
  await transfer(page);
  await benchmark(page);
  await page.getByLabel('Transfer controller file').setInputFiles(file('largest-controller.json', JSON.stringify(controller)));
  await expect(page.getByText('largest-controller.json', { exact: true })).toBeVisible();
  await page.getByLabel('Layout count').selectOption('8');
  await page.getByLabel('Benchmark difficulty').selectOption('hard');
  const planning = await page.evaluate(() => {
    const start = performance.now();
    document.querySelector<HTMLFormElement>('.benchmark-panel > form')!.requestSubmit();
    return performance.now() - start;
  });
  await expect(page.getByText('8 / 8 layouts complete', { exact: true })).toBeVisible();
  const report = await exportJson(page, 'Export benchmark report');
  const importing = await page.evaluate(async exactText => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Benchmark report file"]')!;
    const transfer = new DataTransfer();
    const padding = 1_000_000 - new TextEncoder().encode(exactText).byteLength;
    transfer.items.add(new File([exactText, ' '.repeat(padding)], 'largest-report.json'));
    input.files = transfer.files;
    const start = performance.now();
    const completed = new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => { observer.disconnect(); reject(new Error('Import did not complete.')); }, 5000);
      const observer = new MutationObserver(() => {
        if (!document.querySelector('.benchmark-progress')?.textContent?.includes('Imported measurements')) return;
        observer.disconnect();
        clearTimeout(timer);
        resolve(performance.now() - start);
      });
      observer.observe(document.querySelector('.benchmark-panel')!, { subtree: true, childList: true, characterData: true });
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return completed;
  }, report);
  console.log('Largest benchmark fixture (8 layouts, 32 provenance IDs, max genome, 1 MB import) planning '
    + planning.toFixed(1) + ' ms, import to status ' + importing.toFixed(1) + ' ms');
});

test('bench preserves the validation scenario when the driver changes', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles(file('controller.json', JSON.stringify(bundled)));
  const driver = page.getByLabel('Controller to evaluate');
  await expect(driver).toHaveValue('champion');
  await page.getByLabel('Validation course').selectOption('maze');
  await page.getByLabel('Validation seed').fill('313');
  for (const mode of ['reactive', 'random', 'champion']) {
    await driver.selectOption(mode);
    await expect(page.getByLabel('Validation course')).toHaveValue('maze');
    await expect(page.getByLabel('Validation seed')).toHaveValue('313');
    if (mode === 'random') {
      await page.getByRole('button', {name:'Run five random trials'}).click();
      await expect(page.getByText(/mean final distance/)).toBeVisible();
    }
  }
});

test('resuming after import exports and transfers the evolved driver', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', {name, exact: true});
  await page.getByLabel('Training speed').selectOption('1');
  await button('Start Evolution').click();
  await expect(status(page, 'running')).toBeVisible();
  const imported = structuredClone(bundled);
  imported.training.generation = 987;
  await page.locator('input[type=file]').setInputFiles(file('guest.json', JSON.stringify(imported)));
  await expect(page.locator('.replay-result small')).toContainText('generation 987');
  await page.getByLabel('Training speed').selectOption('turbo');
  await button('Resume evolution').click();
  await expect(page.locator('.save-status')).toContainText('Saved locally', { timeout: 15000 });
  await button('Pause evolution').click();
  await expect(status(page, 'paused')).toBeVisible();
  const run = JSON.parse(await exportJson(page, 'Export run'));
  expect(run.champion.genome).not.toEqual(imported.genome);
  const download = page.waitForEvent('download');
  await page.locator('.bench-actions').getByRole('button', {name:'Champion', exact:true}).click();
  const exported = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(exported).toEqual(run.champion);
  await transfer(page);
  expect(JSON.parse(await exportJson(page, 'Export comparison')).controller).toEqual(exported);
});
