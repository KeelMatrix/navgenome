import { spawnSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { AcademyOutcome } from '../src/academy/Academy';

const button = (page:Page, name:string) => page.getByRole('button',{name,exact:true});
const findings = (page:Page) => page.getByRole('region',{name:'Investigation results'});
const errors = new WeakMap<Page,string[]>();
test.beforeEach(async ({page})=>{
  const messages:string[]=[];
  errors.set(page,messages);
  page.on('pageerror',err=>messages.push(err.message));
  page.on('console',line=>{if(line.type()==='error') messages.push(line.text());});
  await page.goto('./');
  await button(page,'Academy').press('Enter');
  await expect(page.getByRole('heading',{name:'Robotics Academy'})).toBeVisible();
});
test.afterEach(({page})=>expect(errors.get(page)).toEqual([]));

async function save(page:Page) {
  await button(page,'Save investigation').click();
  await expect(button(page,'Investigation saved')).toBeDisabled();
}

test('fit trials and engineering challenge records survive reload without duplicate credit',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Trial chassis').selectOption('wide');
  await expect(page.getByRole('alert')).toContainText('Clearance');
  await expect(button(page,'Run experiment')).toBeDisabled();
  await page.getByLabel('Trial chassis').selectOption('compact');
  await button(page,'Run experiment').press('Enter');
  await expect(findings(page)).toContainText('333 ticks');
  await save(page);
  await button(page,'Retry experiment').click();
  await save(page);
  await button(page,'Reserve power').click();
  await page.getByLabel('Trial battery').selectOption('light');
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText('Challenge target missed');
  await expect(findings(page)).toContainText('Battery depleted');
  await save(page);
  await page.getByLabel('Trial battery').selectOption('extended');
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText('Challenge target met');
  await expect(findings(page)).toContainText('22.983 EU');
  await save(page);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await button(page,'Open personal collection').click();
  await button(page,'Milestones').click();
  await expect(page.getByText('1 of 5 lessons · 1 of 3 challenges earned here.')).toBeVisible();
  await expect(button(page,'Open investigation')).toHaveCount(3);
  await button(page,'Open investigation').last().click();
  await expect(page.getByRole('heading',{name:'Saved investigation'})).toBeVisible();
  await expect(findings(page)).toContainText('22.983 EU');
  await expect(button(page,'Save investigation')).toHaveCount(0);
});

test('a bounded mutation can pause, leave, restart and replay actual serialized offspring weights',async({page},info)=>{
  await button(page,'What evolution changed').click();
  await page.getByLabel('Mutation seed').fill('7');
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
  await button(page,'What evolution changed').click();
  await expect(button(page,'Run experiment')).toBeEnabled();
  await expect(findings(page)).toHaveCount(0);
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText('8 changed parameters of 66',{timeout:15_000});
  const downloading=page.waitForEvent('download');
  await button(page,'Export investigation').click();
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
  await expect(page.getByRole('region',{name:'Import preview'})).toContainText('3 frozen flights');
  await button(page,'Add imported evidence').click();
  await expect(page.getByText(/Saved imported evidence to your Garage/)).toBeVisible();
  await button(page,'Milestones').click();
  await expect(page.getByText('0 of 5 lessons · 0 of 3 challenges earned here.')).toBeVisible();
  await button(page,'Open investigation').click();
  await expect(findings(page)).toContainText('8 changed parameters of 66');
});

test('published transfer lesson shows a zero-contact timeout and an inspectable objective event',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await button(page,'Training is not generalization').click();
  await button(page,'Run experiment').click();
  await expect(findings(page)).toContainText('Tick budget reached');
  await expect(findings(page).locator('article').nth(1)).toContainText('Contact steps0');
  await expect(findings(page).locator('article').nth(1)).toContainText('radio at 832');
  if(process.env.NAVGENOME_ACADEMY_CAPTURE==='1'){
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:'docs/images/academy-floodplain.png',animations:'disabled'});
  }
  await button(page,'Inspect flight 2').click();
  await button(page,'Verify and inspect replay').click();
  await expect(page.getByRole('heading',{name:'Tick inspector'})).toBeVisible();
  await page.getByLabel('Jump to finding').selectOption({label:'unfinished · tick 1300'});
  await expect(page.getByRole('slider',{name:'Inspection tick'})).toHaveValue('1300');
});
