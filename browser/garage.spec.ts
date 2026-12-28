import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { STARTERS } from '../src/garage/Blueprint';

const errors = new WeakMap<Page,string[]>();
test.beforeEach(async ({page}) => {
  const list: string[] = []; errors.set(page,list); page.on('pageerror', e => list.push(e.message));
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await expect(page.getByRole('heading',{name:'Robot garage'})).toBeVisible();
});
test.afterEach(({page}) => expect(errors.get(page)).toEqual([]));
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const speedReading = (page: Page) => page.locator('.garage-telemetry div')
  .filter({ has: page.getByText('Speed', { exact: true }) }).locator('dd');
const file = (name: string, content: unknown) => ({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(content))});

test('garage design preview, finite battery and manual and reactive test drives',async ({page}, info) => {
  await page.setViewportSize({width:1440,height:1000});
  await expect(page.getByLabel('Body size')).toHaveValue('compact');
  await page.screenshot({path:info.outputPath('garage-workshop.png'),animations:'disabled'});
  await page.getByRole('button',{name:/Panorama Scout/}).click();
  await expect(page.getByRole('combobox',{name:'Rays',exact:true})).toHaveValue('15');
  await expect(page.getByTestId('garage-energy')).toHaveText('18.00 / 18 EU');
  await page.getByLabel('Motor profile').selectOption('eco');
  await page.getByText('Engineering details',{exact:true}).click();
  await expect(page.locator('.garage-details')).toContainText('Top speed 55 u/s');
  await button(page,'Start test').click();
  const surface = page.getByLabel('Manual driving area');
  await expect(surface).toBeFocused();
  await page.keyboard.down('ArrowUp');
  await expect.poll(async()=>parseFloat(await page.getByTestId('garage-distance').innerText())).toBeGreaterThan(2);
  await page.getByRole('button',{name:/Longhaul Rover/}).click();
  await page.keyboard.up('ArrowUp');
  await expect(page.locator('.garage-yard-meta')).toContainText('Panorama Scout · manual drive · frozen design');
  await expect(speedReading(page)).toHaveText('0.0 u/s');
  await button(page,'Pause test').click();
  const battery=await page.getByTestId('garage-energy').innerText();
  await page.evaluate(()=>{ const original=window.requestAnimationFrame; let calls=0; window.requestAnimationFrame=callback=>{calls++;return original.call(window,callback);}; Object.defineProperty(window,'garageFrameCount',{get:()=>calls}); });
  await page.waitForTimeout(120);
  expect(await page.evaluate(()=>Reflect.get(window,'garageFrameCount'))).toBe(0);
  await expect(page.getByTestId('garage-energy')).toHaveText(battery);
  await button(page,'Reset test').click();
  await expect(page.getByTestId('garage-energy')).toHaveText('80.00 / 80 EU');
  await page.getByLabel('Drive mode').selectOption('reactive');
  await button(page,'Start test').click();
  await expect.poll(async()=>parseFloat(await page.getByTestId('garage-distance').innerText())).toBeGreaterThan(5);
  await button(page,'Pause test').click();
  await page.locator('#garage-yard').screenshot({path:info.outputPath('garage-test-yard.png'),animations:'disabled'});
});

test('saved blueprints reopen, import races preserve the latest choice and Lab transfer needs confirmation',async ({page}) => {
  await expect(button(page,'Save blueprint')).toBeHidden();
  await page.getByText('Blueprint files and shelf',{exact:true}).click();
  await button(page,'Clone design').click();
  await page.getByLabel('Robot name').fill('Yard prototype');
  await button(page,'Save blueprint').click();
  await expect(page.getByText('Saved Yard prototype in this browser.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await page.getByText('Blueprint files and shelf',{exact:true}).click();
  await button(page,'Open saved').click();
  await expect(page.getByLabel('Robot name')).toHaveValue('Yard prototype');
  const downloading=page.waitForEvent('download'); await button(page,'Export JSON').click();
  const exported=JSON.parse(await readFile((await (await downloading).path())!,'utf8'));
  expect(exported.name).toBe('Yard prototype'); expect(exported.id).not.toBe(STARTERS[0]!.id);
  await page.evaluate(()=>{const read=File.prototype.text; File.prototype.text=async function(){if(this.name==='slow.json')await new Promise(resolve=>setTimeout(resolve,300));return read.call(this);};});
  const input=page.getByLabel('Blueprint JSON file');
  await input.setInputFiles(file('slow.json',STARTERS[1]));
  await input.setInputFiles(file('latest.json',{...exported,name:'Imported build'}));
  await expect(page.getByLabel('Robot name')).toHaveValue('Imported build');
  await page.waitForTimeout(350);
  await input.setInputFiles(file('broken.json',{version:1}));
  await expect(page.getByRole('alert')).toContainText('Unsupported blueprint');
  await expect(page.getByLabel('Robot name')).toHaveValue('Imported build');
  await button(page,'Use this design in Lab').click();
  const dialog=page.getByRole('dialog',{name:'Use this design in Evolution?'});
  await expect(dialog).toContainText('Imported build');
  await expect(button(page,'Keep working in Garage')).toBeFocused(); await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await button(page,'Use this design in Lab').click(); await button(page,'Apply design to Evolution').click();
  await expect(button(page,'Start Evolution')).toBeVisible();
  await button(page,'Garage').click();
  await expect(page.getByLabel('Robot name')).toHaveValue('Imported build');
  await page.getByText('Blueprint files and shelf',{exact:true}).click();
  await button(page,'Delete saved').click(); await button(page,'Delete blueprint').click();
  await expect(page.locator('.garage-empty')).toContainText('No saved blueprints');
});

test('garage controls fit a narrow viewport and release keyboard input on focus loss',async ({page},info) => {
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('link',{name:'Go to test yard'}).focus(); await page.keyboard.press('Enter');
  await button(page,'Start test').click(); await page.keyboard.down('KeyW');
  await expect.poll(async()=>parseFloat(await page.getByTestId('garage-distance').innerText())).toBeGreaterThan(1);
  const name=page.getByLabel('Robot name'); await name.focus(); await page.keyboard.up('KeyW'); await name.fill('wwww');
  await expect(speedReading(page)).toHaveText('0.0 u/s');
  const distance=await page.getByTestId('garage-distance').innerText(); await page.waitForTimeout(100);
  await expect(page.getByTestId('garage-distance')).toHaveText(distance);
  await button(page,'Pause test').click(); await page.getByRole('button',{name:/Pocket Navigator/}).click(); await page.getByRole('heading',{name:'Robot garage'}).scrollIntoViewIfNeeded();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath('garage-narrow.png'),animations:'disabled'});
});
test('manual gate clearance and battery exhaustion depend on the frozen design', async ({ page }, info) => {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.getByLabel('Battery pack').selectOption('light');
  const contacts = page.locator('.garage-telemetry div').filter({ has: page.getByText('Contact steps', { exact: true }) }).locator('dd');
  const observation = async () => ({
    distance: parseFloat(await page.getByTestId('garage-distance').innerText()),
    contacts: Number(await contacts.innerText()),
    energy: parseFloat(await page.getByTestId('garage-energy').innerText()),
    seconds: parseFloat(await page.getByTestId('garage-time').innerText()),
  });

  const straightDrive = async () => {
    await button(page, 'Start test').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Manual driving area')).toBeFocused();
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(1800);
    return observation();
  };

  const compact = await straightDrive();
  await page.keyboard.up('ArrowUp');
  expect(compact.distance).toBeGreaterThan(130);
  expect(compact.contacts).toBe(0);

  await button(page, 'Reset test').focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Body size').selectOption('wide');
  const wide = await straightDrive();
  expect(wide.distance).toBeLessThan(90);
  expect(wide.contacts).toBeGreaterThan(0);
  expect(wide.energy).toBeLessThan(18);

  await page.clock.runFor(7500);
  await page.keyboard.up('ArrowUp');
  await expect(page.locator('.garage-yard-meta')).toContainText('Battery exhausted');
  const exhausted = await observation();
  expect(exhausted.energy).toBe(0);
  expect(exhausted.distance).toBe(wide.distance);
  expect(exhausted.contacts).toBeGreaterThan(wide.contacts);
  await page.evaluate(() => {
    let scheduled = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => { scheduled++; return request(callback); };
    Object.defineProperty(window, 'garageFramesAfterCompletion', { get: () => scheduled });
  });
  await page.clock.runFor(200);
  expect(await page.evaluate(() => Reflect.get(window, 'garageFramesAfterCompletion'))).toBe(0);
  expect(await observation()).toEqual(exhausted);
  await info.attach('straight-drive-measurements', { body: JSON.stringify({ compact, wide, exhausted }), contentType: 'application/json' });
});
