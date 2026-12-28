import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { parseLibrary } from '../src/personal/LibraryData';
import { PERSONAL_DB } from '../src/personal/LibraryStore';

const button = (p:Page,name:string) => p.getByRole('button',{name,exact:true});
async function workshop(p:Page) {
  await p.goto('./');
  await p.getByRole('button', {name:'Garage', exact:true}).click();
  await expect(button(p,'Save robot')).toBeEnabled();
}
async function rename(p:Page,name:string) {
  await p.getByLabel('Robot name').fill(name);
  await p.getByLabel('Robot name').press('Enter');
}
async function saveCard(p:Page,name:string) {
  await rename(p,name);
  await button(p,'Save robot').click();
  await expect(p.getByText('Saved '+name+' · hardware revision 1.',{exact:true})).toBeVisible();
}
async function exportFile(p:Page,label:string) {
  const downloading = p.waitForEvent('download');
  await button(p,label).click();
  return readFile((await (await downloading).path())!,'utf8');
}
async function stored(p:Page) {
  return p.evaluate(dbName => new Promise<{json:string;revision:number}>((resolve,reject) => {
    const opening = indexedDB.open(dbName,1);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction('garage','readonly');
      const get = tx.objectStore('garage').get('collection');
      tx.oncomplete = () => { db.close(); resolve(get.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
    opening.onerror = () => reject(opening.error);
  }),PERSONAL_DB);
}
test('conflicting Garage tabs preserve the first transaction and offer a portable pending version and explicit merge', async ({page,context}) => {
  const other = await context.newPage();
  const errors:string[] = [];
  page.on('pageerror',e=>errors.push(e.message)); other.on('pageerror',e=>errors.push(e.message));
  await workshop(page); await workshop(other);
  await saveCard(page,'Harbor design');
  const before = await stored(page);
  await rename(other,'Dune design'); await button(other,'Save robot').click();
  await button(other,'Open personal collection').click();
  await expect(other.locator('.personal-recovery')).toContainText('Another tab changed');
  const pending = await exportFile(other,'Export unsaved collection');
  expect(parseLibrary(pending).robots[0].blueprint.name).toBe('Dune design');
  expect(await stored(page)).toEqual(before);
  await button(other,'Reload collection').click();
  await button(other,'Discard pending and reload').click();
  await expect(other.getByRole('heading',{name:'Harbor design'})).toBeVisible();
  await button(other,'Files').click();
  await other.getByLabel('Personal Garage JSON').setInputFiles({name:'pending.json',mimeType:'application/json',buffer:Buffer.from(pending)});
  await expect(other.getByRole('region',{name:'Import preview'})).toContainText('Overlapping IDs');
  expect(await stored(page)).toEqual(before);
  await button(other,'Keep both and import').click();
  await expect(other.getByText(/Saved imported evidence/)).toBeVisible();
  const after = parseLibrary((await stored(page)).json);
  expect(after.robots.map(r=>r.blueprint.name)).toEqual(['Harbor design','Dune design']);
  expect(after.selectedRobotId).toBe(after.robots[0].id);
  expect(new Set(after.robots.map(r=>r.id)).size).toBe(2);
  expect(errors).toEqual([]);
});

test('Garage recovers a quota-aborted transaction and preserves damaged IndexedDB bytes', async ({page}) => {
  const errors:string[] = []; page.on('pageerror',e=>errors.push(e.message));
  await workshop(page);
  await saveCard(page,'Original draft');
  const before = await stored(page);
  await page.evaluate(() => {
    const write = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value,key) {
      if (this.transaction.db.name === 'navgenome.personal-garage.v1') {
        IDBObjectStore.prototype.put = write;
        throw new DOMException('Insufficient test quota', 'QuotaExceededError');
      }
      return write.call(this,value,key);
    };
  });
  await rename(page,'Saved after retry'); await button(page,'Save robot').click();
  await expect(page.locator('.garage-save-feedback')).toContainText('quota');
  await button(page,'Open save recovery').click();
  await expect(page.locator('.personal-recovery')).toContainText('quota');
  expect(await stored(page)).toEqual(before);
  await button(page,'Retry pending save').click();
  await expect(page.getByRole('heading',{name:'Saved after retry'})).toBeVisible();
  const after = await stored(page);
  expect(parseLibrary(after.json).robots[0].blueprint.name).toBe('Saved after retry');
  await page.evaluate(dbName => new Promise<void>(resolve=>{
    const o = indexedDB.open(dbName);
    o.onsuccess = () => {
      const db = o.result, tx = db.transaction('garage','readwrite');
      tx.objectStore('garage').put({revision:33,json:'damaged bytes'},'collection');
      tx.oncomplete = () => {db.close();resolve();};
    };
  }),PERSONAL_DB);
  await page.reload();
  await page.getByRole('button', {name:'Garage', exact:true}).click();
  await expect(button(page,'Save robot')).toBeEnabled();
  await rename(page,'Recoverable workshop'); await button(page,'Save robot').click();
  await button(page,'Open personal collection').click();
  await expect(page.locator('.personal-recovery')).toContainText('damaged');
  const recovery = parseLibrary(await exportFile(page,'Export unsaved collection'));
  expect(recovery.robots[0].blueprint.name).toBe('Recoverable workshop');
  expect(await stored(page)).toEqual({revision:33,json:'damaged bytes'});
  expect(errors).toEqual([]);
});

test('portable blueprint shelf rejects a stale tab and reload keeps the edited draft available', async ({page,context}) => {
  const stale = await context.newPage();
  await workshop(page); await workshop(stale);
  for (const tab of [page,stale]) await tab.getByText('Blueprint files and shelf',{exact:true}).click();
  await rename(page,'First workshop'); await button(page,'Save blueprint').click();
  await expect(page.getByText('Saved First workshop in this browser.')).toBeVisible();
  await rename(stale,'Second workshop'); await button(stale,'Save blueprint').click();
  await expect(stale.getByRole('alert')).toContainText('Another tab changed the blueprint collection');
  const exported = JSON.parse(await exportFile(stale,'Export JSON'));
  expect(exported.name).toBe('Second workshop');
  await button(stale,'Reload saved blueprints').click();
  await expect(stale.getByLabel('Robot name')).toHaveValue('Second workshop');
  await expect(stale.getByLabel('Saved blueprints')).toContainText('First workshop');
  await button(stale,'Save blueprint').click();
  await expect(stale.getByText('Saved Second workshop in this browser.')).toBeVisible();
});
