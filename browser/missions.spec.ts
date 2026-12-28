import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { BENCHMARK_ROUNDOFF_LIMIT } from '../src/benchmark/ReplayDiagnostic';
import { freezeDeployment, MissionRunner, type MissionReport } from '../src/missions/MissionRunner';
import { createMissionPlan } from '../src/missions/Plan';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const scenario = (page: Page) => page.getByTestId('mission-scenario');
const complete = (page: Page) => page.getByRole('heading', { name: 'Mission complete', exact: true });
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', error => messages.push(error.message));
  page.on('console', message => { if (message.type() === 'error') messages.push(message.text()); });
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await expect(page.getByRole('heading', { name: 'Robot garage' })).toBeVisible();
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

async function downloadAttempt(page: Page, info: TestInfo, name: string) {
  const download = page.waitForEvent('download');
  await button(page, 'Download attempt').click();
  const path = info.outputPath(name + '.json');
  await (await download).saveAs(path);
  return { report: JSON.parse(await readFile(path, 'utf8')) as MissionReport, path };
}

async function verifyWithCli(path: string, report: MissionReport, info: TestInfo) {
  const cli = spawnSync(process.execPath,
    ['--import', 'tsx', 'scripts/mission.ts', 'replay', path, '--allow-roundoff'], { encoding: 'utf8', timeout: 15_000 });
  expect(cli.status, cli.stdout || cli.stderr).toBe(0);
  const replay = JSON.parse(cli.stdout);
  expect(['exact', 'within-roundoff']).toContain(replay.comparison);
  expect(replay.recomputed.events).toEqual(report.events);
  expect(replay.recomputed.status).toBe(report.status);
  expect(replay.recomputed.reason).toBe(report.reason);
  expect(replay.recomputed.measurements.steps).toBe(report.measurements.steps);
  await info.attach('browser-cli-' + report.status, { body: JSON.stringify(replay), contentType: 'application/json' });
}

async function assertIdle(page: Page) {
  const before = await page.getByTestId('mission-tick').innerText();
  const calls = await page.evaluate(async () => {
    const request = window.requestAnimationFrame;
    let count = 0;
    window.requestAnimationFrame = callback => { count++; return request.call(window, callback); };
    try { await new Promise(resolve => setTimeout(resolve, 140)); return count; }
    finally { window.requestAnimationFrame = request; }
  });
  expect(calls).toBe(0);
  expect(await page.getByTestId('mission-tick').innerText()).toBe(before);
}

test('a newcomer reaches the beacon using keyboard controls and returns to saved progress on a narrow screen', async ({ page, browser }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, 'Choose rescue mission').focus();
  await page.keyboard.press('Enter');
  await expect(scenario(page)).toContainText('first-response');
  const canvas = page.getByLabel('Rescue field').locator('canvas');
  const pixels = () => canvas.evaluate(field => (field as HTMLCanvasElement).toDataURL());
  const preflightPixels = await pixels();
  const deploy = button(page, 'Deploy autonomously');
  await deploy.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => parseFloat(await page.getByTestId('mission-distance').innerText())).toBeGreaterThan(1);
  await button(page, 'Pause mission').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Resume mission')).toBeVisible();
  await assertIdle(page);
  expect(await pixels() !== preflightPixels).toBe(true);
  await info.attach('beginner-flight', { body: await canvas.screenshot(), contentType: 'image/png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await button(page, 'Resume mission').press('Enter');
  await expect(complete(page)).toBeVisible({ timeout: 20_000 });
  await assertIdle(page);
  await expect(page.getByTestId('mission-progress')).toContainText('1 of 6');
  const { path, report } = await downloadAttempt(page, info, 'first-response');
  expect(report).toMatchObject({ status: 'completed', deployment: { controller: { kind: 'reactive' }, mode: 'autonomous' } });
  expect(report.measurements.distanceTraveled).toBeGreaterThan(250);
  expect(report.events.map(event => event.kind)).toEqual(['reach', 'complete']);
  await page.getByLabel('Run name').fill('First beacon');
  await button(page, 'Save robot and run').press('Enter');
  await expect(page.getByText('Robot and run saved in your Garage.')).toBeVisible();
  await verifyWithCli(path, report, info);
  await page.reload();
  await expect(page.getByRole('region', {name: 'Your progress'})).toContainText('First Response · 1261 points');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await button(page, 'Open personal collection').click();
  await button(page, 'Pinned runs').click();
  await expect(page.getByRole('combobox', { name: 'Pinned run', exact: true })).toContainText('First beacon');
  await button(page, 'Missions').click();
  await expect(page.getByTestId('mission-progress')).toContainText('1 of 6');

  const downloading = page.waitForEvent('download');
  await button(page, 'Export campaign').click();
  const archive = info.outputPath('campaign.json');
  await (await downloading).saveAs(archive);
  const fresh = await browser.newContext();
  try {
    const other = await fresh.newPage();
    const messages = errors.get(page)!;
    other.on('pageerror', error => messages.push(error.message));
    await other.goto(page.url());
    await button(other, 'Missions').click();
    await other.getByLabel('Campaign JSON file').setInputFiles(archive);
    await expect(other.getByRole('heading', { name: 'Opened campaign export' })).toBeVisible();
    await expect(other.getByLabel('Exported attempt')).toContainText('First Response');
    await expect(other.getByRole('heading', { name: 'Imported record · First Response' })).toBeVisible();
    await expect(other.getByTestId('mission-progress')).toContainText('0 of 6');
  } finally { await fresh.close(); }
});

test('survey dwell and cargo pickup and delivery produce distinct ordered evidence', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await button(page, 'Choose rescue mission').click();
  await button(page, 'Survey Sweep').click();
  await button(page, 'Use recommended design').click();
  await button(page, 'Deploy autonomously').click();
  await expect(complete(page)).toBeVisible({ timeout: 30_000 });
  const { report: survey } = await downloadAttempt(page, info, 'survey');
  expect(survey.events.map(event => event.kind)).toEqual(['inspect', 'inspect', 'inspect', 'complete']);
  expect(survey.events.slice(0, -1).map(event => event.objectiveId)).toEqual(survey.deployment.plan.objectives.map(objective => objective.id));
  expect(survey.events[1].tick - survey.events[0].tick).toBeGreaterThanOrEqual(survey.deployment.plan.objectives[1].dwellTicks);
  await button(page, 'Supply Run').click();
  await button(page, 'Use recommended design').click();
  await button(page, 'Deploy autonomously').click();
  await expect(page.getByTestId('mission-cargo')).toContainText(/medical.kit/i, { timeout: 15_000 });
  await expect(complete(page)).toBeVisible({ timeout: 20_000 });
  await page.locator('.mission-field').screenshot({ path: info.outputPath('mission-supply-run.png'), animations: 'disabled' });
  const { report: supply } = await downloadAttempt(page, info, 'supply');
  expect(supply.events.map(event => event.kind)).toEqual(['pickup', 'deliver', 'complete']);
  expect(supply.events[0].tick).toBeLessThan(supply.events[1].tick);
  expect(supply.events[1].tick).toBe(supply.measurements.steps);
  expect(supply.events[2].tick).toBe(supply.measurements.steps);
  await expect(page.getByTestId('mission-progress')).toContainText('2 of 6');
});

test('a battery revision rescues the same scenario and both measured attempts replay', async ({ page }, info) => {
  test.setTimeout(75_000);
  await button(page, 'Choose rescue mission').click();
  await button(page, 'Power Outage').click();
  await button(page, 'Use recommended design').click();
  const identity = await scenario(page).innerText();
  await button(page, 'Revise in Garage').click();
  await page.getByLabel('Battery pack').selectOption('light');
  await button(page, 'Choose rescue mission').click();
  await expect(scenario(page)).toHaveText(identity);
  await button(page, 'Deploy autonomously').click();
  await expect(page.getByRole('heading', { name: 'Mission failed' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/battery (depleted|exhausted)|ran out of (charge|energy)/i).first()).toBeVisible();
  const { report: failed, path } = await downloadAttempt(page, info, 'empty-battery');
  expect(failed).toMatchObject({ reason: 'battery', status: 'failed', measurements: { energyRemaining: 0 } });
  await page.getByLabel('Run name').fill('Light pack field test');
  await button(page, 'Save robot and run').click();
  await expect(page.getByText('Robot and run saved in your Garage.')).toBeVisible();
  await verifyWithCli(path, failed, info);
  await button(page, 'Revise in Garage').click();
  await expect(page.getByLabel('Battery pack')).toHaveValue('light');
  await page.getByLabel('Battery pack').selectOption('extended');
  await button(page, 'Choose rescue mission').click();
  await expect(scenario(page)).toHaveText(identity);
  await button(page, 'Retry same scenario').click();
  await expect(complete(page)).toBeVisible({ timeout: 30_000 });
  const { report: success } = await downloadAttempt(page, info, 'extended-battery');
  expect(success.deployment.plan).toEqual(failed.deployment.plan);
  expect(success.deployment.controller).toEqual(failed.deployment.controller);
  expect({ ...failed.deployment.blueprint, battery: 'extended' }).toEqual(success.deployment.blueprint);
  expect(success.measurements.steps).toBeGreaterThan(failed.measurements.steps);
  expect(success.summary.score!).toBeGreaterThan(failed.summary.score!);
  await expect(page.getByText('Same scenario, controller, mode and mission budgets')).toBeVisible();
  await expect(page.getByText('battery · light → extended')).toBeVisible();
  await page.getByLabel('Run name').fill('Extended pack field test');
  await button(page, 'Save robot and run').click();
  await expect(page.getByText('Robot and run saved in your Garage.')).toBeVisible();
  await expect(button(page, 'Replay A')).toBeEnabled();
  await expect(button(page, 'Replay B')).toBeEnabled();
  await button(page, 'Replay A').click();
  await expect(page.getByRole('heading', { name: 'Replay · exact' })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('heading', { name: 'Mission failed' })).toBeVisible();
  await button(page, 'Replay B').click();
  await expect(page.getByRole('heading', { name: 'Replay · exact' })).toBeVisible({ timeout: 12_000 });
  await expect(complete(page)).toBeVisible();
});

test('cancellation, workspace departure and fresh variations keep scenario and progress explicit', async ({ page }) => {
  await button(page, 'Choose rescue mission').click();
  await button(page, 'Unfamiliar Territory').click();
  const original = await scenario(page).innerText();
  await button(page, 'Deploy autonomously').click();
  await button(page, 'Cancel attempt').click();
  await expect(page.getByRole('heading', { name: 'Attempt cancelled' })).toBeVisible();
  await assertIdle(page);
  await button(page, 'Retry same scenario').click();
  await expect(scenario(page)).toHaveText(original);
  await button(page, 'Garage').click();
  await button(page, 'Choose rescue mission').click();
  await expect(page.getByRole('heading', { name: 'Attempt interrupted' })).toBeVisible();
  await assertIdle(page);
  await button(page, 'New variation').click();
  await expect(scenario(page)).not.toHaveText(original);
  const fresh = await scenario(page).innerText();
  await button(page, 'Deploy autonomously').click();
  await expect.poll(async () => Number(await page.getByTestId('mission-tick').innerText())).toBeGreaterThan(0);
  await page.reload();
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await button(page, 'Missions').click();
  await expect(scenario(page)).toHaveText(fresh);
  await expect(page.getByText(/Last measured tick unknown/)).toBeVisible();
  await expect(page.getByTestId('mission-progress')).toContainText('0 of 6');
});

test('Practice releases manual controls on blur, pauses when hidden and exports its actual wheel sequence', async ({ page }, info) => {
  await button(page, 'Choose rescue mission').click();
  await page.getByLabel('Drive controller').selectOption('manual');
  await button(page, 'Start Practice').click();
  await expect(page.getByLabel('Practice driving area')).toBeFocused();
  await page.keyboard.down('KeyW');
  await expect.poll(async () => parseFloat(await page.getByTestId('mission-distance').innerText())).toBeGreaterThan(3);
  await page.getByLabel('Show sensors').focus();
  await page.keyboard.up('KeyW');
  await expect.poll(async () => {
    const before = await page.getByTestId('mission-distance').innerText();
    await page.waitForTimeout(75);
    return await page.getByTestId('mission-distance').innerText() === before;
  }).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(button(page, 'Resume mission')).toBeVisible();
  await assertIdle(page);
  await page.evaluate(() => { Reflect.deleteProperty(document, 'hidden'); document.dispatchEvent(new Event('visibilitychange')); });
  await button(page, 'Cancel attempt').click();
  const { report, path } = await downloadAttempt(page, info, 'practice-commands');
  expect(report).toMatchObject({ deployment: { mode: 'practice' }, summary: { score: null }, status: 'cancelled' });
  expect(report.actions.length).toBe(report.measurements.steps);
  expect(report.actions.some(action => action.leftWheel === 1 && action.rightWheel === 1)).toBe(true);
  expect(report.actions.at(-1)).toEqual({ leftWheel: 0, rightWheel: 0 });
  await verifyWithCli(path, report, info);
  await expect(page.getByTestId('mission-progress')).toContainText('0 of 6');
});

test('the latest imported attempt wins, malformed replacement preserves it, and replay gives no local credit', async ({ page }, info) => {
  await button(page, 'Choose rescue mission').click();
  const evidence = (id: 'first-response' | 'supply-run') => {
    const plan = createMissionPlan(id);
    const report = new MissionRunner(freezeDeployment(plan, plan.recommended)).finish();
    return { name: id + '.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(report)) };
  };
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'first-response.json') await new Promise<void>(resolve => Reflect.set(window, 'releaseMissionRead', resolve));
      return read.call(this);
    };
  });
  const input = page.getByLabel('Attempt JSON file');
  await input.setInputFiles(evidence('first-response'));
  const file = evidence('supply-run');
  const recorded: MissionReport = JSON.parse(file.buffer.toString());
  await input.setInputFiles(file);
  const imported = page.getByRole('heading', { name: 'Imported record · Supply Run' });
  await expect(imported).toBeVisible();
  await page.evaluate(() => Reflect.get(window, 'releaseMissionRead')());
  await input.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(imported).toBeVisible();
  await button(page, 'Replay imported attempt').click();
  await expect(complete(page)).toBeVisible();
  const { report: recomputed } = await downloadAttempt(page, info, 'recomputed-supply');
  expect(recomputed.status).toBe(recorded.status);
  expect(recomputed.reason).toBe(recorded.reason);
  expect(recomputed.events).toEqual(recorded.events);
  expect(recomputed.summary).toEqual(recorded.summary);
  for (const key of ['steps', 'collisions', 'dwellTicks'] as const) expect(recomputed.measurements[key]).toBe(recorded.measurements[key]);
  const drift = Math.max(...(['x', 'y', 'heading', 'energyUsed', 'energyRemaining', 'distanceTraveled'] as const)
    .map(key => Math.abs(recorded.measurements[key] - recomputed.measurements[key])));
  const classification = drift === 0 ? 'exact' : drift <= BENCHMARK_ROUNDOFF_LIMIT ? 'within-roundoff' : 'mismatch';
  await expect(page.getByRole('heading', { name: 'Replay · ' + classification, exact: true })).toBeVisible();
  await info.attach('supply-runtime-comparison', { body: JSON.stringify({ classification, drift }), contentType: 'application/json' });
  // Editing a single pickup tick in same-browser evidence must produce a discrete mismatch.
  recomputed.events[0].tick++;
  await input.setInputFiles({ name: 'shifted-pickup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(recomputed)) });
  await expect(complete(page)).toBeHidden();
  await button(page, 'Replay imported attempt').click();
  await expect(page.getByRole('heading', { name: 'Replay · mismatch' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/objective events \(kind, order, ID or tick\)/)).toBeVisible();
  await expect(page.getByTestId('mission-progress')).toContainText('0 of 6');
});
