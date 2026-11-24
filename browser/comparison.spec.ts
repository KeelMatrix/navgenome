import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { CAMPAIGN_KEY } from '../src/missions/CampaignStorage';
import { MissionRunner, freezeDeployment } from '../src/missions/MissionRunner';
import { createMissionPlan } from '../src/missions/Plan';

test('historical physics remains visible in a frozen comparison and its export', async ({ page }) => {
  const plan = createMissionPlan('first-response');
  const report = new MissionRunner(freezeDeployment(plan, plan.recommended)).finish();
  // Isolate the header defect: both fixtures deliberately have identical measurements.
  const attempts = [{ id: '1'.repeat(32), report: { ...report, coreEngine: 'navgenome-fixed-step-v2' } }, { id: '2'.repeat(32), report }];
  const record = { format: 'navgenome-rescue-campaign', version: 1, selectedDesign: plan.recommended, selectedMission: plan.id, seed: 42,
    attempts, slots: attempts.map(a => a.id), completed: [plan.id], best: { [plan.id]: attempts[0].id } };
  await page.addInitScript(([key, raw]) => localStorage.setItem(key, raw), [CAMPAIGN_KEY, JSON.stringify(record)]);
  await page.goto('./');
  await page.getByRole('button', { name: 'Missions', exact: true }).click();
  await expect(page.getByText('Incompatible engines or evidence versions')).toBeVisible();
  await expect(page.getByText('Same scenario, controller, mode and mission budgets')).toHaveCount(0);
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download comparison' }).click();
  const saved = JSON.parse(await readFile((await (await file).path())!, 'utf8'));
  expect(saved.comparison.versions.status).toBe('incompatible');
  expect(saved.left.measurements).toEqual(saved.right.measurements);
  expect(saved.left.coreEngine).not.toBe(saved.right.coreEngine);
});

test('changing assignment and budget is visible even when both flights use the same engine', async ({ page }) => {
  const attempts = (['power-outage', 'supply-run'] as const).map((mission, i) => {
    const plan = createMissionPlan(mission);
    return { id: String(i + 1).repeat(32), report: new MissionRunner(freezeDeployment(plan, plan.recommended)).finish() };
  });
  const plans = attempts.map(a => a.report.deployment.plan);
  const data = { format: 'navgenome-rescue-campaign', version: 1, selectedDesign: plans[0].recommended, selectedMission: plans[0].id, seed: 42,
    attempts, slots: attempts.map(a => a.id), completed: plans.map(p => p.id), best: Object.fromEntries(plans.map((p, i) => [p.id, attempts[i].id])) };
  await page.addInitScript(([key, raw]) => localStorage.setItem(key, raw), [CAMPAIGN_KEY, JSON.stringify(data)]);
  await page.goto('./');
  await page.getByRole('button', { name: 'Missions', exact: true }).click();
  await expect(page.getByText('Comparison conditions differ')).toBeVisible();
  await expect(page.getByText('Scenario geometry or objective rules differ.')).toBeVisible();
  await expect(page.getByText('Mission budget or constraints differ.')).toBeVisible();
});
