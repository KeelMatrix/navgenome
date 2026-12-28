import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { AcademyOutcome } from '../src/academy/Academy';

const button = (page: Page, name: string) => page.getByRole('button', {name, exact:true});
const result = (page: Page) => page.getByRole('region', {name:'Run results'});

async function fitsPage(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('a first gate run stays watchable, survives a Garage detour, and reopens on its saved motor revision', async ({page}, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
  await page.setViewportSize({width:1366,height:768});
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  const first = button(page,'Try the gate');
  await expect(first).toBeInViewport();
  // Discover the primary action using ordinary tab order from the fresh document.
  for (let i = 0; i < 15 && !await first.evaluate(el => el === document.activeElement); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  const field = page.getByRole('region',{name:'Experiment field'});
  const run = button(page,'Run experiment');
  await expect(field).toContainText('Narrow Passage · Gate Scout');
  await expect(field).toContainText('Reach the trapped crew');
  await expect(page.getByLabel('Playback speed')).toHaveValue('1');
  await expect(run).toBeInViewport();
  await fitsPage(page);

  const started = Date.now();
  await run.press('Enter');
  await expect(field.getByRole('status')).toHaveText('Running');
  await expect(field.locator('.academy-readout')).toContainText(/[1-4]\.\d s/, {timeout:7000});
  await expect(button(page,'Pause experiment')).toBeInViewport();
  await expect(result(page)).toContainText('reached the trapped crew in 5.55 seconds.', {timeout:15_000});
  expect(Date.now() - started).toBeGreaterThanOrEqual(5000);
  await expect(result(page)).toContainText('No contact was recorded.');
  await expect(result(page)).toContainText('Unsaved result');

  await button(page,'Change setup').click();
  await expect(page.getByLabel('Trial chassis')).toBeFocused();
  await page.getByLabel('Trial motor').selectOption('sprint');
  await expect(result(page)).toContainText('5.55 seconds.');
  await button(page,'Back to Garage').press('Enter');
  await button(page,'Return to measured result').press('Enter');
  await expect(page.getByLabel('Trial motor')).toHaveValue('sprint');
  await expect(result(page)).toContainText('5.55 seconds.');
  await page.getByLabel('Playback speed').selectOption('8');
  await run.press('Enter');
  const choice = page.getByRole('group',{name:'Resolve earlier work'});
  await expect(choice).toBeFocused();
  await choice.getByRole('button',{name:'Save and run',exact:true}).press('Enter');
  await expect(result(page)).toContainText('reached the trapped crew in 4.05 seconds.');
  const comparison = result(page).locator('.personal-compare');
  await expect(comparison).toContainText('Same scenario, controller, mode and mission budgets');
  await expect(comparison).toContainText('balanced → sprint');
  await expect(comparison).toContainText('1.50 seconds sooner');
  await button(page,'Save result and robot').press('Enter');
  await expect(result(page)).toContainText('Saved in your Garage');

  await page.setViewportSize({width:390,height:844});
  await page.reload();
  const progress = page.getByRole('region', {name:'Your progress'});
  await expect(progress).toContainText('Resume Fit through the route');
  await expect(progress).toContainText('Try Thread the barrier');
  await fitsPage(page);
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  const home = page.getByRole('region',{name:'Continue your work'});
  await expect(home).toContainText('Gate Scout');
  await expect(home).toContainText('Revision 2');
  await expect(button(page,'Reopen saved comparison')).toBeInViewport();
  await fitsPage(page);
  await button(page,'Reopen saved comparison').press('Enter');
  await expect(result(page).getByRole('heading',{name:'Saved comparison'})).toBeVisible();
  await expect(result(page)).toContainText('4.05 seconds.');
  await expect(result(page).getByRole('heading',{name:'Compared with the previous saved result in this activity'})).toBeVisible();
  await expect(result(page).locator('.personal-compare')).toContainText('1.50 seconds sooner');
  await expect(button(page,'Save result and robot')).toHaveCount(0);
  const replay = result(page).getByRole('region',{name:'Replay and result check'});
  await replay.getByLabel('Replay speed').selectOption('8');
  await button(page,'Watch replay').press('Enter');
  await expect(replay).toContainText('Replay finished · 4.05 s · tick 243');
  await expect(replay).toContainText('exact');
  await fitsPage(page);

  const downloading = page.waitForEvent('download');
  await button(page,'Export result').press('Enter');
  const file = info.outputPath('reopened-gate-scout.json');
  await (await downloading).saveAs(file);
  const {outcome}: {outcome:AcademyOutcome} = JSON.parse(await readFile(file,'utf8'));
  expect(outcome.reports).toHaveLength(1);
  expect(outcome.reports[0].deployment.blueprint.motor).toBe('sprint');
  expect(outcome.reports[0].measurements.steps).toBe(243);
  const check = spawnSync(process.execPath,['--import','tsx','scripts/academy.ts','verify',file],{encoding:'utf8',timeout:25_000});
  expect(check.status,check.stdout || check.stderr).toBe(0);
  expect(JSON.parse(check.stdout).flights[0]).toMatchObject({comparison:'exact',discreteAgreement:true});

  await button(page,'Continue to next activity').press('Enter');
  await expect(page.getByRole('heading',{name:'See the problem'})).toBeVisible();
  await expect(run).toBeFocused();
  await expect(run).toBeInViewport();
  await fitsPage(page);
  expect(errors).toEqual([]);
});
