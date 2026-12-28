import { openResearch } from './workspace';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import type { TrainingArtifact } from '../src/missionTraining/TrainingArtifact';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const status = (page: Page) => page.getByTestId('training-status');
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', e => messages.push(e.message));
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

async function download(page: Page, name: string, info: TestInfo, filename: string) {
  const pending = page.waitForEvent('download');
  await button(page, name).click();
  const path = info.outputPath(filename);
  await (await pending).saveAs(path);
  return path;
}
function cli(script: string, args: string[]) {
  return JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/' + script, ...args],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: 45_000 }));
}

test('train a mission robot, inspect an evaluation failure and fly the portable champion', async ({ page }, info) => {
  test.setTimeout(90_000);
  page.on('console', m => { if (m.type() === 'error') errors.get(page)!.push(m.text()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, 'Train this robot').press('Enter');
  await expect(page.getByLabel('Training mission')).toHaveValue('unfamiliar-territory');
  await page.getByLabel('Training preset').selectOption('diagnosis');
  await button(page, 'Run initial generation').press('Enter');
  await expect(status(page)).toHaveText('Initial generation measured');
  const initial = Number(await page.getByTestId('training-initial').innerText());
  expect(initial).toBeGreaterThan(0);
  await expect(page.getByTestId('training-work')).toContainText('8 / 40');
  await expect(page.getByLabel('Evidence to inspect')).toHaveValue('initial');
  await button(page, 'Inspect case 1').click();
  await expect(page.getByRole('heading', { name: 'Tick inspector' })).toBeVisible();
  await button(page, 'Evolve controllers').click();
  await expect(status(page)).toHaveText('Evolution complete', { timeout: 25_000 });
  expect(Number(await page.getByTestId('training-best').innerText())).toBeGreaterThan(initial);
  await expect(page.getByTestId('training-work')).toContainText('40 / 40');
  await button(page, 'Inspect case 1').click();
  await expect(page.getByText('Training champion · completed case replay')).toBeVisible();
  await button(page, 'Evaluate unfamiliar layouts').click();
  await expect(status(page)).toHaveText('Evaluation complete');
  await expect(page.getByText(/3 of 3 cases finished · 1 successful/)).toBeVisible();
  const failed = page.locator('.training-case').filter({ hasText: 'failed' });
  await expect(failed).toHaveCount(2);
  await failed.first().getByRole('button').click();
  await expect(page.getByRole('heading', { name: 'Tick inspector' })).toBeVisible();
  await page.getByText('Pre-action sensor readings').click();
  await expect(page.getByText(/^Ray 1 ·/)).toBeVisible();
  await expect(page.getByText('Wheel commands', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await button(page, 'Retain controller and case').click();
  await expect(page.getByText('Controller and selected case retained on this browser.')).toBeVisible();
  await page.getByLabel('Controller name', { exact: true }).fill('Floodplain responder');
  await button(page, 'Save controller to Garage').click();
  await expect(page.getByText('Named controller saved in your Garage.')).toBeVisible();
  const path = await download(page, 'Export trained controller', info, 'trained.json');
  const artifact: TrainingArtifact = JSON.parse(await readFile(path, 'utf8'));
  expect(artifact.champion.fitness).toBeGreaterThan(artifact.initial.fitness);
  expect(artifact.evaluation.map(r => r.status)).toEqual(['completed', 'failed', 'failed']);
  expect(artifact.evaluationUse).toBe('exploratory');
  const check = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/mission-train.ts', 'verify', path, '--allow-roundoff'], { encoding: 'utf8', timeout: 45_000 });
  const verification = JSON.parse(check.stdout);
  const regenerated: TrainingArtifact = cli('mission-train.ts', ['train', 'unfamiliar-territory', '--seed', '42', '--genetic-seed', '1']);
  const discrete = (f: TrainingArtifact) => f.history.map(h => [h.winnerId, h.championId, h.successfulEpisodes, h.completedEpisodes, h.physicsTicks]);
  expect(discrete(regenerated)).toEqual(discrete(artifact));
  for (const group of ['reference', 'evaluation'] as const) {
    expect(regenerated[group].map(r => [r.events, r.status, r.reason, r.measurements.steps, r.measurements.collisions]))
      .toEqual(artifact[group].map(r => [r.events, r.status, r.reason, r.measurements.steps, r.measurements.collisions]));
  }
  const differentGenome = (['initial', 'champion'] as const).some(group => regenerated[group].genome.some((weight, i) => weight !== artifact[group].genome[i]));
  expect(verification.genomes.some((g: { differingWeights: number }) => g.differingWeights > 0)).toBe(differentGenome);
  if (differentGenome) {
    expect(verification.comparison).toBe('mismatch');
    expect(check.status).toBe(1);
  } else {
    expect(['exact', 'within-roundoff']).toContain(verification.comparison);
    expect(check.status).toBe(0);
  }
  expect(verification.recomputedCounts).toEqual(verification.recordedCounts);
  console.log('Browser training export / CLI selection verification', verification.comparison, verification.genomes);
  const result = cli('mission-train.ts', ['replay', path, '--group', 'evaluation', '--case', '1', '--allow-roundoff']);
  expect(['exact', 'within-roundoff']).toContain(result.comparison);
  expect(result.recomputed.events).toEqual(artifact.evaluation[1].events);
  expect(result.recomputed.status).toBe('failed');
  await page.reload();
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await openResearch(page, 'Mission training');
  await button(page, 'Open retained controller').click();
  await expect(page.getByLabel('Evidence to inspect')).toHaveValue('evaluation');
  await expect(button(page, 'Inspect case 2')).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Mission-trained controller JSON').setInputFiles(path);
  await expect(page.getByRole('heading', { name: 'Imported controller' })).toBeVisible();
  await button(page, 'Use champion in Missions').click();
  await expect(page.getByTestId('mission-progress')).toContainText('0 of 6');
  await expect(page.getByLabel('Drive controller')).toHaveValue('neural');
  await button(page, 'Deploy autonomously').click();
  await expect(page.getByRole('region', { name: 'Mission debrief' })).toBeVisible({ timeout: 20_000 });
  const attempt = await download(page, 'Download attempt', info, 'deployment.json');
  const deployed = JSON.parse(await readFile(attempt, 'utf8'));
  expect(deployed.deployment.controller.training.champion.genome).toEqual(artifact.champion.genome);
  expect(deployed.deployment.robot).toEqual(artifact.plan.robot);
  const replay = cli('mission.ts', ['replay', attempt, '--allow-roundoff']);
  expect(['exact', 'within-roundoff']).toContain(replay.comparison);
  await button(page, 'Save robot and run').click();
  await expect(page.getByText('Robot and run saved in your Garage.')).toBeVisible();
  await button(page, 'Return to robot Garage').click();
  await button(page, 'Open personal collection').click();
  await button(page, 'Files').click();
  const collection = await download(page, 'Export personal collection', info, 'personal.json');
  const catalog = cli('personal.ts', ['inspect', collection]);
  expect(catalog.controllers).toMatchObject([{ name: 'Floodplain responder', origin: 'local' }]);
  expect(catalog.attempts).toMatchObject([{ mode: 'autonomous', origin: 'local' }]);
  const archivedReplay = cli('personal.ts', ['replay', collection, '--attempt', catalog.attempts[0].id, '--allow-roundoff']);
  expect(archivedReplay.recomputed.deployment.controller.genome).toEqual(artifact.champion.genome);
  expect(archivedReplay.recomputed.events).toEqual(deployed.events);
  expect(archivedReplay.comparison).toBe(replay.comparison);
});

test('recorded failure opens at its measured case and can rerun its configuration', async ({ page }) => {
  await openResearch(page, 'Mission training');
  await button(page, 'Open recorded failure example').press('Enter');
  await expect(page.getByRole('heading', { name: 'Recorded failure example' })).toBeVisible();
  await expect(page.getByLabel('Evidence to inspect')).toHaveValue('evaluation');
  await expect(button(page, 'Inspect case 2')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Tick inspector' })).toBeVisible();
  await button(page, 'Rerun this configuration').click();
  await expect(page.getByLabel('Training preset')).toHaveValue('diagnosis');
  await button(page, 'Run initial generation').click();
  await expect(status(page)).toHaveText('Initial generation measured');
  await expect(page.getByTestId('training-initial')).toHaveText('149.562');
});

test('mission handoff preserves an authored task and worker failure can restart locally', async ({ page }) => {
  await button(page, 'Missions').click();
  await button(page, 'Supply Run').click();
  await button(page, 'Train on this mission').click();
  await expect(page.getByLabel('Training mission')).toHaveValue('supply-run');
  await expect(page.getByText(/Single-scenario training/)).toBeVisible();
  await page.route('**/MissionTrainingWorker-*.js', route => route.abort());
  await button(page, 'Run initial generation').click();
  await expect(page.getByRole('alert')).toContainText('Restart');
  await page.unroute('**/MissionTrainingWorker-*.js');
  await button(page, 'Review setup and restart').click();
  await button(page, 'Run initial generation').click();
  await expect(status(page)).toHaveText('Initial generation measured');
  await expect(button(page, 'Evolve controllers')).toBeEnabled();
});

test('training a robot again retains evaluation exposure across a recoverable quota error', async ({ page }) => {
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    let failOnce = true;
    Storage.prototype.setItem = function (key, value) {
      if (failOnce && key === 'navgenome.mission-evaluation-exposure.v1') {
        failOnce = false;
        throw new DOMException('Test quota', 'QuotaExceededError');
      }
      write.call(this, key, value);
    };
  });
  for (let visit = 0; visit < 2; visit++) {
    await button(page, 'Train this robot').click();
    await page.getByText('Advanced configuration', { exact: true }).click();
    await page.getByLabel('Population size').fill('2');
    await page.getByLabel('Generations including initial').fill('2');
    await page.getByLabel('Evaluation suite seed').fill('1119');
    await button(page, 'Run initial generation').click();
    await button(page, 'Evolve controllers').click();
    await button(page, 'Evaluate unfamiliar layouts').click();
    await expect(status(page)).toHaveText('Evaluation complete');
    await expect(page.getByText('Exploratory evaluation · previously inspected or unknown exposure')).toBeVisible();
    if (visit === 0) await button(page, 'Garage').click();
  }
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('navgenome.mission-evaluation-exposure.v1')!))).toHaveLength(3);
});
