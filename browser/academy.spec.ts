import { spawnSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { AcademyOutcome } from '../src/academy/Academy';

const button = (page:Page, name:string) => page.getByRole('button',{name,exact:true});
const findings = (page:Page) => page.getByRole('region',{name:'Run results'});
const errors = new WeakMap<Page,string[]>();
test.beforeEach(async ({page})=>{
  const messages:string[]=[];
  errors.set(page,messages);
  page.on('pageerror',err=>messages.push(err.message));
  page.on('console',line=>{if(line.type()==='error') messages.push(line.text());});
  await page.goto('./');
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await button(page,'Academy').press('Enter');
  await expect(page.getByRole('heading',{name:'Robotics Academy'})).toBeVisible();
});
test.afterEach(({page})=>expect(errors.get(page)).toEqual([]));

async function save(page:Page) {
  await button(page,'Save result and robot').click();
  await expect(findings(page)).toContainText('Saved in your Garage');
}

test('fit trials and engineering challenge records survive reload without duplicate credit',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Trial chassis').selectOption('wide');
  await expect(page.getByRole('alert')).toContainText('Clearance');
  await expect(button(page,'Run experiment')).toBeDisabled();
  await page.getByLabel('Trial chassis').selectOption('compact');
  await page.getByLabel('Playback speed').selectOption('8');
  await button(page,'Run experiment').press('Enter');
  await findings(page).locator('summary').filter({hasText:'Measurements and technical details'}).click();
  await expect(findings(page)).toContainText('333 ticks');
  await save(page);
  await button(page,'Run experiment').click();
  await save(page);
  await page.getByLabel('Choose activity').selectOption('energy-challenge');
  await page.getByLabel('Trial battery').selectOption('light');
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText('Challenge target missed');
  await expect(findings(page)).toContainText(/battery/i);
  await save(page);
  await page.getByLabel('Trial battery').selectOption('extended');
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText('Challenge target met');
  await expect(findings(page)).toContainText('22.983 EU');
  await save(page);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await button(page,'Open personal collection').click();
  await button(page,'Milestones').click();
  await expect(page.getByText('1 of 5 lessons · 1 of 3 challenges earned here.')).toBeVisible();
  await expect(button(page,'Open saved comparison')).toHaveCount(3);
  await button(page,'Open saved comparison').last().click();
  await expect(page.getByRole('heading',{name:'Saved comparison'})).toBeVisible();
  await expect(findings(page)).toContainText('22.983 EU');
  await expect(button(page,'Save result and robot')).toHaveCount(0);
});

test('a failed result save stays exportable after editing and leaving, then retries one frozen comparison',async ({page})=>{
  await page.getByLabel('Playback speed').selectOption('8');
  await button(page,'Run experiment').click();
  await expect(button(page,'Save and continue')).toBeEnabled();
  await page.evaluate(() => {
    const write=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key) {
      if (this.transaction.db.name === 'navgenome.personal-garage.v1') {
        IDBObjectStore.prototype.put=write;
        throw new DOMException('Insufficient test quota','QuotaExceededError');
      }
      return write.call(this,value,key);
    };
  });
  await button(page,'Save and continue').click();
  await expect(findings(page).getByRole('alert')).toContainText('quota');
  await page.getByLabel('Trial motor').selectOption('sprint');
  await button(page,'See the problem').click();
  await button(page,'Back to Garage').click();
  await button(page,'Return to measured result').click();
  await expect(page.getByLabel('Trial motor')).toHaveValue('sprint');
  await expect(button(page,'Retry save')).toBeEnabled();
  const downloading=page.waitForEvent('download');
  await button(page,'Export result').click();
  const original=JSON.parse(await readFile((await (await downloading).path())!,'utf8')).outcome as AcademyOutcome;
  expect(original.reports[0].deployment.blueprint.motor).toBe('balanced');
  expect(original.reports[0].measurements.steps).toBe(333);
  await button(page,'Run experiment').click();
  const boundary=page.getByRole('group',{name:'Resolve earlier work'});
  await expect(boundary).toBeFocused();
  await boundary.getByRole('button',{name:'Keep result'}).press('Enter');
  await button(page,'Retry save').click();
  await expect(findings(page)).toContainText('Saved in your Garage');
  await button(page,'Continue to next activity').click();
  await expect(page.getByRole('heading',{name:'See the problem'})).toBeVisible();
  await page.reload();
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await button(page,'Reopen saved comparison').click();
  await expect(findings(page)).toContainText('Saved in your Garage');
  await findings(page).locator('summary').filter({hasText:'Measurements and technical details'}).click();
  await expect(findings(page)).toContainText('balanced motor');
  await expect(findings(page)).toContainText('333 ticks');
});

test('a delayed Save and continue finishes its own result after departure without changing the new activity',async({page})=>{
  await page.getByLabel('Playback speed').selectOption('8');
  await button(page,'Run experiment').click();
  await expect(button(page,'Save and continue')).toBeEnabled();
  // Gate just the next personal database open. The released request runs the real transaction.
  await page.evaluate(() => {
    const open=IDBFactory.prototype.open;
    IDBFactory.prototype.open=function(name,version) {
      const request=open.call(this,name,version);
      if (name === 'navgenome.personal-garage.v1') {
        IDBFactory.prototype.open=open;
        request.addEventListener('success',event => {
          event.stopImmediatePropagation();
          document.documentElement.dataset.blockedSave='1';
          document.addEventListener('release-save',() => request.dispatchEvent(new Event('success')),{once:true});
        },{capture:true,once:true});
      }
      return request;
    };
  });
  await button(page,'Save and continue').click();
  await expect(page.locator('html')).toHaveAttribute('data-blocked-save','1');
  await expect(button(page,'Saving…')).toBeDisabled();
  await button(page,'Power is not everything').click();
  await button(page,'Back to Garage').click();
  await page.evaluate(()=>document.dispatchEvent(new Event('release-save')));
  await expect(button(page,'Reopen saved comparison')).toBeEnabled();
  await expect(button(page,'Return to measured result')).toHaveCount(0);
  await button(page,'Academy').click();
  await expect(page.getByRole('heading',{name:'Power is not everything'})).toBeVisible();
  await expect(findings(page)).toHaveCount(0);
  await button(page,'Back to Garage').click();
  await button(page,'Reopen saved comparison').click();
  await expect(findings(page)).toContainText('Fit through the route');
  await expect(findings(page)).toContainText('Saved in your Garage');
});

test('a bounded mutation can pause, leave, restart and replay actual serialized offspring weights',async({page},info)=>{
  await button(page,'What evolution changed').click();
  await page.getByLabel('Mutation seed').fill('7');
  await page.getByLabel('Playback speed').selectOption('8');
  await button(page,'Run experiment').click();
  await button(page,'Pause experiment').click();
  const field=page.getByRole('region',{name:'Experiment field'});
  await expect(field.getByRole('status')).toHaveText('Paused');
  const before=await field.innerText();
  const frames=await page.evaluate(async()=>{
    let calls=0;
    const original=window.requestAnimationFrame;
    window.requestAnimationFrame=callback=>{calls++;return original.call(window,callback);};
    try{await new Promise(resolve=>setTimeout(resolve,180));return calls;}finally{window.requestAnimationFrame=original;}
  });
  expect(frames).toBe(0); expect(await field.innerText()).toBe(before);
  await button(page,'Resume experiment').click();
  await button(page,'Back to Garage').click();
  await button(page,'Academy').click();
  await expect(button(page,'Resume experiment')).toBeEnabled();
  await expect(findings(page)).toHaveCount(0);
  await button(page,'Resume experiment').click();
  await expect(findings(page)).toContainText('8 of 66 weights',{timeout:20_000});
  const downloading=page.waitForEvent('download');
  await button(page,'Export result').click();
  const file=info.outputPath('browser-mutation.json');
  await (await downloading).saveAs(file);
  const {outcome}:{outcome:AcademyOutcome}=JSON.parse(await readFile(file,'utf8'));
  expect(outcome.reports.map(r=>r.measurements.steps)).toEqual([1300,895,1066]);
  const check=spawnSync(process.execPath,['--import','tsx','scripts/academy.ts','verify',file,'--allow-roundoff'],{encoding:'utf8',timeout:25_000});
  expect(check.status,check.stdout||check.stderr).toBe(0);
  expect(JSON.parse(check.stdout).flights.map((f:{discreteAgreement:boolean})=>f.discreteAgreement)).toEqual([true,true,true]);
  await button(page,'Back to Garage').click();
  await button(page,'Open personal collection').click();
  await button(page,'Files').click();
  await page.getByLabel('Personal Garage JSON').setInputFiles(file);
  await expect(page.getByRole('region',{name:'Import preview'})).toContainText(/3 frozen (flights|runs)/);
  await button(page,'Add imported evidence').click();
  await expect(page.getByText(/Saved imported evidence to your Garage/)).toBeVisible();
  await button(page,'Milestones').click();
  await expect(page.getByText('0 of 5 lessons · 0 of 3 challenges earned here.')).toBeVisible();
  await button(page,'Open saved comparison').click();
  await expect(findings(page)).toContainText('8 of 66 weights');
  await expect(findings(page)).toContainText('Imported comparison');
});

test('published transfer lesson shows a zero-contact timeout and an inspectable objective event',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await button(page,'Training is not generalization').click();
  await page.getByLabel('Playback speed').selectOption('8');
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText(/time limit/i, {timeout:15_000});
  await findings(page).locator('summary').filter({hasText:'Measurements and technical details'}).click();
  await expect(findings(page).locator('article').nth(1)).toContainText('Contact steps0');
  await expect(findings(page).locator('article').nth(1)).toContainText('radio at 832');
  if(process.env.NAVGENOME_ACADEMY_CAPTURE==='1'){
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:'docs/images/academy-floodplain.png',animations:'disabled'});
  }
  await page.getByLabel('Run to review').selectOption('1');
  await button(page,'Check result').click();
  await expect(page.getByRole('heading',{name:'Tick inspector'})).toBeVisible();
  await page.getByLabel('Jump to finding').selectOption({label:'unfinished · tick 1300'});
  await expect(page.getByRole('slider',{name:'Inspection tick'})).toHaveValue('1300');
});
