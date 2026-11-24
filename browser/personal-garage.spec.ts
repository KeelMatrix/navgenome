import { readFile, copyFile } from 'node:fs/promises';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { STARTERS } from '../src/garage/Blueprint';
import { MissionTrainer } from '../src/missionTraining/Training';
import { createTrainingPlan } from '../src/missionTraining/TrainingPlan';
import { makeTrainingArtifact } from '../src/missionTraining/TrainingArtifact';
import { MissionRunner, freezeDeployment } from '../src/missions/MissionRunner';
import { createMissionPlan } from '../src/missions/Plan';

const button = (page:Page, name:string) => page.getByRole('button',{name,exact:true});
const file = (data:unknown, name='evidence.json') => ({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
const failures = new WeakMap<Page,string[]>();
test.beforeEach(async({page})=>{
  const seen:string[]=[]; failures.set(page,seen);
  page.on('pageerror',e=>seen.push(e.message));
  page.on('console',m=>{if(m.type()==='error') seen.push(m.text());});
  await page.goto('./');
});
test.afterEach(({page})=>expect(failures.get(page)).toEqual([]));

async function files(page:Page) {
  await button(page,'Files').click();
  return page.getByLabel('Personal Garage JSON');
}
async function importFile(page:Page, data:unknown, name:string) {
  await (await files(page)).setInputFiles(file(data));
  await page.getByLabel('Imported evidence name').fill(name);
  await button(page,'Add imported evidence').click();
  await expect(page.getByText(/Saved imported evidence to your Garage/)).toBeVisible();
}
async function screenshot(page:Page,info:TestInfo,name:string) {
  const path = info.outputPath(name);
  await page.screenshot({path,animations:'disabled'});
  if(process.env.NAVGENOME_PERSONAL_SCREENSHOTS==='1') await copyFile(path,'docs/images/'+name);
}

test('named robots and controllers survive reload and a portable collection opens in an isolated Garage',async({page,browser},info)=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.getByLabel('Blueprint name').fill('Atlas Scout');
  await button(page,'Save robot').press('Enter');
  await expect(page.getByText('Saved Atlas Scout · hardware revision 1.')).toBeVisible();
  await page.getByLabel('Motor profile').selectOption('eco');
  await button(page,'Save robot').click();
  await expect(page.getByText('Saved Atlas Scout · hardware revision 2.')).toBeVisible();
  await page.getByRole('button',{name:/Longhaul Rover/}).click();
  await button(page,'Save robot').click();
  await expect(page.getByText('Saved Longhaul Rover · hardware revision 1.')).toBeVisible();
  await button(page,'Open personal collection').click();
  const example = JSON.parse(await readFile('public/examples/floodplain-training.json','utf8'));
  const secondPlan = createTrainingPlan(createMissionPlan('first-response'), STARTERS[2], {populationSize:2,generations:2});
  const trainer = new MissionTrainer(secondPlan); trainer.startBaseline();
  while(trainer.active) trainer.advance(1024);
  await importFile(page,example,'Floodplain rescue');
  await importFile(page,makeTrainingArtifact(secondPlan,trainer.snapshot()),'Longhaul baseline');
  await page.reload();
  await expect(page.getByLabel('Blueprint name')).toHaveValue('Longhaul Rover');
  await button(page,'Open personal collection').click();
  await button(page,'Controllers').click();
  await expect(page.getByLabel('Saved controller').locator('option')).toHaveCount(2);
  await page.getByLabel('Saved controller').selectOption({label:'Longhaul baseline'});
  await expect(page.getByText('Network 9 → 4 → 2',{exact:false})).toBeVisible();
  await page.getByText('Change controller name',{exact:true}).click();
  await page.getByLabel('Controller display name').fill('Longhaul relay');
  await button(page,'Save controller name').click();
  await expect(page.getByRole('heading',{name:'Longhaul relay'})).toBeVisible();
  await button(page,'Open controller in training').click();
  await expect(page.getByRole('heading',{name:'Imported controller'})).toBeVisible();
  await button(page,'Garage').click();
  await button(page,'Open personal collection').click();
  await page.getByLabel('Robot card').selectOption({label:'Atlas Scout'});
  await expect(page.getByLabel('Hardware revision').locator('option')).toHaveCount(2);
  await page.getByText('Compare saved designs',{exact:true}).click();
  await page.getByLabel('Compare hardware with').selectOption({label:'Atlas Scout · revision 1'});
  await expect(page.getByText('motor · eco → balanced',{exact:true})).toBeVisible();
  await expect(page.getByText('maxWheelSpeed · 55 → 80',{exact:true})).toBeVisible();
  await page.getByText('Compare saved designs',{exact:true}).click();
  await screenshot(page,info,'personal-garage-desktop.png');
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('heading',{name:'Personal collection',exact:true}).evaluate(el=>el.scrollIntoView({block:'start'}));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await screenshot(page,info,'personal-garage-narrow.png');
  await files(page);
  const download = page.waitForEvent('download');
  await button(page,'Export personal collection').press('Enter');
  const raw = await readFile((await (await download).path())!,'utf8');
  const fresh = await browser.newContext();
  try {
    const imported = await fresh.newPage();
    const errors:string[]=[]; imported.on('pageerror',e=>errors.push(e.message));
    await imported.goto(page.url());
    await button(imported,'Open personal collection').click();
    await (await files(imported)).setInputFiles({name:'library.json',mimeType:'application/json',buffer:Buffer.from(raw)});
    await expect(imported.getByRole('region',{name:'Import preview'})).toContainText('2 controllers');
    await button(imported,'Add imported evidence').click();
    await button(imported,'Controllers').click();
    await expect(imported.getByLabel('Saved controller').locator('option')).toHaveCount(2);
    await expect(imported.getByText(/Imported history ·/)).toBeVisible();
    await button(imported,'Milestones').click();
    await expect(imported.getByText('0 of 5 lessons · 0 of 3 challenges earned here.')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {await fresh.close();}
});

test('archiving a revised robot preserves historical measurements and its explicit cancellable frozen replay',async({page})=>{
  const plan = createMissionPlan('power-outage'), bp = {...plan.recommended,id:'power-test',name:'Survey wagon'};
  const failed = new MissionRunner(freezeDeployment(plan,{...bp,battery:'light'})).finish();
  const success = new MissionRunner(freezeDeployment(plan,bp)).finish();
  expect([failed.status,success.status]).toEqual(['failed','completed']);
  await button(page,'Open personal collection').click();
  await importFile(page,failed,'Light pack failure');
  await importFile(page,success,'Extended pack return');
  await button(page,'Robots').click();
  await button(page,'Edit in workshop').click();
  await page.getByLabel('Blueprint name').fill('Renamed wagon');
  await page.getByLabel('Cosmetic finish').selectOption('indigo');
  await button(page,'Save robot').click();
  await expect(page.getByText(/Saved Renamed wagon · hardware revision/)).toBeVisible();
  await button(page,'Open personal collection').click();
  await button(page,'Delete robot card').click();
  await button(page,'Delete card').click();
  await expect(page.getByText(/Archived robot · current revision/)).toBeVisible();
  await button(page,'Pinned flights').click();
  await expect(page.getByText(/recorded robot Survey wagon/)).toBeVisible();
  await page.getByLabel('Compare pinned flight with').selectOption({index:1});
  await expect(page.getByText('battery · light → extended')).toBeVisible();
  await expect(page.getByText('Same scenario, controller, mode and mission budgets')).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+1000));
  await button(page,'Verify and inspect replay').press('Enter');
  await page.clock.runFor(64);
  await button(page,'Pause replay verification').press('Enter');
  const status = page.getByText(/Verification paused · tick/);
  const before = await status.innerText(); await page.clock.runFor(250); expect(await status.innerText()).toBe(before);
  await button(page,'Cancel replay verification').press('Enter');
  await expect(page.getByText(/Verification cancelled/)).toBeVisible();
  await button(page,'Verify and inspect replay').press('Enter');
  await page.clock.runFor(2600);
  await expect(page.getByRole('heading',{name:'Tick inspector'})).toBeVisible();
  await expect(page.getByText(/Discrete outcomes agree/)).toBeVisible();
  const batteryTick = await page.getByLabel('Jump to finding').getByRole('option',{name:/^battery/}).getAttribute('value');
  await page.getByLabel('Jump to finding').selectOption(batteryTick!);
  await expect(page.getByText(/Energy reached zero before/)).toBeVisible();
  const inspection = page.getByRole('slider',{name:/Inspection tick/});
  await inspection.press('Home'); await inspection.press('ArrowRight');
  await expect(inspection).toHaveValue('2');
  await button(page,'Save diagnostic tick').press('Enter');
  await expect(page.getByText(/^Saved diagnostic tick 2 of/)).toBeVisible();
  await page.getByRole('combobox',{name:'Pinned flight',exact:true}).selectOption({index:1});
  await expect(page.getByRole('heading',{name:'Tick inspector'})).toHaveCount(0);
  await page.getByRole('combobox',{name:'Pinned flight',exact:true}).selectOption({index:0});
  await expect(page.getByText(/^Saved diagnostic tick 2 of/)).toBeVisible();
  await expect(inspection).toHaveCount(0);
  await button(page,'Verify and inspect replay').press('Enter');
  await page.clock.runFor(2600);
  await expect(inspection).toHaveValue('2');
});

test('invalid or delayed import cannot replace the last valid preview or saved collection',async({page})=>{
  const plan = createMissionPlan('first-response');
  const report = new MissionRunner(freezeDeployment(plan,plan.recommended)).finish();
  await button(page,'Open personal collection').click();
  const input = await files(page);
  await page.evaluate(()=>{
    const read=File.prototype.text;
    File.prototype.text=async function() {
      if(this.name==='older.json') await new Promise<void>(resolve=>{window.addEventListener('release-older-import',()=>resolve(),{once:true});});
      return read.call(this);
    };
  });
  await input.setInputFiles(file({...report,format:'unsupported'},'older.json'));
  await input.setInputFiles(file(report));
  await expect(page.getByLabel('Imported evidence name')).toHaveValue('First Response · completed');
  await page.evaluate(()=>window.dispatchEvent(new Event('release-older-import')));
  await input.setInputFiles(file({...report,version:99}));
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Imported evidence name')).toHaveValue('First Response · completed');
  await input.setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.alloc(3*1024*1024+1,32)});
  await expect(page.getByRole('alert')).toContainText('3 MiB');
  await input.setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{')});
  await expect(page.getByLabel('Imported evidence name')).toHaveValue('First Response · completed');
  await button(page,'Add imported evidence').click();
  await button(page,'Pinned flights').click();
  await expect(page.getByRole('combobox',{name:'Pinned flight',exact:true}).locator('option')).toHaveCount(1);
});
