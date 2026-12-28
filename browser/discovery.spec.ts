import { expect, test } from '@playwright/test';

test('a keyboard visitor can evolve, pause, compare, test and explore', async ({ page }) => {
  test.setTimeout(75000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('./');
  const start = button('Watch robots evolve');
  await expect(start).toBeInViewport();
  for (let i = 0; i < 12 && !await start.evaluate(el => document.activeElement === el); i++)
    await page.keyboard.press('Tab');
  await expect(start).toBeFocused();
  const began = Date.now();
  await page.keyboard.press('Enter');
  await button('Pause').press('Enter');
  await expect(page.locator('figcaption')).toContainText('Paused');
  await button('Resume').press('Enter');
  await expect(button('Test on a new course')).toBeVisible({ timeout: 55000 });
  expect(Date.now() - began).toBeLessThan(60000);
  const results = page.getByRole('region', { name: 'Guided experiment' }).getByRole('status');
  await expect(results).toContainText('641 units');
  await expect(results).toContainText('Goal in 14.3 s');
  await page.setViewportSize({width: 360, height: 740});
  await button('Test on a new course').press('Enter');
  await expect(button('Compare on Slalom')).toBeVisible({timeout: 12000});
  await expect(results).toContainText('808 units');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button('Replay').click();
  await button('Garage').click();
  await expect(page.getByRole('heading', { name: 'Robot garage' })).toBeVisible();
  await page.getByRole('link', { name: 'NavGenome home' }).click();
  await expect(start).toBeVisible();
  expect(errors).toEqual([]);
});
